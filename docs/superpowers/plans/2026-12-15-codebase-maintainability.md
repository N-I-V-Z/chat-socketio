# Codebase Maintainability Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Reduce change coupling in chat/upload modules and standardize boundary validation within current test resources.

**Architecture:** Extract one responsibility at a time behind current public interfaces so existing HTTP and UI contracts remain stable. Validate request data once at the HTTP boundary, then pass typed domain values inward. Use existing unit and contract tests without provisioning another SQL Server.

**Tech Stack:** React, JavaScript/TypeScript, Zod, Express, Sequelize, SQL Server, Node test runner, Jest.

**Spec:** `docs/superpowers/specs/2026-12-15-codebase-audit-roadmap-design.md` (M1–M2).

## Global Constraints

- No user-visible behavior or API contract changes from refactoring tasks.
- Keep tests in server's `node --test` and client's Jest/React Testing Library conventions.
- No blanket JavaScript-to-TypeScript conversion; typecheck only selected migrated modules first.
- Do not provision a disposable SQL Server or run destructive tests against the existing production database.
- Each extraction is independently reviewable and committed before the next extraction.

## Review Focus

- Socket event arrives during a conversation switch: no event mutates the wrong conversation (Task 1).
- Upload queue is canceled during an in-flight chunk: no stale attachment is inserted (Task 1).
- Message mutation races an unsend: revision and tombstone behavior remains unchanged (Task 2).
- Duplicate upload worker ticks: one job is processed once (Task 3).
- Invalid ID or body shape reaches a route: consistent 400 response without a DB query (Task 4).

---

### Task 1: Extract client upload and call orchestration

**Files:** Modify `client/src/features/chat/Chat.jsx`; create `client/src/features/chat/hooks/useChatUploads.js`, `client/src/features/chat/hooks/useChatCalls.js` and their focused tests; retain `useCallMedia.js` as media implementation.

**Interfaces:** `useChatUploads({ receiverId, conversationId, currentUserId, queryClient, toast })` owns upload queue, restored jobs, cancellation and attachment draft state. `useChatCalls({ socket, receiverIdRef, toast })` owns call signaling/timers and composes existing `useCallMedia`. `Chat.jsx` remains owner of selected conversation and message queries.

- [ ] **Step 1: Write characterization tests.** Cover two simultaneous files, cancel during chunk, restore after reload, incoming call while changing peer and cleanup on unmount in new hook tests using current observable behavior.
- [ ] **Step 2: Verify baseline.** Run `npm --prefix client test -- --watchAll=false --runInBand Chat.test.jsx useCallMedia.test.jsx`; all existing tests pass; new tests initially fail because hooks are absent.
- [ ] **Step 3: Extract uploads first.** Move upload refs/state/effects/functions from `Chat.jsx` into `useChatUploads`; keep API calls and rendered props identical. Run focused tests and commit `refactor(chat): isolate upload orchestration`.
- [ ] **Step 4: Extract calls.** Move signaling refs, socket listener lifecycle and call UI state into `useChatCalls`; leave `useCallMedia` responsible for WebRTC objects. Run focused tests and `npm run validate`.
- [ ] **Step 5: Commit.** Commit call extraction and tests with `refactor(chat): isolate call signaling`.

### Task 2: Split message read/write/mutation services

**Files:** Create `server/services/messageHistoryService.js`, `server/services/messageWriteService.js`, `server/services/messageMutationService.js`; modify `server/services/messageService.js`; update focused server tests.

**Interfaces:** Existing exports of `messageService.js` stay intact as a compatibility facade. History service owns `getMessagePage`, `getMessagePageAfter`, `searchMessages`; write service owns `addMessage`, `addMessageToConversation`; mutation service owns `editMessage`, `unsendMessage`. Shared `toPlainMessage` and reply summary helpers move to `server/services/messageView.js`.

- [ ] **Step 1: Write characterization tests.** Assert current public exports, cursor ordering, idempotent client message ID, reply preview, revision conflict and removed tombstone behavior.
- [ ] **Step 2: Verify baseline.** Run `node --test server/test/messagePagination.test.js server/test/messageMutations.test.js server/test/messageSearch.test.js`; expect existing behavior to pass.
- [ ] **Step 3: Extract history service.** Move history/search code and view helpers; facade delegates without changing signatures. Run focused tests and commit `refactor(chat): isolate message history reads`.
- [ ] **Step 4: Extract write and mutation services.** Preserve transaction and outbox boundaries exactly. Run focused tests and `npm run validate`.
- [ ] **Step 5: Commit.** Commit remaining extraction with `refactor(chat): separate message writes and mutations`.

### Task 3: Split attachment staging and worker

**Files:** Create `server/services/attachmentStagingService.js`, `server/services/attachmentWorker.js`; modify `server/services/attachmentUploadService.js`, `server/server.js`; update `server/test/attachmentUploadService.test.js`.

**Interfaces:** Existing `attachmentUploadService` exports remain as a facade. Staging owns `create`, `writeChunk`, `complete`, `get`, `list`, `cancel`; worker owns `startWorker`, `tick`, `processJob`. Worker depends on persisted upload state, not React/client state.

- [ ] **Step 1: Write characterization tests.** Cover offset mismatch, repeat chunk, queued→ready, retryable upstream failure, duplicate tick and cancel during processing.
- [ ] **Step 2: Verify baseline.** Run `node --test server/test/attachmentUploadService.test.js server/test/attachmentUploadController.test.js`; record existing PASS.
- [ ] **Step 3: Extract staging operations.** Keep SQL app lock and file path rules unchanged; facade delegates. Run focused tests and commit `refactor(upload): isolate staging operations`.
- [ ] **Step 4: Extract worker lifecycle.** Keep `startServer`/shutdown calls and cleanup timing intact. Run focused tests and `npm run validate`.
- [ ] **Step 5: Commit.** Commit worker extraction with `refactor(upload): isolate background worker`.

### Task 4: Centralize HTTP validation

**Files:** Create `server/validation/common.js`, `server/validation/chat.js`, `server/middleware/validateRequest.js`, `server/test/requestValidation.test.js`; modify `server/controller/messageController.js`, `server/controller/conversationController.js`, `server/controller/notificationController.js`.

**Interfaces:** `positiveId(value, code) -> number` rejects noninteger or nonpositive values; `validateRequest({params,query,body})` parses Zod schemas and returns a middleware that sets `req.validated`. Chat schemas constrain message text to 1–4000 characters and search text to 2–100 characters, matching current routes.

- [ ] **Step 1: Write failing tests.** Cover arrays in query IDs, decimal/zero/unsafe IDs, extra body fields, empty/oversized message and search text; assert 400 happens before model calls and valid requests keep current response shape.
- [ ] **Step 2: Verify failure.** Run `node --test server/test/requestValidation.test.js`; expect missing module.
- [ ] **Step 3: Implement middleware and migrate one route group.** Use existing Zod dependency; migrate chat route parsing first, then notification route, without changing authenticated response envelopes.
- [ ] **Step 4: Verify.** Run focused controller tests and `npm run validate`; compare legacy and new validation error codes.
- [ ] **Step 5: Commit.** Commit schemas/controllers/tests with `refactor(api): centralize request validation`.

### Task 5: Add incremental client type checking

**Files:** Create `client/tsconfig.json`, `client/src/features/chat/types.ts`; modify `client/package.json`, `client/src/shared/api/queryKeys.js`, `client/src/features/chat/api.js`; add a focused DTO contract test.

**Interfaces:** `types.ts` defines `MessagePage`, `UnreadSummaryItem`, `NotificationPage` and `FriendshipInvitation` matching server envelopes. `npm --prefix client run check-types` runs `tsc --noEmit` on the selected migrated/type-checked files without requiring the whole UI to convert at once.

- [ ] **Step 1: Write failing contract test.** Assert API normalizers accept valid server payloads and reject missing cursor/count/ID fields; include nullable `readAt` and `createdAt`.
- [ ] **Step 2: Verify failure.** Run focused client test and `npm --prefix client run check-types`; expect missing types/script.
- [ ] **Step 3: Implement DTO definitions and typecheck.** Add JSDoc imports or convert the small API modules to `.ts` while keeping CRA resolution and runtime behavior unchanged. Wire `check-types` into root `validate`.
- [ ] **Step 4: Verify.** Run focused test, `check-types` and `npm run validate`; test a deliberate wrong DTO locally to confirm the gate fails, then remove it.
- [ ] **Step 5: Commit.** Commit types/API/test/build script with `build(client): check chat API contracts`.
