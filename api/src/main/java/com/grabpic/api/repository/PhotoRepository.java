package com.grabpic.api.repository;

import com.grabpic.api.dto.PhotographerCount;
import com.grabpic.api.model.Photo;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.UUID;

public interface PhotoRepository extends JpaRepository<Photo, UUID> {
    List<Photo> findByAlbumId(UUID albumId);
    List<Photo> findByAlbumIdAndPhotographerName(UUID albumId, String photographerName);
    long countByAlbumId(UUID albumId);

    @Query("""
            SELECT new com.grabpic.api.dto.PhotographerCount(p.photographerName, COUNT(p))
            FROM Photo p WHERE p.album.id = :albumId
            GROUP BY p.photographerName
            ORDER BY COUNT(p) DESC, p.photographerName ASC
            """)
    List<PhotographerCount> countByPhotographer(@Param("albumId") UUID albumId);

    @Query("SELECT COUNT(p) FROM Photo p WHERE p.album.hostId = :hostId")
    long countByAlbumHostId(@Param("hostId") String hostId);
}