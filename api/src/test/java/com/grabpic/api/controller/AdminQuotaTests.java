package com.grabpic.api.controller;

import com.grabpic.api.dto.PhotoSaveRequest;
import com.grabpic.api.dto.UploadUrlRequest;
import com.grabpic.api.service.S3StorageService;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.transaction.annotation.Transactional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.*;

@SpringBootTest(properties = {"GRABPIC_HOST_PHOTO_LIMIT=1", "turnstile.secret="})
@Transactional
class AdminQuotaTests {
    @Autowired AlbumController albums;
    @Autowired JdbcTemplate db;
    @MockitoBean S3StorageService storage;

    @Test void onlyEnabledOwnersCanExceedQuota() {
        UUID album = UUID.randomUUID();
        String host = UUID.randomUUID().toString();
        Jwt owner = Jwt.withTokenValue("test").header("alg", "none").subject(host).build();
        db.update("INSERT INTO shared_albums(id,title,host_id) VALUES(?,?,?)", album, "test", host);
        var urls = new UploadUrlRequest();
        urls.setFileSizes(List.of(10L, 20L));
        var http = new MockHttpServletRequest();
        assertEquals(200, albums.getUploadUrls(album, urls, null, http, owner).getStatusCode().value());
        verify(storage).generateBatchUploadUrls(album, List.of(10L));

        db.update("INSERT INTO admins(user_id,email) VALUES(?,?)", host, host + "@example.com");
        assertEquals(200, albums.getUploadUrls(album, urls, null, http, owner).getStatusCode().value());
        verify(storage).generateBatchUploadUrls(album, urls.getFileSizes());
        var request = new PhotoSaveRequest();
        request.setPhotos(List.of(photo(album), photo(album)));
        when(storage.getObjectSize(anyString())).thenReturn(10L);
        assertEquals(200, albums.confirmBatch(album, null, request, owner).getStatusCode().value());

        UUID other = UUID.randomUUID();
        db.update("INSERT INTO shared_albums(id,title,host_id) VALUES(?,?,?)", other, "other", "other");
        assertEquals(403, albums.getUploadUrls(other, urls, null, http, owner).getStatusCode().value());
        assertEquals(200, albums.getUploadUrls(album, urls, null, http, owner).getStatusCode().value());
        db.update("UPDATE admins SET enabled=false WHERE user_id=?", host);
        assertEquals(400, albums.getUploadUrls(album, urls, null, http, owner).getStatusCode().value());
        request.setPhotos(List.of(photo(album)));
        assertEquals(400, albums.confirmBatch(album, null, request, owner).getStatusCode().value());
    }

    private static PhotoSaveRequest.PhotoItem photo(UUID album) {
        var item = new PhotoSaveRequest.PhotoItem();
        item.setStorageUrl("albums/" + album + "/" + UUID.randomUUID() + ".jpg");
        return item;
    }
}
