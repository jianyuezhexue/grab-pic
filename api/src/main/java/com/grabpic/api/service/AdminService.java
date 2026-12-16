package com.grabpic.api.service;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

@Service
public class AdminService {
    private final JdbcTemplate db;

    public AdminService(JdbcTemplate db) {
        this.db = db;
    }

    public boolean isAdmin(String userId) {
        return Boolean.TRUE.equals(db.queryForObject(
                "SELECT EXISTS (SELECT 1 FROM admins WHERE user_id = ? AND enabled)",
                Boolean.class, userId));
    }
}
