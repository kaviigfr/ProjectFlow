package com.projectflow.backend;

import java.sql.SQLException;
import java.util.UUID;
import com.projectflow.backend.api.*;
import com.projectflow.backend.user.*;
import org.junit.jupiter.api.*;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.security.web.method.annotation.AuthenticationPrincipalArgumentResolver;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

/** No database, server, Docker or provider access. */
class ProfileIdentityDiagnosticsTests {
    private static final String INSERT="INSERT INTO projectflow.app_users (id, full_name) VALUES (?, ?) ON CONFLICT (id) DO NOTHING";
    private final UUID id=UUID.randomUUID();
    private final JdbcTemplate jdbc=mock(JdbcTemplate.class);
    private final UserRepository repository=new UserRepository(jdbc);
    @AfterEach void clear() { SecurityContextHolder.clearContext(); }
    private DataIntegrityViolationException violation(String state) {
        return new DataIntegrityViolationException("SENSITIVE_DATABASE_DETAIL",new SQLException("SENSITIVE_DATABASE_DETAIL",state));
    }
    @Test void foreignKeyIsClassifiedWithoutLeakingDatabaseDetails() {
        when(jdbc.update(eq(INSERT),eq(id),eq("Example"))).thenThrow(violation("23503"));
        var error=assertThrows(ApiException.class,()->repository.provision(id,"Example"));
        assertEquals(HttpStatus.CONFLICT,error.status);assertEquals("PROFILE_IDENTITY_CONFLICT",error.code);
        assertFalse(error.getMessage().contains("SENSITIVE_DATABASE_DETAIL"));assertNull(error.getCause());
        verify(jdbc).update(eq(INSERT),eq(id),eq("Example"));verifyNoMoreInteractions(jdbc);
    }
    @Test void otherIntegrityViolationsAreNotMislabeled() {
        for(String state:new String[]{"23505","23514","23502"}) {
            var failure=violation(state);when(jdbc.update(eq(INSERT),eq(id),eq("Example"))).thenThrow(failure);
            assertSame(failure,assertThrows(DataIntegrityViolationException.class,()->repository.provision(id,"Example")));
        }
    }
    @Test void unknownCausesRemainGeneric() {
        var failure=new DataIntegrityViolationException("SENSITIVE_DATABASE_DETAIL");
        when(jdbc.update(eq(INSERT),eq(id),eq("Example"))).thenThrow(failure);
        assertSame(failure,assertThrows(DataIntegrityViolationException.class,()->repository.provision(id,"Example")));
    }
    @Test void successfulAndDuplicateInsertKeepExistingIdempotentSql() {
        when(jdbc.update(eq(INSERT),eq(id),eq("Example"))).thenReturn(1,0);
        repository.provision(id,"Example");repository.provision(id,"Example");
        verify(jdbc,times(2)).update(eq(INSERT),eq(id),eq("Example"));verifyNoMoreInteractions(jdbc);
    }
    @Test void controllerReturnsSafeSpecific409WithoutProfileRead() throws Exception {
        when(jdbc.update(eq(INSERT),eq(id),eq("Example"))).thenThrow(violation("23503"));
        var jwt=Jwt.withTokenValue("synthetic-unit-principal").header("alg","ES256").subject(id.toString()).build();
        SecurityContextHolder.getContext().setAuthentication(new JwtAuthenticationToken(jwt));
        var mvc=MockMvcBuilders.standaloneSetup(new UserController(new UserService(repository)))
            .setControllerAdvice(new ApiErrors()).setCustomArgumentResolvers(new AuthenticationPrincipalArgumentResolver()).build();
        mvc.perform(post("/api/v1/users/me").contentType("application/json").content("{\"fullName\":\"Example\"}"))
            .andExpect(status().isConflict()).andExpect(content().json("{\"code\":\"PROFILE_IDENTITY_CONFLICT\",\"message\":\"The authenticated account could not be linked to the application database. Contact support.\"}"));
        verify(jdbc).update(eq(INSERT),eq(id),eq("Example"));verifyNoMoreInteractions(jdbc);
    }
}
