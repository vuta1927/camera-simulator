#!/usr/bin/env node
/**
 * Generates a tiny real H.264 mp4 (2s, 320x240, testsrc pattern + silent
 * audio) via the bundled `ffmpeg-static` binary for use as an upload fixture
 * in integration tests. Real file, real ffprobe-able metadata — no mocking.
 * Idempotent: skips regeneration if the file already exists. Run as the
 * server workspace's `pretest` hook.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ffmpegPath from 'ffmpeg-static';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.join(__dirname, 'generated');
const OUT_FILE = path.join(OUT_DIR, 'sample.mp4');

// A file that fails ffprobe's "has a video stream" check — used by the
// "reject non-video" upload test. A `.mp4`-extension text file is enough:
// ffprobe will fail to parse it as a container at all.
const NOT_A_VIDEO_FILE = path.join(OUT_DIR, 'not-a-video.mp4');

async function main() {
  mkdirSync(OUT_DIR, { recursive: true });

  if (!existsSync(OUT_FILE)) {
    console.log('[fixtures] generating sample.mp4...');
    execFileSync(
      ffmpegPath,
      [
        '-y',
        '-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=25:duration=2',
        '-f', 'lavfi', '-i', 'anullsrc=channel_layout=mono:sample_rate=8000',
        '-shortest',
        '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
        '-c:a', 'aac', '-b:a', '32k',
        OUT_FILE,
      ],
      { stdio: 'inherit', windowsHide: true },
    );
  }

  if (!existsSync(NOT_A_VIDEO_FILE)) {
    const fs = await import('node:fs/promises');
    await fs.writeFile(NOT_A_VIDEO_FILE, 'this is not a video container\n');
  }

  console.log(`[fixtures] ready: ${OUT_FILE}`);
}

await main();
