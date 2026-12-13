package com.grabpic.api.controller;

import com.grabpic.api.service.AlbumPhotoQuery;
import com.grabpic.api.service.S3StorageService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

@SpringBootTest
@Transactional
class AlbumPageTests {
    @Autowired AlbumPageController pages;
    @Autowired AlbumController albums;
    @Autowired UpperSearchController upper;
    @Autowired JdbcTemplate db;
    @MockitoBean S3StorageService storage;
    private final Jwt owner = Jwt.withTokenValue("test").header("alg","none").subject("host").build();

    private UUID album(String host) {
        UUID id = UUID.randomUUID();
        db.update("INSERT INTO shared_albums(id,title,host_id) VALUES(?,?,?)", id, "test", host);
        return id;
    }
    private UUID photo(UUID album, String name) {
        UUID id = UUID.randomUUID();
        db.update("INSERT INTO photos(id,album_id,access_mode,storage_url,thumbnail_key,photographer_name) VALUES(?,?,'PROTECTED',?,?,?)",
                id, album, "original/"+id, "thumb/"+id, name);
        return id;
    }

    @Test void scanCountsAreScopedToEnabledAlbumAndCurrentVersion() {
        UUID id = album("host");
        UUID found = photo(id, "A");
        UUID empty = photo(id, "B");
        UUID queued = photo(id, "A");
        assertTrue(upper.scans(id, owner).scans().isEmpty());
        assertThrows(ResponseStatusException.class, () -> upper.scans(album("other"), owner));
        upper.settings(id, owner, new UpperSearchController.Settings(true));
        db.update("UPDATE photo_upper_jobs SET status='done' WHERE photo_id=?", found);
        db.update("UPDATE photo_upper_jobs SET status='no_upper' WHERE photo_id=?", empty);
        db.update("INSERT INTO photo_upper_jobs(photo_id,version,status) VALUES(?,2,'done')", found);
        db.update("""
                INSERT INTO photo_upper_embeddings(photo_id,version,instance_no,bbox,embedding)
                SELECT ?,v,i,ARRAY[0,0,1,1],array_fill(1::real, ARRAY[768])::vector
                FROM (VALUES (1,1),(1,2),(2,1)) AS items(v,i)
                """, found);
        var result = upper.scans(id, owner);
        assertTrue(result.enabled());
        assertEquals(3, result.scans().size());
        assertEquals(new UpperSearchController.Scan("done", 2), result.scans().get(found));
        assertEquals(new UpperSearchController.Scan("no_upper", 0), result.scans().get(empty));
        assertEquals(new UpperSearchController.Scan("queued", 0), result.scans().get(queued));
        upper.settings(id, owner, new UpperSearchController.Settings(false));
        assertTrue(upper.scans(id, owner).scans().isEmpty());
    }

    @Test void stablePagesOnlySignVisiblePhotos() {
        when(storage.generateViewUrl(anyString())).thenAnswer(inv -> "signed/" + inv.getArgument(0));
        UUID id = album("host");
        assertTrue(pages.page(id,owner,30,"","").items().isEmpty());
        UUID oldest = photo(id,"A");
        for (int i=0; i<29; i++) photo(id,"A");
        assertNull(pages.page(id,owner,30,"","").nextCursor());
        verify(storage,times(30)).generateViewUrl(startsWith("thumb/"));
        UUID newest = photo(id,"A");
        clearInvocations(storage);
        var first = pages.page(id,owner,30,"","A");
        assertEquals(30, first.items().size());
        assertEquals(newest, first.items().getFirst().id());
        verify(storage,times(1)).generateViewUrl(startsWith("thumb/"));
        photo(id,"A");
        photo(id,"B");
        var last = pages.page(id,owner,30,first.nextCursor(),"A");
        assertEquals(List.of(oldest), last.items().stream().map(AlbumPhotoQuery.Photo::id).toList());
        assertNull(last.nextCursor());
        db.update("DELETE FROM photos WHERE id=?",oldest);
        assertTrue(pages.page(id,owner,30,first.nextCursor(),"A").items().isEmpty());
        assertThrows(ResponseStatusException.class, () -> pages.page(id,owner,30,first.nextCursor(),"B"));
        assertThrows(ResponseStatusException.class, () -> pages.page(album("host"),owner,30,first.nextCursor(),"A"));
    }

    @Test void signsOnlyRequestedAlbumAndSupportsHistoricalImages() {
        when(storage.generateViewUrl(anyString())).thenAnswer(inv -> "signed/" + inv.getArgument(0, String.class));
        UUID mine=album("host"), other=album("other");
        UUID item=photo(mine,"A"), foreign=photo(other,"B");
        var previews = albums.getGuestSearchResults(mine, List.of(item, foreign), true);
        assertEquals(List.of(new AlbumPhotoQuery.Photo(item, "A", "signed/thumb/" + item)), previews.getBody());
        verify(storage, never()).generateViewUrl(startsWith("original/"));
        var links=pages.links(mine,owner,new AlbumPhotoQuery.Links(List.of(item,foreign),true));
        assertEquals(List.of(item),links.stream().map(AlbumPhotoQuery.Photo::id).toList());
        verify(storage).generateViewUrl("original/"+item);
        db.update("UPDATE photos SET thumbnail_key=NULL WHERE id=?",item);
        pages.page(mine,owner,1,"","");
        verify(storage,times(1)).generateViewUrl("original/"+item);
        pages.links(mine,owner,new AlbumPhotoQuery.Links(List.of(item),true));
        verify(storage,times(2)).generateViewUrl("original/"+item);
        assertEquals(404,assertThrows(ResponseStatusException.class,()->pages.page(other,owner,30,"","")).getStatusCode().value());
        assertThrows(ResponseStatusException.class,()->pages.page(mine,owner,101,"",""));
    }
}
