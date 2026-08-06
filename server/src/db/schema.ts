import { sql } from 'drizzle-orm';
import { integer, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { nanoid } from 'nanoid';

/** Uploaded video library entries (probed via ffprobe on upload). */
export const videos = sqliteTable('videos', {
  id: text('id').primaryKey().$defaultFn(() => nanoid()),
  originalName: text('original_name').notNull(),
  storedPath: text('stored_path').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  durationSec: real('duration_sec').notNull(),
  videoCodec: text('video_codec').notNull(),
  audioCodec: text('audio_codec'),
  width: integer('width').notNull(),
  height: integer('height').notNull(),
  fps: real('fps').notNull(),
  bitrateKbps: integer('bitrate_kbps').notNull(),
  createdAt: integer('created_at')
    .notNull()
    .default(sql`(unixepoch('subsec') * 1000)`),
});

/** Simulated camera streams — either backed by a library video or an external RTSP publisher. */
export const streams = sqliteTable('streams', {
  id: text('id').primaryKey().$defaultFn(() => nanoid()),
  name: text('name').notNull(),
  path: text('path').notNull().unique(),
  sourceType: text('source_type', { enum: ['file', 'external'] }).notNull(),
  videoId: text('video_id').references(() => videos.id),
  mode: text('mode', { enum: ['copy', 'transcode'] })
    .notNull()
    .default('copy'),
  videoCodec: text('video_codec', { enum: ['h264', 'h265'] }),
  fps: real('fps'),
  bitrateKbps: integer('bitrate_kbps'),
  width: integer('width'),
  height: integer('height'),
  gop: integer('gop'),
  preset: text('preset'),
  audioMode: text('audio_mode', { enum: ['copy', 'aac', 'none'] })
    .notNull()
    .default('copy'),
  audioBitrateKbps: integer('audio_bitrate_kbps'),
  loop: integer('loop', { mode: 'boolean' }).notNull().default(true),
  /** File streams only: ffmpeg is spawned by MediaMTX (native runOnDemand) when the first viewer connects, stopped after a grace period once the last one leaves. */
  runOnDemand: integer('run_on_demand', { mode: 'boolean' }).notNull().default(false),
  /** Opt-in: publish a second WebRTC-friendly `{path}-preview` (H.264 baseline, no B-frames, video-only) for the browser preview; the primary path is untouched. */
  whepPreviewTranscode: integer('whep_preview_transcode', { mode: 'boolean' }).notNull().default(false),
  publishUser: text('publish_user'),
  publishPass: text('publish_pass'),
  desiredState: text('desired_state', { enum: ['running', 'stopped'] })
    .notNull()
    .default('stopped'),
  createdAt: integer('created_at')
    .notNull()
    .default(sql`(unixepoch('subsec') * 1000)`),
  updatedAt: integer('updated_at')
    .notNull()
    .default(sql`(unixepoch('subsec') * 1000)`),
});

/** Rolling event log per stream (start/stop/error/ffmpeg stderr excerpts) — pruned to last 500 per stream. */
export const streamEvents = sqliteTable('stream_events', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  streamId: text('stream_id')
    .notNull()
    .references(() => streams.id, { onDelete: 'cascade' }),
  ts: integer('ts')
    .notNull()
    .default(sql`(unixepoch('subsec') * 1000)`),
  level: text('level', { enum: ['info', 'warn', 'error', 'ok'] }).notNull(),
  message: text('message').notNull(),
});

export type Video = typeof videos.$inferSelect;
export type NewVideo = typeof videos.$inferInsert;
export type Stream = typeof streams.$inferSelect;
export type NewStream = typeof streams.$inferInsert;
export type StreamEvent = typeof streamEvents.$inferSelect;
export type NewStreamEvent = typeof streamEvents.$inferInsert;
