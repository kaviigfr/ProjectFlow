# Build context: backend/. Digests resolved from official multi-platform Temurin indexes.
FROM eclipse-temurin:25-jdk-noble@sha256:80f67fb3d6f76e2d817d98a4cc2a9cf05f054d4e6adc5e2144bde671d722e63f AS build
WORKDIR /build
COPY .mvn/ .mvn/
COPY mvnw pom.xml ./
RUN chmod 755 mvnw
COPY src/ src/
COPY deploy/ deploy/
ARG BUILD_TIMESTAMP=2026-11-15T00:00:00Z
# CI remains responsible for tests/security gates; this stage only packages.
RUN ./mvnw -B -ntp -DskipTests -Dproject.build.outputTimestamp="${BUILD_TIMESTAMP}" package && javac -d /guard deploy/DeploymentGuard.java

FROM eclipse-temurin:25-jre-noble@sha256:e3b6f7887a50f20d8f07abf279d8a81a5953fb398a9555bd9edd56b9bd15968c
WORKDIR /app
RUN groupadd --gid 10001 projectflow && useradd --uid 10001 --gid 10001 --no-create-home --shell /usr/sbin/nologin projectflow
COPY --from=build --chown=10001:10001 /build/target/backend-0.0.1-SNAPSHOT.jar /app/app.jar
COPY --from=build --chown=10001:10001 /guard/ /app/guard/
COPY --chmod=555 deploy/entrypoint.sh /app/entrypoint.sh
USER 10001:10001
ENV PORT=8080
EXPOSE 8080
# Configure the host's HTTP health probe to /actuator/health (includes DB health).
# No curl installation or public actuator diagnostics required.
ENTRYPOINT ["/app/entrypoint.sh"]
