import java.util.HashMap;
import java.util.Map;

public final class DeploymentGuardTest {
    static Map<String,String> valid() {
        var env = new HashMap<String,String>();
        env.put("PORT","8080"); env.put("DB_USERNAME","pf_runtime"); env.put("DB_PASSWORD","synthetic-only");
        env.put("DB_URL","jdbc:postgresql://db.example.test:5432/postgres?sslmode=verify-full&sslrootcert=/etc/secrets/ca.crt");
        env.put("SUPABASE_JWT_ISSUER","https://auth.example.test/auth/v1");
        env.put("SUPABASE_JWKS_URI","https://auth.example.test/auth/v1/.well-known/jwks.json");
        return env;
    }
    static void rejects(String key, String value) {
        var env = valid(); env.put(key,value);
        try { DeploymentGuard.validate(env); } catch (IllegalArgumentException expected) { return; }
        throw new AssertionError("Unsafe configuration accepted for "+key);
    }
    public static void main(String[] args) {
        DeploymentGuard.validate(valid());
        rejects("DB_USERNAME","postgres.project");
        rejects("DB_PASSWORD",""); rejects("DB_USERNAME","postgres"); rejects("PORT","80");
        rejects("DB_URL","jdbc:postgresql://db.example.test/postgres?sslmode=require");
        rejects("DB_URL","jdbc:postgresql://db.example.test/postgres?sslmode=verify-full&sslmode=disable");
        rejects("DB_URL","jdbc:postgresql://db.example.test/postgres?sslmode=verify-full&sslfactory=unsafe");
        rejects("SUPABASE_JWT_ISSUER","http://auth.example.test/auth/v1");
        rejects("SUPABASE_JWKS_URI","https://other.example.test/auth/v1/.well-known/jwks.json");
        rejects("SPRING_SECURITY_OAUTH2_RESOURCESERVER_JWT_ISSUER_URI","http://other.example.test");
        rejects("SPRING_APPLICATION_JSON","{}"); rejects("SPRING_DATASOURCE_URL","ignored");
        rejects("FLYWAY_PASSWORD","synthetic-only"); rejects("SPRING_FLYWAY_ENABLED","true");
        rejects("INVITATION_DELIVERY_MODE","webhook"); rejects("INVITATION_OUTBOX_WORKER_ENABLED","true");
        System.out.println("PASS: valid configuration and 16 unsafe configuration cases");
    }
}
