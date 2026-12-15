# Chunked Attachment Upload Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Upload file lớn qua các request 4 MiB và trả `202` sau khi ghép đủ file, để FFmpeg và File Storage Platform xử lý ngoài request trình duyệt.

**Architecture:** SQL Server lưu session/job, offset, phase và lease; Docker volume giữ file tạm. Mỗi chunk tuần tự và idempotent; worker của server hiện có xử lý tối đa hai job, trạng thái được client poll. File Storage Platform vẫn nhận một request server-to-server.

**Tech Stack:** Express, Sequelize + SQL Server, Node streams/fs, FFmpeg, React, Axios, Node test runner, Jest/RTL.

**Spec:** `docs/superpowers/specs/2026-12-08-chunked-attachment-upload-design.md`

**Implementation note (2026-12-10):** Client/server chunk API, SQL session, worker, recovery states, and local tests are implemented on `feat/chunked-attachment-upload`. This release assumes one server replica; phase state and startup recovery replace the originally planned lease.

**Nghiệm thu vận hành (2026-12-15):** Người dùng xác nhận phần kiểm tra upload qua ingress, mất mạng và khởi động lại server đã ổn. Các ô checklist bên dưới là các bước của kế hoạch gốc, không phản ánh trạng thái triển khai hiện tại.

## Global Constraints

- Chunk tối đa `4194304` byte; file từ 1 đến `536870912` byte; tối đa hai file được client upload song song, chunk của cùng file tuần tự.
- Mọi API cần JWT; write cần trusted origin; chỉ chủ sở hữu còn là thành viên hội thoại được thao tác session.
- Tổng staging đặt trước tối đa `2147483648` byte; MP4 đặt trước gấp đôi kích thước; giữ tối thiểu `1073741824` byte trống trên volume.
- Không tự retry upload File Storage Platform khi không biết request cũ đã hoàn tất; giữ `uncertain` cho đối soát.
- Giữ endpoint `PUT /conversations/:conversationId/attachments` hiện có trong giai đoạn chuyển đổi; client mới dùng chunk API.

## Review Focus

- Hai PUT cùng offset đến đồng thời: chỉ một chunk được ghi và offset không nhảy hai lần.
- Mất response sau khi chunk đã fsync: retry cùng byte trả offset mới; byte khác nhận `409`.
- Restart giữa `complete` và upload storage: job tiếp tục; restart trong pha storage mơ hồ không tạo file thứ hai.
- File tạm đầy hoặc user mất quyền: không nhận thêm chunk và không lộ path hay API key.
- Reload khi còn đang gửi chunk: UI yêu cầu chọn lại file; job đã `queued` vẫn được theo dõi.

---

### Task 1: Persist session và đặt trước dung lượng

**Files:** Create `server/models/AttachmentUpload.js`, `server/migrations/20261208000001-add-attachment-uploads.js`, `server/services/attachmentUploadService.js`, `server/test/attachmentUploadService.test.js`; update `server/models/init-models.js`.

- [ ] Viết test cho `createSession({ conversationId, userId, originalName, contentType, sizeBytes })`, `getSession(uploadId,userId)`, `reserveBytes(sizeBytes,contentType)` và quyền; kiểm tra quota 2 GiB, MP4 tính gấp đôi, cùng user không vượt giới hạn file chưa gửi.
- [ ] Chạy `node --test test/attachmentUploadService.test.js` trong `server`; test mới fail.
- [ ] Tạo model/table `AttachmentUploads` với `uploadId`, owner/conversation, metadata, `nextOffset`, `reservedBytes`, `status`, `attachmentId`, `errorCode`, `leaseUntil`, timestamps. Dùng transaction/atomic update cho quota và index trên `(status,leaseUntil)` và `(uploaderId,conversationId,status)`.
- [ ] Triển khai service tạo/đọc session, path tạm suy ra từ UUID (không nhận path từ client), `statfs` kiểm tra dung lượng trống. Chạy lại test và commit task.

### Task 2: API nhận chunk idempotent và complete

**Files:** Create `server/controller/attachmentUploadController.js`, `server/routes/attachmentUploadRouter.js`, `server/test/attachmentUploadApi.test.js`; update `server/routes/index.js`, `server/routes/conversationRouter.js`, `server/services/attachmentUploadService.js`.

- [ ] Viết test HTTP cho `POST /conversations/:id/attachment-uploads`, `PUT /attachment-uploads/:id/chunks`, `POST /attachment-uploads/:id/complete`, `GET` và `DELETE`: kích thước/offset hợp lệ, partial body, retry giống/khác byte, concurrent PUT, quyền và idempotent complete.
- [ ] Chạy test API để xác nhận fail.
- [ ] Implement `writeChunk({ uploadId, userId, req })`: kiểm tra `Content-Range`/`Content-Length`, đọc tối đa 4 MiB, khóa một session, ghi đúng offset và fsync trước khi tăng `nextOffset`; hủy request giữa chừng không tăng offset. `complete()` chỉ chuyển sang `queued` khi đủ byte và trả `202`.
- [ ] Chạy test API và test attachment cũ; commit task.

### Task 3: Worker bền vững và dọn file

**Files:** Create `server/services/attachmentUploadWorker.js`, `server/test/attachmentUploadWorker.test.js`; update `server/server.js`, `server/services/messageAttachmentService.js`, `server/services/attachmentUploadService.js`.

- [ ] Viết test cho claim tối đa hai job, MP4 faststart, upload storage, tạo đúng một `MessageAttachment`, trạng thái `ready`/`failed`/`uncertain`, restart ở từng phase, cancel và cleanup không xóa job còn sống.
- [ ] Chạy test worker để xác nhận fail.
- [ ] Tách bước xử lý file đã nhận khỏi `upload()` cũ để worker tái dùng; poll job mỗi 2 giây, ghi phase trước khi gọi upstream, quản lý lease. Sửa cleanup tạm để dựa vào session DB và dọn `receiving` idle quá 24 giờ.
- [ ] Chạy server tests; commit task.

### Task 4: Client gửi chunk và theo dõi trạng thái

**Files:** Update `client/src/features/chat/api.js`, `client/src/features/chat/Chat.jsx`, `client/src/features/chat/components/ChatInput.jsx`, `client/src/features/chat/Chat.test.jsx`; add focused API/upload tests if needed.

- [ ] Viết test cho 50 MiB thành nhiều request ≤4 MiB, hai file song song nhưng chunk cùng file tuần tự, mất response và lấy lại `nextOffset`, `202` → `processing` → `ready`, lỗi/hủy, reload sau `queued` và reload khi `receiving`.
- [ ] Chạy test mới để xác nhận fail.
- [ ] Implement API initiate/chunk/complete/status/cancel; retry chunk tối đa ba lần với backoff và status check. Hiển thị tiến độ theo byte đã xác nhận, sau đó “Đang xử lý...”; chỉ gửi tin khi có `attachmentId` từ trạng thái `ready`.
- [ ] Chạy client tests và `npm.cmd run validate`; commit task.

### Task 5: Hướng dẫn triển khai và kiểm thử qua ingress

**Files:** Update `README.md`, `docs/product-roadmap-2026-12-06.md`; mark `docs/superpowers/plans/2026-12-08-asynchronous-attachment-upload.md` superseded.

- [ ] Ghi migration SQL Server, volume staging, quota 2 GiB và cách theo dõi `queued`/`uncertain`/disk. Không cần API resumable bên File Storage Platform cho luồng chunk browser → chat server.
- [ ] Chạy e2e trên staging qua ingress với MP4 50 MiB: từng request ≤4 MiB, không còn `502` ở 89%, job `ready`, video mới phát trước khi tải hết và tua được. Lặp lại với mất mạng giữa chunk và restart server sau `complete`.
- [ ] Chạy `npm.cmd run validate` và `git diff --check`; commit tài liệu.
