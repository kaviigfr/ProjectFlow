package com.projectflow.backend.team.outbox;

import java.net.URI;
import java.net.http.*;
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.concurrent.*;
import javax.net.ssl.SSLHandshakeException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.*;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import tools.jackson.databind.ObjectMapper;

@Service
public class InvitationWebhookTransport implements AutoCloseable {
    private final HttpClient client;
    public InvitationWebhookTransport() { this(HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).followRedirects(HttpClient.Redirect.NEVER).build()); }
    InvitationWebhookTransport(HttpClient client) { this.client=client; }
    private final Set<CompletableFuture<?>> exchanges=ConcurrentHashMap.newKeySet();
    @Transactional(propagation=Propagation.NEVER)
    public DeliveryOutcome send(InvitationOutboxConfiguration.Profile profile, UUID job, String email, String token) {
        if(TransactionSynchronizationManager.isActualTransactionActive()) throw new IllegalStateException("HTTP delivery requires no transaction.");
        CompletableFuture<HttpResponse<Void>> exchange=null;
        try {
            // Map.of iteration order can differ between JVMs. Keep v1 bytes stable after failover.
            var payload=new LinkedHashMap<String,String>();
            payload.put("to",email);
            payload.put("subject","Join your ProjectFlow team");
            payload.put("invitationUrl",profile.link(token));
            String body=new ObjectMapper().writeValueAsString(payload);
            var request=HttpRequest.newBuilder(URI.create(profile.webhook())).timeout(Duration.ofSeconds(8))
                    .header("Authorization","Bearer "+profile.secret()).header("Content-Type","application/json")
                    .header("Idempotency-Key","projectflow-invitation-"+job)
                    .POST(HttpRequest.BodyPublishers.ofString(body)).build();
            exchange=client.sendAsync(request,HttpResponse.BodyHandlers.discarding()); exchanges.add(exchange);
            var response=exchange.get(10,TimeUnit.SECONDS);
            int status=response.statusCode();
            if(status>=200&&status<300) return DeliveryOutcome.accepted();
            if(status==408||status==429||status>=500&&status<=599) return new DeliveryOutcome(false,true,status==429?"RATE_LIMITED":"HTTP_RETRYABLE",
                    status==429||status==503?retryAfter(response.headers().firstValue("Retry-After").orElse(""),Instant.now()):0);
            return DeliveryOutcome.permanent(status==401||status==403?"HTTP_AUTH":"HTTP_PERMANENT");
        } catch(InterruptedException ignored) { Thread.currentThread().interrupt(); return DeliveryOutcome.retry("TIMEOUT"); }
        catch(TimeoutException ignored) { return DeliveryOutcome.retry("TIMEOUT"); }
        catch(Exception error) {
            for(Throwable t=error;t!=null;t=t.getCause()) {
                if(t instanceof SSLHandshakeException) return DeliveryOutcome.permanent("TLS_INVALID");
                if(t instanceof HttpTimeoutException) return DeliveryOutcome.retry("TIMEOUT");
            }
            return DeliveryOutcome.retry("IO_TEMPORARY");
        } finally {
            if(exchange!=null) { if(!exchange.isDone()) exchange.cancel(true); exchanges.remove(exchange); }
        }
    }
    public static long retryAfter(String value,Instant now) {
        if(value.length()>128) return 0;
        try { return Math.min(3600,Math.max(0,Long.parseLong(value.strip()))); }
        catch(Exception ignored) {
            try { return Math.min(3600,Math.max(0,Duration.between(now,ZonedDateTime.parse(value,DateTimeFormatter.RFC_1123_DATE_TIME).toInstant()).getSeconds())); }
            catch(Exception invalid) { return 0; }
        }
    }
    public void cancelOutstanding() { exchanges.forEach(f->f.cancel(true)); }
    @Override public void close() { cancelOutstanding(); client.shutdownNow(); }
}
