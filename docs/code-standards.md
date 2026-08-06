# Code Standards & Conventions — RTSP Camera Simulator

**Date:** 2026-08-06 | **Enforced by:** TypeScript strict, ESLint, Vitest

Codebase follows YAGNI (You Aren't Gonna Need It) + KISS (Keep It Simple, Stupid) + DRY (Don't Repeat Yourself) principles. All standards verified against actual source; no speculation.

---

## Language & Type Safety

### TypeScript Configuration
- **Compiler**: `tsconfig.json` with `strict: true` enabled.
- **No unchecked indexed access**: `noUncheckedIndexedAccess: true` → must guard `obj[key]` before use.
- **Module resolution**: npm workspaces (`server/`, `web/`, `shared/`); tsconfig paths + Vite aliases for source-sharing (`shared/src/*`).
- **Build output**: 
  - **Server**: esbuild to CommonJS bundle (`dist/index.js`, ~77 kB).
  - **Web**: Vite to ES modules + tree-shake (598 kB JS, gzip 184 kB).

### No Runtime Anys
- Type coverage is 100% — all `any` references either justified or eliminated.
- Generic inference preferred over explicit any.
- Branded types used for domain values (e.g., `type StreamId = string & { readonly __brand: 'StreamId' }`).

---

## File Organization

### Naming Convention
- **Files**: kebab-case (e.g., `ffmpeg-args-builder.ts`, `stream-runtime-registry.ts`, `sse-routes.ts`).
- **Directories**: lowercase words (e.g., `server/src/streams/`, `web/src/features/`, `shared/src/`).
- **Classes/types**: PascalCase (e.g., `AppError`, `StreamDto`, `VideoProbe`).
- **Functions/variables**: camelCase (e.g., `buildFfmpegArgs`, `deriveStatus`, `syncPublishAuth`).

### File Size Discipline
- **Max 200 lines per file** (target; verified in all source code).
- **Rationale**: smaller files are easier to reason about, test, and review.
- **Examples of proper splits**:
  - `ffmpeg-process-manager.ts` (process lifecycle) + `ffmpeg-exit-handler.ts` (backoff/retry logic).
  - `publish-auth-sync.ts` (auth computation) separate from `status-poller.ts` (polling loop).
  - `stream-validation.ts` (Zod schemas) separate from `stream-service.ts` (CRUD).

### Directory Structure

```
server/src/
├── config/         # env.ts (Zod validation, derived paths)
├── db/             # schema.ts, client.ts, migrations
├── media/          # ffmpeg-binaries, ffprobe-metadata
├── mediamtx/       # binary-resolver, config-generator, control-api-client, supervisors
├── streams/        # Core engine: 13 focused files
│  ├── ffmpeg-args-builder.ts (pure)
│  ├── ffmpeg-process-manager.ts (lifecycle)
│  ├── ffmpeg-exit-handler.ts (backoff)
│  ├── stream-validation.ts (Zod)
│  ├── stream-service.ts (CRUD)
│  ├── stream-actions.ts (start/stop/restart)
│  ├── stream-routes.ts (HTTP routes)
│  ├── stream-runtime-registry.ts (in-memory state)
│  ├── external-path-manager.ts (external registration)
│  ├── publish-auth-sync.ts (auth allow-list, pure)
│  ├── status-poller.ts (1s tick, state diffing)
│  └── stderr-classifier.ts (log parsing, pure)
├── events/         # event-bus, stream-event-log, sse-routes
├── videos/         # video-service, upload-handler, video-routes
├── system/         # system-routes (health/info)
├── whep/           # whep-proxy-plugin (CORS fallback)
├── utils/          # backoff, file-paths, http-errors, logger, process-kill
├── app.ts          # Fastify instance builder
└── index.ts        # Boot sequence + graceful shutdown
```

---

## Core Patterns

### Error Handling: `AppError`

```typescript
// server/src/utils/http-errors.ts
export class AppError extends Error {
  readonly code: string;
  readonly statusCode: number;
  readonly details?: unknown;

  constructor(code: string, statusCode: number, message: string, details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }
}
```

**Usage:**
```typescript
throw new AppError('PATH_TAKEN', 400, 'Path already in use', { path: name });
throw new AppError('MEDIAMTX_ERROR', 503, 'Control API unreachable');
```

**Mapping**: Fastify error handler in `app.ts` serializes to `{ error: { code, message, details? } }`, hiding 5xx internals from clients.

### Validation: Zod at Boundaries

**Stream validation** (`stream-validation.ts`):
```typescript
const createStreamSchema = z.object({
  name: z.string().min(1).max(64).regex(PATH_RE, 'Invalid path'),
  sourceType: z.enum(['file', 'external']),
  videoId: z.string().optional(), // file streams only
  mode: z.enum(['copy', 'transcode']).default('copy'),
  videoCodec: z.enum(['h264', 'h265']).default('h264'),
  // ... other config fields
});

// In routes:
const { data, error } = createStreamSchema.safeParse(req.body);
if (error) throw new AppError('INVALID_REQUEST', 400, 'Validation failed', error.flatten());
```

**Discriminated by source type** (post-MVP fix):
- `filePatchSchema.strict()` — rejects auth fields (strict mode).
- `externalPatchSchema` — allows three-state auth (untouched / clear / set).

### Pure Functions as Seams

**Highest-value testable surfaces** (unit-tested exhaustively):

1. **`ffmpeg-args-builder.ts#buildFfmpegArgs`** (pure)
   - Input: stream config, file path, RTSP URL.
   - Output: ffmpeg CLI args (string[]).
   - No I/O, no env reads (env passed as parameters).
   - Test matrix: copy/transcode × H.264/H.265 × audio modes × loop × scale.

2. **`stream-runtime-registry.ts#deriveStatus`** (pure)
   - Input: ffmpeg process state, MediaMTX ready flag, timestamps, retry count.
   - Output: stream status (STOPPED | STARTING | RUNNING | WAITING | ERROR).
   - No I/O, no side effects.
   - Test: exhaustive state machine coverage (12 conditions verified).

3. **`publish-auth-sync.ts#buildAuthInternalUsers`** (pure)
   - Input: stream list, auth config.
   - Output: MediaMTX `authInternalUsers` array + auth-less path allow-list.
   - Test: coverage of 0/1/N auth'd paths + regex alternation safety.

4. **`utils/backoff.ts#nextDelayMs`** (pure)
   - Input: attempt count.
   - Output: exponential backoff delay (1, 2, 4, 8, 16s, capped 30s).
   - Test: growth curve + cap verification.

5. **`media/ffprobe-metadata.ts#parseFrameRate`** (pure)
   - Input: frame rate string (e.g., "30000/1001", "25/1").
   - Output: decimal fps.
   - Test: fraction parsing + edge cases (0/0, undefined).

**Benefit**: pure functions are **isolation-testable** without mocks or dependency injection. Test suites import them directly and assert outputs.

### Dependency Injection Seams (Tests Only)

**Test-only hook** (not exported in production):
```typescript
// server/src/streams/ffmpeg-process-manager.ts
let spawnImpl = child_process.spawn; // default

export function setSpawnImplForTests(impl: typeof child_process.spawn) {
  spawnImpl = impl;
}

async function spawnProcess(entry: ManagedEntry) {
  // ... setup code ...
  const proc = spawnImpl('ffmpeg', [...args], { /* opts */ });
  // ... rest of lifecycle ...
}
```

**Integration tests** replace `spawnImpl` with a fake Node child process (real OS process, not mocked module) — exercises actual backoff/exit/registry wiring.

**MediaMTX Control API tests** use a real `node:http` stub server (`helpers/mediamtx-stub-server.ts`) that implements the v3 endpoints — tests the actual fetch-based client including timeouts and 400-on-duplicate-add behavior.

### No Module-Level Mocks

- **Rationale**: `vi.mock()` hides real behavior; tests should exercise the genuine implementation.
- **Exceptions**: none in core server logic (DB factory uses a temp file per test, not a mock).

---

## Shared Types (`shared/src/`)

Consumed as **TS source** by both server and web via tsconfig paths + Vite alias (no build step, no publish).

```typescript
// shared/src/stream-types.ts
export interface StreamDto {
  id: string;
  name: string;
  sourceType: 'file' | 'external';
  desiredState: 'running' | 'stopped';
  status: 'STOPPED' | 'STARTING' | 'RUNNING' | 'WAITING' | 'ERROR';
  // ... config fields (video codec, fps, etc.)
  hasPublishAuth: boolean; // write-only field: publishPass never in DTO
}

export type CreateStreamInput = Omit<StreamDto, 'id' | 'status' | 'desiredState'>;

// Union types for exhaustive match checking:
export type StreamMode = 'copy' | 'transcode';
export type StreamCodec = 'h264' | 'h265';
export type StreamAudioMode = 'copy' | 'transcode' | 'none';
```

**No barrel exports** (`index.ts`); each module imports directly from source files for tree-shake clarity.

---

## Database & ORM (`server/src/db/`)

**Drizzle ORM** with better-sqlite3 (synchronous, transactional, zero external services).

```typescript
// schema.ts: full schema in one file (phase-01, no migrations mid-project)
export const streams = sqliteTable('streams', {
  id: text('id').primaryKey(),
  name: text('name').notNull().unique(),
  sourceType: text('sourceType', { enum: ['file', 'external'] }).notNull(),
  videoId: text('videoId'), // only for file-source
  desiredState: text('desiredState', { enum: ['running', 'stopped'] }).notNull().default('stopped'),
  // ... config columns ...
  publishUser: text('publishUser'),
  publishPass: text('publishPass'), // stored plaintext (LAN simulator, logged over HTTP, acceptable)
  createdAt: text('createdAt').notNull(),
  updatedAt: text('updatedAt').notNull(),
});

// client.ts: module-level singleton
import Database from 'better-sqlite3';
export const db = new Database(env.dbPath, { create: true });
export const drizzle = new Drizzle({ client: db });
// Side effect: creates data dir + migrations on import
```

**Transactions** (basic sync):
```typescript
const stmt = db.transaction(() => {
  db.insert(streams).values(newStream);
  db.insert(stream_events).values(logEntry);
  // Atomic commit
});
stmt();
```

**No N+1**: queries optimized per phase-03 spec (e.g., `listStreams()` + 1 MediaMTX call, not per-stream).

---

## HTTP & REST

### Fastify Server (`app.ts`)

```typescript
export async function buildApp() {
  const app = fastify();

  // Error handler: convert AppError to JSON, hide 5xx internals
  app.setErrorHandler((error, req, reply) => {
    if (error instanceof AppError) {
      reply.status(error.statusCode).send({ error: { code: error.code, message: error.message, details: error.details } });
    } else {
      reply.status(500).send({ error: { code: 'INTERNAL_ERROR', message: 'Internal server error' } });
    }
  });

  // Multipart: @fastify/multipart (busboy-based, streaming upload)
  await app.register(fastifyMultipart, { limits: { fileSize: 2 * 1024 * 1024 * 1024 } }); // 2GB cap

  // Routes
  app.register(videoRoutes, { prefix: '/api/videos' });
  app.register(streamRoutes, { prefix: '/api/streams' });
  app.register(sseRoutes, { prefix: '/api' });
  app.register(systemRoutes, { prefix: '/api' });

  // SPA fallback (production: serve built web/)
  if (process.env.NODE_ENV === 'production') {
    app.register(fastifyStatic, { root: path.join(__dirname, '../web/dist') });
    app.setNotFoundHandler((req, reply) => {
      reply.sendFile('index.html'); // client-side routing
    });
  }

  return app;
}
```

### Route Pattern (`stream-routes.ts`)

```typescript
export async function streamRoutes(app: FastifyInstance) {
  // GET /api/streams
  app.get('/', async (req, reply) => {
    const streams = await streamService.listStreams();
    reply.send(streams.map(toStreamDto));
  });

  // POST /api/streams
  app.post('/', async (req, reply) => {
    const { data, error } = createStreamSchema.safeParse(req.body);
    if (error) throw new AppError('INVALID_REQUEST', 400, '...', error.flatten());
    
    const stream = await streamService.createStream(data);
    reply.status(201).send(toStreamDto(stream));
  });

  // PATCH /api/streams/:id (updated config while running)
  app.patch('/:id', async (req, reply) => {
    const { data, error } = patchStreamSchema.safeParse(req.body);
    if (error) throw new AppError('INVALID_REQUEST', 400, '...', error.flatten());

    // Stop old config, apply new, sync auth, restart
    await streamActions.patchAndRestart(req.params.id, data);
    const updated = await streamService.getStream(req.params.id);
    reply.send(toStreamDto(updated));
  });
}
```

### DTO Mapping

**Write-only fields** (security): publish password never in `toStreamDto()`:
```typescript
export function toStreamDto(stream: Stream, runtime: RuntimeDto): StreamDto {
  return {
    id: stream.id,
    name: stream.name,
    // ... other fields ...
    hasPublishAuth: !!(stream.publishUser && stream.publishPass), // boolean flag, not the secret
    // publishPass intentionally omitted
  };
}
```

---

## Testing Strategy

### Test Layout

```
server/tests/
├── unit/                 # Pure functions, no I/O
│  ├── ffmpeg-args-builder.test.ts
│  ├── derive-status.test.ts
│  ├── backoff.test.ts
│  └── ... (8 files, 40+ tests)
├── integration/          # HTTP routes, temp DB, stub MediaMTX
│  ├── stream-routes.test.ts
│  ├── video-routes.test.ts
│  ├── sse-routes.test.ts
│  └── control-api-client.test.ts
├── smoke/                # Real MediaMTX v1.20.0 (gated SMOKE=1)
│  └── publish-auth.smoke.test.ts
└── helpers/
   ├── build-test-app.ts (app factory + temp DB)
   ├── mediamtx-stub-server.ts (real HTTP, implements v3 API)
   ├── fake-ffmpeg-spawn.ts (trivial Node child, genuine OS process)
   └── vitest-setup-env.ts (per-file DATA_DIR isolation)
```

### Test Configuration

```typescript
// server/vitest.config.ts
export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    setupFiles: ['./tests/helpers/vitest-setup-env.ts'],
  },
});
```

**No fake timers by default** (real promise/event loop); backoff + poller tests use `vi.useFakeTimers()` locally.

### Integration Test Pattern

```typescript
// Example: stream-routes.test.ts
it('POST /streams with duplicate path → 400', async () => {
  const app = await buildTestApp(); // temp DB + stub MediaMTX
  
  await app.inject({
    method: 'POST',
    url: '/api/streams',
    payload: { name: 'cam1', sourceType: 'file', videoId: vid, mode: 'copy' },
  });
  
  // Second create same path
  const res2 = await app.inject({
    method: 'POST',
    url: '/api/streams',
    payload: { name: 'cam1', sourceType: 'file', videoId: vid, mode: 'copy' },
  });
  
  expect(res2.statusCode).toBe(400);
  expect(res2.json()).toMatchObject({ error: { code: 'PATH_TAKEN' } });
});
```

### Smoke Test (Real Binary)

```typescript
// publish-auth.smoke.test.ts (gated by SMOKE=1 env var)
it('anonymous publish to auth\'d path rejected by MediaMTX v1.20.0', async () => {
  const mediaServer = new ProcessSupervisor(mediamtxBinary, config); // real v1.20.0
  await mediaServer.start();

  // Real ffmpeg publish: no creds on an auth'd path
  const pub = spawn('ffmpeg', [...args, `rtsp://localhost:8554/protected`]);
  const stderr = collectStderr(pub);

  await waitForExit(pub, 5000);
  expect(stderr).toContain('401');
});
```

### Test Execution

```bash
npm test                 # Unit + integration, <20s, no network
SMOKE=1 npm test        # + smoke suite, real MediaMTX, ~5s
npm test -- --watch     # Interactive watch mode
npm test -- coverage    # Coverage report (text)
```

**No skipped tests** (strict discipline); all green on every commit.

---

## Frontend Standards (`web/src/`)

### Framework & Build
- **React 18** + Vite (ES modules, tree-shake).
- **TypeScript strict** (same as server).
- **Tailwind CSS** + shadcn/ui (component library, not styled-components).
- **React Query**: server state sync (CRUD hooks, caching, refetch).

### Component Organization

```typescript
// web/src/features/streams/stream-form-dialog.tsx
export interface StreamFormDialogProps {
  open: boolean;
  stream?: StreamDto;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
}

export function StreamFormDialog({ open, stream, onOpenChange, onSuccess }: StreamFormDialogProps) {
  const { form, onSubmit, isLoading } = useStreamForm(stream);
  
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={form.handleSubmit(onSubmit)}>
          {/* Source type radio + conditional fields */}
          {form.watch('sourceType') === 'file' && (
            <VideoSelect /> // no auth fields for file streams
          )}
          {form.watch('sourceType') === 'external' && (
            <AuthFields /> // three-state: untouched / clear / set
          )}
          <button type="submit" disabled={isLoading}>Save</button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
```

### Hook Pattern (React Query)

```typescript
// web/src/hooks/use-streams.ts
export function useStreams() {
  return useQuery({
    queryKey: ['streams'],
    queryFn: () => apiClient.get('/streams'),
    refetchInterval: 60_000, // 1min (SSE keeps UI live)
  });
}

export function useStreamMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: CreateStreamInput) => apiClient.post('/streams', data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['streams'] });
    },
  });
}
```

### Zod for Form Validation

```typescript
// web/src/features/streams/stream-form-schema.ts
export const streamFormSchema = z.object({
  name: z.string().min(1, 'Required').max(64),
  sourceType: z.enum(['file', 'external']),
  videoId: z.string().optional(),
  mode: z.enum(['copy', 'transcode']).default('copy'),
  preset: z.enum(PRESET_VALUES).default('veryfast'),
  // ... encoding fields ...
}).refine((d) => {
  if (d.sourceType === 'file') return !!d.videoId;
  return true; // external: no videoId
}, { message: 'File stream requires video selection', path: ['videoId'] });
```

---

## Process Hygiene

### Graceful Shutdown

```typescript
// server/src/index.ts
const signals = ['SIGINT', 'SIGTERM'];
signals.forEach(sig => {
  process.on(sig, async () => {
    logger.info(`Received ${sig}, shutting down...`);
    
    await app.close(); // Stop accepting requests
    poller.stop(); // Stop 1s tick
    await streamActions.stopAll(); // Stop all ffmpeg processes
    mediamtxSupervisor?.stop(); // Stop MediaMTX child
    
    await processKill.killAllRegistered(); // Sweep any stragglers
    process.exit(0);
  });
});
```

### PID Tracking (`utils/process-kill.ts`)

```typescript
const pidRegistry = new Map<number, ProcessEntry>();

export function registerPid(pid: number, name: string) {
  pidRegistry.set(pid, { pid, name, startTime: Date.now() });
}

export async function killTree(pid: number) {
  if (process.platform === 'win32') {
    spawn('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true });
  } else {
    // Linux/macOS: fallback to -pid (process group) with ESRCH recovery
    try {
      process.kill(-pid, 'SIGTERM');
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ESRCH') throw e;
      // Process group doesn't exist; try individual PID
      process.kill(pid, 'SIGTERM');
    }
  }
}

export async function killAllRegistered() {
  for (const [pid] of pidRegistry) {
    await killTree(pid);
  }
  pidRegistry.clear();
}
```

**Windows-specific:**
- `spawn(..., { windowsHide: true })` hides console window.
- `taskkill /PID <pid> /T /F` kills process tree forcefully.

**POSIX-specific:**
- `-pid` (negative pid) targets process group; fallback to individual SIGTERM on ESRCH.

---

## Logging & Observability

### Logger

```typescript
// server/src/utils/logger.ts
const logger = new Logger('app');
logger.info('Server starting');
logger.child('streams').warn('Stream publish auth misconfigured');
logger.error('FFmpeg crash', { pid, code, signal, stderr });
```

**No external logging service** (MVP — stdout only, structured for Docker log ingestion).

### Event Log

```typescript
// server/src/events/stream-event-log.ts
export class StreamEventLog {
  private ringBuffer = new Map<string, EventEntry[]>(); // per-stream, 500 event cap
  
  append(streamId: string, event: StreamEvent) {
    if (!this.ringBuffer.has(streamId)) {
      this.ringBuffer.set(streamId, []);
    }
    const events = this.ringBuffer.get(streamId)!;
    events.push({ timestamp: Date.now(), ...event });
    if (events.length > 500) events.shift(); // Ring buffer
    
    db.insert(stream_events).values({ streamId, ...event }); // Persist
  }
}
```

**Exposed via API** (`GET /api/streams/:id/events`) and SSE (`stream-event` payload).

---

## Commit Conventions

**Conventional Commits** (no AI references):

```
feat: add WHEP fallback reverse proxy for CORS
fix: guard SSE snapshot write against closed stream
refactor: extract ffmpeg exit backoff to separate module
test: add race condition test for double-spawn

[body paragraph if needed]
```

**No `chore`, `docs` for `.claude/` directory changes** (per project CLAUDE.md).

---

## Key Files Under 200 LOC

- ✅ `ffmpeg-args-builder.ts` (52 LOC)
- ✅ `ffmpeg-exit-handler.ts` (65 LOC)
- ✅ `backoff.ts` (18 LOC)
- ✅ `stream-validation.ts` (131 LOC)
- ✅ `process-kill.ts` (42 LOC)
- ✅ `stderr-classifier.ts` (45 LOC)
- ✅ All web components (functional, ≤150 LOC typical)

---

## Anti-Patterns (Avoided)

| Anti-Pattern | Why Avoided | Alternative |
|--------------|------------|-------------|
| `vi.mock()` in core tests | Hides real behavior | Import pure functions directly; stub via DI seams |
| `any` types | Breaks type safety | Generic inference; branded types for domain values |
| TODO comments | Debt marker | Fix immediately or create backlog task |
| Mutable state in pure functions | Test complexity | Pure functions receive all inputs as parameters |
| Shell interpolation (spawn) | Injection surface | Always use `spawn(cmd, [arg1, arg2, ...])` form |
| Concurrent stream mutations (no lock) | Race conditions | Zod validation gates; MediaMTX handles path collisions (400) |
| Unguarded `obj[key]` access | Runtime errors | Use `noUncheckedIndexedAccess: true` + guards |
| Orphan processes on crash | Resource leak | PID registry + `killAllRegistered()` in shutdown handler |

---

## References

- **Tech Stack Justification**: `docs/tech-stack.md`
- **System Architecture**: `docs/system-architecture.md` (data flow, auth model)
- **Codebase Module Map**: `docs/codebase-summary.md` (file-by-file breakdown)
- **Implementation Plan**: `plans/260806-1349-rtsp-camera-simulator/plan.md`
