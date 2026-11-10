package com.projectflow.backend.user;

import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class UserRepository {
    private final JdbcTemplate jdbc;
    public UserRepository(JdbcTemplate jdbc) { this.jdbc = jdbc; }
    public void provision(UUID id, String name) {
        jdbc.update("INSERT INTO projectflow.app_users (id, full_name) VALUES (?, ?) ON CONFLICT (id) DO NOTHING", id, name);
    }
    public Optional<UserProfile> find(UUID id) {
        return jdbc.query("SELECT id, full_name, created_at, updated_at FROM projectflow.app_users WHERE id = ?",
                (rs, row) -> new UserProfile(rs.getObject("id", UUID.class), rs.getString("full_name"),
                        rs.getObject("created_at", java.time.OffsetDateTime.class),
                        rs.getObject("updated_at", java.time.OffsetDateTime.class)), id).stream().findFirst();
    }
}
