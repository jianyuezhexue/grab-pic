package com.grabpic.api;

import com.grabpic.api.controller.AlbumController;
import com.grabpic.api.dto.PhotographerCount;
import com.grabpic.api.model.Photo;
import com.grabpic.api.model.SharedAlbum;
import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;

@SpringBootTest
@Transactional
class PhotographerCountTests {
    @Autowired EntityManager db;
    @Autowired AlbumController controller;

    @Test
    void countsOnlyTheRequestedAlbumsPhotosForItsOwner() {
        var owner = Jwt.withTokenValue("test").header("alg", "none").subject("owner").build();
        var album = album("owner");
        var other = album("other");
        assertEquals(List.of(), controller.getPhotographerCounts(album.getId(), owner).getBody());

        photo(album, "林");
        photo(album, "林");
        photo(album, "未署名");
        photo(other, "林");
        assertEquals(List.of(new PhotographerCount("林", 2), new PhotographerCount("未署名", 1)),
                controller.getPhotographerCounts(album.getId(), owner).getBody());
        assertEquals(404, controller.getPhotographerCounts(other.getId(), owner).getStatusCode().value());
    }

    @Test
    void filtersAlbumPhotosByExactAuthor() {
        var owner = Jwt.withTokenValue("test").header("alg", "none").subject("owner").build();
        var album = album("owner");
        var other = album("other");
        photo(album, "张三");
        photo(album, "张三丰");
        photo(other, "张三");

        var matches = (List<?>) controller.getAlbumPhotos(album.getId(), " 张三 ", owner).getBody();
        assertEquals(1, matches.size());
        assertEquals("张三", ((com.grabpic.api.dto.PhotoResponse) matches.getFirst()).getPhotographerName());
        assertEquals(2, ((List<?>) controller.getAlbumPhotos(album.getId(), "", owner).getBody()).size());
        assertEquals(List.of(), controller.getAlbumPhotos(album.getId(), "张", owner).getBody());
        assertEquals(403, controller.getAlbumPhotos(other.getId(), "张三", owner).getStatusCode().value());
    }

    private SharedAlbum album(String host) {
        var album = new SharedAlbum();
        album.setHostId(host);
        album.setTitle("test");
        db.persist(album);
        return album;
    }

    private void photo(SharedAlbum album, String author) {
        var photo = new Photo();
        photo.setAlbum(album);
        photo.setPhotographerName(author);
        photo.setStorageUrl("test.jpg");
        db.persist(photo);
    }
}
