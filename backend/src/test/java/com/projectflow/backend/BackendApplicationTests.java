package com.projectflow.backend;

import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Date;
import java.util.UUID;
import com.sun.net.httpserver.HttpServer;
import com.nimbusds.jose.*;
import com.nimbusds.jose.crypto.RSASSASigner;
import com.nimbusds.jose.jwk.*;
import com.nimbusds.jose.jwk.gen.RSAKeyGenerator;
import com.nimbusds.jwt.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties = {
    "logging.level.root=WARN",
    "spring.devtools.add-properties=false",
    "spring.autoconfigure.exclude=org.springframework.boot.jdbc.autoconfigure.DataSourceAutoConfiguration",
    "spring.security.oauth2.resourceserver.jwt.issuer-uri=https://test.supabase.co/auth/v1",
    "spring.security.oauth2.resourceserver.jwt.audiences=authenticated",
    "spring.security.oauth2.resourceserver.jwt.jws-algorithms=RS256"
})
@AutoConfigureMockMvc
class BackendApplicationTests {
    private static final String ISSUER = "https://test.supabase.co/auth/v1";
    private static final String USER = UUID.randomUUID().toString();
    private static final RSAKey KEY;
    private static final HttpServer JWKS;
    static {
        try {
            KEY = new RSAKeyGenerator(2048).keyID("test-key").generate();
            JWKS = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
            JWKS.createContext("/jwks", exchange -> {
                byte[] body = new JWKSet(KEY.toPublicJWK()).toString().getBytes(StandardCharsets.UTF_8);
                exchange.getResponseHeaders().set("Content-Type", "application/json");
                exchange.sendResponseHeaders(200, body.length);
                try (var output = exchange.getResponseBody()) { output.write(body); }
            });
            JWKS.start();
        } catch (Exception ex) { throw new ExceptionInInitializerError(ex); }
    }
    @DynamicPropertySource
    static void properties(DynamicPropertyRegistry registry) {
        registry.add("spring.security.oauth2.resourceserver.jwt.jwk-set-uri",
                () -> "http://127.0.0.1:" + JWKS.getAddress().getPort() + "/jwks");
    }
    @AfterAll
    static void stopJwks() { JWKS.stop(0); }
    @org.springframework.test.context.bean.override.mockito.MockitoBean
    com.projectflow.backend.chat.ChatService chatService;
    @org.springframework.test.context.bean.override.mockito.MockitoBean
    com.projectflow.backend.task.MyTasksService myTasksService;
    @org.springframework.test.context.bean.override.mockito.MockitoBean
    com.projectflow.backend.activity.OrganizationActivityService organizationActivityService;
    @org.springframework.test.context.bean.override.mockito.MockitoBean
    com.projectflow.backend.chat.ChatRepository chatRepository;
    @org.springframework.test.context.bean.override.mockito.MockitoBean
    com.projectflow.backend.chat.ChatEvents chatEvents;
    @org.springframework.test.context.bean.override.mockito.MockitoBean
    com.projectflow.backend.user.UserService users;
    @org.springframework.test.context.bean.override.mockito.MockitoBean
    com.projectflow.backend.organization.OrganizationService organizations;
    @org.springframework.test.context.bean.override.mockito.MockitoBean
    com.projectflow.backend.user.UserRepository userRepository;
    @org.springframework.test.context.bean.override.mockito.MockitoBean
    com.projectflow.backend.organization.OrganizationRepository organizationRepository;
    @org.springframework.test.context.bean.override.mockito.MockitoBean
    com.projectflow.backend.project.ProjectService projects;
    @org.springframework.test.context.bean.override.mockito.MockitoBean
    com.projectflow.backend.project.ProjectRepository projectRepository;
    @org.springframework.test.context.bean.override.mockito.MockitoBean
    com.projectflow.backend.task.TaskService tasks;
    @org.springframework.test.context.bean.override.mockito.MockitoBean
    com.projectflow.backend.task.TaskRepository taskRepository;
    @org.springframework.test.context.bean.override.mockito.MockitoBean
    com.projectflow.backend.team.TeamService team;
    @org.springframework.test.context.bean.override.mockito.MockitoBean
    com.projectflow.backend.team.outbox.InvitationOutbox outbox;
    @org.springframework.test.context.bean.override.mockito.MockitoBean
    com.projectflow.backend.team.outbox.InvitationOutboxWorker outboxWorker;
    @org.springframework.test.context.bean.override.mockito.MockitoBean
    com.projectflow.backend.collaboration.CollaborationService collaboration;
    @org.springframework.test.context.bean.override.mockito.MockitoBean
    com.projectflow.backend.sprint.SprintService sprints;
    @org.springframework.test.context.bean.override.mockito.MockitoBean
    com.projectflow.backend.analytics.AnalyticsService analytics;
    @Autowired MockMvc mvc;

    private String token(RSAKey key, String issuer, String audience, String subject,
                         Instant expiration, Instant notBefore) throws Exception {
        var claims = new JWTClaimsSet.Builder().issuer(issuer).audience(audience).subject(subject)
                .issueTime(Date.from(Instant.now().minusSeconds(10)));
        if (expiration != null) claims.expirationTime(Date.from(expiration));
        if (notBefore != null) claims.notBeforeTime(Date.from(notBefore));
        var jwt = new SignedJWT(new JWSHeader.Builder(JWSAlgorithm.RS256).keyID("test-key").build(), claims.build());
        jwt.sign(new RSASSASigner(key));
        return jwt.serialize();
    }
    private void rejected(String token) throws Exception {
        mvc.perform(get("/api/v1/users/me").header("Authorization", "Bearer " + token))
                .andExpect(status().isUnauthorized());
    }
    @Test void unauthenticatedApiIsRejected() throws Exception {
        mvc.perform(get("/api/v1/users/me")).andExpect(status().isUnauthorized());
    }
    @Test void healthIsPublic() throws Exception {
        mvc.perform(get("/actuator/health")).andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("UP"));
    }
    @Test void validTokenReturnsSubjectWithoutSession() throws Exception {
        mvc.perform(get("/api/v1/users/me").header("Authorization", "Bearer " +
                token(KEY, ISSUER, "authenticated", USER, Instant.now().plusSeconds(300), null)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.id").value(USER))
                .andExpect(cookie().doesNotExist("JSESSIONID"));
        mvc.perform(get("/api/v1/users/me")).andExpect(status().isUnauthorized());
    }
    @Test void invalidSignatureIsRejected() throws Exception {
        rejected(token(new RSAKeyGenerator(2048).generate(), ISSUER, "authenticated", USER,
                Instant.now().plusSeconds(300), null));
    }
    @Test void wrongIssuerIsRejected() throws Exception {
        rejected(token(KEY, "https://other.supabase.co/auth/v1", "authenticated", USER,
                Instant.now().plusSeconds(300), null));
    }
    @Test void wrongAudienceIsRejected() throws Exception {
        rejected(token(KEY, ISSUER, "anon", USER, Instant.now().plusSeconds(300), null));
    }
    @Test void unsupportedAlgorithmIsRejected() throws Exception {
        var claims = new JWTClaimsSet.Builder().issuer(ISSUER).audience("authenticated")
                .subject(USER).expirationTime(Date.from(Instant.now().plusSeconds(300))).build();
        var jwt = new SignedJWT(new JWSHeader.Builder(JWSAlgorithm.RS512).keyID("test-key").build(), claims);
        jwt.sign(new RSASSASigner(KEY));
        rejected(jwt.serialize());
    }
    @Test void expiredTokenIsRejected() throws Exception {
        rejected(token(KEY, ISSUER, "authenticated", USER, Instant.now().minusSeconds(300), null));
    }
    @Test void futureTokenIsRejected() throws Exception {
        rejected(token(KEY, ISSUER, "authenticated", USER, Instant.now().plusSeconds(600), Instant.now().plusSeconds(300)));
    }
    @Test void missingExpirationIsRejected() throws Exception {
        rejected(token(KEY, ISSUER, "authenticated", USER, null, null));
    }
    @Test void invalidSubjectIsRejected() throws Exception {
        rejected(token(KEY, ISSUER, "authenticated", "invalid", Instant.now().plusSeconds(300), null));
    }
    @Test void missingSubjectIsRejected() throws Exception {
        rejected(token(KEY, ISSUER, "authenticated", null, Instant.now().plusSeconds(300), null));
    }
    @Test void malformedTokenIsRejected() throws Exception { rejected("not-a-jwt"); }
    @Test void basicAuthenticationIsDisabled() throws Exception {
        mvc.perform(get("/api/v1/users/me").header("Authorization", "Basic dXNlcjpwYXNz"))
                .andExpect(status().isUnauthorized()).andExpect(header().string("WWW-Authenticate", org.hamcrest.Matchers.startsWith("Bearer")));
    }
    @Test void localhostPreflightIsAllowed() throws Exception {
        mvc.perform(options("/api/v1/users/me").header("Origin", "http://localhost:3000")
                .header("Access-Control-Request-Method", "GET")
                .header("Access-Control-Request-Headers", "authorization"))
                .andExpect(status().isOk())
                .andExpect(header().string("Access-Control-Allow-Origin", "http://localhost:3000"));
    }
    @Test void otherOriginsAreRejected() throws Exception {
        mvc.perform(options("/api/v1/users/me").header("Origin", "https://untrusted.example")
                .header("Access-Control-Request-Method", "GET"))
                .andExpect(status().isForbidden());
    }
}
