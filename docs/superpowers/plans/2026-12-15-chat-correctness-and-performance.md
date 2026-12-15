# Chat Correctness and Performance Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Align realtime privacy and unread counts with chat authorization, bound legacy history reads and avoid unnecessary notification refetches.

**Architecture:** Make the server authoritative for presence recipients and unread SQL. Retire the unbounded legacy route after confirming usage. Keep notification history cursor pagination while separating cheap badge counts from history pages.

**Tech Stack:** Socket.IO, Sequelize/SQL Server, Express, React, TanStack Query, Node test runner, Jest.

**Spec:** `docs/superpowers/specs/2026-12-15-codebase-audit-roadmap-design.md` (C1–C3, M3–M4).

## Global Constraints

- Do not weaken friendship checks for DM messages, attachments or calls.
- Presence events reveal no nonfriend user ID or status; unfriending itself produces no notification.
- A deleted message does not contribute to unread counts; retained notification history is not deleted.
- Current conversation history stays cursor-paginated with maximum 30 messages per page.
- Each performance change needs an execution plan or measurement on representative data, not an assumed index benefit.

## Review Focus

- Nonfriend subscribes to socket before another user comes online: receives no presence event (Task 1).
- Accepted friend becomes former friend while both stay online: later presence changes do not reach them (Task 1).
- Sender unsends the only unread message: unread count becomes zero without opening chat (Task 2).
- Legacy conversation has 100,000 messages: legacy endpoint cannot allocate/return the full history (Task 3).
- Notification history has many loaded pages when badge changes: only badge/first history page refreshes (Task 5).

---

### Task 1: Scope presence fanout to friendships

**Files:** Modify `server/services/friendshipService.js`, `server/sockets/index.js`, `server/test/socketIntegration.test.js`; add `server/test/presenceFanout.test.js`.

**Interfaces:** `friendshipService.acceptedFriendIds(userId) -> number[]` reads accepted relations. `emitPresence(io, userId, isOnline) -> Promise<void>` emits `presenceChanged` into `user:<friendId>` rooms; export from a focused `server/services/presenceFanout.js` module.

- [ ] **Step 1: Write failing tests.** Assert accepted friend and own other tab receive `{userId,isOnline}`, pending/former/nonfriend receive nothing; duplicate friendship rows do not cause duplicate emits.
- [ ] **Step 2: Verify failure.** Run `node --test server/test/presenceFanout.test.js server/test/socketIntegration.test.js`; expect the global fanout behavior to fail.
- [ ] **Step 3: Implement scoped fanout.** Query accepted friend IDs using the existing pair/status model and replace both `io.emit("presenceChanged", ...)` calls in `server/sockets/index.js`. Do not add user-controlled rooms.
- [ ] **Step 4: Verify.** Run focused tests and `npm run validate`; confirm two authenticated nonfriends do not receive one another's presence in a socket integration test.
- [ ] **Step 5: Commit.** Commit service/socket/tests with `fix(presence): emit status only to friends`.

### Task 2: Exclude removed messages from unread

**Files:** Modify `server/services/readReceiptService.js`, `client/src/features/chat/hooks/useChatRealtimeMessages.js`; test `server/test/readReceiptService.test.js`, `client/src/features/chat/utils/chatQueryCache.test.js` or a focused hook test.

**Interfaces:** `getUnreadSummary(userId)` keeps its existing response shape. `messageChanged` for an unsend invalidates `queryKeys.unreadSummary(userId)` for the recipient.

- [ ] **Step 1: Write failing tests.** SQL assertion requires `[m].[deletedAt] IS NULL`; client test asserts an incoming `messageChanged` with `deletedAt` invalidates unread summary. Include the case where that was the only unread message.
- [ ] **Step 2: Verify failure.** Run `node --test server/test/readReceiptService.test.js` and the focused client hook test; expect failures.
- [ ] **Step 3: Implement unread rule.** Add the tombstone filter to the message join, and invalidate unread state on the relevant mutation event without marking the message as read.
- [ ] **Step 4: Verify.** Run focused tests and `npm run validate`; check badge changes after unsend on two browser sessions.
- [ ] **Step 5: Commit.** Commit SQL/client/tests with `fix(chat): exclude unsent messages from unread counts`.

### Task 3: Retire the unbounded legacy message route

**Files:** Modify `server/routes/messageRouter.js`, `server/controller/messageController.js`, `server/services/messageService.js`, `server/test/restfulRoutes.test.js`, `README.md`.

**Interfaces:** `GET /api/v1/conversations/:id/messages?beforeMessageId=<id>` remains the supported 30-item API. `GET /api/v1/messages` returns HTTP 410 `LEGACY_MESSAGES_RETIRED` with a non-sensitive migration hint after usage verification.

- [ ] **Step 1: Write failing tests.** Assert legacy GET never invokes `getAllMessageOfRoom` or unbounded `Message.findAll`; assert 410 response and current cursor route still returns at most 30.
- [ ] **Step 2: Verify failure.** Run focused route tests; expect legacy GET still to return history.
- [ ] **Step 3: Check usage and implement.** Search client callers and production request metrics/logs for `/api/v1/messages`; if external use remains, release a deprecation notice first. Then retire legacy GET and delete the unbounded service method when no caller remains; leave legacy POST only if verified necessary and separately documented.
- [ ] **Step 4: Verify.** Run focused tests and `npm run validate`; check a long seeded conversation cannot be returned without a cursor.
- [ ] **Step 5: Commit.** Commit route/service/tests/docs with `refactor(api): retire unbounded message history`.

### Task 4: Measure search and unread SQL

**Files:** Create `server/scripts/benchmark-chat-queries.js`, `server/test/benchmarkChatQueries.test.js`, `docs/operations/chat-query-baseline.md`; potentially add a follow-up migration only after measurements.

**Interfaces:** `measureChatQueries({ sequelize, conversationId, userId, searchTerm, runs }) -> { searchP95Ms, unreadP95Ms, plans }` executes read-only queries and writes no message text to logs.

- [ ] **Step 1: Write failing test.** Mock query timings and assert p95 calculation, bounded `runs`, read-only execution and redaction of `searchTerm`/message content from output.
- [ ] **Step 2: Verify failure.** Run `node --test server/test/benchmarkChatQueries.test.js`; expect missing module.
- [ ] **Step 3: Implement benchmark harness.** Reuse `searchMessages` and `getUnreadSummary`; capture SQL Server execution plans/logical reads in a separate opt-in diagnostic mode. Seed representative long conversations in staging, not production, before recording a baseline.
- [ ] **Step 4: Review results.** Run harness in staging, record data volume, p95 and plan in `chat-query-baseline.md`. If the plan shows scans or p95 exceeds the documented budget, create a separate index/Full-Text migration with before/after measurements; otherwise stop without speculative SQL changes.
- [ ] **Step 5: Commit.** Commit benchmark/test/baseline with `perf(chat): measure search and unread queries`.

### Task 5: Refresh notification badge without refetching all history

**Files:** Modify `server/services/notificationService.js`, `server/controller/notificationController.js`, `server/routes/notificationRouter.js`, `client/src/features/chat/api.js`, `client/src/shared/notifications/NotificationBell.jsx`, `client/src/shared/api/queryKeys.js`; test `server/test/notificationService.test.js`, `client/src/shared/notifications/NotificationBell.test.jsx`.

**Interfaces:** `notificationService.unreadFriendCount(userId) -> number`; `GET /api/v1/notifications/unread-count` returns `{unreadFriendCount}`. Existing `GET /api/v1/notifications?beforeId=` keeps cursor shape. Badge query may poll every 30 seconds; history query does not poll its loaded pages.

- [ ] **Step 1: Write failing tests.** Assert unread-count endpoint is user-scoped; opening bell fetches page 1; loading three pages then waiting 30 seconds does not request pages 2–3 again; a new event refreshes badge and page 1; old pages remain navigable.
- [ ] **Step 2: Verify failure.** Run focused server/client notification tests; expect missing endpoint and repeated infinite-query refetch.
- [ ] **Step 3: Implement split queries.** Extract friend count from history list service, remove `refetchInterval` from infinite history query, and fetch page 1 separately on socket/new-event/open boundaries; replace only `pages[0]` in TanStack cache while retaining older pages and cursor parameters. Verify client no longer calls `/api/v1/friends/notifications` before removing that legacy route and service.
- [ ] **Step 4: Verify.** Run focused tests and `npm run validate`; inspect browser network requests after scrolling several pages and leaving bell open for one minute.
- [ ] **Step 5: Commit.** Commit server/client/tests with `perf(notifications): refresh counts without replaying history`.
