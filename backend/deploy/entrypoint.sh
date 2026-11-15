#!/bin/sh
set -eu
# Fixed free-portfolio policy: no extra command-line args or migration credentials.
java -Xms16m -Xmx32m -cp /app/guard DeploymentGuard
exec java -Xms64m -Xmx192m -XX:MaxMetaspaceSize=128m \
  -XX:ReservedCodeCacheSize=32m -XX:MaxDirectMemorySize=24m \
  -Xss512k -XX:+UseSerialGC -XX:ActiveProcessorCount=1 \
  -XX:+ExitOnOutOfMemoryError -jar /app/app.jar \
  --spring.profiles.active=free \
  --server.address=0.0.0.0 --server.port="${PORT}" \
  --spring.flyway.enabled=false --spring.jpa.hibernate.ddl-auto=validate \
  --spring.security.oauth2.resourceserver.jwt.jws-algorithms=ES256 \
  --spring.security.oauth2.resourceserver.jwt.audiences=authenticated \
  --app.invitations.mode=disabled --app.invitations.outbox.worker-enabled=false
