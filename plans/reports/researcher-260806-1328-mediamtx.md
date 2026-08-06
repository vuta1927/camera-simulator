# MediaMTX Research Report

**Date:** 2026-08-06 | **Status:** Stable for production simulator use case

## Version & Deployment

- **Stable Release:** March 2, 2026 (available via Snap Store, GitHub Releases)
- **Installation Methods:**
  - Windows: Binary download from GitHub Releases, run `mediamtx.exe`
  - Linux/macOS: Binary or Snap package
  - Docker: `bluenviron/mediamtx:latest` (or `-ffmpeg` variant for transcoding)
- **Note:** Docker `-ffmpeg` variant required if using ffmpeg-based video publishing

## Control API (v3)

**Base endpoint:** `http://localhost:9997/v3/` (localhost-only by default)

**Key endpoints for simulator:**
- `GET /paths/list` — Lists active paths w/ source status, readers count
- `POST /config/paths/add/{name}` — Add path at runtime
- `DELETE /config/paths/{name}` — Remove path
- `GET /rtspsessions/list` — RTSP session details (reader IPs, timestamps)
- `GET /metrics` — Prometheus-format metrics (path count, active readers)

**Auth:** Default none; enable via config. Supports digest + basic auth. Separate permissions for publish vs read.

## Publishing Pattern: runOnDemand vs Always-On

| Factor | runOnDemand | runOnInit (Always-On) |
|--------|------------|----------------------|
| Resource usage | Low (ffmpeg spawns only when read) | High (ffmpeg always running) |
| Startup latency | ~2-3s (ffmpeg startup + GOP wait) | Immediate (stream ready) |
| Ideal for | Multi-camera simulators (N cameras, K active) | Continuous monitoring streams |
| Implementation | `runOnDemand: ffmpeg -i video.mp4 ...` | `runOnInit: ffmpeg -i video.mp4 ...` |

**Recommendation:** runOnDemand for simulator; conserves CPU/RAM for many inactive streams. RTSP session auto-terminates when no readers.

## Configuration Essentials

**Default ports:**
- RTSP TCP: `:8554` (non-privileged alt to standard 554)
- RTP/RTCP UDP: `:8000-8001` (for UDP transport)
- API: `:9997`

**Relevant config keys:**
- `rtspAddress` — RTSP listen address (e.g., `:8554`)
- `rtspTransports` — ["tcp"] for Windows (UDP requires separate ports); ["tcp","udp"] for prod
- `paths` — Per-stream settings (runOnDemand, runOnInit, allowPublish, etc.)
- `api.address` — API listen address (default `:9997`)
- **No hot-reload:** Config changes require restart (or use API to add/remove paths at runtime)

## Stream Status & Monitoring

- **Via API:** `GET /paths/list` returns each path with `sourceReady` bool (true=ffmpeg running/connected)
- **Readers tracking:** `readers` array per path shows active RTSP/WebRTC/HLS consumers
- **Metrics endpoint:** Prometheus format at `GET /metrics` (path count, reader counts per path, codec/bitrate info)
- **Session introspection:** `GET /rtspsessions/list` reveals reader IP, session time, protocol state

## Codec Support Over RTSP

- H.264: ✅ Native, reliable
- H.265 (HEVC): ⚠️ Supported but less tested; known issues w/ HEVC publish via RTMP
- AAC/MP2: ✅ Audio codecs stable
- AV1: ❌ Not recommended (SDP clock-rate errors reported in issues #2666)

## Known Gotchas & Constraints

1. **Path naming via API:** Special characters (e.g., spaces, colons) can be hex-encoded when using `POST /config/paths/add`. Stick to alphanumeric + underscores.
2. **FFmpeg publish auth:** Passwords > 1024 chars truncated in Authorization header (issue #5359). Keep JWT/password < 1000 chars.
3. **Codec mismatch:** Publishing non-H.264 video from ffmpeg may fail silently; validate SDP in logs.
4. **UDP on Windows:** `--network=host` flag unavailable in Docker on Windows. Disable UDP or expose ports manually.
5. **Configuration persistence:** Config file changes don't auto-reload; use API to add/remove paths at runtime without restart.
6. **Multi-stream contention:** Publishing many streams simultaneously can cause stuttering (issue #189); validate CPU headroom.

## Recommendation for Simulator

**Use MediaMTX with:**
- runOnDemand + ffmpeg for cost efficiency (spin up on first reader)
- Control API to dynamically register video files as paths (no config restart)
- H.264 codec (safe default)
- TCP-only RTSP transport on Windows (UDP setup is complex)
- Prometheus metrics endpoint for monitoring active streams

**Docker option:** Use `bluenviron/mediamtx:latest-ffmpeg` if transcoding needed; standard `latest` for passthrough.

---

## Unresolved Questions

1. Max concurrent ffmpeg processes before CPU throttle? (Depends on host; test in target environment)
2. Seek behavior in runOnDemand when ffmpeg restarts? (Need to test loop restart w/ ffmpeg `-stream_loop -1` flag)
3. Is API path creation idempotent? (Safe to POST same path multiple times?)
4. Latency estimate for runOnDemand startup to first frame? (Measured in target Windows env needed)
5. Authentication token refresh in API calls? (Does MediaMTX cache auth or re-check per request?)

---

**Sources:**
- [MediaMTX Installation Docs](https://mediamtx.org/docs/kickoff/install)
- [Control API Reference](https://mediamtx.org/docs/references/control-api)
- [Configuration File Reference](https://mediamtx.org/docs/references/configuration-file)
- [Authentication Docs](https://mediamtx.org/docs/usage/authentication)
- [Metrics Extraction](https://mediamtx.org/docs/features/metrics)
- [RTSP-Specific Features](https://mediamtx.org/docs/features/rtsp-specific-features)
- [GitHub Discussions & Issues](https://github.com/bluenviron/mediamtx)
- [Restreaming Guide (JoshooaJ Blog)](https://www.joshooaj.com/blog/2025/02/19/restreaming-rtsp-with-ffmpeg-and-mediamtx/)
