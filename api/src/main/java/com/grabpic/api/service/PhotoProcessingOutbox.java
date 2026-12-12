package com.grabpic.api.service;

import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class PhotoProcessingOutbox {
    private final JdbcTemplate db;
    private final PhotoQueue queue;

    public PhotoProcessingOutbox(JdbcTemplate db, PhotoQueue queue) {
        this.db = db;
        this.queue = queue;
    }

    public void enqueue(UUID photoId) {
        db.update("INSERT INTO photo_processing_outbox(photo_id) VALUES (?) ON CONFLICT DO NOTHING", photoId);
    }

    @Transactional
    public int requeueUnprocessed(UUID albumId) {
        db.update("UPDATE photos SET inference_timeouts=0 WHERE album_id=? AND NOT processed AND inference_timeouts>0", albumId);
        return db.update("""
            INSERT INTO photo_processing_outbox(photo_id)
            SELECT id FROM photos WHERE album_id=? AND NOT processed ON CONFLICT DO NOTHING
            """, albumId);
    }

    // SKIP LOCKED lets replicas deliver separate batches. On failure the rows
    // survive for retry. The worker tolerates duplicate queue deliveries.
    @Scheduled(initialDelayString = "${album.outbox.delay-ms:500}", fixedDelayString = "${album.outbox.delay-ms:500}")
    @Transactional
    public void dispatch() {
        List<PhotoQueue.PhotoMessage> jobs = db.query("""
            SELECT p.id, p.storage_url FROM photo_processing_outbox o
            JOIN photos p ON p.id = o.photo_id ORDER BY o.created_at, o.photo_id
            LIMIT 10 FOR UPDATE OF o SKIP LOCKED
            """, (r, i) -> new PhotoQueue.PhotoMessage(r.getString(1), r.getString(2)));
        if (jobs.isEmpty()) return;
        queue.sendPhotosForProcessingBatch(jobs);
        db.batchUpdate("DELETE FROM photo_processing_outbox WHERE photo_id = ?", jobs, 10,
            (statement, job) -> statement.setObject(1, UUID.fromString(job.photoId())));
    }
}
