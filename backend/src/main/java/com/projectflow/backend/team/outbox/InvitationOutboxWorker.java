package com.projectflow.backend.team.outbox;

import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import io.micrometer.core.instrument.MeterRegistry;
import jakarta.annotation.PreDestroy;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.*;
import org.springframework.stereotype.Component;

@Component
public class InvitationOutboxWorker {
    private final InvitationOutbox outbox;
    private final InvitationOutboxConfiguration config;
    private final InvitationTokenCipher cipher;
    private final InvitationWebhookTransport transport;
    private final MeterRegistry metrics;
    private final ExecutorService executor;
    private final Semaphore slots;
    private final AtomicBoolean stopping=new AtomicBoolean();
    private final AtomicLong lastPoll=new AtomicLong();
    private final Map<String,AtomicLong> gauges=new LinkedHashMap<>();
    private static final org.slf4j.Logger LOG=LoggerFactory.getLogger(InvitationOutboxWorker.class);
    public InvitationOutboxWorker(InvitationOutbox outbox,InvitationOutboxConfiguration config,InvitationTokenCipher cipher,InvitationWebhookTransport transport,MeterRegistry metrics) {
        this.outbox=outbox; this.config=config; this.cipher=cipher; this.transport=transport; this.metrics=metrics;
        executor=Executors.newFixedThreadPool(config.concurrency,Thread.ofPlatform().name("invitation-outbox-",0).factory()); slots=new Semaphore(config.concurrency);
        for(String name:List.of("PENDING","RETRY","LEASED","SUCCEEDED","DEAD","CANCELLED","EXPIRED","OLDEST_SECONDS","UNAVAILABLE")) {
            var value=new AtomicLong(); gauges.put(name,value); metrics.gauge("projectflow.invitation.outbox",List.of(io.micrometer.core.instrument.Tag.of("measure",name)),value);
        }
        metrics.gauge("projectflow.invitation.worker.poll.age.seconds",this,w->w.lastPoll.get()==0? -1d : (System.nanoTime()-w.lastPoll.get())/1_000_000_000d);
        metrics.gauge("projectflow.invitation.worker.enabled",config.workerEnabled&&config.webhook?1:0);
    }
    @Scheduled(fixedDelayString="${app.invitations.outbox.poll-ms:2000}", initialDelayString="${app.invitations.outbox.poll-ms:2000}")
    public void poll() {
        if(stopping.get()||!config.webhook||!config.workerEnabled) return;
        int reserved=0;
        try {
            while(reserved<config.concurrency&&slots.tryAcquire()) reserved++;
            if(reserved==0) return;
            var claims=outbox.claim(reserved); lastPoll.set(System.nanoTime());
            for(var claim:claims) {
                executor.submit(()-> { try { deliver(claim); } finally { slots.release(); } });
                reserved--;
            }
        } catch(Exception ignored) { failure("DATABASE_OR_EXECUTOR"); }
        finally { if(reserved>0) slots.release(reserved); }
    }
    /** Deterministic entry point; acknowledgment failure never triggers an immediate second HTTP call. */
    public void deliver(InvitationOutbox.Claim claim) {
        long started=System.nanoTime();
        try(var payload=outbox.preflight(claim)) {
            if(payload==null) return;
            DeliveryOutcome outcome;
            var profile=config.profile(payload.metadata.profileId(),payload.metadata.profileDigest());
            if(config.key(payload.metadata.keyId())==null) outcome=new DeliveryOutcome(false,true,"KEY_UNAVAILABLE",60);
            else if(profile==null) outcome=new DeliveryOutcome(false,true,"PROFILE_UNAVAILABLE",60);
            else {
                try {
                    String token=cipher.decrypt(payload.metadata,payload.nonce,payload.ciphertext);
                    outcome=transport.send(profile,claim.id(),payload.metadata.email(),token);
                } catch(InvitationTokenCipher.CryptoFailure ignored) { outcome=DeliveryOutcome.permanent("AEAD_INVALID"); }
            }
            metrics.counter("projectflow.invitation.delivery", "outcome",outcome.success()?"ACCEPTED":outcome.code()).increment();
            if(!outcome.success()) LOG.warn("Invitation delivery outcome: {}",outcome.code());
            if(!outbox.finish(claim,outcome)) metrics.counter("projectflow.invitation.stale.result").increment();
        } catch(Exception ignored) { failure("DATABASE_OR_WORKER"); }
        finally { metrics.timer("projectflow.invitation.attempt.duration").record(Duration.ofNanos(System.nanoTime()-started)); }
    }
    @Scheduled(fixedDelay=60000,initialDelay=60000)
    public void maintain() {
        if(stopping.get()) return;
        try {
            metrics.counter("projectflow.invitation.recovered.or.expired").increment(outbox.maintain());
            var summary=outbox.summary(); gauges.forEach((k,v)->v.set(summary.getOrDefault(k,0L)));
            if(summary.getOrDefault("DEAD",0L)>0||summary.getOrDefault("UNAVAILABLE",0L)>0||summary.getOrDefault("OLDEST_SECONDS",0L)>300) LOG.warn("Invitation outbox requires operator attention; inspect aggregate metrics.");
        } catch(Exception ignored) { failure("MAINTENANCE"); }
    }
    private void failure(String code) { metrics.counter("projectflow.invitation.worker.failure","code",code).increment(); LOG.warn("Invitation outbox operation failed: {}",code); }
    @PreDestroy public void stop() {
        stopping.set(true); executor.shutdown();
        try { if(!executor.awaitTermination(15,TimeUnit.SECONDS)) { transport.cancelOutstanding(); executor.shutdownNow(); } }
        catch(InterruptedException ignored) { transport.cancelOutstanding(); executor.shutdownNow(); Thread.currentThread().interrupt(); }
    }
    @Configuration
    @EnableScheduling
    static class Scheduling {}
}
