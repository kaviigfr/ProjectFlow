package com.projectflow.backend.team.outbox;

import com.sun.net.httpserver.*;
import java.net.*;
import java.net.http.*;
import java.nio.file.*;
import java.security.*;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import javax.net.ssl.*;
import org.junit.jupiter.api.*;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.transaction.support.TransactionTemplate;
import static org.junit.jupiter.api.Assertions.*;

class InvitationWebhookTransportTests {
    static Path directory;
    static SSLContext tls;
    HttpsServer server;
    ExecutorService threads;
    InvitationWebhookTransport transport;
    InvitationOutboxConfiguration.Profile profile;
    final AtomicInteger status=new AtomicInteger(202),requests=new AtomicInteger();
    final Set<String> ids=ConcurrentHashMap.newKeySet();
    final List<String> bodies=new CopyOnWriteArrayList<>();
    final AtomicBoolean slow=new AtomicBoolean();
    final CountDownLatch release=new CountDownLatch(1),entered=new CountDownLatch(1);
    @BeforeAll static void certificate() throws Exception {
        directory=Files.createTempDirectory("projectflow-outbox-tls-");
        Path store=directory.resolve("fixture.p12");String password=UUID.randomUUID().toString();
        var process=new ProcessBuilder(Path.of(System.getProperty("java.home"),"bin","keytool").toString(),"-genkeypair","-alias","fixture","-keyalg","RSA","-keysize","2048","-validity","2",
            "-dname","CN=localhost","-ext","SAN=dns:localhost,ip:127.0.0.1","-storetype","PKCS12","-keystore",store.toString(),"-storepass",password,"-noprompt")
            .redirectErrorStream(true).redirectOutput(ProcessBuilder.Redirect.DISCARD).start();
        assertTrue(process.waitFor(20,TimeUnit.SECONDS));assertEquals(0,process.exitValue());
        var keys=KeyStore.getInstance("PKCS12");try(var in=Files.newInputStream(store)){keys.load(in,password.toCharArray());}
        var km=KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());km.init(keys,password.toCharArray());
        var tm=TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());tm.init(keys);
        tls=SSLContext.getInstance("TLS");tls.init(km.getKeyManagers(),tm.getTrustManagers(),new SecureRandom());
    }
    @AfterAll static void removeFixture() throws Exception {
        try(var files=Files.walk(directory)){for(var path:files.sorted(Comparator.reverseOrder()).toList())Files.delete(path);}
    }
    @BeforeEach void receiver() throws Exception {
        server=HttpsServer.create(new InetSocketAddress("127.0.0.1",0),0);server.setHttpsConfigurator(new HttpsConfigurator(tls));
        threads=Executors.newVirtualThreadPerTaskExecutor();server.setExecutor(threads);
        server.createContext("/mail",exchange->{
            try {
                assertEquals("POST",exchange.getRequestMethod());assertEquals("Bearer ephemeral-provider",exchange.getRequestHeaders().getFirst("Authorization"));
                requests.incrementAndGet();ids.add(exchange.getRequestHeaders().getFirst("Idempotency-Key"));
                bodies.add(new String(exchange.getRequestBody().readAllBytes(),java.nio.charset.StandardCharsets.UTF_8));
                entered.countDown();if(slow.get())release.await(15,TimeUnit.SECONDS);
                if(status.get()==302)exchange.getResponseHeaders().set("Location","https://127.0.0.1:"+server.getAddress().getPort()+"/mail");
                if(status.get()==429)exchange.getResponseHeaders().set("Retry-After","120");
                byte[] body="provider body must never be surfaced".getBytes();exchange.sendResponseHeaders(status.get(),body.length);exchange.getResponseBody().write(body);
            } catch(InterruptedException interrupted) {Thread.currentThread().interrupt();}
            finally {exchange.close();}
        });server.start();
        transport=new InvitationWebhookTransport(HttpClient.newBuilder().sslContext(tls).connectTimeout(Duration.ofSeconds(5)).followRedirects(HttpClient.Redirect.NEVER).build());
        profile=new InvitationOutboxConfiguration.Profile("local-tls","https://app.example.test","https://127.0.0.1:"+server.getAddress().getPort()+"/mail","ephemeral-provider");
    }
    @AfterEach void close() {release.countDown();transport.close();server.stop(0);threads.shutdownNow();}
    @Test void preservesProviderPayloadAndStableIdempotencyWithoutRedirects() throws Exception {
        UUID job=UUID.randomUUID();String token="a".repeat(43);
        assertTrue(transport.send(profile,job,"invitee@example.test",token).success());assertTrue(transport.send(profile,job,"invitee@example.test",token).success());
        assertEquals(2,requests.get());assertEquals(Set.of("projectflow-invitation-"+job),ids);assertEquals(bodies.get(0),bodies.get(1));
        assertEquals("{\"to\":\"invitee@example.test\",\"subject\":\"Join your ProjectFlow team\",\"invitationUrl\":\"https://app.example.test/invitations/accept#token="+token+"\"}",bodies.getFirst());
        var body=new tools.jackson.databind.ObjectMapper().readTree(bodies.getFirst());assertEquals(3,body.size());
        assertEquals("Join your ProjectFlow team",body.path("subject").asText());assertEquals("https://app.example.test/invitations/accept#token="+token,body.path("invitationUrl").asText());
        status.set(302);var result=transport.send(profile,job,"invitee@example.test",token);assertEquals("HTTP_PERMANENT",result.code());assertEquals(3,requests.get());
        assertFalse(result.toString().contains(token));assertFalse(result.toString().contains("provider body"));
    }
    @Test void categorizesHttpFailuresAndDiscardsResponseBodies() {
        for(int code:List.of(400,401,403,408,429,500,503)) {
            status.set(code);var outcome=transport.send(profile,UUID.randomUUID(),"invitee@example.test","b".repeat(43));
            assertFalse(outcome.success());assertEquals(code==408||code==429||code>=500,outcome.retryable());
            if(code==429)assertEquals(120,outcome.retryAfterSeconds());assertFalse(outcome.toString().contains("provider body"));
        }
    }
    @Test void untrustedTlsIsTerminal() {
        try(var untrusted=new InvitationWebhookTransport()) {
            var result=untrusted.send(profile,UUID.randomUUID(),"invitee@example.test","b".repeat(43));assertEquals("TLS_INVALID",result.code());assertFalse(result.retryable());assertEquals(0,requests.get());
        }
    }
    @Test void timeoutIsBoundedAndShutdownCancelsActiveExchange() throws Exception {
        slow.set(true);long start=System.nanoTime();
        var timeout=transport.send(profile,UUID.randomUUID(),"invitee@example.test","c".repeat(43));
        assertEquals("TIMEOUT",timeout.code());assertTrue(Duration.ofNanos(System.nanoTime()-start).toSeconds()<12);
        try(var pool=Executors.newSingleThreadExecutor()) {
            var future=pool.submit(()->transport.send(profile,UUID.randomUUID(),"invitee@example.test","d".repeat(43)));
            // Wait until a second exchange has actually reached the TLS receiver.
            long deadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);
            while(requests.get()<2&&System.nanoTime()<deadline)Thread.onSpinWait();
            assertEquals(2,requests.get());transport.cancelOutstanding();assertFalse(future.get(3,TimeUnit.SECONDS).success());
        }
    }
    @Test void refusesHttpInsideAnActiveTransactionBeforeSending() {
        // A resourceless transaction manager avoids any database access for this boundary test.
        var manager=new org.springframework.transaction.support.AbstractPlatformTransactionManager() {
            protected Object doGetTransaction(){return new Object();}
            protected void doBegin(Object t,org.springframework.transaction.TransactionDefinition d){}
            protected void doCommit(org.springframework.transaction.support.DefaultTransactionStatus s){}
            protected void doRollback(org.springframework.transaction.support.DefaultTransactionStatus s){}
        };
        assertThrows(IllegalStateException.class,()->new TransactionTemplate(manager).executeWithoutResult(s->transport.send(profile,UUID.randomUUID(),"invitee@example.test","a".repeat(43))));
        assertEquals(0,requests.get());
    }
}
