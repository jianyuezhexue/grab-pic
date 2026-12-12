package com.grabpic.api.controller;

import com.grabpic.api.dto.PhotoSaveRequest;
import com.grabpic.api.service.*;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

@SpringBootTest(properties = "album.outbox.delay-ms=3600000")
class AlbumRecoveryTests {
    @Autowired AlbumController albums;
    @Autowired PhotoProcessingOutbox outbox;
    @Autowired JdbcTemplate db;
    @MockitoBean PhotoQueue queue;
    @MockitoBean S3StorageService storage;

    @Test void retryAfterQueueFailureAndPartialDeletion() throws Exception {
        UUID album = UUID.randomUUID(), batch = UUID.randomUUID();
        Jwt owner = Jwt.withTokenValue("test").header("alg","none").subject("host").build();
        db.update("INSERT INTO shared_albums(id,title,host_id) VALUES(?,?,?)", album,"test","host");
        var request = new PhotoSaveRequest();
        var photos = new ArrayList<PhotoSaveRequest.PhotoItem>();
        for (int i = 0; i < 11; i++) {
            var photo = new PhotoSaveRequest.PhotoItem();
            photo.setStorageUrl("albums/" + album + "/" + UUID.randomUUID() + ".jpg");
            photos.add(photo);
        }
        request.setPhotos(photos);
        when(storage.getObjectSize(anyString())).thenReturn(120L);
        try (var threads = java.util.concurrent.Executors.newFixedThreadPool(2)) {
            var start = new java.util.concurrent.CyclicBarrier(2);
            java.util.concurrent.Callable<Integer> confirm = () -> {
                start.await(5, java.util.concurrent.TimeUnit.SECONDS);
                return albums.confirmBatch(album,batch,request,owner).getStatusCode().value();
            };
            var first = threads.submit(confirm);
            var second = threads.submit(confirm);
            assertEquals(200, first.get(10, java.util.concurrent.TimeUnit.SECONDS));
            assertEquals(200, second.get(10, java.util.concurrent.TimeUnit.SECONDS));
        }
        request.setPhotos(List.of(photos.getFirst()));
        assertEquals(409, albums.confirmBatch(album,batch,request,owner).getStatusCode().value());
        assertEquals(11, db.queryForObject("SELECT count(*) FROM photos WHERE album_id=?",Integer.class,album));

        doNothing().doThrow(new IllegalStateException("queue unavailable")).doNothing()
                .when(queue).sendPhotosForProcessingBatch(anyList());
        outbox.dispatch();
        assertThrows(IllegalStateException.class,outbox::dispatch);
        assertEquals(1, db.queryForObject("SELECT count(*) FROM photo_processing_outbox",Integer.class));
        outbox.dispatch();
        assertEquals(0, db.queryForObject("SELECT count(*) FROM photo_processing_outbox",Integer.class));

        doThrow(new IllegalStateException("object delete failed")).doNothing().when(storage).deleteObjects(anyList());
        assertEquals(500, albums.deleteAlbum(album,owner).getStatusCode().value());
        assertEquals(11, db.queryForObject("SELECT count(*) FROM photos WHERE album_id=?",Integer.class,album));
        assertEquals(200, albums.deleteAlbum(album,owner).getStatusCode().value());
        assertEquals(0, db.queryForObject("SELECT count(*) FROM photos WHERE album_id=?",Integer.class,album));
    }
}
