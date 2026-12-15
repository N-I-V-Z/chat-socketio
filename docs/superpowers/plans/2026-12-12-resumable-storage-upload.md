# Resumable File Storage Upload Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Gửi attachment lớn từ chat server sang File Storage Platform bằng upload session 4 MiB để vượt giới hạn gateway 32 MiB mà vẫn tiếp tục được sau mất response hoặc restart.

**Architecture:** Giữ browser → chat server chunks và worker hiện tại. One-shot chỉ dành cho file thực gửi ≤30 MiB; worker dùng File Storage session cho file lớn hơn, lưu session/source trong SQL và tiếp tục bằng GET sau lỗi hoặc restart. Chỉ tạo attachment sau khi storage báo READY.

**Tech Stack:** Node.js fetch/crypto/fs, Express, Sequelize + SQL Server, FFmpeg, `node:test`, Docker Compose.

**Spec:** `docs/superpowers/specs/2026-12-12-resumable-storage-upload-design.md` (giao thức upstream: `.agents/skills/file-storage-platform/SKILL.md`)

**Nghiệm thu vận hành (2026-12-15):** Người dùng xác nhận phần kiểm tra upload file lớn qua ingress, mất mạng và khởi động lại server đã ổn. Các ô checklist bên dưới là các bước của kế hoạch gốc, không phản ánh trạng thái triển khai hiện tại.

## Global Constraints

- One-shot file ≤`31457280` byte; gateway public tối đa `33554432` byte/request. Storage session nhận tổng 1–`536870912` byte, hết hạn 24 giờ nếu chưa bắt đầu complete.
- Mỗi part đúng `4194304` byte trừ part cuối; raw `application/octet-stream`, `Content-Length` chính xác, `X-Content-SHA256` lowercase; không gửi hai part đồng thời trong một session.
- Session chỉ dùng cùng `FILE_STORAGE_API_KEY` có `files:write`; giữ `FILE_STORAGE_FOLDER_NAME` và API key ở server; không thêm biến môi trường bắt buộc.
- `complete` trả 202/processing; chỉ `ready` kèm `data.file` hợp lệ mới được lưu attachment. Khi PUT/complete mơ hồ, GET session trước khi retry.
- Giữ một server replica và `CHAT_UPLOAD_TMP_DIR` trên volume bền vững; giữ giới hạn hiện tại 512 MiB/file, hai worker job, năm attachment/tin và quyền truy cập hiện có.

## Review Focus

- MP4 gốc ≤30 MiB nhưng bản faststart >30 MiB: chọn session theo kích thước bản gửi; test ở Task 3.
- Mất response PUT sau khi storage đã ghi part: GET xác nhận offset/hash rồi bỏ qua part, không tạo 409 lặp; test ở Task 1.
- Restart sau `complete` nhưng trước khi lưu attachment: GET READY và tạo đúng một attachment; test ở Task 3.
- Hủy khi storage đã vào `processing`: chờ READY rồi purge, không gọi DELETE session sai trạng thái; test ở Task 3.
- File tạm optimized mất sau restart: chuyển `uncertain`, không remux âm thầm rồi ghi part khác byte; test ở Task 3.

---

### Task 1: File Storage session protocol

**Files:**

- Create: `server/services/fileStorageUploadSession.js`
- Create: `server/test/fileStorageUploadSession.test.js`
- Modify: `server/services/messageAttachmentService.js` (thêm `projectRoot` vào `storageConfig()`, giữ `root` cho download/one-shot)

**Interfaces:**

- Consumes: `storageConfig()` trả thêm `projectRoot: string` là `<base>/projects/<projectId>`; `root` hiện tại vẫn là `<projectRoot>/files`.
- Produces: `uploadSession(filePath: string, name: string, contentType: string, sizeBytes: number, config: StorageConfig, options: { sessionId?: string, onCreated: (sessionId: string) => Promise<void>, shouldCancel: () => Promise<boolean> }): Promise<{state: "ready", file: object} | {state: "processing", retryAfterMs: number}>`. Export lỗi có `code` ổn định: `STORAGE_SESSION_RETRYABLE`, `STORAGE_SESSION_EXPIRED`, `STORAGE_SESSION_INCONSISTENT`, `UPLOAD_CANCELED`, cùng mã `FILE_REJECTED`/`FILE_TOO_LARGE` khi storage từ chối chắc chắn.

- [ ] **Step 1: Viết test fail** trong `fileStorageUploadSession.test.js`: mock fetch kiểm tra POST `{originalName,contentType,sizeBytes,folderName}`; 50 MiB tạo 13 PUT tuần tự với body, SHA-256, `Content-Length`/part number đúng và kiểm tra `Upload-Offset` sau mỗi 204; complete 202 rồi GET processing/READY trả `file`; GET READY phải được xử lý khi `sessionId` đã có mà không POST lần nữa.
- [ ] **Step 2: Chạy test để thấy fail.** Run: `npm.cmd --prefix server test -- --test-name-pattern="storage session"`. Expected: FAIL do module chưa có.
- [ ] **Step 3: Implement** `uploadSession(...)` đúng interface; đọc từng part từ file bằng offset, không nạp cả file; xác thực `id`, `fileId`, `partSizeBytes === 4194304`, offset và metadata READY (`id`, `projectId`, `contentType`, `sizeBytes`, `status`, `folderId`) trước khi trả file. `onCreated` phải resolve trước PUT đầu tiên.
- [ ] **Step 4: Thêm test fail** cho response PUT mất sau commit, 409, GET trả offset/hash lệch, complete response mất nhưng GET đang uploading với đủ byte (gọi lại complete)/processing/READY, GET/PUT 429/502/transport, 410 expired, `failed.failureCode`, hủy trước complete và hủy sau complete. Các nhánh mơ hồ phải GET và kiểm tra `parts[].sha256`; chỉ retry part chưa ghi, tối đa ba lần có backoff; 409/offset lệch không được bỏ qua. Test log không chứa key, URL/token, tên file hay response body.
- [ ] **Step 5: Implement đối soát/retry** trong cùng module: GET state trước mọi retry mơ hồ, không POST tạo session lần nữa khi session ID đã có; `Retry-After` tối thiểu 2 giây nếu không hợp lệ, giới hạn thời gian chờ trong một lần gọi để nhường worker; trả `processing` khi chưa READY. Test mới và cũ PASS.
- [ ] **Step 6: Commit.** Run: `npm.cmd --prefix server test -- --test-name-pattern="storage session"`; expected PASS. Commit: `git add server/services/fileStorageUploadSession.js server/services/messageAttachmentService.js server/test/fileStorageUploadSession.test.js && git commit -m "feat: add resumable file storage session client"`.

### Task 2: Persist session identity and upload source

**Files:**

- Create: `server/migrations/20261212000001-add-storage-upload-session.js`
- Modify: `server/models/AttachmentUpload.js`
- Modify: `server/test/attachmentUploadService.test.js`

**Interfaces:**

- Produces nullable `storageSessionId: UUID`, `storageSource: STRING(10)` (`original`/`optimized`), `storageSizeBytes: BIGINT`, `storageRetryAt: DATE` trên `AttachmentUploads`. `storageSource` và `storageSizeBytes` được ghi trước POST create; `storageSessionId` được lưu ngay khi POST trả 201, trước PUT đầu tiên. Bốn trường chỉ dùng nội bộ, không thêm vào `publicSession()`.

- [ ] **Step 1: Viết test fail** xác nhận model có bốn trường, migration thêm/xóa bốn cột và `publicSession(row)` không lộ session ID, source, retry time.
- [ ] **Step 2: Chạy test để thấy fail.** Run: `npm.cmd --prefix server test -- --test-name-pattern="storage session persistence"`. Expected: FAIL.
- [ ] **Step 3: Thêm migration/model** đúng tên/kiểu trên; migration chỉ bổ sung nullable columns để hàng cũ còn đọc được. Nếu `publicSession` chưa export, kiểm tra qua `get()` mock DB.
- [ ] **Step 4: Chạy test và commit.** Run: `npm.cmd --prefix server test -- --test-name-pattern="storage session persistence"`; expected PASS. Commit: `git add server/migrations/20261212000001-add-storage-upload-session.js server/models/AttachmentUpload.js server/test/attachmentUploadService.test.js && git commit -m "feat: persist upstream upload sessions"`.

### Task 3: Connect worker, restart and cancellation

**Files:**

- Modify: `server/services/attachmentUploadService.js`
- Modify: `server/services/messageAttachmentService.js`
- Modify: `server/test/attachmentUploadService.test.js`
- Modify: `server/test/messageAttachmentService.test.js`

**Interfaces:**

- Consumes: Task 1 `uploadSession(...)`; Task 2 session/source/retry fields.
- Produces: `processJob(row)` chọn one-shot khi `uploadFile.sizeBytes <= 31457280`, session khi lớn hơn; `tick()` chọn `queued` và `uploading` có `storageSessionId` + `storageRetryAt <= now` (hoặc null), vẫn tối đa hai job. `startWorker()` chỉ đánh dấu `uploading` **không có** session ID là `uncertain`; hàng có session được đối soát bằng GET.

- [ ] **Step 1: Viết test fail**: file >30 MiB dùng session; file ≤30 MiB one-shot; MP4 sau remux vượt 30 MiB dùng session; session ID được save trước PUT; `processing` giữ `uploading`, đặt `storageRetryAt`, trả worker slot; READY tạo đúng một `MessageAttachment`.
- [ ] **Step 2: Chạy test để thấy fail.** Run: `npm.cmd --prefix server test -- --test-name-pattern="upstream session worker"`. Expected: FAIL.
- [ ] **Step 3: Implement route worker** và lưu source thực (`original`/`optimized`) + size trước create. Khi tiếp tục session, không xóa/remux bản optimized; xác nhận file/path/size còn đúng. Sau READY, dùng transaction hiện có để tạo attachment; xóa file tạm chỉ sau ready/failed/canceled chắc chắn.
- [ ] **Step 4: Thêm test fail** cho restart khi PUT/processing/READY, GET tạm lỗi, session expired/failed, crash sau create trước lưu ID, thiếu file tạm, part hash mismatch, hủy khi uploading/processing/READY. Assert retryable lỗi không chuyển `uncertain` hoặc `failed` ngay; lỗi bất nhất chuyển `uncertain` và giữ file tạm; cancel trước complete DELETE session, cancel sau READY purge file bằng key cleanup.
- [ ] **Step 5: Implement recovery/cancel**: `tick()` tiếp tục session theo `storageRetryAt`; `startWorker()` phân biệt session cũ và one-shot; giới hạn retry/backoff, không spin khi storage offline; nếu `cancelRequested`, dùng trạng thái storage thực để chọn DELETE session hoặc purge READY. Giữ `uncertain` cho session creation mơ hồ hay kết quả không đối soát được.
- [ ] **Step 6: Chạy server suite và commit.** Run: `npm.cmd --prefix server test`; expected PASS. Commit: `git add server/services/attachmentUploadService.js server/services/messageAttachmentService.js server/test/attachmentUploadService.test.js server/test/messageAttachmentService.test.js && git commit -m "feat: resume attachment storage uploads across restarts"`.

### Task 4: Bound legacy one-shot path and document rollout

**Files:**

- Modify: `server/services/messageAttachmentService.js`
- Modify: `server/test/messageAttachmentService.test.js`
- Modify: `README.md`
- Modify: `docs/superpowers/specs/2026-12-08-chunked-attachment-upload-design.md` (đánh dấu đoạn “storage vẫn one-shot” đã được thay thế bởi spec mới)

**Interfaces:**

- Consumes: Task 3 worker session behavior.
- Produces: legacy `PUT /api/v1/conversations/:id/attachments` trả `413 FILE_TOO_LARGE` trước khi nhận body nếu declared size >30 MiB; `uploadToStorage(...)` one-shot từ chối file thực >30 MiB để không gửi request vượt gateway. Avatar vẫn dùng luồng riêng.

- [ ] **Step 1: Viết test fail** cho legacy request >30 MiB, bản MP4 remux vượt 30 MiB, one-shot ≤30 MiB và avatar; xác nhận lỗi size rõ ràng, không phát POST lớn tới storage.
- [ ] **Step 2: Chạy test để thấy fail.** Run: `npm.cmd --prefix server test -- --test-name-pattern="one-shot gateway limit"`. Expected: FAIL.
- [ ] **Step 3: Implement guard** ở legacy HTTP path và tại `uploadToStorage`; cập nhật README về hai chặng chunk, migration, API key `files:write`, folder hiện có, volume, one-shot 30 MiB và storage session 512 MiB; không yêu cầu sửa Compose/env chỉ vì giao thức mới.
- [ ] **Step 4: Chạy suite và kiểm tra diff.** Run: `npm.cmd --prefix server test`, `git diff --check`; expected PASS/không lỗi. Commit: `git add server/services/messageAttachmentService.js server/test/messageAttachmentService.test.js README.md docs/superpowers/specs/2026-12-08-chunked-attachment-upload-design.md && git commit -m "fix: cap legacy storage uploads below gateway limit"`.

### Task 5: End-to-end rollout evidence

**Files:**

- Modify: `README.md` (chỉ khi nghiệm thu phát hiện hướng dẫn còn thiếu)

**Interfaces:**

- Consumes: Tasks 1–4; không đổi API browser.
- Produces: bằng chứng staging cho upload nhỏ, MP4 ~50 MiB, restart giữa upload và khi processing.

- [ ] **Step 1: Chạy local/server test và build client.** Run: `npm.cmd --prefix server test`, `npm.cmd --prefix client test -- --watch=false`, `npm.cmd --prefix client run build`; expected PASS.
- [ ] **Step 2: Sau khi deploy staging với migration**, upload MP4 ~50 MiB qua app, xác nhận từng upstream PUT có body ≤4194304 byte, `complete` 202 rồi GET READY, chat upload READY, video phát/tua được; thử cắt kết nối một PUT và restart server trong `processing`, không có file/attachment trùng. Kiểm tra file ≤30 MiB vẫn one-shot và legacy >30 MiB trả 413.
- [ ] **Step 3: Ghi nhận giới hạn nghiệm thu.** Nếu không có staging/credential trong môi trường thực thi, báo rõ các bước production chưa chạy; không tuyên bố đã nghiệm thu E2E. Commit README chỉ nếu đã sửa.
