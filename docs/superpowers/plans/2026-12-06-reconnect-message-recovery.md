# Reconnect Message Recovery Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Đồng bộ tin nhắn của hội thoại đã mở sau khi Socket.IO kết nối lại mà không cần reload trang.

**Architecture:** Mở rộng API lịch sử với cursor `afterMessageId` được kiểm tra quyền giống lịch sử hiện có. Client gọi API theo trang khi reconnect, hợp nhất tin vào TanStack Query cache theo `MessageId`, và tải lại trang mới nhất nếu số tin cần bù vượt ngưỡng an toàn.

**Tech Stack:** Express, Sequelize + SQL Server, Socket.IO, React, TanStack Query, Node test runner, Jest/React Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-06-reconnect-message-recovery-design.md`

## Global Constraints

- Mỗi trang API tối đa 30 tin; mỗi lượt lấy bù tối đa 300 tin trên một hội thoại.
- Chỉ thành viên hội thoại đọc được tin; từ chối dùng đồng thời `beforeMessageId` và `afterMessageId`.
- Không đưa tin riêng tư vào cache sau logout; không ghi read receipt chỉ vì lấy bù.
- Giữ upload file, gửi tin và lịch sử cuộn lên hoạt động như hiện tại.

## Review Focus

1. Cursor bằng ID không tồn tại vẫn chỉ lấy các tin có ID lớn hơn nó; test ở Task 1.
2. Hơn một trang tin bị lỡ, gồm tin đến qua socket cùng lúc, không tạo bản sao; test ở Task 3.
3. Hội thoại không có tin hoặc đã bị xóa khỏi cache không tạo query mới chứa dữ liệu riêng tư; test ở Task 2 và 3.
4. Đổi hội thoại hoặc logout giữa các trang không ghi dữ liệu vào cache đã xóa; test ở Task 3.
5. Sau hơn 300 tin, tải lại từ trang mới nhất và vẫn cuộn lên được; test ở Task 3.

---

### Task 1: API lấy tin sau cursor

**Files:**

- Modify: `server/services/messageService.js` — thêm truy vấn trang tiến và dùng lại phần gắn file/read receipt.
- Modify: `server/controller/conversationController.js` — parse và loại trừ cursor xung đột.
- Test: `server/test/messagePagination.test.js`.
- Test: `server/test/restfulRoutes.test.js`.

**Interfaces:**

- Produces: `messageService.getMessagePageAfter(userId, conversationId, afterMessageId)` trả `{ items, hasMore, nextCursor }`; `GET /api/v1/conversations/:conversationId/messages?afterMessageId=N` trả cùng envelope API hiện tại.
- `items` tăng dần theo `MessageId`, tối đa 30; `nextCursor` là ID cuối của trang nếu `hasMore`, hoặc `null`.

- [ ] **Step 1: Viết test lỗi trước.** Kiểm tra nonmember nhận 404; cursor sai hoặc dùng chung `beforeMessageId` nhận 400; truy vấn 31 hàng sau cursor chỉ trả 30, tăng dần, `nextCursor` chính xác; cursor không trỏ tới bản ghi vẫn hoạt động; file và read receipt có trong kết quả.
- [ ] **Step 2: Chạy `npm.cmd --prefix server test -- --test-name-pattern="message.*after|after.*cursor"`.** Expected: test mới FAIL vì chưa có API hoặc service.
- [ ] **Step 3: Triển khai `getMessagePageAfter` và nhánh `afterMessageId` trong `getMessages`.** Tái sử dụng truy vấn membership và phần làm giàu tin nhắn, không tạo một cơ chế quyền mới.
- [ ] **Step 4: Chạy lại test ở Step 2.** Expected: PASS. Chạy `npm.cmd --prefix server test`. Expected: toàn bộ test server PASS.
- [ ] **Step 5: Commit.** `git add server/services/messageService.js server/controller/conversationController.js server/test/messagePagination.test.js server/test/restfulRoutes.test.js` rồi `git commit -m "feat(chat): page messages after a cursor"`.

### Task 2: Client lấy trang tiến và hợp nhất cache

**Files:**

- Modify: `client/src/features/chat/api.js` — thêm API `getConversationMessagesAfter(conversationId, afterMessageId, signal)`.
- Create: `client/src/features/chat/utils/reconcileMissedMessages.js` — hợp nhất các trang mới vào query cache hiện có, khử trùng theo `MessageId`.
- Create: `client/src/features/chat/utils/reconcileMissedMessages.test.js`.

**Interfaces:**

- Consumes: API và envelope từ Task 1.
- Produces: `getConversationMessagesAfter(conversationId, afterMessageId, signal)` trả một trang từ Task 1 và truyền `signal` cho Axios; `reconcileMissedMessages(queryClient, conversationId, items)` chỉ cập nhật query đã tồn tại, giữ `pages` và `pageParams` hợp lệ cho `useInfiniteQuery`; tin cùng ID từ server thay thế bản socket tương ứng.

- [ ] **Step 1: Viết test lỗi trước.** Tin trùng socket/API thành một bản; tin tăng dần dù các trang về khác thời điểm; cache trống không được tạo query mới; trang cũ và cursor cuộn lên giữ nguyên.
- [ ] **Step 2: Chạy `npm.cmd --prefix client test -- --watchAll=false --runInBand reconcileMissedMessages.test.js`.** Expected: FAIL vì module chưa tồn tại.
- [ ] **Step 3: Triển khai API và `reconcileMissedMessages`.** Chỉ nối tin vào trang mới nhất sau khi khử trùng; không thay `pageParams` của các trang lịch sử.
- [ ] **Step 4: Chạy lại test ở Step 2.** Expected: PASS. Chạy `npm.cmd --prefix client test -- --watchAll=false --runInBand`. Expected: toàn bộ test client PASS.
- [ ] **Step 5: Commit.** `git add client/src/features/chat/api.js client/src/features/chat/utils/reconcileMissedMessages.js client/src/features/chat/utils/reconcileMissedMessages.test.js` rồi `git commit -m "feat(chat): reconcile missed messages in cache"`.

### Task 3: Đồng bộ khi socket kết nối lại

**Files:**

- Modify: `client/src/features/chat/hooks/useChatSocketConnection.js` — chạy lấy bù sau lần reconnect, hủy áp dụng kết quả khi phiên không còn hợp lệ.
- Create: `client/src/features/chat/hooks/syncCachedConversations.js` — điều phối truy vấn theo trang cho các hội thoại còn trong cache.
- Modify: `client/src/features/chat/Chat.test.jsx` — kiểm thử hành vi người dùng.
- Create: `client/src/features/chat/hooks/useChatSocketConnection.test.jsx` — kiểm thử vòng đời socket và cache.

**Interfaces:**

- Consumes: `getConversationMessagesAfter` (Task 2), `reconcileMissedMessages` (Task 2), query keys hiện có.
- Produces: `syncCachedConversations(queryClient, signal)` quét các cache key `['conversation', conversationId]`, lấy cursor lớn nhất, gọi API theo từng trang đến khi hết hoặc quá 300 tin, và trả trạng thái hoàn tất/lỗi. `useChatSocketConnection` gọi hàm này chỉ sau reconnect, không ở lần kết nối đầu.

- [ ] **Step 1: Viết test lỗi trước.** 35 tin mới qua hai trang hiển thị đủ, đúng thứ tự; socket đến trùng không tăng số tin; lần kết nối đầu không gọi API lấy bù; hội thoại không có tin refetch trang mới nhất; chuyển hội thoại và logout giữa chừng không đưa dữ liệu trở lại cache; quá 300 tin reset về trang mới nhất và vẫn cuộn lịch sử được; lỗi upstream giữ cache cũ và báo cần tải lại trang.
- [ ] **Step 2: Chạy `npm.cmd --prefix client test -- --watchAll=false --runInBand useChatSocketConnection.test.jsx Chat.test.jsx`.** Expected: test mới FAIL vì chưa có điều phối lấy bù.
- [ ] **Step 3: Triển khai `syncCachedConversations` và nối vào sự kiện `connect`.** Chặn lượt đồng bộ chồng nhau; dùng `AbortController` cho logout/unmount; khi vượt 300 tin dùng `queryClient.resetQueries` cho hội thoại liên quan để tải lại trang mới nhất.
- [ ] **Step 4: Chạy lại test ở Step 2.** Expected: PASS. Chạy `npm.cmd run validate`. Expected: server test, client test và production build PASS.
- [ ] **Step 5: Commit.** `git add client/src/features/chat/hooks/useChatSocketConnection.js client/src/features/chat/hooks/syncCachedConversations.js client/src/features/chat/hooks/useChatSocketConnection.test.jsx client/src/features/chat/Chat.test.jsx` rồi `git commit -m "feat(chat): recover messages after reconnect"`.

## Staging check trước khi phát hành

Mở cùng hội thoại trên hai trình duyệt; ngắt mạng ở một bên, gửi 35 tin ở bên còn lại, kết nối lại và đối chiếu đủ ID trong SQL Server với UI. Lặp lại với logout giữa lúc tải và với trên 300 tin. Không dùng dữ liệu thật của người dùng cho phép thử.
