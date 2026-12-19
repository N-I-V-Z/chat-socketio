# Group Chat Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add private group conversations with explicit membership, roles, message history, unread state and attachment access.

**Architecture:** Reuse `Conversations` and `Message` for ordering, but store group metadata and membership in dedicated tables. Keep direct conversation authorization based on friendship; group authorization uses active membership and join cursor. Fan out group events to member user rooms through the existing outbox/Kafka pipeline.

**Tech Stack:** SQL Server, Sequelize, Express, Socket.IO, Kafka outbox, React, TanStack Query, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-15-codebase-audit-roadmap-design.md` (F2).

## Global Constraints

- Group creation does not change existing direct pair keys, DMs or 1:1 calls; group calls are out of scope.
- Roles: `owner`, `admin`, `member`. Only owner/admin invite or remove members; only owner transfers ownership.
- Invitees must be accepted friends of the inviter at invitation creation; group members do not have to be mutual friends.
- New member reads only messages whose ID is greater than the latest group message ID at acceptance. Former member reads no group history or file.
- Group name is 1–80 trimmed characters; initial group has owner plus at least one invitee who must accept to join.
- Group unread and Web Push are per active member; no message content goes into push payload.
- Do not provision another SQL Server for automated tests; verify migration behavior with focused tests and a controlled rollout on an existing non-production environment if available.

## Review Focus

- Invited user guesses group ID before acceptance: history, attachments and socket events remain inaccessible (Task 2).
- Former member keeps an old file ticket: ticket resolution denies access after leaving (Task 3).
- New member accepts while messages arrive: join cursor is recorded atomically so history boundary is unambiguous (Task 2).
- Owner leaves without transfer: API rejects, group retains an owner (Task 2).
- Kafka retries a group message event: client sees one message and one useful push summary (Task 4).

---

### Task 1: Group schema and access policy

**Files:** Create migrations/models for `Groups`, `GroupMembers`, `GroupInvitations`; modify `server/models/Conversation.js`, `server/models/Message.js`, `server/models/init-models.js`; create `server/services/groupAccessService.js` and tests.

**Interfaces:** `Groups` has `groupId`, `conversationId`, `name`, `ownerId`, timestamps. `GroupMembers` has `groupId`, `userId`, `role`, `joinedAfterMessageId`, `leftAt` and a filtered unique active membership index. `GroupInvitations` has `invitationId`, `groupId`, `inviterId`, `inviteeId`, `status`. `requireActiveGroupMember(groupId,userId,transaction) -> membership` returns 404 for nonmembers.

- [x] **Step 1: Write failing tests.** Assert migration preserves direct conversations/messages, group role/check constraints, unique active member/invitation, existing direct-send behavior, and membership 404 semantics.
- [x] **Step 2: Verify failure.** The focused tests failed because the group migration and access service were absent.
- [x] **Step 3: Implement schema and access helper.** Add `conversationKind` default `direct`, group metadata tables and indexes, and the active-membership access helper. Keep direct service behavior intact.
- [x] **Step 4: Verify.** Focused tests and `npm run validate` pass. The migration uses additive schema changes and preserves existing messages; no non-production SQL Server was available for a live migration rehearsal.
- [x] **Step 5: Commit.** Commit schema/helper/tests with `feat(groups): add membership and access model`.

### Task 2: Group creation, invitations and roles

**Files:** Create `server/services/groupService.js`, `server/controller/groupController.js`, `server/routes/groupRouter.js`, tests; modify `server/routes/index.js`.

**Interfaces:** `createGroup(ownerId,{name,inviteeIds}) -> {groupId,conversationId}`; `invite(groupId,actorId,userId)`, `respond(invitationId,userId,accept)`, `removeMember(groupId,actorId,userId)`, `transferOwner(groupId,ownerId,newOwnerId)`, `leave(groupId,userId)`. Routes under `/api/v1/groups`; all write routes require access token and trusted origin. Acceptance records `joinedAfterMessageId` under the same transaction that changes invitation status, using the same per-group message-order SQL app lock as sending.

- [x] **Step 1: Write failing tests.** Cover self/duplicate/nonfriend invite, invitee-only acceptance, concurrent acceptance/removal, member cannot invite, nonowner cannot transfer ownership, owner cannot leave before transfer, and atomic join boundary under the message-order lock.
- [x] **Step 2: Verify failure.** The focused group service and route tests initially failed because the service and routes were absent.
- [x] **Step 3: Implement API.** Use conditional updates for invitation transitions and ownership transfer; return not-found for inaccessible groups and stable conflict codes for races.
- [x] **Step 4: Verify.** Focused service/route tests and `npm run validate` pass. No separate staging environment was available for multi-user invitation testing.
- [x] **Step 5: Commit.** Commit API/tests with `feat(groups): manage invitations and roles`.

### Task 3: Group messages, history, receipts and files

**Files:** Modify `server/services/messageService.js`, `server/services/readReceiptService.js`, `server/services/messageAttachmentService.js`, attachment ticket/route services and controllers; create `server/test/groupMessages.test.js`, `server/test/groupAttachments.test.js`.

**Interfaces:** `POST /api/v1/groups/:groupId/messages` calls `sendGroupMessage(groupId,userId,{text,attachmentIds,clientMessageId,replyToMessageId})` and commits Message/receipt/outbox atomically under the group message-order lock. `GET /api/v1/groups/:groupId/messages?beforeMessageId=` calls `getGroupMessagePage(groupId,userId,beforeId)` and returns at most 30 items with IDs `> joinedAfterMessageId`. Existing direct endpoints retain current friendship checks. File tickets require active membership at issuance and resolution.

- [x] **Step 1: Add access and boundary tests.** Cover active membership, search/history cursor, reply-preview redaction, receipt scope, group outbox recipients, former-member tickets and pre-join attachment denial.
- [x] **Step 2: Verify behavior.** Focused tests initially exposed a missing group send branch and direct-only assumptions in shared paths; tests now pass for group and direct behavior.
- [x] **Step 3: Implement group paths.** Branch authorization on conversation kind at shared boundaries; use the same message enrichment and attachment privacy rules. Avoid applying two-person friendship checks to group members.
- [x] **Step 4: Verify.** Focused tests and `npm run validate` pass. Multi-account verification on an existing staging environment remains part of user acceptance.
- [ ] **Step 5: Commit.** Commit group message/file changes with `feat(groups): add private messages and files`.

### Task 4: Realtime fanout, unread and notifications

**Files:** Modify `server/services/kafkaChatPipeline.js`, `server/services/notificationService.js`, `server/services/pushNotificationService.js`, `server/services/readReceiptService.js`; modify client cache/socket hooks; add group realtime tests.

**Interfaces:** Group outbox payload has `kind: "group"`, `conversationId`, `messageId`, `senderId`, `recipientUserIds` from active membership at commit and no direct-chat `receiverId`. `getUnreadSummary(userId)` includes group rows separately from direct peer rows and excludes messages at/before join cursor. Group notification history includes group ID/title without message text.

- [x] **Step 1: Add fanout and summary tests.** Cover active recipient filtering, group unread join boundaries, notification history title, and Web Push without message content.
- [x] **Step 2: Verify behavior.** Focused tests exposed the direct-peer fanout assumption; group fanout now uses active membership and passes the new tests.
- [x] **Step 3: Implement fanout and summaries.** Reuse outbox relay, resolve active recipients transactionally, update client query keys for group cache and add group-aware notification rendering.
- [x] **Step 4: Verify.** Focused tests and `npm run validate` pass. Three-account browser verification remains part of user acceptance.
- [ ] **Step 5: Commit.** Commit realtime/unread/notification changes with `feat(groups): deliver member-scoped events`.

### Task 5: Group UI and end-to-end acceptance

**Files:** Create group list/create/manage components under `client/src/features/chat/components/`; modify `client/src/features/chat/Chat.jsx`, `client/src/features/chat/components/ChatSidebar.jsx`, `client/src/features/chat/api.js`; add client tests and `docs/operations/group-chat.md`.

**Interfaces:** Sidebar lists direct contacts and groups separately. Group view shows title, members, roles, invitation actions and per-member unread; owner/admin controls follow server permissions. No group call buttons.

- [x] **Step 1: Add UI tests.** Cover group creation, invitation acceptance, group-route message send, and group-scoped cache behavior.
- [x] **Step 2: Verify UI behavior.** Focused Vitest tests pass after the group list, message route and invite controls were added.
- [x] **Step 3: Implement UI.** Use existing dialog, toast, message list and upload patterns; keep server authorization authoritative.
- [x] **Step 4: Verify.** Client/server suites, typecheck and production build pass. Staging E2E with owner/admin/member/nonmember accounts remains for user acceptance.
- [ ] **Step 5: Commit.** Commit UI/tests/docs with `feat(groups): add group chat experience`.
