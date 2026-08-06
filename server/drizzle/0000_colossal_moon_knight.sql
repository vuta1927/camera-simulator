CREATE TABLE `stream_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`stream_id` text NOT NULL,
	`ts` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	`level` text NOT NULL,
	`message` text NOT NULL,
	FOREIGN KEY (`stream_id`) REFERENCES `streams`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `streams` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`path` text NOT NULL,
	`source_type` text NOT NULL,
	`video_id` text,
	`mode` text DEFAULT 'copy' NOT NULL,
	`video_codec` text,
	`fps` real,
	`bitrate_kbps` integer,
	`width` integer,
	`height` integer,
	`gop` integer,
	`preset` text,
	`audio_mode` text DEFAULT 'copy' NOT NULL,
	`audio_bitrate_kbps` integer,
	`loop` integer DEFAULT true NOT NULL,
	`publish_user` text,
	`publish_pass` text,
	`desired_state` text DEFAULT 'stopped' NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`video_id`) REFERENCES `videos`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `streams_path_unique` ON `streams` (`path`);--> statement-breakpoint
CREATE TABLE `videos` (
	`id` text PRIMARY KEY NOT NULL,
	`original_name` text NOT NULL,
	`stored_path` text NOT NULL,
	`size_bytes` integer NOT NULL,
	`duration_sec` real NOT NULL,
	`video_codec` text NOT NULL,
	`audio_codec` text,
	`width` integer NOT NULL,
	`height` integer NOT NULL,
	`fps` real NOT NULL,
	`bitrate_kbps` integer NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL
);
