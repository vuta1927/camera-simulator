# syntax=docker/dockerfile:1
#
# Multi-stage build for the RTSP Camera Simulator app (web SPA + Fastify
# server). MediaMTX itself runs as a separate service in docker-compose.yml
# (bluenviron/mediamtx:1.20.0) — this image never spawns/supervises it
# (MEDIAMTX_MANAGED=0 at runtime).
#
# glibc (not alpine): better-sqlite3's prebuilt native binding and
# ffmpeg-static/ffprobe-static's downloaded binaries both target glibc.
# `node:24-slim` is Debian-based glibc — do not switch to an alpine base.

# ffmpeg-static's own postinstall downloader (triggered by every `npm ci`
# below) has a hardcoded 30s timeout with no retry -- known to time out on
# this deploy host under real load (see Jenkinsfile). Fetch the binary once
# here with curl's own generous retry/timeout, then point FFMPEG_BIN at it
# in every stage that runs `npm ci` (skips the download entirely -- see
# node_modules/ffmpeg-static/install.js) and in the final runtime image
# (so `require('ffmpeg-static')` resolves to a real file at actual app
# runtime too, not just during the build). Release tag is pinned to match
# ffmpeg-static's pinned version (5.3.0 -> b6.1.1) -- bump alongside any
# ffmpeg-static upgrade in package.json.
FROM node:24-slim AS ffmpeg-fetch
RUN apt-get update && apt-get install -y --no-install-recommends curl gzip ca-certificates \
  && rm -rf /var/lib/apt/lists/*
RUN curl -fL --retry 5 --retry-delay 5 --max-time 180 \
  -o /tmp/ffmpeg.gz \
  https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/ffmpeg-linux-x64.gz \
  && mkdir -p /opt/ffmpeg-static \
  && gunzip -c /tmp/ffmpeg.gz > /opt/ffmpeg-static/ffmpeg \
  && rm -f /tmp/ffmpeg.gz \
  && chmod 755 /opt/ffmpeg-static/ffmpeg

FROM node:24-slim AS deps
WORKDIR /app
# `better-sqlite3` falls back to compiling from source if no prebuilt
# binding matches this exact node/platform combo — keep a toolchain around
# for that fallback so `npm ci` never fails silently on an image rebuild.
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ ca-certificates \
  && rm -rf /var/lib/apt/lists/*
COPY --from=ffmpeg-fetch /opt/ffmpeg-static/ffmpeg /opt/ffmpeg-static/ffmpeg
ENV FFMPEG_BIN=/opt/ffmpeg-static/ffmpeg
COPY package.json package-lock.json ./
COPY shared/package.json shared/package.json
COPY server/package.json server/package.json
COPY web/package.json web/package.json
RUN npm ci

FROM deps AS build
WORKDIR /app
COPY . .
RUN npm run build

FROM node:24-slim AS prod-deps
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ ca-certificates \
  && rm -rf /var/lib/apt/lists/*
COPY --from=ffmpeg-fetch /opt/ffmpeg-static/ffmpeg /opt/ffmpeg-static/ffmpeg
ENV FFMPEG_BIN=/opt/ffmpeg-static/ffmpeg
COPY package.json package-lock.json ./
COPY shared/package.json shared/package.json
COPY server/package.json server/package.json
COPY web/package.json web/package.json
# `mkdir -p`: npm may or may not nest workspace deps under server/node_modules
# depending on lockfile resolution — guarantee the dir exists so the runtime
# stage's COPY never fails on either layout.
RUN npm ci --omit=dev && mkdir -p server/node_modules

FROM node:24-slim AS runtime
RUN groupadd --system appuser && useradd --system --gid appuser --home-dir /app appuser \
  && apt-get update && apt-get install -y --no-install-recommends ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production
# Same pre-fetched binary, present at actual app runtime too (not just
# during npm ci above) -- world-executable (755, set in ffmpeg-fetch), so
# the non-root appuser below can run it without needing to own it.
COPY --from=ffmpeg-fetch /opt/ffmpeg-static/ffmpeg /opt/ffmpeg-static/ffmpeg
ENV FFMPEG_BIN=/opt/ffmpeg-static/ffmpeg

COPY --from=prod-deps /app/node_modules ./node_modules
# Workspace-nested deps: npm places better-sqlite3 under server/node_modules
# (root would otherwise conflict with drizzle-orm's peer range) — the server
# bundle resolves it by walking up from server/dist, so this copy is required.
COPY --from=prod-deps /app/server/node_modules ./server/node_modules
COPY --from=prod-deps /app/package.json ./package.json
COPY --from=build /app/server/dist ./server/dist
COPY --from=build /app/server/drizzle ./server/drizzle
COPY --from=build /app/server/package.json ./server/package.json
COPY --from=build /app/web/dist ./web/dist

# Build-time sanity check (phase-06 risk mitigation: verify the bundled
# ffmpeg binary actually runs in this image before shipping it).
RUN node -e "const p=require('ffmpeg-static'); require('node:child_process').execFileSync(p,['-version'],{stdio:'inherit'})"

RUN mkdir -p /app/data && chown -R appuser:appuser /app
USER appuser

EXPOSE 3000
CMD ["node", "server/dist/index.js"]
