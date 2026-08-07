# Brainstorm: Jenkins CI/CD Pipeline

## Problem Statement

Repo có `.github/workflows/*.yml` nhưng nội dung (skill-lint checks, semantic-release, Discord webhook) không khớp app camera-simulator thật — không chạy `npm test`/`npm run lint`/build của app. Cần Jenkinsfile CI/CD thật cho app, chạy trên Jenkins server đã cài sẵn.

## Requirements (từ Q&A)

- CI + CD đầy đủ trong 1 Jenkinsfile
- Jenkins server = chính deploy server (build và deploy tại chỗ, không SSH remote, không push registry)
- Trigger CD (build+deploy) chỉ khi push `main`; CI (lint+test) chạy mọi branch/PR
- Host chỉ có Docker, không có Node cài sẵn → lint/test chạy trong container `node:24-slim`
- Data (SQLite DB + uploaded videos) phải sống sót qua Jenkins workspace rebuild/cleanup

## Evaluated Approaches

### Deploy target
- SSH vào VPS riêng → loại, không cần vì Jenkins = server
- Push registry, server tự pull → loại, thừa phức tạp (YAGNI) vì cùng máy
- **Chọn: build + `docker compose up -d --build` trực tiếp trên host** ✓

### Data persistence (bind mount vs named volume)
- Bind mount `./data` (relative, theo workspace) — rủi ro: Jenkins `cleanWs()` hoặc multibranch workspace khác nhau có thể xóa/orphan data
- Bind mount absolute path (`/opt/camera-simulator-data`) — an toàn nhưng cần sửa compose để tham số hóa path, thêm 1 biến môi trường phải nhớ set đúng
- **Chọn: Docker named volume** (`camera-simulator-data:/app/data`) — độc lập hoàn toàn với Jenkins workspace, không phụ thuộc kỷ luật thao tác, cách chuẩn cho production data ✓

### Node runtime cho CI
- Cài Node trực tiếp trên host — loại, host chỉ có Docker theo xác nhận
- **Chọn: chạy lint/test trong `node:24-slim` container** (Jenkins Docker Pipeline `docker.image().inside`), cài thêm `python3 make g++` cho `better-sqlite3` fallback compile (khớp cách Dockerfile hiện tại làm ở stage `deps`) ✓

## Final Solution

**Jenkinsfile (declarative) tại repo root**, Jenkins Multibranch Pipeline job:

| Stage | Chạy khi | Nội dung |
|---|---|---|
| Checkout | mọi branch | `checkout scm` |
| Install & Test | mọi branch | container `node:24-slim`: apt install `python3 make g++`, `npm ci`, `npm run lint`, `npm test` |
| Deploy | chỉ `branch == 'main'` | host trực tiếp: `docker compose up -d --build` |

**docker-compose.yml đổi**: `./data:/app/data` → named volume `camera-simulator-data:/app/data` + khai báo `volumes: camera-simulator-data:` ở top-level.

Không cần: registry credentials, SSH credentials, rollback tự động (ngoài scope hiện tại).

## Implementation Considerations & Risks

- **KHÔNG được `cleanWs()`** trước/sau deploy stage nếu còn dùng bind mount ở transition period — nhưng với named volume thì rủi ro này biến mất hoàn toàn, có thể `cleanWs()` an toàn.
- Cần update `docs/deployment-guide.md` phần backup: đổi từ "copy thư mục `./data`" sang lệnh backup qua `docker run` tạm mount volume (`docker run --rm -v camera-simulator-data:/data -v $(pwd):/backup alpine tar czf /backup/data.tar.gz /data`).
- `docker compose down -v` sẽ xóa volume — pipeline không được dùng flag `-v`, chỉ `up -d --build`.
- Jenkins agent cần outbound internet cho `npm ci` (tải `ffmpeg-static`/`ffprobe-static`) và `pretest` fixture generation.
- Jenkins user cần quyền Docker socket trên host (thường có sẵn vì compose đang chạy thủ công).
- `.github/workflows/*.yml` hiện tại không đụng tới — không liên quan scope này.

## Success Metrics / Validation

- Push lên branch bất kỳ → Jenkins job tự chạy lint + test, fail thì block.
- Push/merge vào `main` → container `app` rebuild và restart tự động, `mediamtx` không bị ảnh hưởng (đã stateless, không rebuild lại trừ khi image đổi).
- Sau nhiều lần deploy liên tiếp, DB + video upload trong volume vẫn còn nguyên (test bằng cách kiểm tra data trước/sau vài lần deploy giả lập).
- `docker volume inspect camera-simulator_camera-simulator-data` trả về volume tồn tại độc lập với Jenkins workspace.

## Next Steps

- User đã approve thiết kế ("ok").
- Chờ quyết định: có tạo implementation plan chi tiết qua `/ck:plan` không.

## Unresolved Questions

- Tên chính xác Jenkins job (Multibranch Pipeline) và branch source (Git URL, credentials) chưa xác nhận — cần biết khi viết Jenkinsfile thật.
- Chưa rõ image `app` cũ (trước khi đổi sang named volume) đã có data quan trọng trong `./data` cần migrate sang volume mới hay không — nếu server đã chạy production trước đó, cần bước migrate data một lần (`docker run` copy `./data` → volume) trước khi áp dụng compose mới.
