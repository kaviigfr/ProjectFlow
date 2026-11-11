package com.projectflow.backend.team;

import java.net.URI;
import java.net.http.*;
import java.time.Duration;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Service;
import org.springframework.http.HttpStatus;
import com.projectflow.backend.api.ApiException;

@Service
public class ConfiguredInvitationDelivery implements InvitationDelivery {
    private final String mode, siteUrl, webhookUrl, webhookSecret;
    private final Environment environment;
    public ConfiguredInvitationDelivery(Environment environment,
            @Value("${app.invitations.mode:disabled}") String mode,
            @Value("${app.invitations.site-url:http://localhost:3000}") String siteUrl,
            @Value("${app.invitations.webhook-url:}") String webhookUrl,
            @Value("${app.invitations.webhook-secret:}") String webhookSecret) {
        this.environment = environment; this.mode = mode; this.siteUrl = siteUrl;
        this.webhookUrl = webhookUrl; this.webhookSecret = webhookSecret;
    }
    private ApiException unavailable() {
        return new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "INVITATION_DELIVERY_UNAVAILABLE", "Invitation delivery is unavailable.");
    }
    @Override public String deliver(String email, String token) {
        try {
            URI site = URI.create(siteUrl);
            boolean local = java.util.Set.of("localhost", "127.0.0.1", "[::1]").contains(site.getHost());
            if (site.getUserInfo() != null || site.getQuery() != null || site.getFragment() != null) throw unavailable();
            String link = site.resolve("/invitations/accept#token=" + token).toString();
            if (mode.equals("development") && environment.matchesProfiles("dev & !prod & !production") && local
                    && java.util.Set.of("http", "https").contains(site.getScheme())) return link;
            if (!mode.equals("webhook") || !"https".equals(site.getScheme()) || webhookSecret.isBlank()) throw unavailable();
            URI webhook = URI.create(webhookUrl);
            if (!"https".equals(webhook.getScheme()) || webhook.getUserInfo() != null || webhook.getFragment() != null) throw unavailable();
            // Fixed operator configuration; never follow redirects or forward user-controlled URLs.
            String body = new tools.jackson.databind.ObjectMapper().writeValueAsString(Map.of(
                    "to", email, "subject", "Join your ProjectFlow team", "invitationUrl", link));
            var client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).followRedirects(HttpClient.Redirect.NEVER).build();
            var request = HttpRequest.newBuilder(webhook).timeout(Duration.ofSeconds(8))
                    .header("Authorization", "Bearer " + webhookSecret).header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(body)).build();
            int status = client.send(request, HttpResponse.BodyHandlers.discarding()).statusCode();
            if (status < 200 || status >= 300) throw unavailable();
            return null;
        } catch (InterruptedException ex) { Thread.currentThread().interrupt(); throw unavailable(); }
        catch (Exception ex) { throw unavailable(); }
    }
}
