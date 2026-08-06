# FFmpeg RTSP Publishing Research Report
**Date:** 2026-08-06 | **Context:** Video looping + MediaMTX streaming

---

## 1. Canonical RTSP Publishing Command

```bash
ffmpeg -re -stream_loop -1 -i file.mp4 -c copy -f rtsp rtsp://localhost:8554/live
```

**Flag breakdown:**
- `-re`: Read source at native frame rate (simulates live stream, prevents buffer overflow)
- `-stream_loop -1`: Infinite loop (N for N iterations)
- `-c copy`: No re-encoding (fastest, preserves quality)
- `-f rtsp`: Output format RTSP
- URL: rtsp://host:port/path (must exist on MediaMTX server)

**Note:** Use `-rtsp_transport tcp` if UDP unreliable; append to output spec.

---

## 2. Re-Encoding Parameters

**H.264 (libx264):**
```bash
-c:v libx264 -preset fast -tune zerolatency -crf 23 -b:v 2500k -r 30 -g 60 -vf "scale=1920:720" -pix_fmt yuv420p
```

**H.265 (libx265):**
```bash
-c:v libx265 -preset fast -tune zerolatency -crf 23 -b:v 2500k -r 30 -g 60 -vf "scale=1920:720"
```

**Key params:**
- `-preset`: ultrafast|fast|medium|slow (encode speed vs compression; fast for live)
- `-crf`: 0–51 quality (lower=better; default 23)
- `-b:v`: Bitrate (e.g. 2500k)
- `-r`: FPS
- `-g`: GOP size (keyframe interval; typically 2×FPS for low-latency)
- `-vf scale=W:H`: Resolution
- `-pix_fmt yuv420p`: H.264 standard (H.265 handles auto)

**Preset trade-off:** `ultrafast` (high CPU, good for live) vs `medium` (high quality, high CPU) → use `fast` as baseline.

---

## 3. Copy vs Transcode Trade-Offs

| Mode | CPU | Quality | Looping | Use Case |
|------|-----|---------|---------|----------|
| **Copy** | 3–4% | Perfect | Seamless if codec=H.264/H.265 | Most use cases |
| **Transcode** | 18–85%+ | Configurable | Slight delay/reset on loop | Codec conversion, resolution down-scale |

**Caveat (copy mode):** `-stream_loop` with `-c copy` works; timestamp resets on loop boundary—clients may see brief glitch. Mitigate with GOP alignment or accept small seek on loop.

**Guideline:** Prefer copy; transcode only when source incompatible or bitrate/resolution reduction required.

---

## 4. Audio Handling

**Options:**
1. **Copy** (fastest): `-c:a copy` — requires AAC or RTSP-compatible codec
2. **Transcode to AAC**: `-c:a aac -b:a 128k` — re-encodes (CPU cost ~85% if transcoding video too)
3. **Drop audio**: `-an` — no audio stream
4. **Explicit bitrate:** `-c:a aac -b:a 192k -ac 2` for stereo, 128k+ for quality

**MediaMTX support:** Prefers AAC. If source is MP3/FLAC, transcode to AAC or drop (`-an`).

**Warning:** AAC re-encoding from AAC source is wasteful; use `-c:a copy` if source already AAC. Buffer exhaustion issues documented when transcoding AAC—monitor stderr.

---

## 5. Node.js Process Management (Windows)

**Spawn:**
```javascript
const { spawn } = require('child_process');
const proc = spawn('ffmpeg', ['-re', '-stream_loop', '-1', '-i', 'file.mp4', ...]);
proc.stderr.on('data', (data) => console.error(data.toString()));
proc.on('error', (err) => console.error('spawn failed:', err));
```

**Graceful kill:**
- **Unix:** `proc.kill('SIGINT')` → ffmpeg stops & flushes
- **Windows:** `process.kill(pid, 'SIGTERM')` or use `taskkill /PID ${pid} /F`
- **Cross-platform:** Use `cross-spawn` library or `fkill` npm package

**Restart on crash:** Listen to `exit` event; implement exponential backoff to avoid thrashing.

**Stderr parsing:** ffmpeg writes progress/errors to stderr (not stdout); parse for frame count, errors, buffer issues.

---

## 6. Windows ffmpeg Availability

**Installation:**
- **Winget (Windows 11):** `winget install "FFmpeg (Essentials Build)"`
- **Chocolatey:** `choco install ffmpeg`
- **Manual:** gyan.dev/ffmpeg/builds → essentials build (includes H.264/H.265)

**Verification:** `ffmpeg -version` → path must be in %PATH% or use full path in spawn.

**Recommendation:** Use Chocolatey for CI/CD (automated PATH setup); winget for dev machines.

---

## 7. CPU Cost Estimates

**Copy mode:** 3–4% per stream (negligible).

**Transcode estimates:**
- **1× 1080p@30fps H.264:** ~25–40% CPU (modern 4-core i7)
- **2× concurrent streams:** ~50–80% CPU
- **3+ streams:** Exceeds single-threaded capacity; use GPU acceleration or scale horizontally

**Concurrent capacity (typical dev machine):**
- CPU copy: 50+ simultaneous streams
- CPU transcode: 1–2 streams max (quality + real-time)
- GPU-accelerated (NVENC/HEVC): 6–10 streams (if GPU has headroom)

**Optimization:** Use `-c:a copy` aggressively; drops CPU ~60–70%.

---

## 8. Metadata Extraction (ffprobe)

```bash
ffprobe -v quiet -print_format json -show_streams -show_format file.mp4
```

**Output:** JSON with streams array (codec, width, height, r_frame_rate, bitrate) + format obj (duration, total bitrate).

**Node.js integration:**
```javascript
const { execSync } = require('child_process');
const meta = JSON.parse(execSync(`ffprobe -v quiet -print_format json -show_streams -show_format ${file}`));
const video = meta.streams.find(s => s.codec_type === 'video');
console.log(`${video.width}×${video.height} ${video.codec_name}`);
```

**Use case:** Validate uploads (supported codecs, resolution limits), auto-set GOP/bitrate defaults.

---

## Unresolved Questions

1. **Seamless loop glitch magnitude:** How noticeable is timestamp reset on loop boundary? Should app buffer a few frames before client play?
2. **Audio sync on loop:** When video loops, does audio always stay in sync? Test with AAC copy + video loop.
3. **MediaMTX config:** Does MediaMTX require specific RTSP transport flags or buffer settings for stability?
4. **Error recovery:** Best practice for process restart—immediate retry or exponential backoff? Depends on failure rate.
5. **Concurrent process cleanup:** How to cleanly terminate background ffmpeg processes on Windows when app closes?

---

**Sources:**
- [Restreaming RTSP with FFmpeg and MediaMTX - JoshooaJ](https://www.joshooaj.com/blog/2025/02/19/restreaming-rtsp-with-ffmpeg-and-mediamtx/)
- [FFmpeg RTSP Streaming: Push and Pull Techniques - Simcentric](https://www.simcentric.com/hong-kong-dedicated-server/ffmpeg-rtsp-streaming-push-and-pull-techniques-explained/)
- [An Easy Guide For Using FFmpeg to Copy Videos - Cloudinary](https://cloudinary.com/guides/front-end-development/ffmpeg-copy-video)
- [FFmpeg Transcode Video: Complete Codec Conversion Guide - RenderIO](https://renderio.dev/blogs/ffmpeg-transcode-video/)
- [How to get video metadata as JSON using ffprobe - TechOverflow](https://techoverflow.net/2022/10/21/how-to-get-video-metadata-as-json-using-ffmpeg-ffprobe/)
- [Benchmark NVENC vs CPU transcoding - DEV Community](https://dev.to/masonwritescode/benchmark-nvenc-vs-cpu-transcoding-and-find-your-real-break-even-with-ffmpeg-5gg5)
- [How to Install FFmpeg on Windows 2026 - SharedTutor](https://sharedtutor.com/2026/08/02/how-to-install-ffmpeg-on-windows-complete-step-by-step-guide-2026/)
- [Chocolatey FFmpeg Package](https://community.chocolatey.org/packages/ffmpeg)
- [Cross-Platform Node Guide - Signal Handling](https://github.com/ehmicky/cross-platform-node-guide/blob/main/docs/6_networking_ipc/signals.md)
