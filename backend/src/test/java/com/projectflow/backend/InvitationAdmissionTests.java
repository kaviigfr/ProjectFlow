package com.projectflow.backend;

import java.sql.ResultSet;
import java.time.OffsetDateTime;
import java.util.*;
import java.util.concurrent.atomic.AtomicBoolean;
import org.junit.jupiter.api.*;
import org.springframework.jdbc.core.*;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.security.web.method.annotation.AuthenticationPrincipalArgumentResolver;
import org.springframework.test.web.servlet.*;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.*;
import org.springframework.transaction.support.SimpleTransactionStatus;
import com.projectflow.backend.api.*;
import com.projectflow.backend.team.*;
import com.projectflow.backend.team.outbox.InvitationOutbox;
import com.projectflow.backend.user.UserService;
import com.projectflow.backend.collaboration.CollaborationService;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

/** In-process MVC/service tests: no server, database, Auth connection or Docker. */
class InvitationAdmissionTests {
    private static final String ROLE_SQL = "SELECT role FROM projectflow.organization_memberships WHERE organization_id = ? AND user_id = ?";
    private final UUID org = UUID.randomUUID(), user = UUID.randomUUID(), invitation = UUID.randomUUID();
    private String actorRole = "OWNER", insertedHash;
    private boolean allowCreation;
    private int membershipReads, authReads;
    private JdbcTemplate jdbc;
    private InvitationOutbox outbox;
    private PlatformTransactionManager transactions;
    private MockMvc mvc;

    @BeforeEach void setup() {
        // Any query outside membership authorization fails unless an enabled test opts in.
        jdbc = mock(JdbcTemplate.class, call -> {
            if (!call.getMethod().getName().equals("query")) throw new AssertionError("Unexpected JDBC operation");
            String sql = call.getArgument(0);
            if (sql.equals(ROLE_SQL)) {
                Object[] args = (Object[]) call.getRawArguments()[2];
                assertEquals(org, args[0]); assertEquals(user, args[1]);
                membershipReads++;
                return actorRole == null ? List.of() : List.of(actorRole);
            }
            if (!allowCreation) throw new AssertionError("Invitation database access before admission");
            if (sql.contains("JOIN auth.users")) { authReads++; return List.of(); }
            if (sql.startsWith("SELECT id FROM projectflow.organizations")) return List.of(org);
            if (sql.startsWith("UPDATE projectflow.organization_invitations") || sql.startsWith("SELECT 1 FROM projectflow.organization_invitations")) return List.of();
            if (sql.stripLeading().startsWith("INSERT INTO projectflow.organization_invitations")) {
                Object[] args = (Object[]) call.getRawArguments()[2];
                assertEquals(org, args[0]); assertEquals("invitee@example.test", args[1]);
                insertedHash = (String) args[3];
                ResultSet row = mock(ResultSet.class);
                when(row.getObject("id", UUID.class)).thenReturn(invitation);
                when(row.getObject("organization_id", UUID.class)).thenReturn(org);
                when(row.getObject("created_by", UUID.class)).thenReturn(user);
                when(row.getString("email")).thenReturn("invitee@example.test");
                when(row.getString("role")).thenReturn((String) args[2]);
                when(row.getObject("created_at", OffsetDateTime.class)).thenReturn(OffsetDateTime.now());
                when(row.getObject("expires_at", OffsetDateTime.class)).thenReturn(OffsetDateTime.now().plusDays(7));
                RowMapper<?> mapper = call.getArgument(1);
                return List.of(mapper.mapRow(row, 0));
            }
            throw new AssertionError("Unexpected invitation query");
        });
        outbox = mock(InvitationOutbox.class);
        transactions = mock(PlatformTransactionManager.class);
        var jwt = Jwt.withTokenValue("synthetic-unit-principal").header("alg", "ES256").subject(user.toString()).build();
        SecurityContextHolder.getContext().setAuthentication(new JwtAuthenticationToken(jwt));
    }
    @AfterEach void clearSecurityContext() { SecurityContextHolder.clearContext(); }

    private void configure(String mode, String site, String... profiles) {
        var env = new MockEnvironment(); env.setActiveProfiles(profiles);
        var delivery = new ConfiguredInvitationDelivery(env, mode, site, "", "");
        var team = new TeamService(jdbc, mock(UserService.class), delivery, mock(CollaborationService.class), outbox, transactions);
        mvc = MockMvcBuilders.standaloneSetup(new TeamController(team)).setControllerAdvice(new ApiErrors())
                .setCustomArgumentResolvers(new AuthenticationPrincipalArgumentResolver()).build();
    }
    private ResultActions request(String role) throws Exception {
        return mvc.perform(post("/api/v1/organizations/{id}/invitations", org)
                .contentType("application/json").content("{\"email\":\"invitee@example.test\",\"role\":\""+role+"\"}"));
    }
    private void onlyAuthorizationReads(int count) {
        assertEquals(count, membershipReads); assertEquals(0, authReads);
        verify(jdbc, times(count)).query(eq(ROLE_SQL), any(RowMapper.class), eq(org), eq(user));
        verifyNoMoreInteractions(jdbc);
        verifyNoInteractions(outbox, transactions);
    }
    @Test void disabledOwnerGets503BeforeAuthQueryReservationOrTransaction() throws Exception {
        configure("disabled", "https://portfolio.example.test", "production");
        request("MEMBER").andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.code").value("INVITATION_DELIVERY_UNAVAILABLE"))
                .andExpect(jsonPath("$.message").value("Invitation delivery is unavailable."));
        onlyAuthorizationReads(2);
    }
    @Test void disabledAdminAlsoGets503() throws Exception {
        actorRole = "ADMIN"; configure("disabled", "https://portfolio.example.test", "prod");
        request("MEMBER").andExpect(status().isServiceUnavailable()); onlyAuthorizationReads(2);
    }
    @Test void outsiderStillGetsTenant404BeforeFeaturePolicy() throws Exception {
        actorRole = null; configure("disabled", "https://portfolio.example.test", "production");
        request("MEMBER").andExpect(status().isNotFound()).andExpect(jsonPath("$.code").value("ORGANIZATION_NOT_FOUND"));
        onlyAuthorizationReads(1);
    }
    @Test void memberStillGets403BeforeFeaturePolicy() throws Exception {
        actorRole = "MEMBER"; configure("disabled", "https://portfolio.example.test", "production");
        request("MEMBER").andExpect(status().isForbidden()); onlyAuthorizationReads(2);
    }
    @Test void adminCannotInviteAdminEvenWhenDisabled() throws Exception {
        actorRole = "ADMIN"; configure("disabled", "https://portfolio.example.test", "production");
        request("ADMIN").andExpect(status().isForbidden()); onlyAuthorizationReads(2);
    }
    @Test void invalidRequestStillGets400WithoutAuthorizationQueries() throws Exception {
        configure("disabled", "https://portfolio.example.test", "production");
        request("OWNER").andExpect(status().isBadRequest()); onlyAuthorizationReads(0);
    }
    @Test void productionDevelopmentModeRemainsUnavailable() throws Exception {
        configure("development", "http://localhost:3000", "dev", "production");
        request("MEMBER").andExpect(status().isServiceUnavailable()); onlyAuthorizationReads(2);
    }
    @Test void nonLocalDevelopmentModeRemainsUnavailable() throws Exception {
        configure("development", "https://public.example.test", "dev");
        request("MEMBER").andExpect(status().isServiceUnavailable()); onlyAuthorizationReads(2);
    }
    @Test void webhookReadinessStillFailsClosedBeforeCreation() throws Exception {
        configure("webhook", "https://portfolio.example.test", "production");
        when(outbox.prepare()).thenThrow(InvitationOutbox.unavailable());
        request("MEMBER").andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.code").value("INVITATION_DELIVERY_UNAVAILABLE"));
        assertEquals(2, membershipReads); assertEquals(0, authReads);
        verify(jdbc, times(2)).query(eq(ROLE_SQL), any(RowMapper.class), eq(org), eq(user));
        verifyNoMoreInteractions(jdbc);
        verify(outbox).prepare(); verifyNoMoreInteractions(outbox); verifyNoInteractions(transactions);
    }
    @Test void enabledLocalDevelopmentKeeps201LinkAndHashedToken() throws Exception {
        configure("development", "http://localhost:3000", "dev"); allowCreation = true;
        when(transactions.getTransaction(any())).thenReturn(new SimpleTransactionStatus());
        var result = request("MEMBER").andExpect(status().isCreated())
                .andExpect(header().string("Cache-Control", "private, no-store")).andReturn();
        var body = new tools.jackson.databind.ObjectMapper().readTree(result.getResponse().getContentAsString());
        String link = body.path("developmentLink").asText();
        assertTrue(link.startsWith("http://localhost:3000/invitations/accept#token="));
        String token = link.substring(link.indexOf("#token=") + 7);
        assertTrue(token.matches("[A-Za-z0-9_-]{43}"));
        assertTrue(TeamService.hash(token).equals(insertedHash));
        assertEquals(1, authReads); verify(outbox).prepare(); verify(outbox, never()).publish(any(), any(), any(), any());
        verify(transactions).commit(any());
    }
    @Test void webhookKeeps201AndDelegatesTokenToExistingOutbox() throws Exception {
        configure("webhook", "https://portfolio.example.test", "production"); allowCreation = true;
        when(transactions.getTransaction(any())).thenReturn(new SimpleTransactionStatus());
        var reservation = mock(InvitationOutbox.Reservation.class); when(outbox.prepare()).thenReturn(reservation);
        var published = new AtomicBoolean();
        doAnswer(call -> {
            TeamService.Invitation value = call.getArgument(0); String token = call.getArgument(2);
            published.set(value.id().equals(invitation) && call.getArgument(1).equals(user)
                    && token.matches("[A-Za-z0-9_-]{43}") && TeamService.hash(token).equals(insertedHash)
                    && call.getArgument(3) == reservation);
            return null;
        }).when(outbox).publish(any(), any(), anyString(), any());
        var result = request("ADMIN").andExpect(status().isCreated()).andReturn();
        var body = new tools.jackson.databind.ObjectMapper().readTree(result.getResponse().getContentAsString());
        assertTrue(body.path("developmentLink").isNull()); assertTrue(published.get());
        assertEquals(1, authReads); verify(transactions).commit(any());
    }
}
