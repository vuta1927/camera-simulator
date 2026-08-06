/** Max restart attempts before a crashing file stream is declared ERROR and no longer auto-restarted. */
export const MAX_RETRIES = 5;

/**
 * Exponential backoff delay in ms for restart attempt `attempt` (0-indexed):
 * 1s, 2s, 4s, 8s, 16s, capped at 30s. Pure — no side effects.
 */
export function nextDelayMs(attempt: number): number {
  return Math.min(1000 * 2 ** attempt, 30000);
}
