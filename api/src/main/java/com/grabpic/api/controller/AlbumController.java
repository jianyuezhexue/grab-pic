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
import com.grabpic.api.service.PhotoProcessingOutbox;
import com.grabpic.api.service.TurnstileService;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.ResponseEntity;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import com.grabpic.api.service.AlbumUploadService;
import com.grabpic.api.service.AlbumPhotoQuery;

import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;

@RestController
@RequestMapping("/api/albums")
public class AlbumController {

    private final S3StorageService s3StorageService;
    private final SharedAlbumRepository albumRepository;
    private final PhotoRepository photoRepository;
    private final PhotoProcessingOutbox outbox;
    private final AlbumUploadService uploads;
    private final AlbumPhotoQuery albumPhotos;
    private final TurnstileService turnstileService;

    public AlbumController(S3StorageService s3StorageService,
                           SharedAlbumRepository albumRepository,
                           PhotoRepository photoRepository,
                           PhotoProcessingOutbox outbox, AlbumUploadService uploads, AlbumPhotoQuery albumPhotos,
                           TurnstileService turnstileService) {
        this.s3StorageService = s3StorageService;
        this.albumRepository = albumRepository;
        this.photoRepository = photoRepository;
        this.outbox = outbox;
        this.uploads = uploads;
        this.albumPhotos = albumPhotos;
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

    @PostMapping({"/{albumId}/photos", "/{albumId}/uploads/{batchId}/complete"})
    public ResponseEntity<?> confirmBatch(@PathVariable UUID albumId, @PathVariable(required=false) UUID batchId,
            @RequestBody PhotoSaveRequest request, @AuthenticationPrincipal Jwt jwt) {
        try {
            int saved = uploads.save(albumId, batchId, jwt.getSubject(), request);
            return ResponseEntity.ok("Successfully saved " + saved + " photos.");
        } catch (ResponseStatusException rejected) {
            return ResponseEntity.status(rejected.getStatusCode()).body(rejected.getReason());
        }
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

    @org.springframework.transaction.annotation.Transactional
    @DeleteMapping("/{albumId}/photos/{photoId}")
    public ResponseEntity<?> deletePhoto(@PathVariable UUID albumId,
                                         @PathVariable UUID photoId,
                                         @AuthenticationPrincipal Jwt jwt) {
        try {
            Optional<SharedAlbum> albumOpt = albumRepository.findLockedById(albumId);
            if (albumOpt.isEmpty()) return ResponseEntity.notFound().build();
            if (!albumOpt.get().getHostId().equals(jwt.getSubject())) {
                return ResponseEntity.status(403).body("You do not own this album.");
            }

            Optional<Photo> photoOpt = photoRepository.findLockedById(photoId);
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

    @org.springframework.transaction.annotation.Transactional
    @DeleteMapping("/{albumId}")
    public ResponseEntity<?> deleteAlbum(@PathVariable UUID albumId,
                                         @AuthenticationPrincipal Jwt jwt) {
        try {
            Optional<SharedAlbum> albumOpt = albumRepository.findLockedById(albumId);
            if (albumOpt.isEmpty()) return ResponseEntity.notFound().build();
            if (!albumOpt.get().getHostId().equals(jwt.getSubject())) {
                return ResponseEntity.status(403).body("You do not own this album.");
            }

            List<Photo> albumPhotos = photoRepository.findLockedByAlbumId(albumId);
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
                outbox.enqueue(photo.getId());
            }

            return ResponseEntity.ok().body("Privacy updated.");
        } catch (Exception e) {
            return ResponseEntity.internalServerError().body("Failed to update privacy");
        }
    }

    @PostMapping("/{albumId}/guest/search-results")
    public ResponseEntity<?> getGuestSearchResults(@PathVariable UUID albumId, @RequestBody List<UUID> photoIds,
            @RequestParam(defaultValue="false") boolean preview) {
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

        if (preview) return ResponseEntity.ok(albumPhotos.searchPreviews(albumId, photoIds));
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

        int queued = outbox.requeueUnprocessed(albumId);
        return ResponseEntity.ok().body(
                java.util.Map.of(
                        "queued", queued,
                        "albumId", albumId.toString()
                )
        );
    }
}
