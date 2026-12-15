# Contact Controls Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give users server-enforced blocking plus per-conversation mute and archive controls.

**Architecture:** Store unilateral blocks independently from Friendship and remove any existing friendship/invitation in the same transaction. Check blocks at friend-code lookup, invitations, direct chat and call entry points. Store mute/archive as private per-user conversation preferences; neither deletes history nor changes the other person's view.

**Tech Stack:** SQL Server, Sequelize, Express, Socket.IO, React, TanStack Query.

**Spec:** `docs/superpowers/specs/2026-12-15-codebase-audit-roadmap-design.md` (F1).

## Global Constraints

- Block/unblock and unfriend emit no user notification; unblock never recreates a friendship.
- Either direction of a block prevents friend-code discovery, invitations, DM, file access and calls between that pair.
- Existing messages stay in storage but remain inaccessible while the pair is blocked or not friends.
- Mute suppresses Web Push for that conversation only; unread count and in-app history remain intact.
- Archive hides a conversation from the main list for that user only; a new incoming message restores it to the main list.
- Do not provision another SQL Server for automated tests; verify migrations in code tests and during a controlled existing-environment rollout with backup.

## Review Focus

- User blocks another while an invitation is pending: no pending invitation remains (Task 1).
- Blocked sender calls legacy HTTP or Socket.IO API directly: access is denied without revealing block direction (Task 2).
- User unblocks someone: previous friendship does not return automatically (Task 1).
- Muted conversation gets a message: badge grows but Web Push is skipped (Task 4).
- Archived conversation gets a new message: it reappears only for the recipient (Task 4).

---

### Task 1: Persist unilateral blocks and API

**Files:** Create `server/models/UserBlock.js`, `server/migrations/20261216000001-add-user-blocks.js`, `server/services/blockService.js`, `server/controller/blockController.js`, `server/routes/blockRouter.js`, focused server tests; modify `server/models/init-models.js`, `server/routes/index.js`.

**Interfaces:** `blockService.block(blockerId, blockedId) -> {blockedUserId}` is idempotent and transactionally deletes the pair's Friendship row; `unblock(blockerId, blockedId) -> {blockedUserId}` is idempotent; `isBlockedEitherWay(a,b,transaction) -> boolean`; `list(blockerId) -> {userId,userName}[]`. Routes: `GET/POST /api/v1/blocks`, `DELETE /api/v1/blocks/:userId`.

- [ ] **Step 1: Write failing tests.** Verify unique `(blockerId,blockedId)`, self-block rejection, concurrent duplicate block, removal of pending/accepted Friendship, idempotent unblock and no restored friendship.
- [ ] **Step 2: Verify failure.** Run `node --test server/test/blockService.test.js server/test/blockController.test.js`; expect missing modules/routes.
- [ ] **Step 3: Implement persistence and API.** Validate user IDs and actor ownership; commit block and Friendship deletion in one SQL transaction. Emit `friendshipChanged` only for client list refresh, never a notification event.
- [ ] **Step 4: Verify.** Run focused migration/model tests and `npm run validate`; inspect generated SQL and rehearse the additive migration on an existing non-production environment if available.
- [ ] **Step 5: Commit.** Commit schema/API/tests with `feat(contacts): persist user blocks`.

### Task 2: Enforce blocks across chat and calls

**Files:** Modify `server/services/friendshipService.js`, `server/services/conversationService.js`, `server/services/messageAttachmentService.js`, `server/sockets/callHandlers.js`, `server/services/userService.js`; add auth regression tests.

**Interfaces:** `friendshipService.requireFriend(a,b,transaction)` checks both accepted friendship and absence of either-direction block. `lookup`, `send`, `getAll` and call authorization consult `isBlockedEitherWay` before returning a peer or granting access; failures use existing not-found style responses.

- [ ] **Step 1: Write failing tests.** Verify direct and legacy message APIs, history/search, attachment tickets, read receipts, invitation lookup/send and call signaling reject a blocked pair; unrelated friends continue working.
- [ ] **Step 2: Verify failure.** Run focused friendship/message/call tests; expect blocked pair still to be allowed before enforcement.
- [ ] **Step 3: Implement centralized checks.** Put the block predicate in the shared friendship authorization path and explicitly apply it to lookup/invitation endpoints that do not call `requireFriend`.
- [ ] **Step 4: Verify.** Run focused tests and `npm run validate`; manually exercise two accounts through HTTP and Socket.IO in the existing staging environment if available.
- [ ] **Step 5: Commit.** Commit enforcement/tests with `fix(contacts): enforce blocks on chat and calls`.

### Task 3: Add block controls to contact UI

**Files:** Modify `client/src/features/chat/api.js`, `client/src/features/chat/components/FriendshipsPanel.jsx`, `client/src/features/settings/SettingsPage.jsx`; add focused client tests.

**Interfaces:** Client API `blockUser(userId)`, `unblockUser(userId)`, `listBlockedUsers()` uses `/api/v1/blocks`. Settings lists blocked users and offers unblock; contact menu offers Block with confirmation. Existing friend queries invalidate after success.

- [ ] **Step 1: Write failing UI tests.** Block action requires confirmation, removes contact without another user's notification, shows blocked user in settings; unblock leaves contact absent until a new accepted invitation.
- [ ] **Step 2: Verify failure.** Run focused FriendshipsPanel/SettingsPage tests; expect controls absent.
- [ ] **Step 3: Implement controls.** Reuse existing dialog, icon labels and toast conventions; never display which side initiated a block to the blocked user.
- [ ] **Step 4: Verify.** Run focused tests and `npm run validate`; test keyboard activation and mobile layout.
- [ ] **Step 5: Commit.** Commit client/tests with `feat(contacts): manage blocked users`.

### Task 4: Persist mute and archive preferences

**Files:** Create `server/models/ConversationPreference.js`, migration, service/controller/routes and tests; modify `server/services/pushNotificationService.js`, `server/services/userService.js`, `server/services/messageService.js`.

**Interfaces:** `setPreference(userId,conversationId,{muted,archived}) -> {muted,archived}` requires membership; `getPreference(...)` returns same shape. `POST /api/v1/conversations/:id/preferences` updates the current user's row. `userService.getAll` enriches friend rows with existing direct conversation ID and preference so the sidebar can partition archived contacts; a friend with no conversation has no archive action. New incoming message clears recipient's `archived` flag in the message transaction; Push delivery skips `muted=true` conversation.

- [ ] **Step 1: Write failing tests.** Verify per-user isolation, nonmember 404, muted conversation skips Push but unread increases, and incoming message unarchives only recipient.
- [ ] **Step 2: Verify failure.** Run focused preference/push tests; expect missing service.
- [ ] **Step 3: Implement schema and service.** Unique `(userId,conversationId)` plus FK indexes; keep preference mutation atomic with relevant message transaction where needed.
- [ ] **Step 4: Verify.** Run focused service/model tests and `npm run validate`; apply the additive migration through the controlled deployment path with a verified backup.
- [ ] **Step 5: Commit.** Commit backend/tests with `feat(chat): store per-user conversation preferences`.

### Task 5: Expose mute and archive in chat

**Files:** Modify `client/src/features/chat/api.js`, `client/src/features/chat/components/ChatSidebar.jsx`, `client/src/features/chat/Chat.jsx`; add focused client tests.

**Interfaces:** Sidebar action menu toggles mute/archive, an Archived section lists archived conversations, and a new message moves an archived conversation back to the main list via query invalidation.

- [ ] **Step 1: Write failing tests.** Verify both users can have different preference states, badge remains for muted chat, archived chat is recoverable, and new incoming message restores it.
- [ ] **Step 2: Verify failure.** Run focused ChatSidebar/Chat tests; expect actions absent.
- [ ] **Step 3: Implement UI and cache updates.** Keep clear labels and accessible menu actions; show mutation error without applying a false final state.
- [ ] **Step 4: Verify.** Run focused tests and `npm run validate` on desktop/mobile viewports.
- [ ] **Step 5: Commit.** Commit client/tests with `feat(chat): add mute and archive controls`.
