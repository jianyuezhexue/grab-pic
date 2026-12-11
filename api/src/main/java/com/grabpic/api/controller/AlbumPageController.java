package com.grabpic.api.controller;


import com.grabpic.api.service.S3StorageService;
import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import java.time.Duration;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.nio.charset.StandardCharsets;
import java.util.*;

@RestController
@RequestMapping("/api/albums/{album}/photos")
public class AlbumPageController {
    private final NamedParameterJdbcTemplate db;
    private final S3StorageService storage;
    private final boolean thumbnails;
    // Checked only after ownership and album membership of the requested rows.
    private final Cache<String, String> signedLinks = Caffeine.newBuilder()
            .maximumSize(10_000).expireAfterWrite(Duration.ofMinutes(5)).build();

    public AlbumPageController(NamedParameterJdbcTemplate db,
                               S3StorageService storage, @Value("${ALBUM_THUMBNAILS:true}") boolean thumbnails) {
        this.db = db;
        this.storage = storage;
        this.thumbnails = thumbnails;
    }

    record Photo(UUID id, String photographerName, String viewUrl) {}
    record Page(List<Photo> items, String nextCursor) {}
    record Row(UUID id, String name, String key, String thumb, long seq) {}
    private void authorize(UUID album, Jwt jwt) {
        if (!Boolean.TRUE.equals(db.queryForObject("SELECT EXISTS(SELECT 1 FROM shared_albums WHERE id=:album AND host_id=:owner)",
                Map.of("album",album,"owner",jwt.getSubject()), Boolean.class)))
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    }

    private static final String SELECT = "SELECT id, photographer_name, storage_url, thumbnail_key, ingest_seq FROM photos WHERE album_id=:album ";
    private List<Row> rows(String suffix, Map<String,Object> params) {
        return db.query(SELECT + suffix, params, (r, i) -> new Row(
            r.getObject(1, UUID.class), r.getString(2), r.getString(3), r.getString(4), r.getLong(5)));
    }
    private Photo sign(Row row, boolean original, boolean renew) {
        String key = !original && thumbnails && row.thumb != null ? row.thumb : row.key;
        if (renew) signedLinks.invalidate(key);
        return new Photo(row.id, row.name, signedLinks.get(key, storage::generateViewUrl));
    }

    @GetMapping("/page")
    public Page page(@PathVariable UUID album, @AuthenticationPrincipal Jwt jwt,
                     @RequestParam(defaultValue="30") int limit, @RequestParam(defaultValue="") String cursor,
                     @RequestParam(defaultValue="") String photographerName) {
        authorize(album, jwt);
        if (limit < 1 || limit > 100 || cursor.length() > 4096)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        String name = photographerName.strip();
        String scope = album + "/" + name;
        Map<String,Object> params = new HashMap<>(Map.of("album", album, "limit", limit + 1));
        String where = "";
        if (!name.isEmpty()) {
            params.put("name", name);
            where += " AND photographer_name=:name";
        }
        if (!cursor.isEmpty()) {
            try {
                String decoded = new String(Base64.getUrlDecoder().decode(cursor), StandardCharsets.UTF_8);
                int split = decoded.indexOf('/');
                if (split < 1 || !scope.equals(decoded.substring(split + 1))) throw new IllegalArgumentException();
                params.put("before", Long.parseLong(decoded.substring(0, split)));
                where += " AND ingest_seq < :before";
            } catch (IllegalArgumentException invalid) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid cursor");
            }
        }
        List<Row> rows = rows(where + " ORDER BY ingest_seq DESC LIMIT :limit", params);
        String next = null;
        if (rows.size() > limit) {
            rows = rows.subList(0, limit);
            String value = rows.get(limit-1).seq + "/" + scope;
            next = Base64.getUrlEncoder().withoutPadding().encodeToString(value.getBytes(StandardCharsets.UTF_8));
        }
        return new Page(rows.stream().map(r -> sign(r, false, false)).toList(), next);
    }
    record Links(List<UUID> ids, boolean original) {}
    @PostMapping("/links")
    public List<Photo> links(@PathVariable UUID album, @AuthenticationPrincipal Jwt jwt, @RequestBody Links request) {
        authorize(album, jwt);
        if (request.ids == null || request.ids.isEmpty() || request.ids.size() > 30)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        return rows("AND id IN (:ids)", Map.of("album", album, "ids", request.ids))
                .stream().map(r -> sign(r, request.original, true)).toList();
    }
}
