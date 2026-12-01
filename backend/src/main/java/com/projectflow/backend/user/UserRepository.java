package com.projectflow.backend.user;

import java.util.*;
import java.sql.SQLException;
import com.projectflow.backend.api.ApiException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

@Repository
public class UserRepository {
    private final JdbcTemplate jdbc;
    public UserRepository(JdbcTemplate jdbc) { this.jdbc = jdbc; }
    public void provision(UUID id, String name) {
        try {
            jdbc.update("INSERT INTO projectflow.app_users (id, full_name) VALUES (?, ?) ON CONFLICT (id) DO NOTHING", id, name);
        } catch (DataIntegrityViolationException ex) {
            // This INSERT's only foreign key links the authenticated subject to Auth.
            // Classify by SQLSTATE, never by parsing/logging provider detail or UUIDs.
            if (ex.getMostSpecificCause() instanceof SQLException sql && "23503".equals(sql.getSQLState())) {
                throw new ApiException(HttpStatus.CONFLICT, "PROFILE_IDENTITY_CONFLICT",
                        "The authenticated account could not be linked to the application database. Contact support.");
            }
            throw ex;
        }
    }
    private static final RowMapper<UserProfile> PROFILE_ROW = (rs, row) ->
            new UserProfile(rs.getObject("id", UUID.class), rs.getString("full_name"),
                    rs.getObject("created_at", java.time.OffsetDateTime.class),
                    rs.getObject("updated_at", java.time.OffsetDateTime.class));

    public Optional<UserProfile> updateDisplayName(UUID id, String name) {
        return jdbc.query("""
                UPDATE projectflow.app_users
                SET full_name = ?, updated_at = CASE WHEN full_name <> ? THEN clock_timestamp() ELSE updated_at END
                WHERE id = ?
                RETURNING id, full_name, created_at, updated_at
                """, PROFILE_ROW, name, name, id).stream().findFirst();
    }

    public Optional<UserProfile> find(UUID id) {
        return jdbc.query("SELECT id, full_name, created_at, updated_at FROM projectflow.app_users WHERE id = ?",
                PROFILE_ROW, id).stream().findFirst();
    }
}
