package com.grabpic.api.controller;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.grabpic.api.service.S3StorageService;
import com.grabpic.api.service.TurnstileService;
import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import java.time.Duration;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.*;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/albums/{album}")
public class UpperSearchController {
    private final JdbcTemplate db;
    private final S3StorageService storage;
    private final TurnstileService bots;
    private final StringRedisTemplate redis;
    private final RestClient encoder;
    private final double defaultMaxDistance;

    public UpperSearchController(JdbcTemplate db, S3StorageService storage, TurnstileService bots,
            StringRedisTemplate redis, @Value("${upper.encoder-url:http://127.0.0.1:5012}") String url,
            @Value("${upper.min-cosine:0.66}") double minCosine) {
        this.db=db;
        this.storage=storage;
        this.bots=bots;
        this.redis=redis;
        var transport = new SimpleClientHttpRequestFactory();
        transport.setConnectTimeout(Duration.ofSeconds(3));
        transport.setReadTimeout(Duration.ofSeconds(90));
        this.encoder=RestClient.builder().baseUrl(url).requestFactory(transport).build();
        this.defaultMaxDistance=1-minCosine;
    }
    static ResponseStatusException missing() { return new ResponseStatusException(HttpStatus.NOT_FOUND); }
    private boolean owner(UUID album, Jwt jwt) {
        return jwt!=null && Boolean.TRUE.equals(db.queryForObject(
            "SELECT EXISTS(SELECT 1 FROM shared_albums WHERE id=? AND host_id=?)",Boolean.class,album,jwt.getSubject()));
    }
    private boolean enabled(UUID album) {
        return Boolean.TRUE.equals(db.queryForObject("SELECT EXISTS(SELECT 1 FROM shared_albums WHERE id=? AND upper_search_enabled)",Boolean.class,album));
    }
    @GetMapping("/guest/upper/enabled")
    public boolean available(@PathVariable UUID album) { return enabled(album); }

    @GetMapping("/upper/status")
    public Map<String,Object> status(@PathVariable UUID album,@AuthenticationPrincipal Jwt jwt) {
        if (!owner(album,jwt)) throw missing();
        return Map.of("enabled",enabled(album),"counts",db.queryForList("""
            SELECT COALESCE(j.status,'pending') AS status,count(*) AS count FROM photos p LEFT JOIN photo_upper_jobs j
            ON j.photo_id=p.id AND j.version=1 WHERE p.album_id=? GROUP BY 1
            """,album));
    }
    record Scan(String status, int count) {}
    record AlbumScans(boolean enabled, Map<UUID, Scan> scans) {}

    @GetMapping("/upper/scans")
    public AlbumScans scans(@PathVariable UUID album, @AuthenticationPrincipal Jwt jwt) {
        if (!owner(album, jwt)) throw missing();
        if (!enabled(album)) return new AlbumScans(false, Map.of());
        Map<UUID, Scan> scans = new HashMap<>();
        db.query("""
            SELECT p.id, COALESCE(j.status, 'pending'), COUNT(e.instance_no)
            FROM photos p
            LEFT JOIN photo_upper_jobs j ON j.photo_id = p.id AND j.version = 1
            LEFT JOIN photo_upper_embeddings e ON e.photo_id = j.photo_id AND e.version = j.version
            WHERE p.album_id = ?
            GROUP BY p.id, j.status
            """, row -> {
                scans.put(row.getObject(1, UUID.class), new Scan(row.getString(2), row.getInt(3)));
            }, album);
        return new AlbumScans(true, scans);
    }

    record Settings(boolean enabled) {}
    @PutMapping("/upper/settings")
    @Transactional
    public void settings(@PathVariable UUID album,@AuthenticationPrincipal Jwt jwt,@RequestBody Settings body) {
        if (!owner(album,jwt)) throw missing();
        db.update("UPDATE shared_albums SET upper_search_enabled=? WHERE id=?",body.enabled,album);
        if (body.enabled) backfill(album,jwt);
    }
    @PostMapping("/upper/backfill")
    public void backfill(@PathVariable UUID album,@AuthenticationPrincipal Jwt jwt) {
        if (!owner(album,jwt) || !enabled(album)) throw missing();
        db.update("""
            INSERT INTO photo_upper_jobs(photo_id) SELECT id FROM photos WHERE album_id=?
            ON CONFLICT(photo_id,version) DO UPDATE SET status='queued',attempts=0,available_at=now()
            WHERE photo_upper_jobs.status='failed'
            """,album);
    }
    private boolean grant(UUID album,UUID photo,UUID ticket) {
        return ticket!=null && (album+"/"+photo).equals(redis.opsForValue().get("upper:grant:"+ticket));
    }
    private void checkSeed(UUID album,UUID photo,Jwt jwt,UUID ticket) {
        if (!enabled(album)) throw missing();
        var visibility=db.queryForList("SELECT access_mode FROM photos WHERE id=? AND album_id=?",String.class,photo,album);
        if (visibility.isEmpty() || !("PUBLIC".equals(visibility.getFirst()) || owner(album,jwt) || grant(album,photo,ticket))) throw missing();
    }
    record Region(UUID id, Float[] box) {}
    @GetMapping("/guest/upper/photos/{photo}")
    public Map<String,Object> regions(@PathVariable UUID album,@PathVariable UUID photo,@AuthenticationPrincipal Jwt jwt,
            @RequestParam(required=false) UUID ticket) {
        checkSeed(album,photo,jwt,ticket);
        var state=db.queryForList("SELECT status FROM photo_upper_jobs WHERE photo_id=? AND version=1",String.class,photo);
        return Map.of("status",state.isEmpty()?"pending":state.getFirst(),"regions",db.query("""
            SELECT id,bbox FROM photo_upper_embeddings WHERE photo_id=? AND version=1 ORDER BY instance_no
            """,(r,i)->new Region(r.getObject(1,UUID.class),(Float[])r.getArray(2).getArray()),photo));
    }
    private void checkSearch(UUID album,Jwt jwt,HttpServletRequest req) {
        if (!enabled(album)) throw missing();
        if (!owner(album,jwt) && !bots.isHuman(req.getHeader("X-Turnstile-Token"),req.getRemoteAddr()))
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
    }
    // The face slider's default (0.55) represents the configured garment cutoff.
    double maxDistance(Double matchThreshold) {
        if (matchThreshold == null) return defaultMaxDistance;
        if (!Double.isFinite(matchThreshold) || matchThreshold < 0.35 || matchThreshold > 0.65)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        return Math.clamp(defaultMaxDistance + (matchThreshold - 0.55), 0.0, 2.0);
    }
    record Seed(UUID photo,UUID garment,UUID ticket,@JsonProperty("match_threshold") Double matchThreshold) {}
    record Match(UUID photo,UUID garment,Float[] box,String viewUrl,String previewUrl,UUID ticket) {}
    @PostMapping("/guest/upper/search")
    public List<Match> search(@PathVariable UUID album,@AuthenticationPrincipal Jwt jwt,@RequestBody Seed seed,HttpServletRequest req) {
        checkSearch(album,jwt,req);
        double distance = maxDistance(seed.matchThreshold);
        checkSeed(album,seed.photo,jwt,seed.ticket);
        var vectors=db.queryForList("SELECT embedding::text FROM photo_upper_embeddings WHERE photo_id=? AND id=? AND version=1",
            String.class,seed.photo,seed.garment);
        if(vectors.isEmpty()) throw missing();
        return rank(album,vectors.getFirst(),seed.photo,distance);
    }
    @PostMapping("/guest/upper/reference")
    public List<Match> reference(@PathVariable UUID album,@AuthenticationPrincipal Jwt jwt,@RequestParam MultipartFile file,
            @RequestParam(name="match_threshold",required=false) Double matchThreshold,
            HttpServletRequest req, jakarta.servlet.http.HttpServletResponse response) throws IOException {
        checkSearch(album,jwt,req);
        double distance = maxDistance(matchThreshold);
        if(file.isEmpty() || file.getSize()>5*1024*1024) throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE);
        double[] vector;
        try {
            vector=encoder.post().uri("/encode").contentType(MediaType.APPLICATION_OCTET_STREAM)
                .body(file.getBytes()).retrieve().body(double[].class);
        } catch(HttpClientErrorException e) { throw new ResponseStatusException(e.getStatusCode()); }
        catch(RestClientException e) { throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE); }
        if(vector==null || vector.length==0) {
            response.setStatus(HttpStatus.NO_CONTENT.value());
            return List.of();
        }
        if(vector.length!=768) throw new ResponseStatusException(HttpStatus.BAD_GATEWAY);
        return rank(album,Arrays.toString(vector),null,distance);
    }
    private List<Match> rank(UUID album,String vector,UUID exclude,double maxDistance) {
        return db.query("""
            SELECT * FROM (SELECT DISTINCT ON (p.id) p.id,p.storage_url,e.bbox,p.thumbnail_key,e.id AS garment,e.embedding <=> ?::vector AS distance
            FROM photo_upper_embeddings e JOIN photos p ON p.id=e.photo_id JOIN shared_albums a ON a.id=p.album_id
            WHERE a.upper_search_enabled AND p.album_id=? AND e.version=1 AND p.id IS DISTINCT FROM ?::uuid
            ORDER BY p.id,distance,e.instance_no) ranked WHERE distance<=? ORDER BY distance,id LIMIT 20
            """,(r,i)->{
                UUID photo=r.getObject(1,UUID.class), ticket=UUID.randomUUID();
                redis.opsForValue().set("upper:grant:"+ticket,album+"/"+photo,Duration.ofMinutes(10));
                String original = storage.generateViewUrl(r.getString(2));
                String preview = r.getString(4)==null ? original : storage.generateViewUrl(r.getString(4));
                return new Match(photo,r.getObject("garment",UUID.class),(Float[])r.getArray(3).getArray(),original,preview,ticket);
            },vector,album,exclude,maxDistance);
    }
}
