# syntax=docker/dockerfile:1

# ---- frontend stage: React 19 SPA production build (Node glibc, pinned to package-lock.json) ----
FROM node:26-bookworm-slim AS frontend-builder

WORKDIR /src/frontend
# Copy only the dependency manifests first to maximise layer caching, then install the npm version
# declared in package.json's packageManager (the image ships an older one) before running ci.
COPY frontend/package.json frontend/package-lock.json ./
RUN npm install -g npm@12.2.1 \
    && npm ci

# Copy the frontend sources and run type checking and the production build
COPY frontend/ ./
RUN npm run check \
    && npm run build

# ---- build stage: compile the Go binary after embedding the frontend artifacts ----
FROM golang:1.27-bookworm AS builder

ARG VERSION=dev

# ca-certificates is for go mod download over HTTPS; the styles are produced by Vite in the frontend stage, so no
# template engine or separate CSS toolchain is needed here.
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /src
# Copy only the dependency manifests first to maximise layer caching.
COPY go.mod go.sum ./
RUN go mod download
COPY . .

# Copy the frontend production build artifacts (frontend/dist) for go:embed to embed
COPY --from=frontend-builder /src/frontend/dist ./frontend/dist

RUN CGO_ENABLED=0 go build -trimpath \
         -ldflags "-s -w -X main.version=${VERSION}" \
         -o /out/aielts ./cmd/aielts
RUN CGO_ENABLED=0 go build -trimpath -o /out/aielts-worker ./cmd/aielts-worker

# ---- runtime stage: alpine + tzdata, non-root, minimal runnable surface ----
FROM alpine:3.22

# tzdata is for user timezones/review-day cutovers; ca-certificates is for future OIDC egress.
RUN apk add --no-cache ca-certificates tzdata \
    && adduser -D -u 10001 -h /app app \
    && mkdir -p /data/media \
    && chown -R 10001:10001 /data

COPY --from=builder /out/aielts /usr/local/bin/aielts
COPY --from=builder /out/aielts-worker /usr/local/bin/aielts-worker
USER 10001:10001
WORKDIR /app

# Default single-host shape: SQLite + automatic migration on startup. The secrets are placeholder values;
# a real deployment must override them via environment variables, and the image carries no real credentials.
ENV HTTP_ADDR=0.0.0.0:8080 \
    DB_DRIVER=sqlite \
    AIELTS_SQLITE_DIR=/data \
    AUTO_MIGRATE=1 \
    MEDIA_DIR=/data/media \
    BASE_URL=http://localhost:8080

# SESSION_SECRET and ENCRYPTION_KEY deliberately have no default values: baking a known secret into the image would turn
# "forgot to override" into a silent weak-key deployment; a missing value at runtime fails fast with an English error (internal/config validates it).

EXPOSE 8080

ENTRYPOINT ["/usr/local/bin/aielts"]
CMD ["serve"]
