import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import { logger } from '../utils/logger';
import { killTree, registerChild, unregisterChild } from '../utils/process-kill';

const log = logger.child('[mediamtx]');

const CRASH_WINDOW_MS = 3000;
const RESTART_DELAY_MS = 2000;
const MAX_RESTART_ATTEMPTS = 3;
const STDERR_TAIL_LINES = 20;

export interface MediamtxSupervisor {
  start(): Promise<void>;
  stop(): Promise<void>;
  isRunning(): boolean;
  isDegraded(): boolean;
  version(): string | null;
}

/** Runs `<binaryPath> --version` synchronously and returns the trimmed output. */
export function getMediamtxVersion(binaryPath: string): string {
  return execFileSync(binaryPath, ['--version'], { encoding: 'utf-8', windowsHide: true }).trim();
}

/**
 * Supervises a single mediamtx child process: spawns it, pipes its output to
 * the logger, fails fast with stderr context if it exits within the crash
 * window, and restarts with a fixed delay up to a max attempt count before
 * marking itself degraded (surfaced via `/api/health`).
 */
export function createMediamtxSupervisor(binaryPath: string, configPath: string): MediamtxSupervisor {
  let child: ChildProcess | null = null;
  let running = false;
  let degraded = false;
  let cachedVersion: string | null = null;
  let restartAttempts = 0;
  let manuallyStopped = false;
  const stderrTail: string[] = [];

  function pushStderr(line: string): void {
    stderrTail.push(line);
    if (stderrTail.length > STDERR_TAIL_LINES) stderrTail.shift();
  }

  function spawnProcess(): ChildProcess {
    const proc = spawn(binaryPath, [configPath], {
      // mediamtx writes relative artifacts (e.g. auto-generated TLS certs) next
      // to its cwd — pin it to the config's directory (data/) regardless of
      // where the Node process itself was launched from.
      cwd: path.dirname(configPath),
      windowsHide: true,
      detached: process.platform !== 'win32',
    });
    if (proc.pid) registerChild(proc.pid);

    proc.stdout?.on('data', (buf: Buffer) => {
      for (const line of buf.toString().split(/\r?\n/).filter(Boolean)) log.info(line);
    });
    proc.stderr?.on('data', (buf: Buffer) => {
      for (const line of buf.toString().split(/\r?\n/).filter(Boolean)) {
        pushStderr(line);
        log.warn(line);
      }
    });

    return proc;
  }

  function handleCrash(): void {
    if (restartAttempts >= MAX_RESTART_ATTEMPTS) {
      degraded = true;
      log.error(`crashed ${restartAttempts} times, giving up — marked degraded`);
      return;
    }
    restartAttempts += 1;
    log.warn(`crashed, restarting in ${RESTART_DELAY_MS}ms (attempt ${restartAttempts}/${MAX_RESTART_ATTEMPTS})`);
    setTimeout(() => {
      start().catch((err) => log.error(`restart failed: ${String(err)}`));
    }, RESTART_DELAY_MS);
  }

  function start(): Promise<void> {
    manuallyStopped = false;
    const startedAt = Date.now();
    const proc = spawnProcess();
    child = proc;

    return new Promise<void>((resolve, reject) => {
      let settled = false;

      proc.once('error', (err) => {
        if (!settled) {
          settled = true;
          reject(err);
        }
      });

      proc.once('exit', (code) => {
        if (proc.pid) unregisterChild(proc.pid);
        running = false;
        if (Date.now() - startedAt < CRASH_WINDOW_MS && !settled) {
          settled = true;
          reject(new Error(`mediamtx exited early (code ${code}). Last stderr:\n${stderrTail.join('\n')}`));
          return;
        }
        if (!manuallyStopped) {
          handleCrash();
        }
      });

      setTimeout(() => {
        if (settled) return;
        settled = true;
        running = true;
        restartAttempts = 0;
        try {
          cachedVersion = getMediamtxVersion(binaryPath);
        } catch (err) {
          log.warn(`failed to read version: ${String(err)}`);
        }
        log.info(`started (pid ${proc.pid}, version ${cachedVersion ?? 'unknown'})`);
        resolve();
      }, CRASH_WINDOW_MS);
    });
  }

  async function stop(): Promise<void> {
    manuallyStopped = true;
    if (child?.pid) {
      await killTree(child.pid);
      unregisterChild(child.pid);
    }
    running = false;
    child = null;
  }

  return {
    start,
    stop,
    isRunning: () => running,
    isDegraded: () => degraded,
    version: () => cachedVersion,
  };
}
