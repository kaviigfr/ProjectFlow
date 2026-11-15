import java.net.URI;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;

/** Container preflight only: no connections, secret output or production-readiness claim. */
public final class DeploymentGuard {
    static String required(Map<String,String> env, String name) {
        String value = env.get(name);
        if (value == null || value.isBlank()) throw new IllegalArgumentException();
        return value;
    }
    static URI https(String value) {
        URI uri = URI.create(value);
        if (!"https".equals(uri.getScheme()) || uri.getHost() == null || uri.getUserInfo() != null
                || uri.getQuery() != null || uri.getFragment() != null) throw new IllegalArgumentException();
        return uri;
    }
    public static void validate(Map<String,String> env) {
        int port = Integer.parseInt(required(env,"PORT"));
        if (port < 1024 || port > 65535) throw new IllegalArgumentException();
        required(env,"DB_PASSWORD");
        if (required(env,"DB_USERNAME").split("\\.", 2)[0].equals("postgres")) throw new IllegalArgumentException();
        String url = required(env,"DB_URL");
        if (!url.startsWith("jdbc:postgresql://")) throw new IllegalArgumentException();
        URI db = URI.create(url.substring(5));
        if (db.getHost() == null || db.getUserInfo() != null || db.getFragment() != null
                || db.getPath() == null || db.getPath().length() < 2 || db.getRawQuery() == null) throw new IllegalArgumentException();
        var options = new HashMap<String,String>();
        for (String pair : db.getRawQuery().split("&")) {
            String[] kv = pair.split("=",2);
            if (kv.length != 2) throw new IllegalArgumentException();
            String key = URLDecoder.decode(kv[0],StandardCharsets.UTF_8);
            String value = URLDecoder.decode(kv[1],StandardCharsets.UTF_8);
            if (options.putIfAbsent(key,value) != null) throw new IllegalArgumentException();
            // No credentials/custom socket or SSL factories in a connection URL.
            if (!java.util.Set.of("sslmode","sslrootcert","connectTimeout","socketTimeout","ApplicationName").contains(key))
                throw new IllegalArgumentException();
        }
        if (!"verify-full".equals(options.get("sslmode"))
                || !options.getOrDefault("sslrootcert", "").startsWith("/")) throw new IllegalArgumentException();
        URI issuer = https(required(env,"SUPABASE_JWT_ISSUER"));
        URI jwks = https(required(env,"SUPABASE_JWKS_URI"));
        if (!issuer.getPath().equals("/auth/v1") || !jwks.toString().equals(issuer+"/.well-known/jwks.json"))
            throw new IllegalArgumentException();
        for (String key : env.keySet()) {
            if (key.startsWith("SPRING_CONFIG_") || key.equals("SPRING_APPLICATION_JSON")
                    || key.equals("SPRING_DATASOURCE_URL") || key.equals("SPRING_DATASOURCE_USERNAME")
                    || key.equals("SPRING_DATASOURCE_PASSWORD") || key.startsWith("FLYWAY_")
                    || key.startsWith("SPRING_FLYWAY_")
                    || key.startsWith("SPRING_SECURITY_OAUTH2_RESOURCESERVER_JWT_")) throw new IllegalArgumentException();
        }
        if (!env.getOrDefault("INVITATION_DELIVERY_MODE","disabled").equals("disabled")
                || !env.getOrDefault("INVITATION_OUTBOX_WORKER_ENABLED","false").equals("false")) throw new IllegalArgumentException();
    }
    public static void main(String[] args) {
        try { validate(System.getenv()); }
        catch (Exception ignored) {
            System.err.println("Free-hosting configuration rejected; consult the deployment guide. No values logged.");
            System.exit(1);
        }
    }
}
