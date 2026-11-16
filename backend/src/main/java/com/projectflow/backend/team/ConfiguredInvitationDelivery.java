package com.projectflow.backend.team;

import java.net.URI;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Service;
import org.springframework.http.HttpStatus;
import com.projectflow.backend.api.ApiException;

@Service
public class ConfiguredInvitationDelivery implements InvitationDelivery {
    private final String mode, siteUrl;
    private final Environment environment;
    public ConfiguredInvitationDelivery(Environment environment,
            @Value("${app.invitations.mode:disabled}") String mode,
            @Value("${app.invitations.site-url:http://localhost:3000}") String siteUrl,
            @Value("${app.invitations.webhook-url:}") String webhookUrl,
            @Value("${app.invitations.webhook-secret:}") String webhookSecret) {
        this.environment = environment; this.mode = mode; this.siteUrl = siteUrl;
    }
    private ApiException unavailable() {
        return new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "INVITATION_DELIVERY_UNAVAILABLE", "Invitation delivery is unavailable.");
    }
    /** Webhook readiness/key/profile validation remains in the outbox admission path. */
    @Override public void requireAvailable() {
        try {
            if (mode.equals("webhook")) return;
            developmentSite();
        } catch (Exception ex) { throw unavailable(); }
    }
    private URI developmentSite() {
        URI site = URI.create(siteUrl);
        boolean local = java.util.Set.of("localhost", "127.0.0.1", "[::1]").contains(site.getHost());
        if (site.getUserInfo() != null || site.getQuery() != null || site.getFragment() != null
                || !mode.equals("development") || !environment.matchesProfiles("dev & !prod & !production")
                || !local || !java.util.Set.of("http", "https").contains(site.getScheme())) throw unavailable();
        return site;
    }
    @Override public String deliver(String email, String token) {
        try {
            // Webhook mode is delivered exclusively by the durable outbox worker.
            return developmentSite().resolve("/invitations/accept#token=" + token).toString();
        } catch (Exception ex) { throw unavailable(); }
    }
}
