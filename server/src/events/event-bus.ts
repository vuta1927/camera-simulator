import { EventEmitter } from 'node:events';
import type { RuntimeDto } from '@shared/stream-types';
import type { StreamEventPayload } from '@shared/sse-types';

/** All events the app pushes internally; SSE routes are the primary subscriber. */
export interface EventBusEvents {
  'stream-event': [payload: StreamEventPayload];
  'stream-state': [runtime: RuntimeDto];
  system: [payload: { mediamtx: 'up' | 'down' }];
  /** Emitted by ffmpeg-process-manager when a file stream ends naturally (exit 0, loop off) — no restart. */
  'natural-stop': [payload: { streamId: string }];
}

class TypedEventBus extends EventEmitter {
  override emit<K extends keyof EventBusEvents>(event: K, ...args: EventBusEvents[K]): boolean {
    return super.emit(event, ...args);
  }

  override on<K extends keyof EventBusEvents>(event: K, listener: (...args: EventBusEvents[K]) => void): this {
    return super.on(event, listener);
  }

  override off<K extends keyof EventBusEvents>(event: K, listener: (...args: EventBusEvents[K]) => void): this {
    return super.off(event, listener);
  }
}

/** Singleton bus. Listener cap raised above Node's default 10 — one SSE client = 3 listeners. */
export const eventBus = new TypedEventBus();
eventBus.setMaxListeners(100);
