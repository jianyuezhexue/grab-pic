package com.grabpic.api.controller;

import com.grabpic.api.dto.AlbumCreateRequest;
import com.grabpic.api.dto.AlbumResponse;
import com.grabpic.api.dto.PhotoSaveRequest;
import com.grabpic.api.dto.PhotographerCount;
import com.grabpic.api.model.AccessMode;
import com.grabpic.api.model.Photo;
import com.grabpic.api.model.SharedAlbum;
import com.grabpic.api.repository.PhotoRepository;
import com.grabpic.api.repository.SharedAlbumRepository;
import com.grabpic.api.service.S3StorageService;
import com.grabpic.api.service.PhotoQueue;
import com.grabpic.api.service.TurnstileService;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.ResponseEntity;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.*;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.regex.Pattern;

import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;

@RestController
@RequestMapping("/api/albums")
public class AlbumController {

    private final S3StorageService s3StorageService;
    private final SharedAlbumRepository albumRepository;
    private final PhotoRepository photoRepository;
    private final PhotoQueue photoQueue;
    private final TurnstileService turnstileService;

    public AlbumController(S3StorageService s3StorageService,
                           SharedAlbumRepository albumRepository,
                           PhotoRepository photoRepository,
                           PhotoQueue photoQueue,
                           TurnstileService turnstileService) {
        this.s3StorageService = s3StorageService;
        this.albumRepository = albumRepository;
        this.photoRepository = photoRepository;
        this.photoQueue = photoQueue;
        this.turnstileService = turnstileService;
    }

    @PostMapping
    public ResponseEntity<?> createAlbum(@RequestBody AlbumCreateRequest request,
                                         @AuthenticationPrincipal Jwt jwt) {
        SharedAlbum album = new SharedAlbum();
        album.setHostId(jwt.getSubject());
        return saveAlbum(album, request);
    }

    @PutMapping("/{albumId}")
    public ResponseEntity<?> updateAlbum(@PathVariable UUID albumId, @RequestBody AlbumCreateRequest request,
                                         @AuthenticationPrincipal Jwt jwt) {
        var album = albumRepository.findByIdAndHostId(albumId, jwt.getSubject());
        if (album.isEmpty()) return ResponseEntity.notFound().build();
        return saveAlbum(album.get(), request);
    }

    private ResponseEntity<?> saveAlbum(SharedAlbum album, AlbumCreateRequest request) {
        String title = normalize(request.getTitle());
        String organization = normalize(request.getOrganization());
        String event = normalize(request.getEvent());
        if (title.isEmpty() || title.length() > 255 || organization.length() > 255 || event.length() > 255) {
            return ResponseEntity.badRequest().body("请填写相册名称，各字段最多可输入 255 个字符。");
        }
        album.setTitle(title);
        album.setOrganization(organization.isEmpty() ? null : organization);
        album.setEvent(event.isEmpty() ? null : event);
        return ResponseEntity.ok(AlbumResponse.from(albumRepository.save(album)));
    }

    private static String normalize(String value) {
        return value == null ? "" : value.strip();
    }

    @GetMapping("/{albumId}")
    public ResponseEntity<AlbumResponse> getAlbum(@PathVariable UUID albumId, @AuthenticationPrincipal Jwt jwt) {
        return ResponseEntity.of(albumRepository.findByIdAndHostId(albumId, jwt.getSubject()).map(AlbumResponse::from));
    }

    @GetMapping
    public List<AlbumResponse> getAllAlbums(@RequestParam(defaultValue = "") String organization,
                                            @RequestParam(defaultValue = "") String event,
                                            @AuthenticationPrincipal Jwt jwt) {
        return albumRepository.search(jwt.getSubject(), normalize(organization), normalize(event))
                .stream().map(AlbumResponse::from).toList();
    }

    private static final int MAX_UPLOAD_BATCH = 50;
    private static final long MAX_PHOTO_SIZE_BYTES = 10 * 1024 * 1024;
    @Value("${GRABPIC_HOST_PHOTO_LIMIT:500}")
    private long hostPhotoLimit;
    private static final int MAX_GUEST_SEARCH_RESULTS_IDS = 500;
    private String quotaMessage() {
        return "You have reached the maximum of " + hostPhotoLimit
            + " photos. Please delete old photos to free up space, "
            + "or contact shahir.a@outlook.com for assistance.";
    }

    private static final Pattern VALID_STORAGE_KEY_PATTERN =
            Pattern.compile("^albums/[0-9a-fA-F\\-]{36}/[0-9a-fA-F\\-]{36}\\.jpg$");

    private boolean isValidStorageKey(String storageUrl, UUID expectedAlbumId) {
        if (storageUrl == null || storageUrl.isBlank()) return false;
        if (!VALID_STORAGE_KEY_PATTERN.matcher(storageUrl).matches()) return false;
        String expectedPrefix = "albums/" + expectedAlbumId.toString() + "/";
        return storageUrl.startsWith(expectedPrefix);
    }

    @PostMapping("/{albumId}/upload-urls")
    public ResponseEntity<?> getUploadUrls(
            @PathVariable UUID albumId,
            @RequestBody com.grabpic.api.dto.UploadUrlRequest request,
            @RequestHeader(value = "X-Turnstile-Token", required = false) String turnstileToken,
            HttpServletRequest httpRequest,
            @AuthenticationPrincipal Jwt jwt) {

        if (!turnstileService.isHuman(turnstileToken, httpRequest.getRemoteAddr())) {
            return ResponseEntity.status(403).body("Bot activity detected.");
        }

        Optional<SharedAlbum> albumOpt = albumRepository.findById(albumId);
        if (albumOpt.isEmpty()) return ResponseEntity.notFound().build();
        if (!albumOpt.get().getHostId().equals(jwt.getSubject())) {
            return ResponseEntity.status(403).body("You do not have permission to upload to this album.");
        }

        List<Long> fileSizes = request.getFileSizes();
        if (fileSizes == null || fileSizes.isEmpty() || fileSizes.size() > MAX_UPLOAD_BATCH) {
            return ResponseEntity.badRequest()
                    .body("Upload count must be between 1 and " + MAX_UPLOAD_BATCH + ".");
        }

        for (Long size : fileSizes) {
            if (size == null || size <= 0 || size > MAX_PHOTO_SIZE_BYTES) {
                return ResponseEntity.badRequest()
                        .body("Each photo must be between 1 byte and 10 MB.");
            }
        }

        long totalUserPhotos = photoRepository.countByAlbumHostId(jwt.getSubject());
        if (totalUserPhotos >= hostPhotoLimit) {
            return ResponseEntity.badRequest().body(quotaMessage());
        }
        int allowed = (int) Math.min(fileSizes.size(), hostPhotoLimit - totalUserPhotos);
        List<Long> allowedSizes = fileSizes.subList(0, allowed);

        return ResponseEntity.ok(s3StorageService.generateBatchUploadUrls(albumId, allowedSizes));
    }

    @PostMapping("/{albumId}/photos")
    public ResponseEntity<?> saveUploadedPhotos(@PathVariable UUID albumId,
                                                @RequestBody PhotoSaveRequest request,
                                                @AuthenticationPrincipal Jwt jwt) {

        Optional<SharedAlbum> albumOpt = albumRepository.findById(albumId);
        if (albumOpt.isEmpty()) {
            return ResponseEntity.notFound().build();
        }

        SharedAlbum album = albumOpt.get();
        if (!album.getHostId().equals(jwt.getSubject())) {
            return ResponseEntity.status(403).body("You do not own this album.");
        }

        long totalUserPhotos = photoRepository.countByAlbumHostId(jwt.getSubject());
        int incoming = request.getPhotos().size();
        if (totalUserPhotos + incoming > hostPhotoLimit) {
            return ResponseEntity.badRequest()
                    .body("Cannot save " + incoming + " photos. You already have " + totalUserPhotos
                            + " of " + hostPhotoLimit + " allowed. "
                            + "Please delete old photos or contact shahir.a@outlook.com for assistance.");
        }

        List<String> keysToCleanUp = new ArrayList<>();
        for (PhotoSaveRequest.PhotoItem item : request.getPhotos()) {
            if (!isValidStorageKey(item.getStorageUrl(), albumId)) {
                if (!keysToCleanUp.isEmpty()) s3StorageService.deleteObjects(keysToCleanUp);
                return ResponseEntity.badRequest()
                        .body("Invalid photo reference detected. Please re-upload your photos.");
            }

            long objectSize = s3StorageService.getObjectSize(item.getStorageUrl());
            if (objectSize <= 0 || objectSize > MAX_PHOTO_SIZE_BYTES) {
                keysToCleanUp.add(item.getStorageUrl());
                if (!keysToCleanUp.isEmpty()) s3StorageService.deleteObjects(keysToCleanUp);
                return ResponseEntity.badRequest()
                        .body("One or more photos failed validation (missing or too large). Maximum size is 10 MB.");
            }
            keysToCleanUp.add(item.getStorageUrl());
        }
        keysToCleanUp.clear();

        String photographerName = normalize(request.getPhotographerName());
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

        photoRepository.saveAll(photosToSave);

        List<PhotoQueue.PhotoMessage> photoMessages = photosToSave.stream()
                .map(p -> new PhotoQueue.PhotoMessage(p.getId().toString(), p.getStorageUrl()))
                .toList();
        photoQueue.sendPhotosForProcessingBatch(photoMessages);

        return ResponseEntity.ok().body("Successfully saved " + photosToSave.size() + " photos.");
    }

    @GetMapping("/{albumId}/photographers")
    public ResponseEntity<List<PhotographerCount>> getPhotographerCounts(@PathVariable UUID albumId,
                                                                         @AuthenticationPrincipal Jwt jwt) {
        if (albumRepository.findByIdAndHostId(albumId, jwt.getSubject()).isEmpty()) {
            return ResponseEntity.notFound().build();
        }
        return ResponseEntity.ok(photoRepository.countByPhotographer(albumId));
    }

    @GetMapping("/{albumId}/photos")
    public ResponseEntity<?> getAlbumPhotos(@PathVariable UUID albumId,
                                            @RequestParam(defaultValue = "") String photographerName,
                                            @AuthenticationPrincipal Jwt jwt) {

        Optional<SharedAlbum> albumOpt = albumRepository.findById(albumId);
        if (albumOpt.isEmpty()) return ResponseEntity.notFound().build();
        if (!albumOpt.get().getHostId().equals(jwt.getSubject())) {
            return ResponseEntity.status(403).body("You do not own this album.");
        }

        String author = normalize(photographerName);
        List<Photo> photos = author.isEmpty()
                ? photoRepository.findByAlbumId(albumId)
                : photoRepository.findByAlbumIdAndPhotographerName(albumId, author);
        List<com.grabpic.api.dto.PhotoResponse> response = new ArrayList<>();

        for (Photo photo : photos) {
            String secureViewUrl = s3StorageService.generateViewUrl(photo.getStorageUrl());
            boolean isPublic = photo.getAccessMode() == AccessMode.PUBLIC;

            int faceCount = 0;
            List<String> boxes = new ArrayList<>();

            if (photo.getFaces() != null) {
                faceCount = photo.getFaces().size();
                for (com.grabpic.api.model.PhotoEmbedding face : photo.getFaces()) {
                    boxes.add(face.getBoxArea());
                }
            }

            response.add(new com.grabpic.api.dto.PhotoResponse(
                    photo.getId().toString(),
                    secureViewUrl,
                    isPublic,
                    photo.isProcessed(),
                    faceCount,
                    boxes,
                    photo.getPhotographerName()
            ));
        }

        return ResponseEntity.ok(response);
    }

    @DeleteMapping("/{albumId}/photos/{photoId}")
    public ResponseEntity<?> deletePhoto(@PathVariable UUID albumId,
                                         @PathVariable UUID photoId,
                                         @AuthenticationPrincipal Jwt jwt) {
        try {
            Optional<SharedAlbum> albumOpt = albumRepository.findById(albumId);
            if (albumOpt.isEmpty()) return ResponseEntity.notFound().build();
            if (!albumOpt.get().getHostId().equals(jwt.getSubject())) {
                return ResponseEntity.status(403).body("You do not own this album.");
            }

            Optional<Photo> photoOpt = photoRepository.findById(photoId);
            if (photoOpt.isEmpty()) return ResponseEntity.notFound().build();
            if (!photoOpt.get().getAlbum().getId().equals(albumId)) {
                return ResponseEntity.badRequest().body("Photo does not belong to this album.");
            }

            s3StorageService.deleteObject(photoOpt.get().getStorageUrl());
            if (photoOpt.get().getThumbnailKey() != null) s3StorageService.deleteObject(photoOpt.get().getThumbnailKey());
            photoRepository.delete(photoOpt.get());
            return ResponseEntity.ok().body("Photo removed successfully.");
        } catch (Exception e) {
            return ResponseEntity.internalServerError().body("Failed to delete photo");
        }
    }

    @DeleteMapping("/{albumId}")
    public ResponseEntity<?> deleteAlbum(@PathVariable UUID albumId,
                                         @AuthenticationPrincipal Jwt jwt) {
        try {
            Optional<SharedAlbum> albumOpt = albumRepository.findById(albumId);
            if (albumOpt.isEmpty()) return ResponseEntity.notFound().build();
            if (!albumOpt.get().getHostId().equals(jwt.getSubject())) {
                return ResponseEntity.status(403).body("You do not own this album.");
            }

            List<Photo> albumPhotos = photoRepository.findByAlbumId(albumId);
            List<String> s3Keys = albumPhotos.stream()
                    .flatMap(p -> java.util.stream.Stream.of(p.getStorageUrl(), p.getThumbnailKey()))
                    .filter(java.util.Objects::nonNull)
                    .toList();
            s3StorageService.deleteObjects(s3Keys);

            albumRepository.delete(albumOpt.get());
            return ResponseEntity.ok().body("Album deleted successfully.");
        } catch (Exception e) {
            return ResponseEntity.internalServerError().body("Failed to delete album");
        }
    }

    @GetMapping("/{albumId}/guest/details")
    public ResponseEntity<?> getGuestAlbumDetails(@PathVariable UUID albumId) {
        Optional<SharedAlbum> albumOpt = albumRepository.findById(albumId);

        if (albumOpt.isEmpty()) {
            return ResponseEntity.notFound().build();
        }

        SharedAlbum album = albumOpt.get();

        List<Photo> allPhotos = photoRepository.findByAlbumId(albumId);
        List<com.grabpic.api.dto.PhotoResponse> publicPhotos = new ArrayList<>();

        for (Photo photo : allPhotos) {
            if (photo.getAccessMode() == AccessMode.PUBLIC) {
                String secureViewUrl = s3StorageService.generateViewUrl(photo.getStorageUrl());

                publicPhotos.add(new com.grabpic.api.dto.PhotoResponse(
                        photo.getId().toString(),
                        secureViewUrl,
                        true,
                        photo.isProcessed(),
                        0,
                        new ArrayList<>(),
                        photo.getPhotographerName()
                ));
            }
        }

        return ResponseEntity.ok().body(
                java.util.Map.of(
                        "title", album.getTitle(),
                        "publicPhotos", publicPhotos
                )
        );
    }

    @PutMapping("/{albumId}/photos/{photoId}/privacy")
    public ResponseEntity<?> togglePhotoPrivacy(@PathVariable UUID albumId,
                                                @PathVariable UUID photoId,
                                                @RequestParam boolean makePublic,
                                                @AuthenticationPrincipal Jwt jwt) {
        try {
            Optional<SharedAlbum> albumOpt = albumRepository.findById(albumId);
            if (albumOpt.isEmpty()) return ResponseEntity.notFound().build();
            if (!albumOpt.get().getHostId().equals(jwt.getSubject())) {
                return ResponseEntity.status(403).body("You do not own this album.");
            }

            Optional<Photo> photoOpt = photoRepository.findById(photoId);
            if (photoOpt.isEmpty()) {
                return ResponseEntity.notFound().build();
            }

            Photo photo = photoOpt.get();
            if (!photo.getAlbum().getId().equals(albumId)) {
                return ResponseEntity.badRequest().body("Photo does not belong to this album");
            }

            AccessMode previousMode = photo.getAccessMode();
            AccessMode nextMode = makePublic ? AccessMode.PUBLIC : AccessMode.PROTECTED;

            photo.setAccessMode(nextMode);
            photoRepository.save(photo);

            if (previousMode == AccessMode.PUBLIC
                    && nextMode == AccessMode.PROTECTED
                    && !photo.isProcessed()) {
                photoQueue.sendPhotoForProcessing(photo.getId().toString(), photo.getStorageUrl());
            }

            return ResponseEntity.ok().body("Privacy updated.");
        } catch (Exception e) {
            return ResponseEntity.internalServerError().body("Failed to update privacy");
        }
    }

    @PostMapping("/{albumId}/guest/search-results")
    public ResponseEntity<?> getGuestSearchResults(@PathVariable UUID albumId, @RequestBody List<UUID> photoIds) {
        if (photoIds == null || photoIds.isEmpty()) {
            return ResponseEntity.badRequest().body("No photo IDs provided.");
        }
        if (photoIds.size() > MAX_GUEST_SEARCH_RESULTS_IDS) {
            return ResponseEntity.badRequest()
                    .body("Too many photo IDs. Maximum is " + MAX_GUEST_SEARCH_RESULTS_IDS + ".");
        }

        Optional<SharedAlbum> albumOpt = albumRepository.findById(albumId);
        if (albumOpt.isEmpty()) {
            return ResponseEntity.notFound().build();
        }

        List<Photo> allPhotos = photoRepository.findAllById(photoIds);
        List<com.grabpic.api.dto.PhotoResponse> matchedPhotos = new ArrayList<>();

        for (Photo photo : allPhotos) {
            if (photo.getAlbum().getId().equals(albumId)) {
                String secureViewUrl = s3StorageService.generateViewUrl(photo.getStorageUrl());

                matchedPhotos.add(new com.grabpic.api.dto.PhotoResponse(
                        photo.getId().toString(),
                        secureViewUrl,
                        photo.getAccessMode() == AccessMode.PUBLIC,
                        photo.isProcessed(),
                        0,
                        new ArrayList<>(),
                        photo.getPhotographerName()
                ));
            }
        }
        return ResponseEntity.ok(matchedPhotos);
    }

    @PostMapping("/{albumId}/photos/backfill-processing")
    public ResponseEntity<?> backfillPhotoProcessing(@PathVariable UUID albumId,
                                                     @AuthenticationPrincipal Jwt jwt) {
        Optional<SharedAlbum> albumOpt = albumRepository.findById(albumId);
        if (albumOpt.isEmpty()) return ResponseEntity.notFound().build();
        if (!albumOpt.get().getHostId().equals(jwt.getSubject())) {
            return ResponseEntity.status(403).body("You do not own this album.");
        }

        List<Photo> albumPhotos = photoRepository.findByAlbumId(albumId);
        List<PhotoQueue.PhotoMessage> unprocessed = albumPhotos.stream()
                .filter(photo -> !photo.isProcessed())
                .map(photo -> new PhotoQueue.PhotoMessage(photo.getId().toString(), photo.getStorageUrl()))
                .toList();

        photoQueue.sendPhotosForProcessingBatch(unprocessed);
        return ResponseEntity.ok().body(
                java.util.Map.of(
                        "queued", unprocessed.size(),
                        "albumId", albumId.toString()
                )
        );
    }
}
