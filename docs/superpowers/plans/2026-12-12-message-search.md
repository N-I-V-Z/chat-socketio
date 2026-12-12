# Message search implementation plan

## Goal

Search text in one direct conversation, including messages not loaded in the browser. Only participants may search. Return pages with message date and sender.

## Design

- `GET /api/v1/conversations/:conversationId/messages/search?q=...&beforeMessageId=...` returns `{ items, hasMore, nextCursor }`, at most 30 results ordered by descending `MessageId`. The cursor is exclusive.
- Trim the query, require 2–100 characters, and search literal text with SQL Server `CHARINDEX` scoped to `ConversationId`. Check membership before any message query. Return only message ID, text, sender, and timestamp; no attachment URL or read receipt.
- A search panel in the active conversation queries the server, shows sender/date/text, and loads older matches on demand. Search state resets when changing conversation. Search results do not mark messages read.
- This first release uses the existing `(ConversationId, MessageId)` index; measure query time on production-sized data before selecting a full-text index.

## Task 1: Server API

Write failing service/controller tests for participant access, validation, literal query, exclusive pagination and response fields. Implement service, controller and route. Run server suite and commit server files.

## Task 2: Client search

Write a failing UI test for searching an unloaded message, showing sender/date, loading older results, and resetting on conversation change. Implement API and search panel. Run client suite and build; commit client files.

## Final verification

Run server tests, client tests, client build, and `git diff --check`. Review the whole branch for access control, pagination, stale results, and accidental read receipts.
