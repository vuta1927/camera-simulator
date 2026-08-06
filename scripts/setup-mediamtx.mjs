#!/usr/bin/env node
/**
 * Downloads the pinned MediaMTX release binary for the current platform into `bin/`.
 * Idempotent — skips the download if a binary is already present (use --force to re-fetch).
 * Extraction shells out to `tar`, which auto-detects zip/tar.gz and ships on Windows 10 1803+,
 * Linux and macOS out of the box — no extra npm dependency needed.
 */
import { chmodSync, createWriteStream, existsSync, mkdirSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const MEDIAMTX_VERSION = '1.20.0';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const BIN_DIR = path.join(REPO_ROOT, 'bin');
const FORCE = process.argv.includes('--force');

const PLATFORM_MAP = { win32: 'windows', linux: 'linux', darwin: 'darwin' };
const ARCH_MAP = { x64: 'amd64', arm64: 'arm64' };

function resolveAsset() {
  const platform = os.platform();
  const arch = os.arch();
  const osName = PLATFORM_MAP[platform];
  const archName = ARCH_MAP[arch];

  if (!osName || !archName) {
    throw new Error(
      `Unsupported platform/arch: ${platform}/${arch}. ` +
        `Install mediamtx manually and set MEDIAMTX_PATH instead.`,
    );
  }

  const ext = platform === 'win32' ? 'zip' : 'tar.gz';
  const assetName = `mediamtx_v${MEDIAMTX_VERSION}_${osName}_${archName}.${ext}`;
  const url = `https://github.com/bluenviron/mediamtx/releases/download/v${MEDIAMTX_VERSION}/${assetName}`;
  const binName = platform === 'win32' ? 'mediamtx.exe' : 'mediamtx';

  return { url, assetName, binName };
}

async function downloadFile(url, destPath) {
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok || !res.body) {
    throw new Error(`Download failed (${res.status} ${res.statusText}) for ${url}`);
  }
  await pipeline(res.body, createWriteStream(destPath));
}

function extractArchive(archivePath, destDir) {
  execFileSync('tar', ['-xf', archivePath, '-C', destDir], { stdio: 'inherit' });
}

function verifyBinary(binPath) {
  const output = execFileSync(binPath, ['--version'], { encoding: 'utf-8', windowsHide: true }).trim();
  if (!output.includes(MEDIAMTX_VERSION)) {
    throw new Error(`mediamtx at "${binPath}" reports unexpected version "${output}" (expected ${MEDIAMTX_VERSION})`);
  }
  return output;
}

async function main() {
  mkdirSync(BIN_DIR, { recursive: true });

  const { url, assetName, binName } = resolveAsset();
  const binPath = path.join(BIN_DIR, binName);

  if (existsSync(binPath) && !FORCE) {
    const version = verifyBinary(binPath);
    console.log(`[setup-mediamtx] already present: ${binPath} (${version}) — skipping (use --force to re-download)`);
    return;
  }

  console.log(`[setup-mediamtx] downloading ${assetName} ...`);
  console.log(`[setup-mediamtx] ${url}`);
  const archivePath = path.join(BIN_DIR, assetName);
  await downloadFile(url, archivePath);

  console.log('[setup-mediamtx] extracting...');
  extractArchive(archivePath, BIN_DIR);
  rmSync(archivePath, { force: true });

  if (os.platform() !== 'win32') {
    chmodSync(binPath, 0o755);
  }

  const version = verifyBinary(binPath);
  console.log(`[setup-mediamtx] ready: ${binPath} (${version})`);
}

main().catch((err) => {
  console.error(`[setup-mediamtx] ${err.message}`);
  process.exit(1);
});
