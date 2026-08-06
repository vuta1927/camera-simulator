import { describe, expect, it } from 'vitest';
import { parseFrameRate } from '../../src/media/ffprobe-metadata';

describe('parseFrameRate', () => {
  it('parses a fractional NTSC rate', () => {
    expect(parseFrameRate('30000/1001')).toBeCloseTo(29.97, 2);
  });

  it('parses a whole-number rate', () => {
    expect(parseFrameRate('25/1')).toBe(25);
  });

  it('returns 0 for 0/0 (division-by-zero guard)', () => {
    expect(parseFrameRate('0/0')).toBe(0);
  });

  it('returns 0 for undefined input', () => {
    expect(parseFrameRate(undefined)).toBe(0);
  });

  it('returns 0 for a malformed string', () => {
    expect(parseFrameRate('not-a-rate')).toBe(0);
  });

  it('treats a bare numerator (no slash) as denominator 1', () => {
    expect(parseFrameRate('24')).toBe(24);
  });
});
