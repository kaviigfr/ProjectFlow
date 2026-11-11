package com.projectflow.backend;

import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;
import com.projectflow.backend.team.ConfiguredInvitationDelivery;
import com.projectflow.backend.api.ApiException;
import static org.junit.jupiter.api.Assertions.*;
class InvitationDeliveryTests {
    @Test void developmentLinksRequireExplicitModeDevProfileAndLoopbackSite() {
        var env = new MockEnvironment(); env.setActiveProfiles("dev");
        String token = "x".repeat(43);
        assertEquals("http://localhost:3000/invitations/accept#token="+token,new ConfiguredInvitationDelivery(env,"development","http://localhost:3000","","").deliver("a@example.test",token));
        assertThrows(ApiException.class,()->new ConfiguredInvitationDelivery(env,"development","https://production.example","","").deliver("a@example.test",token));
        env.setActiveProfiles("dev", "prod");
        assertThrows(ApiException.class,()->new ConfiguredInvitationDelivery(env,"development","http://localhost:3000","","").deliver("a@example.test",token));
        env.setActiveProfiles("prod");
        assertThrows(ApiException.class,()->new ConfiguredInvitationDelivery(env,"development","http://localhost:3000","","").deliver("a@example.test",token));
        assertThrows(ApiException.class,()->new ConfiguredInvitationDelivery(env,"disabled","https://production.example","","").deliver("a@example.test",token));
        assertThrows(ApiException.class,()->new ConfiguredInvitationDelivery(env,"webhook","https://production.example","http://webhook.example","secret").deliver("a@example.test",token));
        assertThrows(ApiException.class,()->new ConfiguredInvitationDelivery(env,"webhook","https://production.example","https://webhook.example","").deliver("a@example.test",token));
    }
}
