import { spawn } from 'node:child_process';
import { logger } from './logger';

const log = logger.child('[process-kill]');

/** Central registry of child PIDs so shutdown hooks can guarantee no orphans survive. */
const registeredPids = new Set<number>();

export function registerChild(pid: number): void {
  registeredPids.add(pid);
}

export function unregisterChild(pid: number): void {
  registeredPids.delete(pid);
}

/** Kills every currently-registered child process tree. Used by shutdown hooks. */
export async function killAllRegistered(): Promise<void> {
  const pids = [...registeredPids];
  await Promise.all(pids.map((pid) => killTree(pid).catch((err) => log.warn(`failed to kill pid ${pid}: ${String(err)}`))));
  registeredPids.clear();
}

/**
 * Kills a process and its full descendant tree.
 * Windows: `taskkill /PID <pid> /T /F`.
 * POSIX: SIGINT to the process group, escalating to SIGKILL after 5s if still alive.
 */
export function killTree(pid: number): Promise<void> {
  if (process.platform === 'win32') {
    return new Promise((resolve) => {
      const tk = spawn('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true });
      tk.on('exit', () => resolve());
      tk.on('error', (err) => {
        log.warn(`taskkill failed for pid ${pid}: ${String(err)}`);
        resolve();
      });
    });
  }

  return new Promise((resolve) => {
    try {
      process.kill(-pid, 'SIGINT');
    } catch (err) {
      log.warn(`SIGINT failed for pgid ${pid}: ${String(err)}`);
      resolve();
      return;
    }
    const timer = setTimeout(() => {
      try {
        process.kill(-pid, 'SIGKILL');
      } catch {
        // process group already gone
      }
      resolve();
    }, 5000);
    timer.unref();
  });
}
