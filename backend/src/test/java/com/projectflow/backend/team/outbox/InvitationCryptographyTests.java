package com.projectflow.backend.team.outbox;

import java.security.SecureRandom;
import java.time.*;
import java.util.*;
import org.junit.jupiter.api.*;
import org.springframework.mock.env.MockEnvironment;
import com.projectflow.backend.team.TeamService;
import static org.junit.jupiter.api.Assertions.*;

class InvitationCryptographyTests {
    final byte[] a=random(32),b=random(32),nonce=random(12);
    final String aid=InvitationOutboxConfiguration.fingerprint(a),bid=InvitationOutboxConfiguration.fingerprint(b);
    final String token=Base64.getUrlEncoder().withoutPadding().encodeToString(random(32));
    static byte[] random(int length) { byte[] bytes=new byte[length];new SecureRandom().nextBytes(bytes);return bytes; }
    MockEnvironment env(String active,Map<String,byte[]> keys) {
        var entries=new ArrayList<String>();keys.forEach((id,key)->entries.add("\""+id+"\":\""+Base64.getEncoder().encodeToString(key)+"\""));
        return new MockEnvironment().withProperty("app.invitations.mode","webhook")
            .withProperty("app.invitations.outbox.active-key-id",active).withProperty("app.invitations.outbox.keys-json","{"+String.join(",",entries)+"}")
            .withProperty("app.invitations.profile-id","p1").withProperty("app.invitations.site-url","https://app.example.test")
            .withProperty("app.invitations.webhook-url","https://provider.example.test/mail").withProperty("app.invitations.webhook-secret","temporary-test-secret");
    }
    InvitationTokenCipher.Metadata metadata(InvitationOutboxConfiguration c) {
        return new InvitationTokenCipher.Metadata(UUID.randomUUID(),UUID.randomUUID(),UUID.randomUUID(),UUID.randomUUID(),"MEMBER","invitee@example.test",TeamService.hash(token),
            OffsetDateTime.parse("2030-01-08T00:00:00.123456Z"),OffsetDateTime.parse("2030-01-02T00:00:00.123456Z"),aid,"p1",c.activeProfile().digest());
    }
    @Test void roundtripAndTagRejectCorruptionWrongKeyAndNonce() {
        var c=new InvitationOutboxConfiguration(env(aid,Map.of(aid,a)));var cipher=new InvitationTokenCipher(c);var m=metadata(c);
        byte[] encrypted=cipher.encrypt(token,m,nonce);assertEquals(59,encrypted.length);assertEquals(token,cipher.decrypt(m,nonce,encrypted));
        byte[] damaged=encrypted.clone();damaged[0]^=1;assertThrows(InvitationTokenCipher.CryptoFailure.class,()->cipher.decrypt(m,nonce,damaged));
        byte[] tag=encrypted.clone();tag[58]^=1;assertThrows(InvitationTokenCipher.CryptoFailure.class,()->cipher.decrypt(m,nonce,tag));
        assertThrows(InvitationTokenCipher.CryptoFailure.class,()->cipher.decrypt(m,random(12),encrypted));
        var wrong=new InvitationTokenCipher(new InvitationOutboxConfiguration(env(bid,Map.of(bid,b))));
        assertThrows(InvitationTokenCipher.CryptoFailure.class,()->wrong.decrypt(m,nonce,encrypted));
        assertEquals("Invitation cryptography failed.",assertThrows(InvitationTokenCipher.CryptoFailure.class,()->cipher.decrypt(m,nonce,damaged)).getMessage());
    }
    @Test void authenticatesEveryMetadataField() {
        var c=new InvitationOutboxConfiguration(env(aid,Map.of(aid,a)));var cipher=new InvitationTokenCipher(c);var m=metadata(c);byte[] encrypted=cipher.encrypt(token,m,nonce);
        for(int n=0;n<13;n++) {
            var altered=new InvitationTokenCipher.Metadata(n==0?UUID.randomUUID():m.job(),n==1?UUID.randomUUID():m.invitation(),n==2?UUID.randomUUID():m.organization(),n==3?UUID.randomUUID():m.creator(),
                n==4?"ADMIN":m.role(),n==5?"other@example.test":m.email(),n==6?TeamService.hash("x".repeat(43)):m.hash(),n==7?m.expires().plusSeconds(1):m.expires(),n==8?m.deadline().plusSeconds(1):m.deadline(),
                n==9?bid:m.keyId(),n==10?"p2":m.profileId(),n==11?random(32):m.profileDigest());
            if(n==12) { assertThrows(InvitationTokenCipher.CryptoFailure.class,()->cipher.decrypt(m,new byte[11],encrypted)); }
            else assertThrows(InvitationTokenCipher.CryptoFailure.class,()->cipher.decrypt(altered,nonce,encrypted));
        }
    }
    @Test void validatesKeysFailClosedWithoutEchoingInput() {
        for(String value:List.of("{}","malformed-secret-json","{\"alias\":\""+Base64.getEncoder().encodeToString(a)+"\"}","[]")) {
            var failure=assertThrows(IllegalStateException.class,()->new InvitationOutboxConfiguration(env(aid,Map.of(aid,a)).withProperty("app.invitations.outbox.keys-json",value)));
            assertEquals("Invalid invitation outbox configuration.",failure.getMessage());assertNull(failure.getCause());assertFalse(failure.toString().contains(value));
        }
        assertThrows(IllegalStateException.class,()->new InvitationOutboxConfiguration(env(aid,Map.of(aid,b))));
        assertThrows(IllegalStateException.class,()->new InvitationOutboxConfiguration(env(bid,Map.of(aid,a))));
        assertThrows(IllegalStateException.class,()->new InvitationOutboxConfiguration(env(aid,Map.of(aid,new byte[16]))));
        assertDoesNotThrow(()->new InvitationOutboxConfiguration(new MockEnvironment()));
    }
    @Test void rotationReadsOldAndNewKeysWithoutChangingExistingCiphertext() {
        var old=new InvitationOutboxConfiguration(env(aid,Map.of(aid,a)));var m=metadata(old);byte[] encrypted=new InvitationTokenCipher(old).encrypt(token,m,nonce);
        var rotated=new InvitationOutboxConfiguration(env(bid,Map.of(aid,a,bid,b)));
        assertEquals(bid,rotated.activeKeyId());assertEquals(token,new InvitationTokenCipher(rotated).decrypt(m,nonce,encrypted));
    }
    @Test void rejectsUnsafeDestinationsAndChangedProfiles() {
        for(String uri:List.of("http://provider.example.test","https://user@provider.example.test","https://provider.example.test/#fragment","https:///missing"))
            assertThrows(IllegalStateException.class,()->new InvitationOutboxConfiguration(env(aid,Map.of(aid,a)).withProperty("app.invitations.webhook-url",uri)));
        for(String uri:List.of("http://app.example.test","https://user@app.example.test","https://app.example.test/?q=1","https://app.example.test/#fragment"))
            assertThrows(IllegalStateException.class,()->new InvitationOutboxConfiguration(env(aid,Map.of(aid,a)).withProperty("app.invitations.site-url",uri)));
        var first=new InvitationOutboxConfiguration(env(aid,Map.of(aid,a)));
        var second=new InvitationOutboxConfiguration(env(aid,Map.of(aid,a)).withProperty("app.invitations.webhook-url","https://other.example.test/mail"));
        assertNull(second.profile("p1",first.activeProfile().digest()));
        assertFalse(first.toString().contains(Base64.getEncoder().encodeToString(a)));assertEquals("DeliveryProfile[redacted]",first.activeProfile().toString());
    }
    @Test void retryBackoffAndHeadersAreBounded() {
        for(int attempt=1;attempt<=8;attempt++) {
            long max=Math.min(1800,30L<<(attempt-1));
            for(int n=0;n<20;n++){long delay=InvitationOutbox.backoffSeconds(attempt);assertTrue(delay>=max/2&&delay<=max);}
        }
        Instant now=Instant.parse("2030-01-01T00:00:00Z");
        assertEquals(120,InvitationWebhookTransport.retryAfter("120",now));assertEquals(3600,InvitationWebhookTransport.retryAfter("99999",now));
        assertEquals(0,InvitationWebhookTransport.retryAfter("-9",now));assertEquals(0,InvitationWebhookTransport.retryAfter("secret response text",now));
        assertEquals(120,InvitationWebhookTransport.retryAfter("Tue, 1 Jan 2030 00:02:00 GMT",now));
    }
}
