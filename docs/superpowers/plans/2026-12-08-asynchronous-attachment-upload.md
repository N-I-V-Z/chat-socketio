# Asynchronous Attachment Upload Implementation Plan

> Superseded by `docs/superpowers/plans/2026-12-08-chunked-attachment-upload.md`: production ngắt request trước khi nhận đủ body, nên cần chunking cùng xử lý bất đồng bộ.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Trả lời upload sau khi nhận đủ body, xử lý MP4 và File Storage Platform trong job bền vững, cho client theo dõi đến khi attachment sẵn sàng.

**Architecture:** SQL Server lưu job và lease; file tạm ở volume bền vững. API nhận body rồi trả `202`, worker xử lý và chuyển trạng thái; client lấy trạng thái theo `uploadId`. Giữ File Storage Platform server-to-server.

**Tech Stack:** Express, Sequelize/SQL Server, Node streams, FFmpeg, React, Jest/RTL, Node test runner.

**Spec:** `docs/superpowers/specs/2026-12-08-asynchronous-attachment-upload-design.md`

## Global Constraints

- Chỉ trả `202` sau khi đã ghi đủ body; ingress phải nhận được file 512 MiB trước khi triển khai.
- Giữ tối đa hai job xử lý đồng thời, 512 MiB/file, năm attachment/tin và kiểm tra quyền ở mọi endpoint.
- Dùng `attachmentId` hiện có chỉ khi job `ready`; không để client thấy API key hoặc đường dẫn file tạm.
- Không retry upload storage có kết quả mơ hồ nếu File Storage Platform chưa hỗ trợ idempotency/tra cứu theo request ID.

## Review Focus

- Browser ngắt body giữa chừng: không có job và không còn file tạm.
- Server restart sau `202`: job tiếp tục hoặc chuyển trạng thái lỗi rõ ràng, không nằm `processing` vô hạn.
- Hai worker cùng nhận một job: chỉ một worker được lease và tạo attachment.
- User mất quyền hội thoại khi job chạy: không thể xem trạng thái hoặc dùng attachment.
- Storage nhận file nhưng mất response: job `uncertain`, không tự tạo bản sao khi retry.

---

### Task 1: Job bền vững và quyền truy cập

**Files:** Create `server/models/AttachmentUpload.js`, `server/migrations/<timestamp>-add-attachment-uploads.js`, `server/services/attachmentUploadJobService.js`, `server/test/attachmentUploadJobService.test.js`; update `server/models/init-models.js`.

- [ ] Viết test cho `createJob`, `getJob`, `claimNextJob`, `completeJob`, `failJob`: người khác không đọc được; claim cạnh tranh chỉ một worker thắng; lease quá hạn được xử lý; `ready` chỉ có một `attachmentId`.
- [ ] Chạy `npm.cmd --prefix server test -- --test-name-pattern="attachment upload job"`; test mới phải fail.
- [ ] Tạo bảng job với `uploadId`, `conversationId`, `uploaderId`, `originalName`, `contentType`, `sizeBytes`, `tempPath`, `status`, `attachmentId`, `errorCode`, `leaseUntil`, `attempts`, timestamps và index `(status, leaseUntil)`; triển khai các hàm đã test bằng transaction/compare-and-set.
- [ ] Chạy lại test; tất cả phải pass. Commit riêng migration và job service.

### Task 2: API nhận file và theo dõi job

**Files:** Update `server/services/messageAttachmentService.js`, `server/controller/attachmentController.js`, `server/routes/conversationRouter.js`; create `server/routes/attachmentUploadRouter.js`, `server/test/attachmentUploadApi.test.js`.

- [ ] Viết test HTTP cho body hợp lệ trả `202 {uploadId,status:"queued"}` sau khi file tạm đóng; body thiếu/quá lớn/bị ngắt không tạo job; `GET`/`DELETE` yêu cầu auth, quyền hội thoại và quyền sở hữu.
- [ ] Chạy test mới để xác nhận fail.
- [ ] Tách bước nhận body của `upload()` khỏi xử lý storage. Ghi file tạm, tạo job, trả `202`; thêm endpoint `GET/DELETE /api/v1/attachment-uploads/:uploadId` và kiểm tra quyền.
- [ ] Chạy test mới và test upload hiện có; cập nhật test cũ theo hợp đồng `202`. Commit API.

### Task 3: Worker và dọn dẹp

**Files:** Create `server/services/attachmentUploadWorker.js`, `server/test/attachmentUploadWorker.test.js`; update `server/server.js`, `server/services/messageAttachmentService.js`.

- [ ] Viết test cho MP4 remux rồi upload, tạo đúng một `MessageAttachment`; lỗi rõ ràng → `failed`; kết quả upstream mơ hồ → `uncertain`; restart/lease hết hạn không nhân đôi; hủy và cleanup xóa file tạm/remote theo trạng thái.
- [ ] Chạy test mới để xác nhận fail.
- [ ] Worker claim tối đa hai job, gia hạn lease trong xử lý, dùng upload storage hiện có, hoàn tất atomically và khởi chạy cùng server. Giữ file tạm đến trạng thái cuối; cleanup quét job/file cũ theo DB trước khi xóa.
- [ ] Chạy test worker và `npm.cmd --prefix server test`; commit worker.

### Task 4: Client theo dõi tiến độ đến khi sẵn sàng

**Files:** Update `client/src/features/chat/api.js`, `client/src/features/chat/Chat.jsx`, `client/src/features/chat/components/ChatInput.jsx`, `client/src/features/chat/Chat.test.jsx`.

- [ ] Viết test: sau khi body gửi xong UI hiển thị `Đang xử lý...`; `202` không cho phép gửi tin; polling `ready` đưa `attachmentId` vào tin; `failed` hiện lỗi và cho thử lại; reload/đổi hội thoại khôi phục job đang chờ.
- [ ] Chạy `npm.cmd --prefix client test -- --watchAll=false --runInBand Chat.test.jsx` để xác nhận fail.
- [ ] Triển khai trạng thái client theo `uploadId`, polling có backoff và dừng khi `ready`/`failed`/hủy; chỉ giữ metadata không nhạy cảm để khôi phục sau reload.
- [ ] Chạy test client và `npm.cmd run validate`; commit client.

### Task 5: Triển khai và kiểm chứng production

**Files:** Update `README.md`, `docker-compose.yml` hoặc cấu hình triển khai tương ứng.

- [ ] Thử qua ingress với file nhỏ và file gần 512 MiB; ghi rõ status, request ID, thời gian nhận body, thời gian xử lý job và dung lượng volume. Nếu ingress còn trả `502` trước khi nhận đủ body, sửa ingress trước khi bật luồng mới.
- [ ] Kiểm tra restart giữa `202` và `ready`, hai upload song song, lỗi FFmpeg, storage trả `5xx`, hủy job và mất quyền hội thoại. Đối chiếu DB, file tạm và file storage không bị nhân đôi.
- [ ] Ghi cấu hình volume chung khi chạy nhiều replica, cảnh báo disk/queue age và chính sách dọn `uncertain`; chạy `npm.cmd run validate`. Commit tài liệu triển khai.
