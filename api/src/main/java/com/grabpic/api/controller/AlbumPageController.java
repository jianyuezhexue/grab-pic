package com.grabpic.api.controller;

import com.grabpic.api.service.AlbumPhotoQuery;
import java.util.List;
import java.util.UUID;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/albums/{album}/photos")
public class AlbumPageController {
    private final AlbumPhotoQuery photos;

    public AlbumPageController(AlbumPhotoQuery photos) {
        this.photos = photos;
    }

    @GetMapping("/page")
    public AlbumPhotoQuery.Page page(@PathVariable UUID album, @AuthenticationPrincipal Jwt jwt,
            @RequestParam(defaultValue="30") int limit, @RequestParam(defaultValue="") String cursor,
            @RequestParam(defaultValue="") String photographerName) {
        return photos.page(album, jwt.getSubject(), limit, cursor, photographerName);
    }

    @PostMapping("/links")
    public List<AlbumPhotoQuery.Photo> links(@PathVariable UUID album, @AuthenticationPrincipal Jwt jwt,
            @RequestBody AlbumPhotoQuery.Links request) {
        return photos.links(album, jwt.getSubject(), request);
    }
}
