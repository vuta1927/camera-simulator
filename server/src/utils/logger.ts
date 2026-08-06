/** Minimal leveled console logger with prefix support (e.g. `[mediamtx]` child loggers). */

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface Logger {
  debug(message: string, ...args: unknown[]): void;
  info(message: string, ...args: unknown[]): void;
  warn(message: string, ...args: unknown[]): void;
  error(message: string, ...args: unknown[]): void;
  child(prefix: string): Logger;
}

function timestamp(): string {
  return new Date().toISOString().slice(11, 23); // HH:MM:SS.mmm
}

function write(level: LogLevel, prefix: string, message: string, args: unknown[]): void {
  const line = `${timestamp()} ${level.toUpperCase().padEnd(5)} ${prefix}${message}`;
  const consoleFn = level === 'error' ? console.error : level === 'warn' ? console.warn : console.log;
  consoleFn(line, ...args);
}

function createLogger(prefix: string): Logger {
  return {
    debug: (message, ...args) => write('debug', prefix, message, args),
    info: (message, ...args) => write('info', prefix, message, args),
    warn: (message, ...args) => write('warn', prefix, message, args),
    error: (message, ...args) => write('error', prefix, message, args),
    child: (childPrefix) => createLogger(`${prefix}${childPrefix} `),
  };
}

export const logger = createLogger('');
