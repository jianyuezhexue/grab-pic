package com.grabpic.api.repository;

import com.grabpic.api.model.SharedAlbum;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import jakarta.persistence.LockModeType;

import org.springframework.data.jpa.repository.Query;

import java.util.Optional;
import java.util.List;
import java.util.UUID;

public interface SharedAlbumRepository extends JpaRepository<SharedAlbum, UUID> {
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    Optional<SharedAlbum> findLockedById(UUID id);

    Optional<SharedAlbum> findByIdAndHostId(UUID id, String hostId);

    @Query("""
            select a from SharedAlbum a where a.hostId = :hostId
            and (:organization = '' or a.organization = :organization)
            and (:event = '' or a.event = :event)
            order by a.createdAt desc, a.id
            """)
    List<SharedAlbum> search(String hostId, String organization, String event);
}