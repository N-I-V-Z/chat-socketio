# Message Replies, Edits and Unsend Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cho phép trả lời, sửa chữ và gỡ tin trong hội thoại 1:1, đồng bộ cả hai thiết bị và thu hồi file của tin đã gỡ.

**Architecture:** Bổ sung metadata trên Message và outbox cho thay đổi. API kiểm tra quyền trong transaction; Kafka phát trạng thái mới nhất theo ID. Client cập nhật cache theo revision và UI hiển thị reply/tombstone.

**Tech Stack:** Express, Sequelize/SQL Server, Socket.IO/Kafka, React, TanStack Query, Node test runner, Jest/RTL.

**Spec:** `docs/superpowers/specs/2026-12-12-message-replies-edits-unsend-design.md`

## Global Constraints

- Sửa và gỡ bất kỳ lúc nào theo lựa chọn người dùng; chỉ tác giả, không có khôi phục.
- Sửa chỉ tin chữ không có file, dài 1–4000 ký tự; reply phải cùng hội thoại và chưa gỡ.
- Gỡ không để lộ chữ/file qua lịch sử cache, tìm kiếm, ticket cũ, socket, hoặc audit.
- Không tạo cache hội thoại chứa dữ liệu riêng sau logout; giữ phân trang và read receipts.

## Review Focus

1. Tin trả lời ID từ hội thoại khác hoặc đã gỡ phải bị từ chối; test Task 2.
2. Gỡ tin có file phải chặn ticket cũ trước khi purge storage hoàn tất; test Task 2.
3. Trang lịch sử cache trước khi gỡ không trả chữ/file cũ; test Task 2.
4. Sự kiện edit/gỡ đến đảo thứ tự hoặc lặp không phục hồi chữ cũ; test Task 3.
5. Đổi hội thoại/logout khi thao tác đang chạy không ghi sang cache khác; test Task 4.

---

### Task 1: Schema và hợp đồng reply

**Files:** Create `server/migrations/20261212000002-add-message-mutations.js`; modify `server/models/Message.js`, `server/services/messageService.js`, `server/controller/conversationController.js`; test `server/test/messageMutations.test.js`, `server/test/conversationController.test.js`.

**Interfaces:** `addMessageToConversation(...,{replyToMessageId})` nhận ID cùng hội thoại; `getMessagePage` trả `replyToMessageId`, `replyTo`, `editedAt`, `deletedAt`, `revision`.

- [ ] Viết test fail cho migration/model, reply hợp lệ, cross-conversation/đã gỡ, trang lịch sử hiển thị reply và tombstone.
- [ ] Chạy `node --test test/messageMutations.test.js` trong `server`; expected FAIL vì schema/logic chưa có.
- [ ] Implement migration, validation reply, load reply summary theo trang; history overlay từ SQL để cache cũ không chứa trạng thái hiển thị cũ.
- [ ] Chạy lại focused test và `npm.cmd --prefix server test`; expected PASS. Commit riêng schema/reply.

### Task 2: API sửa/gỡ và thu hồi file

**Files:** Modify `server/services/messageService.js`, `server/controller/conversationController.js`, `server/routes/conversationRouter.js`, `server/services/messageAttachmentService.js`, `server/services/auditLogService.js`, `server/constants/outboxEventTypes.js`, `server/test/messageMutations.test.js`, `server/test/messageAttachmentService.test.js`, `server/test/restfulRoutes.test.js`.

**Interfaces:** `editMessage(userId,conversationId,messageId,text)` và `unsendMessage(userId,conversationId,messageId)` trả message state; PATCH/DELETE endpoint; outbox type `chat.message.changed`.

- [ ] Viết test fail cho quyền, edit chỉ chữ, idempotent unsend, revision, outbox, cache cũ, search, ticket cũ và purge nền.
- [ ] Chạy focused server tests; expected FAIL do API/service chưa có.
- [ ] Implement transaction và thu hồi file tức thời; chỉ log metadata. Search bỏ deleted; cleanup xử lý file revoked.
- [ ] Chạy focused và full server suite; expected PASS. Commit riêng API mutation.

### Task 3: Realtime và cache client

**Files:** Modify `server/services/kafkaChatPipeline.js`, `server/test/kafkaChatPipeline.test.js`, `client/src/features/chat/utils/chatQueryCache.js`, `client/src/features/chat/utils/chatQueryCache.test.js`, `client/src/features/chat/hooks/useChatRealtimeMessages.js`; add focused hook test if needed.

**Interfaces:** Kafka consumer phát `messageChanged` với `{conversationId,messageId,revision,message,editedAt,deletedAt,replyTo}`; client `applyMessageChange` chỉ patch query có sẵn theo revision.

- [ ] Viết test fail cho event IDs only, duplicate/out-of-order, patch reply preview, không tạo cache mới.
- [ ] Chạy focused tests; expected FAIL.
- [ ] Implement Kafka lookup/emit, client cache patch và search invalidation.
- [ ] Chạy server/client suite; expected PASS. Commit riêng realtime.

### Task 4: UI trả lời, sửa và gỡ

**Files:** Modify `client/src/features/chat/api.js`, `client/src/features/chat/Chat.jsx`, `client/src/features/chat/components/ChatConversation.jsx`, `client/src/features/chat/components/ChatInput.jsx`, `client/src/features/chat/components/MessageList.jsx`, `client/src/features/chat/Chat.test.jsx`, `README.md`.

**Interfaces:** MessageList nhận `onReply`, `onEdit`, `onUnsend`; ChatInput nhận reply target/onCancel; mutation API gọi PATCH/DELETE, cập nhật cache theo trạng thái server.

- [ ] Viết test fail cho reply send/quote, edit author only, unsend confirm/tombstone, lỗi giữ nguyên UI, đổi hội thoại khi mutation pending.
- [ ] Chạy focused client test; expected FAIL.
- [ ] Implement thao tác, trạng thái và hiển thị; đồng bộ API/local cache; ghi README.
- [ ] Chạy client suite, build và `npm.cmd run validate`; expected PASS. Commit riêng UI.

## Final verification

Run `npm.cmd run validate`, `git diff --check` và review toàn nhánh. Nếu thiếu SQL Server/staging, báo rõ chưa chạy E2E nhiều thiết bị.
