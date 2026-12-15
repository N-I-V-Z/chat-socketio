# Friendships and invitations Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let users find one another by unique editable codes, exchange invitations, and chat or call only after accepting a friendship.

**Architecture:** Store normalized friend codes on Users and one row per user pair in Friendships. A pending row represents an invitation; an accepted row grants access. Rejecting or canceling removes the pending row. Centralize pair authorization and apply it to every conversation, message, attachment, receipt, and call entry point. The client lists accepted friends and offers a separate invitation view.

**Tech Stack:** SQL Server, Sequelize, Express, Socket.IO, React, TanStack Query.

**Spec:** `docs/product-roadmap-2026-12-06.md`, section “Hạng mục 3a”.

## Global Constraints

- Existing conversations and messages remain stored but become inaccessible until the pair accepts a friendship.
- Codes are unique in SQL, normalized to uppercase, and can be changed at any time.
- Only authenticated users may look up codes or operate on their own invitations.
- The server enforces friendship on legacy and current APIs and on calls.

## Review Focus

- Concurrent invitations for the same pair produce one pending row.
- Concurrent acceptance/cancellation cannot grant friendship after cancellation.
- A former conversation cannot reveal messages, attachments, or read receipts without friendship.
- A code collision leaves the previous code intact.
- Rejected invitations can be sent again without duplicate pending requests.

---

### Task 1: Persistence and code migration

**Files:** Add `server/migrations/20261215000001-add-friendships.js`, `server/models/Friendship.js`; modify `server/models/Users.js`, `server/models/init-models.js`, `server/services/authService.js`.

- [x] Add the migration, model, unique code constraint, legacy backfill, and random code assignment on registration.
- [x] Cover code validation, code collisions, and old conversation access in focused tests.
- [x] Commit migration and account changes.

### Task 2: Friendship API

**Files:** Add `server/services/friendshipService.js`, `server/controller/friendshipController.js`, `server/routes/friendshipRouter.js`; modify `server/routes/index.js`, `server/services/userService.js`, `server/routes/userRouter.js`.

- [x] Test code collisions, duplicate invitations, and actor restrictions.
- [x] Implement authenticated rate-limited routes and conditional invitation transitions.
- [x] Commit the API.

### Task 3: Access enforcement and notification

**Files:** Modify conversation, message, attachment, receipt, call, unread, and push services plus tests.

- [x] Test old nonfriend conversation denial and update existing message, attachment, receipt, and call fixtures.
- [x] Apply centralized friendship authorization, filter unread counts, and send invite/accept notifications.
- [x] Commit access controls.

### Task 4: Client experience

**Files:** Modify chat API, sidebar, chat page, and related client tests; add a friendship invitation view.

- [x] Test finding by code, accepting, canceling, editing the code, and sending an invitation.
- [x] Build the views, query invalidation, realtime refresh, friend-only search, and action feedback.
- [x] Commit UI changes.

### Task 5: Full verification

- [x] Run server tests, client tests, and client production build.
- [x] Review data preservation, race safety, auth, and migration rollback.
- [x] Document deployment migration and operational limits.

**Deployment gate:** Run the migration against a staging SQL Server database and verify the two-account flow before production. A live SQL Server instance was not available in the local workspace.
