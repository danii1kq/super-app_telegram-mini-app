# Build the web bundle, then the Go binaries.
FROM node:24-alpine AS web
WORKDIR /app/web
COPY web/package*.json ./
RUN npm ci
COPY web/ ./
COPY shared/ /app/shared/
COPY backend/internal/apps/skid/sections.json /app/backend/internal/apps/skid/sections.json
RUN npm run build

# Go version follows go.mod, and the patch level is pinned: 1.27.5 carries the
# stdlib fixes for GO-2026-6859 and GO-2026-7037..7052, so a rebuild cannot silently reintroduce them.
FROM golang:1.27.5-alpine AS backend
WORKDIR /app
COPY backend/go.mod backend/go.sum* ./
RUN go mod download
COPY backend/ ./
RUN --mount=type=cache,id=srunal-go-build,target=/root/.cache/go-build,sharing=locked \
 CGO_ENABLED=0 go build -trimpath -o /out/api ./cmd/api \
 && CGO_ENABLED=0 go build -trimpath -o /out/worker ./cmd/worker \
 && CGO_ENABLED=0 go build -trimpath -o /out/migrate ./cmd/migrate

FROM alpine:3.21
RUN adduser -D -u 10001 srunal
WORKDIR /app
COPY --from=backend /out/ /app/bin/
# The API serves this directory itself (SRUNAL_WEB_DIR), so one origin covers
# the Mini App and the API and no separate static server is needed.
COPY --from=web /app/web/dist /app/web
COPY db/migrations /app/db/migrations
RUN chmod -R a+rX /app/db/migrations
USER srunal
EXPOSE 8080
ENTRYPOINT ["/app/bin/api"]
