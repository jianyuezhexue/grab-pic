package com.grabpic.api.dto;

import lombok.AllArgsConstructor;
import lombok.Data;
import com.grabpic.api.model.SharedAlbum;

@Data
@AllArgsConstructor
public class AlbumResponse {
    private String id;
    private String title;
    private String organization;
    private String event;
    private String createdAt;

    public static AlbumResponse from(SharedAlbum album) {
        return new AlbumResponse(album.getId().toString(), album.getTitle(),
                album.getOrganization(), album.getEvent(), album.getCreatedAt().toString());
    }
}
