import { describe, expect, it } from 'vitest';
import { classifyStderrLine } from '../../src/streams/stderr-classifier';

describe('classifyStderrLine', () => {
  it('classifies error-keyword lines as error', () => {
    expect(classifyStderrLine('Connection refused')).toBe('error');
    expect(classifyStderrLine('[rtsp @ 0x1] Invalid data found')).toBe('error');
    expect(classifyStderrLine('No such file or directory')).toBe('error');
  });

  it('classifies warn-keyword lines as warn', () => {
    expect(classifyStderrLine('Application provided non-monotonous dts to muxer')).toBe('warn');
    expect(classifyStderrLine('deprecated pixel format used')).toBe('warn');
  });

  it('returns null for routine/noise lines', () => {
    expect(classifyStderrLine('frame=  100 fps=25 q=23.0 size=512kB time=00:00:04.00 bitrate=1024kbits/s')).toBeNull();
    expect(classifyStderrLine('')).toBeNull();
  });

  it('error keywords take precedence over warn keywords in the same line', () => {
    expect(classifyStderrLine('warn: connection refused, retrying')).toBe('error');
  });
});
