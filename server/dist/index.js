"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __esm = (fn, res, err) => function __init() {
  if (err) throw err[0];
  try {
    return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
  } catch (e) {
    throw err = [e], e;
  }
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc2) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc2 = __getOwnPropDesc(from, key)) || desc2.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// src/config/env.ts
function findRepoRoot(startDir) {
  let dir = startDir;
  for (let i = 0; i < 10; i += 1) {
    const pkgPath = import_node_path.default.join(dir, "package.json");
    if (import_node_fs.default.existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(import_node_fs.default.readFileSync(pkgPath, "utf-8"));
        if (Array.isArray(pkg.workspaces)) return dir;
      } catch {
      }
    }
    const parent = import_node_path.default.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  throw new Error(`Could not locate the monorepo root (workspaces package.json) starting from ${startDir}`);
}
function loadEnv() {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => `  - ${issue.path.join(".") || "(root)"}: ${issue.message}`).join("\n");
    throw new Error(`Invalid environment configuration:
${issues}`);
  }
  return parsed.data;
}
var import_node_fs, import_node_path, import_zod, REPO_ROOT, envSchema, raw, dataDir, env;
var init_env = __esm({
  "src/config/env.ts"() {
    "use strict";
    import_node_fs = __toESM(require("node:fs"));
    import_node_path = __toESM(require("node:path"));
    import_zod = require("zod");
    REPO_ROOT = findRepoRoot(__dirname);
    envSchema = import_zod.z.object({
      PORT: import_zod.z.coerce.number().int().positive().default(3e3),
      HOST: import_zod.z.string().min(1).default("0.0.0.0"),
      PUBLIC_HOST: import_zod.z.string().min(1).default("127.0.0.1"),
      NODE_ENV: import_zod.z.enum(["development", "production", "test"]).default("development"),
      RTSP_PORT: import_zod.z.coerce.number().int().positive().default(8554),
      MEDIAMTX_API_PORT: import_zod.z.coerce.number().int().positive().default(9997),
      WEBRTC_PORT: import_zod.z.coerce.number().int().positive().default(8889),
      MEDIAMTX_PATH: import_zod.z.string().optional(),
      /** `1` (default): this process spawns/supervises its own mediamtx binary (native dev). `0`: mediamtx runs as a separate process/service (Docker Compose) — no spawn, no config file write; `MEDIAMTX_API_URL` must point at it. */
      MEDIAMTX_MANAGED: import_zod.z.enum(["0", "1"]).default("1"),
      /** Full base URL override for the MediaMTX Control API, used only when `MEDIAMTX_MANAGED=0` (e.g. `http://mediamtx:9997` inside Docker Compose). Ignored in managed mode, which always targets `127.0.0.1:MEDIAMTX_API_PORT`. */
      MEDIAMTX_API_URL: import_zod.z.string().url().optional(),
      /** `1` enables the same-origin `/whep/*` reverse proxy (CORS fallback for the WebRTC preview). */
      WHEP_PROXY: import_zod.z.enum(["0", "1"]).default("0"),
      FFMPEG_PATH: import_zod.z.string().optional(),
      FFPROBE_PATH: import_zod.z.string().optional(),
      DATA_DIR: import_zod.z.string().min(1).default("./data"),
      MAX_UPLOAD_BYTES: import_zod.z.coerce.number().int().positive().default(2147483648),
      MAX_CONCURRENT_TRANSCODES: import_zod.z.coerce.number().int().positive().default(4),
      POLL_INTERVAL_MS: import_zod.z.coerce.number().int().positive().default(1e3)
    });
    raw = loadEnv();
    dataDir = import_node_path.default.resolve(REPO_ROOT, raw.DATA_DIR);
    env = {
      ...raw,
      repoRoot: REPO_ROOT,
      dataDir,
      uploadsDir: import_node_path.default.join(dataDir, "uploads"),
      dbPath: import_node_path.default.join(dataDir, "app.db"),
      mediamtxConfigPath: import_node_path.default.join(dataDir, "mediamtx.yml"),
      binDir: import_node_path.default.join(REPO_ROOT, "bin")
    };
  }
});

// src/utils/logger.ts
function timestamp() {
  return (/* @__PURE__ */ new Date()).toISOString().slice(11, 23);
}
function write(level, prefix, message, args) {
  const line = `${timestamp()} ${level.toUpperCase().padEnd(5)} ${prefix}${message}`;
  const consoleFn = level === "error" ? console.error : level === "warn" ? console.warn : console.log;
  consoleFn(line, ...args);
}
function createLogger(prefix) {
  return {
    debug: (message, ...args) => write("debug", prefix, message, args),
    info: (message, ...args) => write("info", prefix, message, args),
    warn: (message, ...args) => write("warn", prefix, message, args),
    error: (message, ...args) => write("error", prefix, message, args),
    child: (childPrefix) => createLogger(`${prefix}${childPrefix} `)
  };
}
var logger;
var init_logger = __esm({
  "src/utils/logger.ts"() {
    "use strict";
    logger = createLogger("");
  }
});

// src/db/schema.ts
var schema_exports = {};
__export(schema_exports, {
  streamEvents: () => streamEvents,
  streams: () => streams,
  videos: () => videos
});
var import_drizzle_orm, import_sqlite_core, import_nanoid, videos, streams, streamEvents;
var init_schema = __esm({
  "src/db/schema.ts"() {
    "use strict";
    import_drizzle_orm = require("drizzle-orm");
    import_sqlite_core = require("drizzle-orm/sqlite-core");
    import_nanoid = require("nanoid");
    videos = (0, import_sqlite_core.sqliteTable)("videos", {
      id: (0, import_sqlite_core.text)("id").primaryKey().$defaultFn(() => (0, import_nanoid.nanoid)()),
      originalName: (0, import_sqlite_core.text)("original_name").notNull(),
      storedPath: (0, import_sqlite_core.text)("stored_path").notNull(),
      sizeBytes: (0, import_sqlite_core.integer)("size_bytes").notNull(),
      durationSec: (0, import_sqlite_core.real)("duration_sec").notNull(),
      videoCodec: (0, import_sqlite_core.text)("video_codec").notNull(),
      audioCodec: (0, import_sqlite_core.text)("audio_codec"),
      width: (0, import_sqlite_core.integer)("width").notNull(),
      height: (0, import_sqlite_core.integer)("height").notNull(),
      fps: (0, import_sqlite_core.real)("fps").notNull(),
      bitrateKbps: (0, import_sqlite_core.integer)("bitrate_kbps").notNull(),
      createdAt: (0, import_sqlite_core.integer)("created_at").notNull().default(import_drizzle_orm.sql`(unixepoch('subsec') * 1000)`)
    });
    streams = (0, import_sqlite_core.sqliteTable)("streams", {
      id: (0, import_sqlite_core.text)("id").primaryKey().$defaultFn(() => (0, import_nanoid.nanoid)()),
      name: (0, import_sqlite_core.text)("name").notNull(),
      path: (0, import_sqlite_core.text)("path").notNull().unique(),
      sourceType: (0, import_sqlite_core.text)("source_type", { enum: ["file", "external"] }).notNull(),
      videoId: (0, import_sqlite_core.text)("video_id").references(() => videos.id),
      mode: (0, import_sqlite_core.text)("mode", { enum: ["copy", "transcode"] }).notNull().default("copy"),
      videoCodec: (0, import_sqlite_core.text)("video_codec", { enum: ["h264", "h265"] }),
      fps: (0, import_sqlite_core.real)("fps"),
      bitrateKbps: (0, import_sqlite_core.integer)("bitrate_kbps"),
      width: (0, import_sqlite_core.integer)("width"),
      height: (0, import_sqlite_core.integer)("height"),
      gop: (0, import_sqlite_core.integer)("gop"),
      preset: (0, import_sqlite_core.text)("preset"),
      audioMode: (0, import_sqlite_core.text)("audio_mode", { enum: ["copy", "aac", "none"] }).notNull().default("copy"),
      audioBitrateKbps: (0, import_sqlite_core.integer)("audio_bitrate_kbps"),
      loop: (0, import_sqlite_core.integer)("loop", { mode: "boolean" }).notNull().default(true),
      publishUser: (0, import_sqlite_core.text)("publish_user"),
      publishPass: (0, import_sqlite_core.text)("publish_pass"),
      desiredState: (0, import_sqlite_core.text)("desired_state", { enum: ["running", "stopped"] }).notNull().default("stopped"),
      createdAt: (0, import_sqlite_core.integer)("created_at").notNull().default(import_drizzle_orm.sql`(unixepoch('subsec') * 1000)`),
      updatedAt: (0, import_sqlite_core.integer)("updated_at").notNull().default(import_drizzle_orm.sql`(unixepoch('subsec') * 1000)`)
    });
    streamEvents = (0, import_sqlite_core.sqliteTable)("stream_events", {
      id: (0, import_sqlite_core.integer)("id").primaryKey({ autoIncrement: true }),
      streamId: (0, import_sqlite_core.text)("stream_id").notNull().references(() => streams.id, { onDelete: "cascade" }),
      ts: (0, import_sqlite_core.integer)("ts").notNull().default(import_drizzle_orm.sql`(unixepoch('subsec') * 1000)`),
      level: (0, import_sqlite_core.text)("level", { enum: ["info", "warn", "error", "ok"] }).notNull(),
      message: (0, import_sqlite_core.text)("message").notNull()
    });
  }
});

// src/db/client.ts
function ensureDataDirs() {
  import_node_fs2.default.mkdirSync(env.dataDir, { recursive: true });
  import_node_fs2.default.mkdirSync(env.uploadsDir, { recursive: true });
}
var import_node_fs2, import_node_path2, import_better_sqlite3, import_better_sqlite32, log, sqlite, db;
var init_client = __esm({
  "src/db/client.ts"() {
    "use strict";
    import_node_fs2 = __toESM(require("node:fs"));
    import_node_path2 = __toESM(require("node:path"));
    import_better_sqlite3 = __toESM(require("better-sqlite3"));
    import_better_sqlite32 = require("drizzle-orm/better-sqlite3");
    init_env();
    init_logger();
    init_schema();
    log = logger.child("[db]");
    ensureDataDirs();
    sqlite = new import_better_sqlite3.default(env.dbPath);
    sqlite.pragma("journal_mode = WAL");
    sqlite.pragma("foreign_keys = ON");
    log.info(`opened ${import_node_path2.default.relative(env.repoRoot, env.dbPath)}`);
    db = (0, import_better_sqlite32.drizzle)(sqlite, { schema: schema_exports });
  }
});

// src/utils/backoff.ts
function nextDelayMs(attempt) {
  return Math.min(1e3 * 2 ** attempt, 3e4);
}
var MAX_RETRIES;
var init_backoff = __esm({
  "src/utils/backoff.ts"() {
    "use strict";
    MAX_RETRIES = 5;
  }
});

// src/streams/stream-runtime-registry.ts
function createDefaultRuntimeState(streamId) {
  return {
    streamId,
    pid: null,
    retries: 0,
    startedAt: null,
    lastExitCode: null,
    lastError: null,
    readers: 0,
    ready: false,
    ffmpegHealthySince: null,
    registerFailed: false,
    mediamtxDown: false
  };
}
function getRuntime(streamId) {
  return runtimes.get(streamId);
}
function ensureRuntime(streamId) {
  let rt = runtimes.get(streamId);
  if (!rt) {
    rt = createDefaultRuntimeState(streamId);
    runtimes.set(streamId, rt);
  }
  return rt;
}
function patchRuntime(streamId, patch) {
  const rt = ensureRuntime(streamId);
  Object.assign(rt, patch);
  return rt;
}
function removeRuntime(streamId) {
  runtimes.delete(streamId);
}
function deriveStatus(runtime, stream, now) {
  const rt = runtime ?? createDefaultRuntimeState("");
  if (stream.desiredState === "stopped") return "STOPPED";
  if (rt.mediamtxDown) return "ERROR";
  if (stream.sourceType === "external") {
    if (rt.registerFailed) return "ERROR";
    return rt.ready ? "RUNNING" : "WAITING";
  }
  if (rt.pid === null) {
    if (rt.retries > MAX_RETRIES) return "ERROR";
    if (rt.lastExitCode === 0 && !stream.loop) return "STOPPED";
    return "STARTING";
  }
  if (rt.ready) return "RUNNING";
  const spawnedAt = rt.startedAt ?? now;
  return now - spawnedAt > STARTING_GRACE_MS ? "ERROR" : "STARTING";
}
function toRuntimeDto(streamId, runtime, stream, now) {
  const rt = runtime ?? createDefaultRuntimeState(streamId);
  return {
    id: streamId,
    status: deriveStatus(runtime, stream, now),
    readers: rt.readers,
    pid: rt.pid,
    retries: rt.retries,
    startedAt: rt.startedAt,
    lastExitCode: rt.lastExitCode,
    lastError: rt.lastError
  };
}
var STARTING_GRACE_MS, runtimes;
var init_stream_runtime_registry = __esm({
  "src/streams/stream-runtime-registry.ts"() {
    "use strict";
    init_backoff();
    STARTING_GRACE_MS = 2e4;
    runtimes = /* @__PURE__ */ new Map();
  }
});

// src/events/event-bus.ts
var import_node_events, TypedEventBus, eventBus;
var init_event_bus = __esm({
  "src/events/event-bus.ts"() {
    "use strict";
    import_node_events = require("node:events");
    TypedEventBus = class extends import_node_events.EventEmitter {
      emit(event, ...args) {
        return super.emit(event, ...args);
      }
      on(event, listener) {
        return super.on(event, listener);
      }
      off(event, listener) {
        return super.off(event, listener);
      }
    };
    eventBus = new TypedEventBus();
    eventBus.setMaxListeners(100);
  }
});

// src/events/stream-event-log.ts
function append(streamId, level, message) {
  const payload = { streamId, ts: Date.now(), level, message };
  const ring = rings.get(streamId) ?? [];
  ring.push(payload);
  if (ring.length > RING_SIZE) ring.shift();
  rings.set(streamId, ring);
  db.insert(streamEvents).values(payload).run();
  prune(streamId);
  eventBus.emit("stream-event", payload);
}
function recent(streamId, limit = 200) {
  const ring = rings.get(streamId);
  if (ring && ring.length > 0) return ring.slice(-limit);
  const rows = db.select().from(streamEvents).where((0, import_drizzle_orm2.eq)(streamEvents.streamId, streamId)).orderBy((0, import_drizzle_orm2.desc)(streamEvents.ts)).limit(limit).all();
  return rows.reverse().map((r) => ({ streamId: r.streamId, ts: r.ts, level: r.level, message: r.message }));
}
function prune(streamId) {
  const rows = db.select({ id: streamEvents.id }).from(streamEvents).where((0, import_drizzle_orm2.eq)(streamEvents.streamId, streamId)).orderBy((0, import_drizzle_orm2.desc)(streamEvents.ts)).all();
  if (rows.length <= RING_SIZE) return;
  const staleIds = rows.slice(RING_SIZE).map((r) => r.id);
  db.delete(streamEvents).where((0, import_drizzle_orm2.inArray)(streamEvents.id, staleIds)).run();
}
var import_drizzle_orm2, RING_SIZE, rings;
var init_stream_event_log = __esm({
  "src/events/stream-event-log.ts"() {
    "use strict";
    import_drizzle_orm2 = require("drizzle-orm");
    init_client();
    init_schema();
    init_event_bus();
    RING_SIZE = 500;
    rings = /* @__PURE__ */ new Map();
  }
});

// src/utils/http-errors.ts
var AppError;
var init_http_errors = __esm({
  "src/utils/http-errors.ts"() {
    "use strict";
    AppError = class extends Error {
      code;
      statusCode;
      details;
      constructor(code, statusCode, message, details) {
        super(message);
        this.name = "AppError";
        this.code = code;
        this.statusCode = statusCode;
        this.details = details;
      }
    };
  }
});

// src/mediamtx/control-api-client.ts
function baseUrl() {
  if (env.MEDIAMTX_MANAGED === "0" && env.MEDIAMTX_API_URL) return env.MEDIAMTX_API_URL;
  return `http://127.0.0.1:${env.MEDIAMTX_API_PORT}`;
}
function safeJsonParse(text2) {
  try {
    return JSON.parse(text2);
  } catch {
    return text2;
  }
}
async function request(method, urlPath, body) {
  let res;
  try {
    res = await fetch(`${baseUrl()}${urlPath}`, {
      method,
      headers: body !== void 0 ? { "content-type": "application/json" } : void 0,
      body: body !== void 0 ? JSON.stringify(body) : void 0,
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
  } catch (err) {
    throw new MediamtxUnavailableError(err);
  }
  const text2 = await res.text();
  return { status: res.status, json: text2.length > 0 ? safeJsonParse(text2) : null };
}
async function listPaths() {
  const { status, json } = await request("GET", "/v3/paths/list");
  if (status !== 200) throw new MediamtxApiError(status, json, `listPaths failed with status ${status}`);
  return json.items ?? [];
}
async function getPathConfig(name) {
  const { status, json } = await request("GET", `/v3/config/paths/get/${encodeURIComponent(name)}`);
  if (status === 404) return null;
  if (status !== 200) throw new MediamtxApiError(status, json, `getPathConfig(${name}) failed with status ${status}`);
  return json;
}
async function addPath(name, conf) {
  const { status, json } = await request("POST", `/v3/config/paths/add/${encodeURIComponent(name)}`, conf);
  if (status === 200) return;
  if (status === 400) {
    const existing = await getPathConfig(name);
    if (existing !== null) return;
  }
  throw new MediamtxApiError(status, json, `addPath(${name}) failed with status ${status}`);
}
async function deletePath(name) {
  const { status, json } = await request("DELETE", `/v3/config/paths/delete/${encodeURIComponent(name)}`);
  if (status === 200 || status === 404) return;
  throw new MediamtxApiError(status, json, `deletePath(${name}) failed with status ${status}`);
}
async function patchGlobal(conf) {
  const { status, json } = await request("PATCH", "/v3/config/global/patch", conf);
  if (status !== 200) throw new MediamtxApiError(status, json, `patchGlobal failed with status ${status}`);
}
var TIMEOUT_MS, MediamtxUnavailableError, MediamtxApiError;
var init_control_api_client = __esm({
  "src/mediamtx/control-api-client.ts"() {
    "use strict";
    init_env();
    TIMEOUT_MS = 3e3;
    MediamtxUnavailableError = class extends Error {
      constructor(cause) {
        super(`MediaMTX control API unavailable: ${cause instanceof Error ? cause.message : String(cause)}`);
        this.name = "MediamtxUnavailableError";
      }
    };
    MediamtxApiError = class extends Error {
      status;
      body;
      constructor(status, body, message) {
        super(message);
        this.name = "MediamtxApiError";
        this.status = status;
        this.body = body;
      }
    };
  }
});

// src/media/ffmpeg-binaries.ts
function resolveFfmpegPath() {
  if (env.FFMPEG_PATH) return env.FFMPEG_PATH;
  if (!import_ffmpeg_static.default) throw new Error("ffmpeg-static did not resolve a binary path for this platform");
  return import_ffmpeg_static.default;
}
function resolveFfprobePath() {
  if (env.FFPROBE_PATH) return env.FFPROBE_PATH;
  return import_ffprobe_static.default.path;
}
function checkBinary(binPath) {
  try {
    const output = (0, import_node_child_process.execFileSync)(binPath, ["-version"], { encoding: "utf-8", windowsHide: true });
    const version = output.split("\n")[0]?.trim() ?? null;
    return { path: binPath, ok: true, version, error: null };
  } catch (err) {
    return { path: binPath, ok: false, version: null, error: err instanceof Error ? err.message : String(err) };
  }
}
function verifyBinaries() {
  if (cached) return cached;
  const ffmpegPath = resolveFfmpegPath();
  const ffprobePath = resolveFfprobePath();
  const ffmpeg = checkBinary(ffmpegPath);
  const ffprobe = checkBinary(ffprobePath);
  if (!ffmpeg.ok) log2.error(`ffmpeg verification failed at "${ffmpegPath}": ${ffmpeg.error}`);
  if (!ffprobe.ok) log2.error(`ffprobe verification failed at "${ffprobePath}": ${ffprobe.error}`);
  if (ffmpeg.ok && ffprobe.ok) log2.info(`verified ffmpeg (${ffmpeg.version}) and ffprobe (${ffprobe.version})`);
  cached = { ffmpeg, ffprobe };
  return cached;
}
var import_node_child_process, import_ffmpeg_static, import_ffprobe_static, log2, cached;
var init_ffmpeg_binaries = __esm({
  "src/media/ffmpeg-binaries.ts"() {
    "use strict";
    import_node_child_process = require("node:child_process");
    import_ffmpeg_static = __toESM(require("ffmpeg-static"));
    import_ffprobe_static = __toESM(require("ffprobe-static"));
    init_env();
    init_logger();
    log2 = logger.child("[ffmpeg]");
    cached = null;
  }
});

// src/utils/process-kill.ts
function registerChild(pid) {
  registeredPids.add(pid);
}
function unregisterChild(pid) {
  registeredPids.delete(pid);
}
async function killAllRegistered() {
  const pids = [...registeredPids];
  await Promise.all(pids.map((pid) => killTree(pid).catch((err) => log3.warn(`failed to kill pid ${pid}: ${String(err)}`))));
  registeredPids.clear();
}
function killTree(pid) {
  if (process.platform === "win32") {
    return new Promise((resolve) => {
      const tk = (0, import_node_child_process2.spawn)("taskkill", ["/PID", String(pid), "/T", "/F"], { windowsHide: true });
      tk.on("exit", () => resolve());
      tk.on("error", (err) => {
        log3.warn(`taskkill failed for pid ${pid}: ${String(err)}`);
        resolve();
      });
    });
  }
  return new Promise((resolve) => {
    try {
      process.kill(-pid, "SIGINT");
    } catch (err) {
      log3.warn(`SIGINT failed for pgid ${pid}: ${String(err)}`);
      resolve();
      return;
    }
    const timer2 = setTimeout(() => {
      try {
        process.kill(-pid, "SIGKILL");
      } catch {
      }
      resolve();
    }, 5e3);
    timer2.unref();
  });
}
var import_node_child_process2, log3, registeredPids;
var init_process_kill = __esm({
  "src/utils/process-kill.ts"() {
    "use strict";
    import_node_child_process2 = require("node:child_process");
    init_logger();
    log3 = logger.child("[process-kill]");
    registeredPids = /* @__PURE__ */ new Set();
  }
});

// src/streams/ffmpeg-args-builder.ts
function buildFfmpegArgs({ stream, inputPath, rtspUrl, sourceWidth, sourceHeight }) {
  const args = ["-hide_banner", "-loglevel", "warning", "-nostdin", "-re"];
  if (stream.loop) args.push("-stream_loop", "-1");
  args.push("-i", inputPath);
  if (stream.mode === "copy") {
    args.push("-c:v", "copy");
  } else {
    const codec = stream.videoCodec === "h265" ? "libx265" : "libx264";
    const bitrateKbps = stream.bitrateKbps ?? DEFAULT_BITRATE_KBPS;
    const fps = stream.fps ?? DEFAULT_FPS;
    const gop = stream.gop ?? DEFAULT_GOP;
    const preset = stream.preset ?? DEFAULT_PRESET;
    args.push("-c:v", codec, "-preset", preset, "-tune", "zerolatency");
    args.push("-b:v", `${bitrateKbps}k`, "-maxrate", `${bitrateKbps}k`, "-bufsize", `${bitrateKbps * 2}k`);
    args.push("-r", String(fps), "-g", String(gop));
    const targetsSourceResolution = stream.width === sourceWidth && stream.height === sourceHeight;
    if (stream.width != null && stream.height != null && !targetsSourceResolution) {
      args.push("-vf", `scale=${stream.width}:${stream.height}`);
    }
    args.push("-pix_fmt", "yuv420p");
  }
  if (stream.audioMode === "copy") {
    args.push("-c:a", "copy");
  } else if (stream.audioMode === "aac") {
    const audioBitrateKbps = stream.audioBitrateKbps ?? DEFAULT_AUDIO_BITRATE_KBPS;
    args.push("-c:a", "aac", "-b:a", `${audioBitrateKbps}k`, "-ac", "2");
  } else {
    args.push("-an");
  }
  args.push("-rtsp_transport", "tcp", "-f", "rtsp", rtspUrl);
  return args;
}
var DEFAULT_BITRATE_KBPS, DEFAULT_FPS, DEFAULT_GOP, DEFAULT_PRESET, DEFAULT_AUDIO_BITRATE_KBPS;
var init_ffmpeg_args_builder = __esm({
  "src/streams/ffmpeg-args-builder.ts"() {
    "use strict";
    DEFAULT_BITRATE_KBPS = 2500;
    DEFAULT_FPS = 25;
    DEFAULT_GOP = 50;
    DEFAULT_PRESET = "veryfast";
    DEFAULT_AUDIO_BITRATE_KBPS = 128;
  }
});

// src/streams/ffmpeg-exit-handler.ts
function handleExit(entry, code, spawnErrorMessage, respawn) {
  if (entry.healthTimer) {
    clearTimeout(entry.healthTimer);
    entry.healthTimer = null;
  }
  patchRuntime(entry.streamId, { pid: null, lastExitCode: code, ready: false, lastError: spawnErrorMessage });
  if (entry.manualStop) {
    append(entry.streamId, "info", "Stream stopped");
    return;
  }
  if (code === 0 && !entry.stream.loop) {
    append(entry.streamId, "info", "Stream ended (end of file, loop disabled)");
    eventBus.emit("natural-stop", { streamId: entry.streamId });
    return;
  }
  const retries = (getRuntime(entry.streamId)?.retries ?? 0) + 1;
  patchRuntime(entry.streamId, { retries });
  if (retries > MAX_RETRIES) {
    append(entry.streamId, "error", `Exceeded max restart attempts (${MAX_RETRIES}); giving up`);
    return;
  }
  const delay = nextDelayMs(retries - 1);
  append(
    entry.streamId,
    "warn",
    `ffmpeg exited (code ${code ?? "spawn error"}); restarting in ${delay}ms (attempt ${retries}/${MAX_RETRIES})`
  );
  entry.restartTimer = setTimeout(() => {
    entry.restartTimer = null;
    respawn();
  }, delay);
}
var init_ffmpeg_exit_handler = __esm({
  "src/streams/ffmpeg-exit-handler.ts"() {
    "use strict";
    init_event_bus();
    init_stream_event_log();
    init_backoff();
    init_stream_runtime_registry();
  }
});

// src/streams/stderr-classifier.ts
function classifyStderrLine(line) {
  if (ERROR_PATTERN.test(line)) return "error";
  if (WARN_PATTERN.test(line)) return "warn";
  return null;
}
var ERROR_PATTERN, WARN_PATTERN;
var init_stderr_classifier = __esm({
  "src/streams/stderr-classifier.ts"() {
    "use strict";
    ERROR_PATTERN = /\b(error|failed|invalid|cannot|denied|no such file|connection refused)\b/i;
    WARN_PATTERN = /\b(warn|deprecated|discontinuity|non-monotonous|buffer)\b/i;
  }
});

// src/streams/ffmpeg-process-manager.ts
function isRunning(streamId) {
  return managed.get(streamId)?.proc != null;
}
function start(stream, inputPath) {
  if (isRunning(stream.id)) return;
  const entry = managed.get(stream.id) ?? {
    streamId: stream.id,
    stream,
    inputPath,
    proc: null,
    manualStop: false,
    restartTimer: null,
    healthTimer: null,
    stderrTail: []
  };
  entry.stream = stream;
  entry.inputPath = inputPath;
  entry.manualStop = false;
  if (entry.restartTimer) {
    clearTimeout(entry.restartTimer);
    entry.restartTimer = null;
  }
  managed.set(stream.id, entry);
  void spawnProcess(entry);
}
async function spawnProcess(entry) {
  try {
    await addPath(entry.stream.path, { source: "publisher" });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    log4.error(`failed to register path "${entry.stream.path}" before spawn: ${message}`);
    handleExit(entry, null, `path registration failed: ${message}`, () => void spawnProcess(entry));
    return;
  }
  if (entry.manualStop) return;
  const ffmpegPath = verifyBinaries().ffmpeg.path;
  const rtspUrl = `rtsp://127.0.0.1:${env.RTSP_PORT}/${entry.stream.path}`;
  const args = buildFfmpegArgs({ stream: entry.stream, inputPath: entry.inputPath, rtspUrl });
  const proc = spawnImpl(ffmpegPath, args, { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
  entry.proc = proc;
  if (proc.pid) registerChild(proc.pid);
  const startedAt = Date.now();
  patchRuntime(entry.streamId, { pid: proc.pid ?? null, startedAt, lastExitCode: null, ready: false });
  proc.stderr?.on("data", (buf) => {
    for (const line of buf.toString().split(/\r?\n/).filter(Boolean)) {
      entry.stderrTail.push(line);
      if (entry.stderrTail.length > STDERR_TAIL_LINES) entry.stderrTail.shift();
      const level = classifyStderrLine(line);
      if (level) append(entry.streamId, level, line);
    }
  });
  proc.on("error", (err) => {
    log4.error(`spawn error for ${entry.streamId}: ${String(err)}`);
    append(entry.streamId, "error", `Failed to start ffmpeg: ${err.message}`);
    entry.proc = null;
    handleExit(entry, null, err.message, () => void spawnProcess(entry));
  });
  proc.on("exit", (code) => {
    if (proc.pid) unregisterChild(proc.pid);
    entry.proc = null;
    handleExit(entry, code, null, () => void spawnProcess(entry));
  });
  if (entry.healthTimer) clearTimeout(entry.healthTimer);
  entry.healthTimer = setTimeout(() => {
    entry.healthTimer = null;
    if (entry.proc === proc) patchRuntime(entry.streamId, { retries: 0 });
  }, HEALTH_RESET_MS);
}
async function stop(streamId) {
  const entry = managed.get(streamId);
  if (!entry) {
    patchRuntime(streamId, { pid: null, ready: false });
    return;
  }
  entry.manualStop = true;
  if (entry.restartTimer) {
    clearTimeout(entry.restartTimer);
    entry.restartTimer = null;
  }
  if (entry.healthTimer) {
    clearTimeout(entry.healthTimer);
    entry.healthTimer = null;
  }
  const proc = entry.proc;
  if (proc?.pid) {
    const exited = new Promise((resolve) => proc.once("exit", () => resolve()));
    await killTree(proc.pid);
    await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, STOP_EXIT_WAIT_MS))]);
  }
  entry.proc = null;
  patchRuntime(streamId, { pid: null, ready: false });
}
async function stopAll() {
  await Promise.all([...managed.keys()].map((id) => stop(id)));
}
var import_node_child_process3, log4, HEALTH_RESET_MS, STDERR_TAIL_LINES, STOP_EXIT_WAIT_MS, managed, spawnImpl;
var init_ffmpeg_process_manager = __esm({
  "src/streams/ffmpeg-process-manager.ts"() {
    "use strict";
    import_node_child_process3 = require("node:child_process");
    init_env();
    init_stream_event_log();
    init_control_api_client();
    init_ffmpeg_binaries();
    init_logger();
    init_process_kill();
    init_ffmpeg_args_builder();
    init_ffmpeg_exit_handler();
    init_stream_runtime_registry();
    init_stderr_classifier();
    log4 = logger.child("[ffmpeg]");
    HEALTH_RESET_MS = 6e4;
    STDERR_TAIL_LINES = 100;
    STOP_EXIT_WAIT_MS = 5e3;
    managed = /* @__PURE__ */ new Map();
    spawnImpl = import_node_child_process3.spawn;
  }
});

// src/streams/external-path-manager.ts
async function registerExternalPath(stream) {
  try {
    await addPath(stream.path, { source: "publisher" });
    patchRuntime(stream.id, { registerFailed: false, startedAt: Date.now(), lastError: null });
    append(stream.id, "info", `Path "${stream.path}" registered on MediaMTX, awaiting publisher`);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    patchRuntime(stream.id, { registerFailed: true, lastError: message });
    append(stream.id, "error", `Failed to register path "${stream.path}": ${message}`);
    throw err;
  }
}
async function unregisterExternalPath(stream) {
  await deletePath(stream.path);
  patchRuntime(stream.id, { registerFailed: false, pid: null, ready: false, readers: 0 });
  append(stream.id, "info", `Path "${stream.path}" unregistered from MediaMTX`);
}
var init_external_path_manager = __esm({
  "src/streams/external-path-manager.ts"() {
    "use strict";
    init_stream_event_log();
    init_control_api_client();
    init_stream_runtime_registry();
  }
});

// src/streams/publish-auth-sync.ts
function escapeRegexLiteral(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function buildAuthInternalUsers(allPaths, authedStreams, apiMetricsIps = NATIVE_API_METRICS_IPS) {
  const authedPathSet = new Set(authedStreams.map((s) => s.path));
  const openPaths = allPaths.filter((p) => !authedPathSet.has(p));
  const permissions = [{ action: "read" }, { action: "playback" }];
  if (authedPathSet.size === 0) {
    permissions.push({ action: "publish" });
  } else if (openPaths.length > 0) {
    permissions.push({ action: "publish", path: `~^(${openPaths.map(escapeRegexLiteral).join("|")})$` });
  }
  const anyUser = { user: "any", pass: "", ips: [], permissions };
  const apiMetricsUser = {
    user: "any",
    pass: "",
    ips: apiMetricsIps,
    permissions: [{ action: "api" }, { action: "metrics" }, { action: "pprof" }]
  };
  const perStreamUsers = authedStreams.map((s) => ({
    user: s.publishUser,
    pass: s.publishPass,
    ips: [],
    permissions: [{ action: "publish", path: s.path }]
  }));
  return [anyUser, apiMetricsUser, ...perStreamUsers];
}
async function syncPublishAuth() {
  const rows = await db.select({ path: streams.path, publishUser: streams.publishUser, publishPass: streams.publishPass }).from(streams);
  const allPaths = rows.map((r) => r.path);
  const authedStreams = rows.filter((r) => r.publishUser !== null).map((r) => ({ path: r.path, publishUser: r.publishUser, publishPass: r.publishPass ?? "" }));
  const apiMetricsIps = env.MEDIAMTX_MANAGED === "0" ? [] : void 0;
  const authInternalUsers = buildAuthInternalUsers(allPaths, authedStreams, apiMetricsIps);
  try {
    await patchGlobal({ authInternalUsers });
  } catch (err) {
    log5.error(`failed to sync publish auth: ${String(err)}`);
    throw err;
  }
}
var log5, NATIVE_API_METRICS_IPS;
var init_publish_auth_sync = __esm({
  "src/streams/publish-auth-sync.ts"() {
    "use strict";
    init_env();
    init_client();
    init_schema();
    init_control_api_client();
    init_logger();
    log5 = logger.child("[publish-auth]");
    NATIVE_API_METRICS_IPS = ["127.0.0.1", "::1"];
  }
});

// src/streams/stream-validation.ts
function assertCopyCompatible(video) {
  const codec = video.videoCodec.toLowerCase();
  if (!COPY_COMPATIBLE_CODECS.has(codec)) {
    throw new AppError(
      "COPY_INCOMPATIBLE",
      400,
      `Copy mode requires an H.264/H.265 source (detected "${video.videoCodec}"). Use transcode mode instead.`,
      { videoCodec: video.videoCodec }
    );
  }
}
var import_zod2, PATH_RE, nameSchema, pathSchema, fileStreamSchema, externalStreamSchema, streamUnion, createStreamSchema, patchStreamSchema, COPY_COMPATIBLE_CODECS;
var init_stream_validation = __esm({
  "src/streams/stream-validation.ts"() {
    "use strict";
    import_zod2 = require("zod");
    init_http_errors();
    PATH_RE = /^[a-zA-Z0-9_-]{1,64}$/;
    nameSchema = import_zod2.z.string().trim().min(1).max(120);
    pathSchema = import_zod2.z.string().regex(PATH_RE, "Path must match ^[a-zA-Z0-9_-]{1,64}$");
    fileStreamSchema = import_zod2.z.object({
      sourceType: import_zod2.z.literal("file"),
      name: nameSchema,
      path: pathSchema,
      videoId: import_zod2.z.string().min(1),
      mode: import_zod2.z.enum(["copy", "transcode"]).default("copy"),
      videoCodec: import_zod2.z.enum(["h264", "h265"]).default("h264"),
      fps: import_zod2.z.number().positive().max(120).default(25),
      bitrateKbps: import_zod2.z.number().int().positive().default(2500),
      width: import_zod2.z.number().int().positive().optional(),
      height: import_zod2.z.number().int().positive().optional(),
      gop: import_zod2.z.number().int().positive().default(50),
      preset: import_zod2.z.string().min(1).default("veryfast"),
      audioMode: import_zod2.z.enum(["copy", "aac", "none"]).default("copy"),
      audioBitrateKbps: import_zod2.z.number().int().positive().optional(),
      loop: import_zod2.z.boolean().default(true)
    });
    externalStreamSchema = import_zod2.z.object({
      sourceType: import_zod2.z.literal("external"),
      name: nameSchema,
      path: pathSchema,
      publishUser: import_zod2.z.string().min(1).max(64).optional(),
      publishPass: import_zod2.z.string().min(1).max(200).optional()
    });
    streamUnion = import_zod2.z.discriminatedUnion("sourceType", [fileStreamSchema, externalStreamSchema]);
    createStreamSchema = streamUnion.superRefine((data, ctx) => {
      if (data.sourceType === "external" && data.publishUser === void 0 !== (data.publishPass === void 0)) {
        ctx.addIssue({
          code: "custom",
          message: "publishUser and publishPass must be provided together",
          path: ["publishPass"]
        });
      }
    });
    patchStreamSchema = import_zod2.z.object({
      name: nameSchema.optional(),
      path: pathSchema.optional(),
      videoId: import_zod2.z.string().min(1).optional(),
      mode: import_zod2.z.enum(["copy", "transcode"]).optional(),
      videoCodec: import_zod2.z.enum(["h264", "h265"]).optional(),
      fps: import_zod2.z.number().positive().max(120).optional(),
      bitrateKbps: import_zod2.z.number().int().positive().optional(),
      width: import_zod2.z.number().int().positive().optional(),
      height: import_zod2.z.number().int().positive().optional(),
      gop: import_zod2.z.number().int().positive().optional(),
      preset: import_zod2.z.string().min(1).optional(),
      audioMode: import_zod2.z.enum(["copy", "aac", "none"]).optional(),
      audioBitrateKbps: import_zod2.z.number().int().positive().optional(),
      loop: import_zod2.z.boolean().optional(),
      publishUser: import_zod2.z.string().min(1).max(64).optional(),
      publishPass: import_zod2.z.string().min(1).max(200).optional()
    }).refine((data) => data.publishUser === void 0 === (data.publishPass === void 0), {
      message: "publishUser and publishPass must be provided together",
      path: ["publishPass"]
    });
    COPY_COMPATIBLE_CODECS = /* @__PURE__ */ new Set(["h264", "hevc", "h265"]);
  }
});

// src/videos/video-service.ts
function toVideoDto(row, usedByStreamCount) {
  return {
    id: row.id,
    originalName: row.originalName,
    sizeBytes: row.sizeBytes,
    durationSec: row.durationSec,
    videoCodec: row.videoCodec,
    audioCodec: row.audioCodec,
    width: row.width,
    height: row.height,
    fps: row.fps,
    bitrateKbps: row.bitrateKbps,
    createdAt: row.createdAt,
    usedByStreamCount
  };
}
async function countUsage(videoId) {
  const rows = await db.select({ id: streams.id }).from(streams).where((0, import_drizzle_orm3.eq)(streams.videoId, videoId));
  return rows.length;
}
async function insertVideo(input) {
  const [row] = await db.insert(videos).values(input).returning();
  if (!row) throw new AppError("INTERNAL_ERROR", 500, "Failed to persist uploaded video");
  return toVideoDto(row, 0);
}
async function listVideos() {
  const rows = await db.select().from(videos);
  const usageRows = await db.select({ videoId: streams.videoId }).from(streams);
  const countMap = /* @__PURE__ */ new Map();
  for (const { videoId } of usageRows) {
    if (videoId === null) continue;
    countMap.set(videoId, (countMap.get(videoId) ?? 0) + 1);
  }
  return rows.map((row) => toVideoDto(row, countMap.get(row.id) ?? 0));
}
async function getVideoById(id) {
  const [row] = await db.select().from(videos).where((0, import_drizzle_orm3.eq)(videos.id, id));
  if (!row) throw new AppError("NOT_FOUND", 404, `Video "${id}" not found`);
  return toVideoDto(row, await countUsage(id));
}
async function removeVideo(id) {
  const [row] = await db.select().from(videos).where((0, import_drizzle_orm3.eq)(videos.id, id));
  if (!row) throw new AppError("NOT_FOUND", 404, `Video "${id}" not found`);
  const usedBy = await db.select({ id: streams.id, name: streams.name }).from(streams).where((0, import_drizzle_orm3.eq)(streams.videoId, id));
  if (usedBy.length > 0) {
    throw new AppError("VIDEO_IN_USE", 409, `Video is used by ${usedBy.length} stream(s)`, { streams: usedBy });
  }
  try {
    await import_promises.default.unlink(row.storedPath);
  } catch (err) {
    if (err.code !== "ENOENT") {
      log6.warn(`failed to unlink "${row.storedPath}": ${String(err)}`);
      throw err;
    }
  }
  await db.delete(videos).where((0, import_drizzle_orm3.eq)(videos.id, id));
}
var import_promises, import_drizzle_orm3, log6;
var init_video_service = __esm({
  "src/videos/video-service.ts"() {
    "use strict";
    import_promises = __toESM(require("node:fs/promises"));
    import_drizzle_orm3 = require("drizzle-orm");
    init_client();
    init_schema();
    init_http_errors();
    init_logger();
    log6 = logger.child("[video-service]");
  }
});

// src/streams/stream-service.ts
function toStreamDto(row) {
  const status = deriveStatus(getRuntime(row.id), { sourceType: row.sourceType, desiredState: row.desiredState, loop: row.loop }, Date.now());
  return {
    id: row.id,
    name: row.name,
    path: row.path,
    sourceType: row.sourceType,
    videoId: row.videoId,
    mode: row.mode,
    videoCodec: row.videoCodec,
    fps: row.fps,
    bitrateKbps: row.bitrateKbps,
    width: row.width,
    height: row.height,
    gop: row.gop,
    preset: row.preset,
    audioMode: row.audioMode,
    audioBitrateKbps: row.audioBitrateKbps,
    loop: row.loop,
    publishUser: row.publishUser,
    hasPublishAuth: row.publishUser !== null,
    desiredState: row.desiredState,
    status,
    rtspUrl: `rtsp://${env.PUBLIC_HOST}:${env.RTSP_PORT}/${row.path}`,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}
async function listStreams() {
  const rows = await db.select().from(streams);
  return rows.map(toStreamDto);
}
async function fetchStreamRow(id) {
  const [row] = await db.select().from(streams).where((0, import_drizzle_orm4.eq)(streams.id, id));
  if (!row) throw new AppError("NOT_FOUND", 404, `Stream "${id}" not found`);
  return row;
}
async function getStreamById(id) {
  return toStreamDto(await fetchStreamRow(id));
}
async function assertPathAvailable(path10, excludeId) {
  const rows = await db.select({ id: streams.id }).from(streams).where((0, import_drizzle_orm4.eq)(streams.path, path10));
  if (rows.some((r) => r.id !== excludeId)) {
    throw new AppError("PATH_TAKEN", 400, `Path "${path10}" is already in use by another stream`);
  }
}
function toInsertValues(parsed) {
  const base = { name: parsed.name, path: parsed.path, sourceType: parsed.sourceType, desiredState: "stopped" };
  if (parsed.sourceType === "file") {
    return {
      ...base,
      videoId: parsed.videoId,
      mode: parsed.mode,
      videoCodec: parsed.videoCodec,
      fps: parsed.fps,
      bitrateKbps: parsed.bitrateKbps,
      width: parsed.width ?? null,
      height: parsed.height ?? null,
      gop: parsed.gop,
      preset: parsed.preset,
      audioMode: parsed.audioMode,
      audioBitrateKbps: parsed.audioBitrateKbps ?? null,
      loop: parsed.loop,
      publishUser: null,
      publishPass: null
    };
  }
  return {
    ...base,
    videoId: null,
    mode: "copy",
    videoCodec: null,
    fps: null,
    bitrateKbps: null,
    width: null,
    height: null,
    gop: null,
    preset: null,
    audioMode: "copy",
    audioBitrateKbps: null,
    loop: true,
    publishUser: parsed.publishUser ?? null,
    publishPass: parsed.publishPass ?? null
  };
}
async function createStream(input) {
  const parsed = createStreamSchema.parse(input);
  await assertPathAvailable(parsed.path);
  if (parsed.sourceType === "file") {
    const video = await getVideoById(parsed.videoId);
    if (parsed.mode === "copy") assertCopyCompatible(video);
  }
  const [row] = await db.insert(streams).values(toInsertValues(parsed)).returning();
  if (!row) throw new AppError("INTERNAL_ERROR", 500, "Failed to create stream");
  append(row.id, "info", `Stream "${row.name}" created`);
  await syncPublishAuth();
  return toStreamDto(row);
}
async function updateStream(id, input) {
  const existing = await fetchStreamRow(id);
  const parsed = patchStreamSchema.parse(input);
  if (parsed.path && parsed.path !== existing.path) await assertPathAvailable(parsed.path, id);
  if (existing.sourceType === "file") {
    const modeAfterUpdate = parsed.mode ?? existing.mode;
    const videoIdAfterUpdate = parsed.videoId ?? existing.videoId;
    if (modeAfterUpdate === "copy" && videoIdAfterUpdate) {
      assertCopyCompatible(await getVideoById(videoIdAfterUpdate));
    }
  }
  const [row] = await db.update(streams).set({ ...parsed, updatedAt: Date.now() }).where((0, import_drizzle_orm4.eq)(streams.id, id)).returning();
  if (!row) throw new AppError("INTERNAL_ERROR", 500, "Failed to update stream");
  append(id, "info", "Stream configuration updated");
  await syncPublishAuth();
  return toStreamDto(row);
}
async function deleteStream(id) {
  const row = await fetchStreamRow(id);
  if (row.desiredState === "running") {
    const { stopStream: stopStream2 } = await Promise.resolve().then(() => (init_stream_actions(), stream_actions_exports));
    await stopStream2(id);
  }
  await db.delete(streams).where((0, import_drizzle_orm4.eq)(streams.id, id));
  removeRuntime(id);
  await deletePath(row.path).catch((err) => log7.warn(`failed to delete MediaMTX path "${row.path}": ${String(err)}`));
  await syncPublishAuth();
}
var import_drizzle_orm4, log7;
var init_stream_service = __esm({
  "src/streams/stream-service.ts"() {
    "use strict";
    import_drizzle_orm4 = require("drizzle-orm");
    init_env();
    init_client();
    init_schema();
    init_stream_event_log();
    init_http_errors();
    init_video_service();
    init_control_api_client();
    init_logger();
    init_stream_runtime_registry();
    init_stream_validation();
    init_publish_auth_sync();
    log7 = logger.child("[stream-service]");
  }
});

// src/streams/stream-actions.ts
var stream_actions_exports = {};
__export(stream_actions_exports, {
  onNaturalStop: () => onNaturalStop,
  reconcileAfterMediamtxRecovery: () => reconcileAfterMediamtxRecovery,
  reconcileOnBoot: () => reconcileOnBoot,
  restartStream: () => restartStream,
  startStream: () => startStream,
  stopStream: () => stopStream
});
async function setDesiredState(id, desiredState) {
  await db.update(streams).set({ desiredState, updatedAt: Date.now() }).where((0, import_drizzle_orm5.eq)(streams.id, id));
}
async function fetchVideoRow(id) {
  const [row] = await db.select().from(videos).where((0, import_drizzle_orm5.eq)(videos.id, id));
  if (!row) throw new AppError("NOT_FOUND", 404, `Video "${id}" not found`);
  return row;
}
async function countActiveTranscodes() {
  const rows = await db.select({ id: streams.id }).from(streams).where((0, import_drizzle_orm5.eq)(streams.mode, "transcode"));
  return rows.filter((r) => isRunning(r.id)).length;
}
function buildActionResult(row) {
  const now = Date.now();
  const context = { sourceType: row.sourceType, desiredState: row.desiredState, loop: row.loop };
  return {
    stream: toStreamDto(row),
    runtime: toRuntimeDto(row.id, getRuntime(row.id), context, now)
  };
}
async function ensureFileStreamPathRegistered(row) {
  try {
    await addPath(row.path, { source: "publisher" });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    append(row.id, "error", `Failed to register path "${row.path}" on MediaMTX: ${message}`);
    throw err;
  }
}
async function startFileStream(row) {
  if (row.mode === "transcode" && await countActiveTranscodes() >= env.MAX_CONCURRENT_TRANSCODES) {
    throw new AppError("TRANSCODE_LIMIT", 409, `Max concurrent transcodes (${env.MAX_CONCURRENT_TRANSCODES}) reached`);
  }
  if (!row.videoId) throw new AppError("INVALID_STREAM", 400, "File stream is missing a video reference");
  const video = await fetchVideoRow(row.videoId);
  if (row.mode === "copy") assertCopyCompatible(video);
  await ensureFileStreamPathRegistered(row);
  await setDesiredState(row.id, "running");
  patchRuntime(row.id, { retries: 0, lastError: null, lastExitCode: null });
  start({ ...row, desiredState: "running" }, video.storedPath);
  append(row.id, "info", "Start requested");
}
async function startExternalStream(row) {
  await setDesiredState(row.id, "running");
  patchRuntime(row.id, { retries: 0, lastError: null });
  try {
    await registerExternalPath(row);
  } finally {
    await syncPublishAuth();
  }
  append(row.id, "info", "Start requested (awaiting publisher)");
}
async function startStream(id) {
  const row = await fetchStreamRow(id);
  if (row.sourceType === "file") {
    await startFileStream(row);
  } else {
    await startExternalStream(row);
  }
  return buildActionResult(await fetchStreamRow(id));
}
async function stopStream(id) {
  const row = await fetchStreamRow(id);
  await setDesiredState(id, "stopped");
  if (row.sourceType === "file") {
    await stop(id);
    append(id, "info", "Stop requested");
  } else {
    await unregisterExternalPath(row);
    await syncPublishAuth();
    append(id, "info", "Stopped, path unregistered");
  }
  return buildActionResult(await fetchStreamRow(id));
}
async function restartStream(id) {
  await stopStream(id);
  return startStream(id);
}
async function reconcileRunningStreams(reason) {
  const rows = await db.select().from(streams).where((0, import_drizzle_orm5.eq)(streams.desiredState, "running"));
  for (const row of rows) {
    patchRuntime(row.id, { retries: 0 });
    try {
      if (row.sourceType === "file") {
        if (!row.videoId) {
          log8.warn(`stream ${row.id} has desiredState=running but no videoId; skipping`);
          continue;
        }
        const video = await fetchVideoRow(row.videoId);
        await ensureFileStreamPathRegistered(row);
        if (!isRunning(row.id)) start(row, video.storedPath);
        append(row.id, "info", `Reconciled (${reason}): path ensured, ffmpeg running`);
      } else {
        await registerExternalPath(row);
        append(row.id, "info", `Reconciled (${reason}): path re-registered`);
      }
    } catch (err) {
      log8.error(`reconcile (${reason}) failed for stream ${row.id}: ${String(err)}`);
    }
  }
  await syncPublishAuth();
}
async function reconcileOnBoot() {
  await reconcileRunningStreams("boot");
}
async function reconcileAfterMediamtxRecovery() {
  await reconcileRunningStreams("mediamtx recovered");
}
function onNaturalStop({ streamId }) {
  setDesiredState(streamId, "stopped").catch((err) => log8.error(`failed to persist natural stop for ${streamId}: ${String(err)}`));
}
var import_drizzle_orm5, log8;
var init_stream_actions = __esm({
  "src/streams/stream-actions.ts"() {
    "use strict";
    import_drizzle_orm5 = require("drizzle-orm");
    init_client();
    init_schema();
    init_stream_event_log();
    init_event_bus();
    init_http_errors();
    init_logger();
    init_env();
    init_control_api_client();
    init_ffmpeg_process_manager();
    init_external_path_manager();
    init_publish_auth_sync();
    init_stream_runtime_registry();
    init_stream_validation();
    init_stream_service();
    log8 = logger.child("[stream-actions]");
    eventBus.on("natural-stop", onNaturalStop);
  }
});

// src/app.ts
var import_node_path5 = __toESM(require("node:path"));
var import_multipart = __toESM(require("@fastify/multipart"));
var import_static = __toESM(require("@fastify/static"));
var import_fastify = __toESM(require("fastify"));
var import_zod5 = require("zod");
init_env();

// src/events/sse-routes.ts
init_client();
init_schema();
init_stream_runtime_registry();
init_event_bus();
var HEARTBEAT_MS = 15e3;
async function sseRoutes(app) {
  app.get("/events", (request2, reply) => {
    reply.hijack();
    reply.raw.writeHead(200, {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
      connection: "keep-alive",
      "x-accel-buffering": "no"
    });
    request2.raw.socket?.setNoDelay(true);
    function send(msg) {
      reply.raw.write(`data: ${JSON.stringify(msg)}

`);
    }
    void (async () => {
      const rows = await db.select().from(streams);
      const now = Date.now();
      const snapshot = rows.map(
        (row) => toRuntimeDto(row.id, getRuntime(row.id), { sourceType: row.sourceType, desiredState: row.desiredState, loop: row.loop }, now)
      );
      send({ type: "snapshot", streams: snapshot });
    })();
    const onStreamState = (runtime) => send({ type: "stream-state", stream: runtime });
    const onStreamEvent = (payload) => send({ type: "stream-event", ...payload });
    const onSystem = (payload) => send({ type: "system", mediamtx: payload.mediamtx });
    eventBus.on("stream-state", onStreamState);
    eventBus.on("stream-event", onStreamEvent);
    eventBus.on("system", onSystem);
    const heartbeat = setInterval(() => send({ type: "heartbeat", ts: Date.now() }), HEARTBEAT_MS);
    request2.raw.on("close", () => {
      clearInterval(heartbeat);
      eventBus.off("stream-state", onStreamState);
      eventBus.off("stream-event", onStreamEvent);
      eventBus.off("system", onSystem);
    });
  });
}

// src/streams/stream-routes.ts
var import_zod3 = require("zod");
init_stream_event_log();
init_stream_actions();
init_stream_service();
var idParamSchema = import_zod3.z.object({ id: import_zod3.z.string().min(1) });
var eventsQuerySchema = import_zod3.z.object({ limit: import_zod3.z.coerce.number().int().positive().max(500).optional() });
async function streamRoutes(app) {
  app.get("/streams", async () => listStreams());
  app.get("/streams/:id", async (request2) => {
    const { id } = idParamSchema.parse(request2.params);
    return getStreamById(id);
  });
  app.post("/streams", async (request2, reply) => {
    const dto = await createStream(request2.body);
    reply.status(201);
    return dto;
  });
  app.patch("/streams/:id", async (request2) => {
    const { id } = idParamSchema.parse(request2.params);
    return updateStream(id, request2.body);
  });
  app.delete("/streams/:id", async (request2, reply) => {
    const { id } = idParamSchema.parse(request2.params);
    await deleteStream(id);
    reply.status(204);
  });
  app.post("/streams/:id/start", async (request2, reply) => {
    const { id } = idParamSchema.parse(request2.params);
    const result = await startStream(id);
    reply.status(202);
    return result;
  });
  app.post("/streams/:id/stop", async (request2, reply) => {
    const { id } = idParamSchema.parse(request2.params);
    const result = await stopStream(id);
    reply.status(202);
    return result;
  });
  app.post("/streams/:id/restart", async (request2, reply) => {
    const { id } = idParamSchema.parse(request2.params);
    const result = await restartStream(id);
    reply.status(202);
    return result;
  });
  app.get("/streams/:id/events", async (request2) => {
    const { id } = idParamSchema.parse(request2.params);
    const { limit } = eventsQuerySchema.parse(request2.query);
    return recent(id, limit ?? 200);
  });
}

// src/system/system-routes.ts
init_env();
init_ffmpeg_binaries();
async function systemRoutes(app) {
  app.get("/health", async () => {
    const { mediamtx } = app.deps;
    const ffmpeg = verifyBinaries().ffmpeg;
    return {
      ok: mediamtx.isRunning() && ffmpeg.ok,
      mediamtx: {
        running: mediamtx.isRunning(),
        version: mediamtx.version(),
        degraded: mediamtx.isDegraded()
      },
      ffmpeg: {
        path: ffmpeg.path,
        ok: ffmpeg.ok
      }
    };
  });
  app.get("/system", async () => {
    return {
      publicHost: env.PUBLIC_HOST,
      ports: {
        http: env.PORT,
        rtsp: env.RTSP_PORT,
        mediamtxApi: env.MEDIAMTX_API_PORT,
        webrtc: env.WEBRTC_PORT
      },
      rtspBase: `rtsp://${env.PUBLIC_HOST}:${env.RTSP_PORT}`,
      whepBase: `http://${env.PUBLIC_HOST}:${env.WEBRTC_PORT}`,
      limits: {
        maxUploadBytes: env.MAX_UPLOAD_BYTES,
        maxConcurrentTranscodes: env.MAX_CONCURRENT_TRANSCODES
      }
    };
  });
}

// src/app.ts
init_http_errors();

// src/videos/video-routes.ts
var import_zod4 = require("zod");

// src/videos/upload-handler.ts
var import_node_fs4 = require("node:fs");
var import_promises3 = __toESM(require("node:fs/promises"));
var import_node_path4 = __toESM(require("node:path"));
var import_promises4 = require("node:stream/promises");
var import_nanoid2 = require("nanoid");
init_env();

// src/media/ffprobe-metadata.ts
var import_node_child_process4 = require("node:child_process");
init_http_errors();
init_logger();
init_ffmpeg_binaries();
var log9 = logger.child("[ffprobe]");
var PROBE_TIMEOUT_MS = 15e3;
var STDERR_TAIL_CHARS = 500;
function parseFrameRate(rFrameRate) {
  if (!rFrameRate) return 0;
  const [numStr, denStr] = rFrameRate.split("/");
  const num = Number(numStr);
  const den = denStr === void 0 ? 1 : Number(denStr);
  if (!Number.isFinite(num) || !Number.isFinite(den) || den === 0) return 0;
  return num / den;
}
function toNonNegativeNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}
function probeVideo(filePath) {
  const ffprobePath = verifyBinaries().ffprobe.path;
  const args = ["-v", "quiet", "-print_format", "json", "-show_streams", "-show_format", filePath];
  return new Promise((resolve, reject) => {
    const child = (0, import_node_child_process4.spawn)(ffprobePath, args, { windowsHide: true });
    let stdout = "";
    let stderr = "";
    let settled = false;
    const timer2 = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill();
      reject(new AppError("PROBE_FAILED", 400, "ffprobe timed out while analyzing the file"));
    }, PROBE_TIMEOUT_MS);
    child.stdout?.on("data", (buf) => {
      stdout += buf.toString();
    });
    child.stderr?.on("data", (buf) => {
      stderr += buf.toString();
    });
    child.on("error", (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer2);
      reject(new AppError("PROBE_FAILED", 400, `Failed to launch ffprobe: ${err.message}`));
    });
    child.on("exit", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer2);
      if (code !== 0) {
        log9.warn(`ffprobe exited ${code}: ${stderr.trim().slice(0, STDERR_TAIL_CHARS)}`);
        reject(new AppError("PROBE_FAILED", 400, "ffprobe failed to analyze the file"));
        return;
      }
      try {
        const parsed = JSON.parse(stdout);
        const videoStream = parsed.streams?.find((s) => s.codec_type === "video");
        if (!videoStream) {
          reject(new AppError("NOT_A_VIDEO", 400, "File does not contain a video stream"));
          return;
        }
        const audioStream = parsed.streams?.find((s) => s.codec_type === "audio");
        resolve({
          videoCodec: videoStream.codec_name ?? "unknown",
          audioCodec: audioStream?.codec_name ?? null,
          width: toNonNegativeNumber(videoStream.width),
          height: toNonNegativeNumber(videoStream.height),
          fps: parseFrameRate(videoStream.r_frame_rate),
          durationSec: toNonNegativeNumber(parsed.format?.duration),
          bitrateKbps: Math.round(toNonNegativeNumber(parsed.format?.bit_rate) / 1e3)
        });
      } catch (err) {
        reject(
          new AppError(
            "PROBE_FAILED",
            400,
            `Failed to parse ffprobe output: ${err instanceof Error ? err.message : String(err)}`
          )
        );
      }
    });
  });
}

// src/utils/file-paths.ts
var import_node_fs3 = __toESM(require("node:fs"));
var import_promises2 = __toESM(require("node:fs/promises"));
var import_node_path3 = __toESM(require("node:path"));
init_env();
init_http_errors();
init_logger();
var log10 = logger.child("[file-paths]");
var ALLOWED_EXTENSIONS = [".mp4", ".mkv", ".mov", ".avi"];
var uploadsDir = env.uploadsDir;
var tmpDir = import_node_path3.default.join(env.dataDir, "tmp");
function ensureDirs() {
  import_node_fs3.default.mkdirSync(uploadsDir, { recursive: true });
  import_node_fs3.default.mkdirSync(tmpDir, { recursive: true });
}
function sanitizeExtension(originalName) {
  const ext = import_node_path3.default.extname(originalName).toLowerCase();
  if (!ALLOWED_EXTENSIONS.includes(ext)) {
    throw new AppError(
      "UNSUPPORTED_EXTENSION",
      400,
      `Unsupported file extension "${ext || "(none)"}". Allowed: ${ALLOWED_EXTENSIONS.join(", ")}`
    );
  }
  return ext;
}
async function sweepTmp(maxAgeMs) {
  let entries;
  try {
    entries = await import_promises2.default.readdir(tmpDir);
  } catch (err) {
    if (err.code === "ENOENT") return;
    throw err;
  }
  const now = Date.now();
  let removed = 0;
  await Promise.all(
    entries.map(async (name) => {
      const filePath = import_node_path3.default.join(tmpDir, name);
      try {
        const stat = await import_promises2.default.stat(filePath);
        if (now - stat.mtimeMs > maxAgeMs) {
          await import_promises2.default.unlink(filePath);
          removed += 1;
        }
      } catch (err) {
        log10.warn(`failed to sweep "${filePath}": ${String(err)}`);
      }
    })
  );
  if (removed > 0) log10.info(`swept ${removed} stale tmp file(s)`);
}

// src/videos/upload-handler.ts
init_http_errors();
init_video_service();
async function handleVideoUpload(request2) {
  const part = await request2.file();
  if (!part) {
    throw new AppError("NO_FILE", 400, 'No file field found in multipart request (expected field "file")');
  }
  const ext = sanitizeExtension(part.filename);
  const id = (0, import_nanoid2.nanoid)();
  const tmpPath = import_node_path4.default.join(tmpDir, `${id}.part`);
  const finalPath = import_node_path4.default.join(uploadsDir, `${id}${ext}`);
  try {
    try {
      await (0, import_promises4.pipeline)(part.file, (0, import_node_fs4.createWriteStream)(tmpPath));
    } catch (err) {
      if (err.code === "ENOSPC") {
        throw new AppError("DISK_FULL", 507, "Server disk is full; upload aborted");
      }
      throw err;
    }
    if (part.file.truncated) {
      throw new AppError(
        "FILE_TOO_LARGE",
        413,
        `File exceeds the maximum upload size of ${env.MAX_UPLOAD_BYTES} bytes`
      );
    }
    const probe = await probeVideo(tmpPath);
    const stat = await import_promises3.default.stat(tmpPath);
    await import_promises3.default.rename(tmpPath, finalPath);
    try {
      return await insertVideo({
        id,
        originalName: part.filename,
        storedPath: finalPath,
        sizeBytes: stat.size,
        ...probe
      });
    } catch (err) {
      await import_promises3.default.unlink(finalPath).catch(() => void 0);
      throw err;
    }
  } catch (err) {
    await import_promises3.default.unlink(tmpPath).catch(() => void 0);
    throw err;
  }
}

// src/videos/video-routes.ts
init_video_service();
var idParamSchema2 = import_zod4.z.object({ id: import_zod4.z.string().min(1) });
async function videoRoutes(app) {
  app.post("/videos", async (request2, reply) => {
    const dto = await handleVideoUpload(request2);
    reply.status(201);
    return dto;
  });
  app.get("/videos", async () => {
    return listVideos();
  });
  app.get("/videos/:id", async (request2) => {
    const { id } = idParamSchema2.parse(request2.params);
    return getVideoById(id);
  });
  app.delete("/videos/:id", async (request2, reply) => {
    const { id } = idParamSchema2.parse(request2.params);
    await removeVideo(id);
    reply.status(204);
  });
}

// src/whep/whep-proxy-plugin.ts
init_env();
var RESPONSE_HEADERS = ["content-type", "location", "etag"];
async function whepProxyPlugin(app) {
  app.addContentTypeParser("application/sdp", { parseAs: "string" }, (_req, body, done) => done(null, body));
  const upstreamBase = `http://127.0.0.1:${env.WEBRTC_PORT}`;
  async function forward(method, upstreamPath, body, reply) {
    let res;
    try {
      res = await fetch(`${upstreamBase}${upstreamPath}`, {
        method,
        headers: body !== void 0 ? { "content-type": "application/sdp" } : void 0,
        body
      });
    } catch {
      reply.status(502).send({ error: { code: "WHEP_UPSTREAM_DOWN", message: "MediaMTX WHEP endpoint is unreachable" } });
      return;
    }
    reply.status(res.status);
    for (const name of RESPONSE_HEADERS) {
      const value = res.headers.get(name);
      if (!value) continue;
      if (name === "location") {
        const rewritten = value.replace(/^\/(.+)\/whep\//, "/whep/$1/");
        reply.header("location", rewritten);
      } else {
        reply.header(name, value);
      }
    }
    reply.send(await res.text());
  }
  app.post("/whep/:path", async (request2, reply) => {
    await forward("POST", `/${encodeURIComponent(request2.params.path)}/whep`, request2.body, reply);
  });
  app.delete("/whep/:path/:session", async (request2, reply) => {
    const { path: path10, session } = request2.params;
    await forward("DELETE", `/${encodeURIComponent(path10)}/whep/${encodeURIComponent(session)}`, void 0, reply);
  });
}

// src/app.ts
async function buildApp(deps) {
  const app = (0, import_fastify.default)({
    logger: {
      level: env.NODE_ENV === "test" ? "silent" : "info"
    }
  });
  app.decorate("deps", deps);
  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof import_zod5.ZodError) {
      const body2 = {
        error: { code: "VALIDATION_ERROR", message: "Invalid request", details: error.issues }
      };
      reply.status(400).send(body2);
      return;
    }
    const statusCode = error instanceof AppError ? error.statusCode : error.statusCode ?? 500;
    const details = error instanceof AppError ? error.details : void 0;
    const body = {
      error: {
        code: error.code ?? "INTERNAL_ERROR",
        message: statusCode >= 500 ? "Internal server error" : error.message,
        ...details !== void 0 ? { details } : {}
      }
    };
    if (statusCode >= 500) app.log.error(error);
    reply.status(statusCode).send(body);
  });
  await app.register(import_multipart.default, {
    limits: {
      fileSize: env.MAX_UPLOAD_BYTES,
      files: 1
    }
  });
  await app.register(systemRoutes, { prefix: "/api" });
  await app.register(videoRoutes, { prefix: "/api" });
  await app.register(streamRoutes, { prefix: "/api" });
  await app.register(sseRoutes, { prefix: "/api" });
  if (env.WHEP_PROXY === "1") await app.register(whepProxyPlugin);
  const isProduction = env.NODE_ENV === "production";
  if (isProduction) {
    const webDist = import_node_path5.default.resolve(env.repoRoot, "web", "dist");
    await app.register(import_static.default, { root: webDist });
  }
  app.setNotFoundHandler((request2, reply) => {
    if (request2.url.startsWith("/api/")) {
      const body = { error: { code: "NOT_FOUND", message: "Not found" } };
      reply.status(404).send(body);
      return;
    }
    if (isProduction) {
      reply.sendFile("index.html");
      return;
    }
    reply.status(404).send("Not found");
  });
  return app;
}

// src/index.ts
init_env();
init_client();

// src/db/migrate.ts
var import_node_path6 = __toESM(require("node:path"));
var import_migrator = require("drizzle-orm/better-sqlite3/migrator");
init_env();
init_logger();
init_client();
var log11 = logger.child("[db]");
function runMigrations() {
  const migrationsFolder = import_node_path6.default.join(env.repoRoot, "server", "drizzle");
  (0, import_migrator.migrate)(db, { migrationsFolder });
  log11.info("migrations up to date");
}

// src/index.ts
init_ffmpeg_binaries();

// src/mediamtx/binary-resolver.ts
var import_node_fs5 = __toESM(require("node:fs"));
var import_node_path7 = __toESM(require("node:path"));
init_env();
var BIN_NAME = process.platform === "win32" ? "mediamtx.exe" : "mediamtx";
function resolveMediamtxBinary() {
  if (env.MEDIAMTX_PATH) {
    if (!import_node_fs5.default.existsSync(env.MEDIAMTX_PATH)) {
      throw new Error(
        `MEDIAMTX_PATH is set to "${env.MEDIAMTX_PATH}" but that file does not exist.`
      );
    }
    return env.MEDIAMTX_PATH;
  }
  const bundled = import_node_path7.default.join(env.binDir, BIN_NAME);
  if (import_node_fs5.default.existsSync(bundled)) {
    return bundled;
  }
  const fromPath = findOnPath(BIN_NAME);
  if (fromPath) {
    return fromPath;
  }
  throw new Error(
    `mediamtx binary not found. Run "npm run setup" to download it, or set MEDIAMTX_PATH to an existing binary.`
  );
}
function findOnPath(binName) {
  const pathEnv = process.env.PATH ?? process.env.Path ?? "";
  const dirs = pathEnv.split(import_node_path7.default.delimiter).filter(Boolean);
  for (const dir of dirs) {
    const candidate = import_node_path7.default.join(dir, binName);
    if (import_node_fs5.default.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

// src/mediamtx/config-generator.ts
var import_node_fs6 = __toESM(require("node:fs"));
var import_node_path8 = __toESM(require("node:path"));
var WEBRTC_LOCAL_UDP_PORT = 8189;
function buildMediamtxConfig(env2) {
  return `# generated by scripts/setup-mediamtx.mjs / server boot \u2014 do not edit
logLevel: info

api: yes
apiAddress: 127.0.0.1:${env2.MEDIAMTX_API_PORT}

rtsp: yes
rtspAddress: :${env2.RTSP_PORT}
rtspTransports: [tcp]

webrtc: yes
webrtcAddress: :${env2.WEBRTC_PORT}
webrtcLocalUDPAddress: :${WEBRTC_LOCAL_UDP_PORT}
webrtcAllowOrigin: '*'

hls: no
rtmp: no
srt: no

paths: {}
`;
}
function writeMediamtxConfig(configPath, env2) {
  import_node_fs6.default.mkdirSync(import_node_path8.default.dirname(configPath), { recursive: true });
  import_node_fs6.default.writeFileSync(configPath, buildMediamtxConfig(env2), "utf-8");
}

// src/mediamtx/external-mediamtx-supervisor.ts
init_event_bus();
init_logger();
init_control_api_client();
var log12 = logger.child("[mediamtx-external]");
var READY_POLL_INTERVAL_MS = 500;
var READY_POLL_MAX_ATTEMPTS = 20;
function createExternalMediamtxSupervisor() {
  let reachable = false;
  eventBus.on("system", (payload) => {
    reachable = payload.mediamtx === "up";
  });
  async function start2() {
    for (let attempt = 0; attempt < READY_POLL_MAX_ATTEMPTS; attempt += 1) {
      try {
        await listPaths();
        reachable = true;
        log12.info("external MediaMTX Control API reachable");
        return;
      } catch (err) {
        log12.warn(`external MediaMTX not yet reachable (attempt ${attempt + 1}/${READY_POLL_MAX_ATTEMPTS}): ${String(err)}`);
        await new Promise((resolve) => setTimeout(resolve, READY_POLL_INTERVAL_MS));
      }
    }
    throw new Error(
      `External MediaMTX Control API not reachable after ${READY_POLL_MAX_ATTEMPTS * READY_POLL_INTERVAL_MS / 1e3}s. Check MEDIAMTX_API_URL and that the mediamtx service is up.`
    );
  }
  return {
    start: start2,
    stop: async () => void 0,
    isRunning: () => reachable,
    isDegraded: () => false,
    version: () => null
  };
}

// src/mediamtx/process-supervisor.ts
var import_node_child_process5 = require("node:child_process");
var import_node_path9 = __toESM(require("node:path"));
init_logger();
init_process_kill();
var log13 = logger.child("[mediamtx]");
var CRASH_WINDOW_MS = 3e3;
var RESTART_DELAY_MS = 2e3;
var MAX_RESTART_ATTEMPTS = 3;
var STDERR_TAIL_LINES2 = 20;
function getMediamtxVersion(binaryPath) {
  return (0, import_node_child_process5.execFileSync)(binaryPath, ["--version"], { encoding: "utf-8", windowsHide: true }).trim();
}
function createMediamtxSupervisor(binaryPath, configPath) {
  let child = null;
  let running = false;
  let degraded = false;
  let cachedVersion = null;
  let restartAttempts = 0;
  let manuallyStopped = false;
  const stderrTail = [];
  function pushStderr(line) {
    stderrTail.push(line);
    if (stderrTail.length > STDERR_TAIL_LINES2) stderrTail.shift();
  }
  function spawnProcess2() {
    const proc = (0, import_node_child_process5.spawn)(binaryPath, [configPath], {
      // mediamtx writes relative artifacts (e.g. auto-generated TLS certs) next
      // to its cwd — pin it to the config's directory (data/) regardless of
      // where the Node process itself was launched from.
      cwd: import_node_path9.default.dirname(configPath),
      windowsHide: true,
      detached: process.platform !== "win32"
    });
    if (proc.pid) registerChild(proc.pid);
    proc.stdout?.on("data", (buf) => {
      for (const line of buf.toString().split(/\r?\n/).filter(Boolean)) log13.info(line);
    });
    proc.stderr?.on("data", (buf) => {
      for (const line of buf.toString().split(/\r?\n/).filter(Boolean)) {
        pushStderr(line);
        log13.warn(line);
      }
    });
    return proc;
  }
  function handleCrash() {
    if (restartAttempts >= MAX_RESTART_ATTEMPTS) {
      degraded = true;
      log13.error(`crashed ${restartAttempts} times, giving up \u2014 marked degraded`);
      return;
    }
    restartAttempts += 1;
    log13.warn(`crashed, restarting in ${RESTART_DELAY_MS}ms (attempt ${restartAttempts}/${MAX_RESTART_ATTEMPTS})`);
    setTimeout(() => {
      start2().catch((err) => log13.error(`restart failed: ${String(err)}`));
    }, RESTART_DELAY_MS);
  }
  function start2() {
    manuallyStopped = false;
    const startedAt = Date.now();
    const proc = spawnProcess2();
    child = proc;
    return new Promise((resolve, reject) => {
      let settled = false;
      proc.once("error", (err) => {
        if (!settled) {
          settled = true;
          reject(err);
        }
      });
      proc.once("exit", (code) => {
        if (proc.pid) unregisterChild(proc.pid);
        running = false;
        if (Date.now() - startedAt < CRASH_WINDOW_MS && !settled) {
          settled = true;
          reject(new Error(`mediamtx exited early (code ${code}). Last stderr:
${stderrTail.join("\n")}`));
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
          log13.warn(`failed to read version: ${String(err)}`);
        }
        log13.info(`started (pid ${proc.pid}, version ${cachedVersion ?? "unknown"})`);
        resolve();
      }, CRASH_WINDOW_MS);
    });
  }
  async function stop2() {
    manuallyStopped = true;
    if (child?.pid) {
      await killTree(child.pid);
      unregisterChild(child.pid);
    }
    running = false;
    child = null;
  }
  return {
    start: start2,
    stop: stop2,
    isRunning: () => running,
    isDegraded: () => degraded,
    version: () => cachedVersion
  };
}

// src/index.ts
init_stream_actions();
init_ffmpeg_process_manager();

// src/streams/status-poller.ts
init_env();
init_client();
init_schema();
init_event_bus();
init_control_api_client();
init_logger();
init_stream_runtime_registry();
init_stream_actions();
var log14 = logger.child("[status-poller]");
var DOWN_THRESHOLD = 3;
var EXTERNAL_REREGISTER_THROTTLE_MS = 5e3;
var timer = null;
var inFlight = false;
var consecutiveFailures = 0;
var systemUp = true;
var lastStatuses = /* @__PURE__ */ new Map();
var lastExternalReregisterAttempt = /* @__PURE__ */ new Map();
async function tick() {
  if (inFlight) return;
  inFlight = true;
  try {
    const rows = await db.select().from(streams);
    let pathItems = [];
    let down = false;
    try {
      pathItems = await listPaths();
      consecutiveFailures = 0;
    } catch (err) {
      consecutiveFailures += 1;
      down = consecutiveFailures >= DOWN_THRESHOLD;
      log14.warn(`listPaths failed (${consecutiveFailures}/${DOWN_THRESHOLD}): ${String(err)}`);
    }
    if (down !== !systemUp) {
      systemUp = !down;
      eventBus.emit("system", { mediamtx: systemUp ? "up" : "down" });
      log14.info(`MediaMTX control API ${systemUp ? "recovered" : "unreachable"}`);
      if (systemUp) {
        reconcileAfterMediamtxRecovery().catch((err) => log14.error(`post-recovery reconcile failed: ${String(err)}`));
      }
    }
    const pathByName = new Map(pathItems.map((p) => [p.name, p]));
    const now = Date.now();
    const nextStatuses = /* @__PURE__ */ new Map();
    for (const row of rows) {
      const pathInfo = pathByName.get(row.path);
      if (!down && row.sourceType === "external" && row.desiredState === "running" && !pathInfo) {
        const lastAttempt = lastExternalReregisterAttempt.get(row.id) ?? 0;
        if (now - lastAttempt > EXTERNAL_REREGISTER_THROTTLE_MS) {
          lastExternalReregisterAttempt.set(row.id, now);
          addPath(row.path, { source: "publisher" }).then(() => log14.info(`re-registered missing external path "${row.path}"`)).catch((err) => log14.warn(`failed to re-register missing external path "${row.path}": ${String(err)}`));
        }
      }
      patchRuntime(row.id, {
        ready: pathInfo?.ready ?? false,
        readers: pathInfo?.readers.length ?? 0,
        mediamtxDown: down
      });
      const context = { sourceType: row.sourceType, desiredState: row.desiredState, loop: row.loop };
      const runtime = getRuntime(row.id);
      const status = deriveStatus(runtime, context, now);
      nextStatuses.set(row.id, status);
      if (lastStatuses.get(row.id) !== status) {
        eventBus.emit("stream-state", toRuntimeDto(row.id, runtime, context, now));
      }
    }
    lastStatuses = nextStatuses;
  } catch (err) {
    log14.error(`poll tick failed: ${String(err)}`);
  } finally {
    inFlight = false;
  }
}
function startPoller() {
  if (timer) return;
  timer = setInterval(() => void tick(), env.POLL_INTERVAL_MS);
  void tick();
}
function stopPoller() {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}

// src/index.ts
init_process_kill();
init_logger();
var log15 = logger.child("[boot]");
var STALE_TMP_MAX_AGE_MS = 60 * 60 * 1e3;
async function main() {
  ensureDirs();
  await sweepTmp(STALE_TMP_MAX_AGE_MS);
  runMigrations();
  verifyBinaries();
  let mediamtx;
  if (env.MEDIAMTX_MANAGED === "1") {
    const binaryPath = resolveMediamtxBinary();
    writeMediamtxConfig(env.mediamtxConfigPath, env);
    mediamtx = createMediamtxSupervisor(binaryPath, env.mediamtxConfigPath);
  } else {
    mediamtx = createExternalMediamtxSupervisor();
  }
  await mediamtx.start();
  await reconcileOnBoot();
  startPoller();
  const app = await buildApp({ mediamtx });
  await app.listen({ port: env.PORT, host: env.HOST });
  log15.info(`listening on http://${env.HOST}:${env.PORT}`);
  let shuttingDown = false;
  async function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    log15.info(`received ${signal}, shutting down...`);
    try {
      await app.close();
      stopPoller();
      await stopAll();
      await mediamtx.stop();
      await killAllRegistered();
    } catch (err) {
      log15.error(`error during shutdown: ${String(err)}`);
    } finally {
      process.exit(0);
    }
  }
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("uncaughtException", (err) => {
    log15.error(`uncaught exception: ${String(err)}`);
    void shutdown("uncaughtException");
  });
}
main().catch((err) => {
  log15.error(`fatal boot error: ${String(err instanceof Error ? err.stack ?? err.message : err)}`);
  process.exit(1);
});
//# sourceMappingURL=index.js.map
