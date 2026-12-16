package com.grabpic.api.service;

import com.grabpic.api.dto.PhotoSaveRequest;
import com.grabpic.api.model.*;
import com.grabpic.api.repository.PhotoRepository;
import com.grabpic.api.repository.SharedAlbumRepository;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import java.util.*;
import java.util.regex.Pattern;

@Service
public class AlbumUploadService {
    private final JdbcTemplate db;
    private final PhotoRepository photoRepository;
    private final SharedAlbumRepository albumRepository;
    private final S3StorageService s3StorageService;
    private final AdminService admins;
    private final long hostPhotoLimit;
    private static final long MAX_PHOTO_SIZE_BYTES = 10 * 1024 * 1024;

    public AlbumUploadService(JdbcTemplate db, PhotoRepository photos, SharedAlbumRepository albums,
            S3StorageService storage, AdminService admins, @Value("${GRABPIC_HOST_PHOTO_LIMIT:500}") long limit) {
        this.db = db;
        this.admins = admins;
        photoRepository = photos;
        albumRepository = albums;
        s3StorageService = storage;
        hostPhotoLimit = limit;
    }

    private static final Pattern VALID_STORAGE_KEY_PATTERN =
            Pattern.compile("^albums/[0-9a-fA-F\\-]{36}/[0-9a-fA-F\\-]{36}\\.jpg$");

    private boolean isValidStorageKey(String storageUrl, UUID expectedAlbumId) {
        if (storageUrl == null || storageUrl.isBlank()) return false;
        if (!VALID_STORAGE_KEY_PATTERN.matcher(storageUrl).matches()) return false;
        String expectedPrefix = "albums/" + expectedAlbumId.toString() + "/";
        return storageUrl.startsWith(expectedPrefix);
    }

    public int allowedCount(String owner, int requested) {
        if (admins.isAdmin(owner)) return requested;
        long used = photoRepository.countByAlbumHostId(owner);
        return used >= hostPhotoLimit ? 0 : (int) Math.min(requested, hostPhotoLimit - used);
    }

    public String quotaMessage() {
        return "You have reached the maximum of " + hostPhotoLimit
                + " photos. Please delete old photos to free up space, "
                + "or contact shahir.a@outlook.com for assistance.";
    }

    @Transactional
    public int save(UUID albumId, UUID batchId, String owner, PhotoSaveRequest request) {
        Optional<SharedAlbum> albumOpt = albumRepository.findById(albumId);
        if (albumOpt.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }

        SharedAlbum album = albumOpt.get();
        if (!album.getHostId().equals(owner)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "You do not own this album.");
        }

        if (request.getPhotos() == null || request.getPhotos().isEmpty() || request.getPhotos().size() > 50)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid photo count");
        var selected = new StringJoiner(",");
        for (var item : request.getPhotos()) {
            if (item == null || !isValidStorageKey(item.getStorageUrl(), albumId))
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid photo reference");
            selected.add(item.getStorageUrl() + ":" + item.isPublic());
        }
        if (batchId != null) {
            // Serialize retries of the same batch across replicas, including lost responses.
            db.query("SELECT pg_advisory_xact_lock(?)", rs -> { }, batchId.getLeastSignificantBits());
            var prior = db.queryForList("SELECT selection FROM album_upload_receipts WHERE album_id=? AND batch_id=?",
                    String.class, albumId, batchId);
            if (!prior.isEmpty()) {
                if (!prior.getFirst().equals(selected.toString())) {
                    throw new ResponseStatusException(HttpStatus.CONFLICT, "Batch selection changed");
                }
                return request.getPhotos().size();
            }
        }
        int incoming = request.getPhotos().size();
        if (allowedCount(owner, incoming) < incoming) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, quotaMessage());
        }

        for (var item : request.getPhotos()) {
            long size = s3StorageService.getObjectSize(item.getStorageUrl());
            if (size <= 0 || size > MAX_PHOTO_SIZE_BYTES)
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Missing or invalid photo");
        }

        String photographerName = request.getPhotographerName() == null ? "" : request.getPhotographerName().strip();
        List<Photo> photosToSave = new ArrayList<>();

        for (PhotoSaveRequest.PhotoItem item : request.getPhotos()) {
            Photo photo = new Photo();
            photo.setAlbum(album);
            if (!photographerName.isEmpty()) photo.setPhotographerName(photographerName);
            photo.setStorageUrl(item.getStorageUrl());
            photo.setAccessMode(item.isPublic() ? AccessMode.PUBLIC : AccessMode.PROTECTED);
            photo.setProcessed(false);

            photosToSave.add(photo);
        }

        photoRepository.saveAllAndFlush(photosToSave);
        db.batchUpdate("INSERT INTO photo_processing_outbox(photo_id) VALUES (?)", photosToSave, 50,
            (statement, photo) -> statement.setObject(1, photo.getId()));
        if (batchId != null) {
            db.update("INSERT INTO album_upload_receipts(album_id,batch_id,selection) VALUES (?,?,?)",
                    albumId, batchId, selected.toString());
        }

        return photosToSave.size();
    }

}
