import { describe, expect, it } from 'vitest';
import { MAX_RETRIES, nextDelayMs } from '../../src/utils/backoff';

describe('nextDelayMs', () => {
  it('doubles per attempt: 1s, 2s, 4s, 8s, 16s', () => {
    expect(nextDelayMs(0)).toBe(1000);
    expect(nextDelayMs(1)).toBe(2000);
    expect(nextDelayMs(2)).toBe(4000);
    expect(nextDelayMs(3)).toBe(8000);
    expect(nextDelayMs(4)).toBe(16000);
  });

  it('caps at 30s', () => {
    expect(nextDelayMs(5)).toBe(30000);
    expect(nextDelayMs(10)).toBe(30000);
    expect(nextDelayMs(100)).toBe(30000);
  });

  it('MAX_RETRIES is 5', () => {
    expect(MAX_RETRIES).toBe(5);
  });
});
