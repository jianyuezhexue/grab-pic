package com.grabpic.api.controller;

import com.grabpic.api.service.S3StorageService;
import com.grabpic.api.service.TurnstileService;
import jakarta.servlet.http.HttpServletRequest;
import java.util.HashMap;
import java.util.Map;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/albums/{album}")
public class BibSearchController {
    private final JdbcTemplate db;
    private final S3StorageService storage;
    private final TurnstileService bots;

    public BibSearchController(JdbcTemplate db, S3StorageService storage, TurnstileService bots) {
        this.db = db;
        this.storage = storage;
        this.bots = bots;
    }

    private static ResponseStatusException missing() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND);
    }

    private void requireOwner(UUID album, Jwt jwt, boolean enabled) {
        if (jwt == null || !Boolean.TRUE.equals(db.queryForObject("""
                SELECT EXISTS(SELECT 1 FROM shared_albums WHERE id=? AND host_id=?
                AND (NOT ? OR bib_search_enabled))
                """, Boolean.class, album, jwt.getSubject(), enabled))) throw missing();
    }

    @GetMapping("/guest/bib/enabled")
    public boolean enabled(@PathVariable UUID album) {
        return Boolean.TRUE.equals(db.queryForObject("""
                SELECT EXISTS(SELECT 1 FROM shared_albums WHERE id=? AND bib_search_enabled)
                """, Boolean.class, album));
    }

    record Settings(Boolean enabled) {}
    record Status(boolean enabled, long total, long completed, long empty, long failed,
                  long detections, long numbers, Map<UUID, Integer> photoCounts) {}

    @Transactional(readOnly = true, isolation = org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
    @GetMapping("/bib/status")
    public Status status(@PathVariable UUID album, @AuthenticationPrincipal Jwt jwt,
                         @RequestParam(defaultValue = "false") boolean includePhotos) {
        requireOwner(album, jwt, false);
        if (!enabled(album)) return new Status(false, 0, 0, 0, 0, 0, 0, Map.of());
        Map<UUID, Integer> counts = new HashMap<>();
        if (includePhotos) {
            db.query("""
                    SELECT j.photo_id, count(d.id) FROM photo_bib_jobs j
                    LEFT JOIN photo_bib_detections d ON d.photo_id=j.photo_id AND d.album_id=j.album_id
                    WHERE j.album_id=? AND j.status IN ('done','no_bib')
                    GROUP BY j.photo_id
                    """, r -> { counts.put(r.getObject(1, UUID.class), r.getInt(2)); }, album);
        }
        return db.queryForObject("""
                SELECT (SELECT count(*) FROM photos WHERE album_id=?),
                    count(*) FILTER (WHERE status IN ('done','no_bib')),
                    count(*) FILTER (WHERE status='no_bib'), count(*) FILTER (WHERE status='failed'),
                    (SELECT count(*) FROM photo_bib_detections WHERE album_id=?),
                    (SELECT count(DISTINCT bib_number) FROM photo_bib_detections WHERE album_id=?)
                FROM photo_bib_jobs WHERE album_id=?
                """, (r,i) -> new Status(true,r.getLong(1),r.getLong(2),r.getLong(3),
                    r.getLong(4),r.getLong(5),r.getLong(6),counts), album,album,album,album);
    }

    @PutMapping("/bib/settings")
    @Transactional
    public void settings(@PathVariable UUID album, @AuthenticationPrincipal Jwt jwt,
                         @RequestBody Settings body) {
        requireOwner(album,jwt,false);
        if (body.enabled == null) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        db.update("""
                UPDATE shared_albums SET bib_search_enabled=?, bib_backfill_after=?
                WHERE id=? AND bib_search_enabled<>?
                """, body.enabled, Long.MIN_VALUE, album, body.enabled);
        if (body.enabled) retry(album);
    }

    private void retry(UUID album) {
        db.update("""
                UPDATE photo_bib_jobs SET status='queued',attempts=0,available_at=now()
                WHERE album_id=? AND status='failed' AND NOT edited
                """,album);
    }

    @PostMapping("/bib/backfill")
    @Transactional
    public void backfill(@PathVariable UUID album, @AuthenticationPrincipal Jwt jwt) {
        requireOwner(album,jwt,true);
        db.update("UPDATE shared_albums SET bib_backfill_after=coalesce(bib_backfill_after,?) WHERE id=?",
                Long.MIN_VALUE,album);
        retry(album);
    }

    record Mark(UUID id, String number, Float[] box, Float confidence, String source) {}
    record Detail(String status, boolean edited, List<Mark> marks) {}

    @GetMapping("/bib/photos/{photo}")
    public Detail detail(@PathVariable UUID album, @PathVariable UUID photo, @AuthenticationPrincipal Jwt jwt) {
        requireOwner(album,jwt,true);
        var state = db.query("""
                SELECT coalesce(j.status,'queued'),coalesce(j.edited,false) FROM photos p LEFT JOIN photo_bib_jobs j ON j.photo_id=p.id
                WHERE p.album_id=? AND p.id=?
                """, (r,i) -> new Detail(r.getString(1),r.getBoolean(2),List.of()),album,photo);
        if (state.isEmpty()) throw missing();
        return new Detail(state.getFirst().status,state.getFirst().edited, db.query("""
                SELECT id,bib_number,bbox,ocr_score,source FROM photo_bib_detections
                WHERE album_id=? AND photo_id=? ORDER BY bib_number
                """, (r,i) -> new Mark(r.getObject(1,UUID.class),r.getString(2),
                    r.getArray(3)==null ? null : (Float[])r.getArray(3).getArray(),
                    r.getObject(4,Float.class),r.getString(5)),album,photo));
    }

    @PostMapping("/bib/photos/{photo}/rescan")
    public void rescan(@PathVariable UUID album, @PathVariable UUID photo, @AuthenticationPrincipal Jwt jwt) {
        requireOwner(album,jwt,true);
        if (db.update("""
                UPDATE photo_bib_jobs SET status='queued',attempts=0,available_at=now()
                WHERE album_id=? AND photo_id=? AND NOT edited AND status IN ('done','no_bib','failed')
                """,album,photo)==0) throw new ResponseStatusException(HttpStatus.CONFLICT);
    }

    static String normalize(String number) {
        if (number==null || !number.trim().matches("(?=.*[0-9])[A-Za-z0-9]{1,24}"))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        return number.trim().toUpperCase(Locale.ROOT);
    }

    // Serialize edits against completion. A manually curated set is authoritative,
    // including an intentionally empty set after deleting a false detection.
    private void lockPhoto(UUID album, UUID photo, Jwt jwt) {
        requireOwner(album,jwt,true);
        var jobs = db.query("""
                SELECT status FROM photo_bib_jobs WHERE album_id=? AND photo_id=? FOR UPDATE
                """, (r,i) -> r.getString(1),album,photo);
        if (jobs.isEmpty() || List.of("queued","running").contains(jobs.getFirst()))
            throw new ResponseStatusException(HttpStatus.CONFLICT);
        db.update("UPDATE photo_bib_jobs SET edited=true,status='done' WHERE photo_id=?",photo);
    }

    record Input(String number) {}

    @PostMapping("/bib/photos/{photo}")
    @Transactional
    public void add(@PathVariable UUID album, @PathVariable UUID photo, @AuthenticationPrincipal Jwt jwt,
                    @RequestBody Input input) {
        lockPhoto(album,photo,jwt);
        if (db.update("""
                INSERT INTO photo_bib_detections(album_id,photo_id,bib_number,source)
                VALUES (?,?,?,'manual') ON CONFLICT DO NOTHING
                """,album,photo,normalize(input.number))==0)
            throw new ResponseStatusException(HttpStatus.CONFLICT);
    }

    @PutMapping("/bib/photos/{photo}/{mark}")
    @Transactional
    public void edit(@PathVariable UUID album, @PathVariable UUID photo, @PathVariable UUID mark,
                     @AuthenticationPrincipal Jwt jwt, @RequestBody Input input) {
        lockPhoto(album,photo,jwt);
        try {
            if (db.update("""
                    UPDATE photo_bib_detections SET bib_number=?,source='manual',ocr_score=NULL
                    WHERE photo_id=? AND id=?
                    """,normalize(input.number),photo,mark)==0) throw missing();
        } catch (DuplicateKeyException e) {
            throw new ResponseStatusException(HttpStatus.CONFLICT);
        }
    }

    @DeleteMapping("/bib/photos/{photo}/{mark}")
    @Transactional
    public void remove(@PathVariable UUID album, @PathVariable UUID photo, @PathVariable UUID mark,
                       @AuthenticationPrincipal Jwt jwt) {
        lockPhoto(album,photo,jwt);
        if (db.update("DELETE FROM photo_bib_detections WHERE photo_id=? AND id=?",photo,mark)==0)
            throw missing();
        db.update("""
                UPDATE photo_bib_jobs SET status='no_bib' WHERE photo_id=?
                AND NOT EXISTS(SELECT 1 FROM photo_bib_detections WHERE photo_id=?)
                """,photo,photo);
    }

    record Query(String number, UUID after) {}
    record Match(UUID id, String viewUrl, String previewUrl) {}
    record Page(List<Match> items, UUID next) {}

    @PostMapping("/guest/bib/search")
    public Page search(@PathVariable UUID album, @RequestBody Query query, HttpServletRequest request) {
        if (!enabled(album)) throw missing();
        String number = normalize(query.number);
        if (!bots.isHuman(request.getHeader("X-Turnstile-Token"),request.getRemoteAddr()))
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        // Only the fixed column expression varies. All user input stays bound.
        String lookup = number.matches("[0-9]+")
                ? "ltrim(d.bib_number, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ')" : "d.bib_number";
        var items = db.query("""
                SELECT DISTINCT ON (d.photo_id) p.id,p.storage_url,p.thumbnail_key FROM photo_bib_detections d
                JOIN photos p ON p.id=d.photo_id AND p.album_id=d.album_id
                JOIN shared_albums a ON a.id=p.album_id AND a.bib_search_enabled
                WHERE d.album_id=? AND %s=? AND p.access_mode='PUBLIC'
                AND (?::uuid IS NULL OR d.photo_id>?) ORDER BY d.photo_id LIMIT 51
                """.formatted(lookup), (r,i) -> {
                    String url = storage.generateViewUrl(r.getString(2));
                    return new Match(r.getObject(1,UUID.class),url,
                        r.getString(3)==null ? url : storage.generateViewUrl(r.getString(3)));
                },album,number,query.after,query.after);
        return items.size()>50 ? new Page(items.subList(0,50),items.get(49).id) : new Page(items,null);
    }
}
