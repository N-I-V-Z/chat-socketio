# Chat Application

## Description

A real-time chat application built with React.js, Node.js, and Socket.IO, featuring a two-user chat system with real-time messaging and user management.

## Features

- Real-time messaging between two users.
- User list display with selectable users.
- Persistent message storage.
- Per-contact unread counts, per-message read receipts, and message timestamps.
- Reply to messages, edit text messages, and unsend your own messages at any time.
- User authentication and logout functionality.
- Admin dashboard for user presence and audit events.
- Kafka-backed chat events with a SQL Server transactional outbox.
- Redis server-side cache and TanStack Query client-side cache.
- Call.
- Call video.

## Installation

1. Clone the repository:

   ```bash
   git clone https://github.com/N-I-V-Z/chat-socketio.git
   cd chat-socketio
   ```

2. Install [Docker Desktop](https://www.docker.com/products/docker-desktop/) and start it.

3. Create a root `.env` file from the example, choose a strong SQL Server password, and replace `JWT_ACCESS_SECRET` with a random value of at least 32 bytes (for example, `openssl rand -hex 32`):

   ```bash
   cp .env.example .env
   ```

4. Local Docker Compose builds the client with `http://localhost:5000` by default. To override this, set `LOCAL_API_ROOT` in the root `.env` file. This is a build-time setting; the browser needs a URL it can reach.

   For a production client image, create `client/.env.production` with the API URL reachable by the user's browser:

   ```dotenv
   REACT_APP_API_ROOT=https://api.example.com
   ```

   The production API URL is embedded into the static client bundle when you build the image directly without a `REACT_APP_API_ROOT` build argument:

   ```bash
   docker build -t nivz0911/chat-socketio-client:latest ./client
   ```

   The file is ignored by Git so each deployment can build with its own API URL. A VPS Compose service that uses this prebuilt image does not need a client API environment variable. Set the root `.env` variable `CLIENT_URL` to the frontend's public origin for server CORS.

5. Build and start the client, server, SQL Server, Redis, and Kafka:

   ```bash
   docker compose up --build
   ```

   Open `http://localhost:3000`. The API is available at `http://localhost:5000`.

The server creates the `ChatDb` database when needed and runs Sequelize migrations before starting. The initial migration creates the current `Users` and `Message` schema, and skips tables that already exist. SQL Server data is persisted in the `sqlserver_data` Docker volume; Kafka data is persisted in `kafka_data`. The single-node KRaft broker is intended for local development, not as a highly available production cluster.

Stop the containers with `docker compose down`. This keeps the SQL Server and Kafka volumes. To permanently remove both data sets as well, use `docker compose down --volumes`.

Access tokens expire after 15 minutes. Refresh tokens are rotated, stored only as SHA-256 hashes in the database, and sent to the browser as an `HttpOnly` cookie. Set `COOKIE_SECURE=true` when serving over HTTPS. New passwords are bcrypt-hashed, and the auth migration hashes existing plaintext passwords. The auth migration adds a unique username index, so resolve any duplicate usernames in an existing database before starting the new version.

The server applies pending Sequelize migrations before starting. Migration filenames use the current date followed by a six-digit sequence. The admin migration adds user roles and audit-log storage, promotes the existing `nivz` account to admin, and gives new accounts the `user` role. It does not grant admin access to a newly registered account just because its username is `nivz`.

Roles are restricted to `user` and `admin` by a named SQL Server `CHECK` constraint. The migration validates existing values before enforcing the constraint, so unexpected role values must be resolved rather than silently converted.

Messages belong to conversations, with membership recorded separately in `ConversationParticipants`. Existing direct messages are backfilled into one conversation per user pair. The chat API returns the newest 30 messages first; clients request earlier pages with the exclusive `beforeMessageId` cursor. Selecting a user resolves or creates their direct conversation.

A message can reference an active message in the same conversation through `replyToMessageId`. Authors can edit text-only messages with `PATCH /api/v1/conversations/:conversationId/messages/:messageId` or unsend their own messages with `DELETE` on the same path, without a time limit. Unsent messages remain as tombstones in history; their text and attachments are hidden, search excludes them, and previously issued file tickets stop working. Attachment storage is purged by the background cleanup job when cleanup credentials are configured. Edits and unsends are published through the outbox as `chat.message.changed` and delivered to both participants.

## Caching

Docker Compose starts Redis on the private application network; its port is not published to the host. Redis persistence is disabled and memory is limited to 128 MB with an LRU eviction policy. The database remains the source of truth.

The server caches each conversation-history page for 30 seconds. Conversation entries include message text and are volatile: they are not written to disk; successful writes invalidate the latest page. The contact list is loaded from accepted friendships with current presence. If Redis is unavailable, the server logs the failure and loads data from SQL Server instead. For local development, `REDIS_URL` is optional; leave it unset to run without Redis, or point it to a Redis instance reachable by the server.

The Socket.IO Redis adapter fans events out across server replicas. Redis is required for realtime connections, call sessions, and presence. When Redis is unavailable, HTTP routes continue, `/readyz` returns `503`, and new realtime connections are rejected. Local development needs `REDIS_URL` when testing calls or sockets.

Calls use STUN by default. To relay calls across restrictive NATs, run a TURN server such as coturn with `use-auth-secret` and set server-only `TURN_URLS` (comma-separated `turn:`/`turns:` URLs) and `TURN_SHARED_SECRET` (the matching coturn `static-auth-secret`, at least 32 bytes). Both must be set together. The chat server issues per-user HMAC-SHA1 TURN REST credentials valid for 2 hours and 5 minutes only to sockets in an accepted call; the shared secret never reaches the browser. Open the TURN listener and relay UDP port range in your firewall, and provide a TLS `turns:` URL for networks that block UDP. Without TURN, calls still use STUN but may fail across restrictive networks. The client closes calls that fail to connect within 30 seconds or remain disconnected for 10 seconds and explains the failure. `/metrics` exposes `chat_call_connection_outcomes_total{outcome="connected|failed"}` and `chat_call_connection_seconds`; calculate the participant connection success ratio with `sum(rate(chat_call_connection_outcomes_total{outcome="connected"}[5m])) / sum(rate(chat_call_connection_outcomes_total[5m]))`. This measures authenticated client reports, not server-observed media quality.

## Notifications and read state

Web Push is optional. Generate VAPID keys with `cd server && npx web-push generate-vapid-keys`, then set `VAPID_SUBJECT` (a contact `mailto:` URL), `VAPID_PUBLIC_KEY`, and `VAPID_PRIVATE_KEY` on the server. Only the public key is returned to the browser. Web Push requires HTTPS or localhost, a service worker, and an explicit click to grant permission. Each browser can be enabled or disabled separately. The server sends aggregate unread counts and friend invitation/acceptance notices; a visible chat tab suppresses the system notification. The bell in the app shows unread messages, incoming friend invitations, and accepted invitations with their times. Opening it marks friend notices as seen on the account.

## Friends and invitations

Apply `20261215000001-add-friendships.js` and `20261215000002-add-friendship-notice-state.js` before starting the updated API. `npm start` applies pending migrations automatically; `npm run db:migrate` applies them manually. The first migration assigns a unique friend code to every existing account without changing account or conversation IDs. The second migration adds per-user seen state for friend notices and treats already accepted friendships as seen. New accounts receive a random code. A user may change their code at any time; duplicate codes return `409` and keep the previous code. No new environment variable or Docker Compose setting is needed.

The sidebar shows accepted friends only. “Thêm bạn mới” searches an exact friend code, and “Lời mời kết bạn” shows received invitations, sent invitations, and friends. The user's own code can be viewed, copied, and changed in Settings. Incoming invitations can be accepted or rejected; outgoing invitations can be canceled. Friends can be removed after confirmation; this does not send a notification. The tab updates over Socket.IO and displays the count of received invitations. The server checks friendship for direct conversations, messages, attachments, read receipts, and calls, including legacy routes. Earlier conversations and their messages remain stored but cannot be opened until the two users become friends; they reappear after acceptance. Existing conversations do not automatically create friendships.

SQL Server remains authoritative for messages, read receipts, and unread counts. A message, the sender's read receipt, and a `chat.message.created` outbox row are committed in one database transaction. The relay publishes outbox rows to Kafka and marks them published only after broker acknowledgement; failed delivery is retried with bounded backoff. Kafka delivery is at-least-once. The consumer records delivered event IDs in Redis for 24 hours and clients deduplicate messages by `MessageId`; duplicates remain possible around a process crash.

Kafka events contain identifiers rather than message bodies. Consumers load the message from SQL Server and emit it to authenticated Socket.IO user rooms. If Kafka is unavailable, message writes continue to persist in SQL Server and the outbox is retried after Kafka reconnects. Unread totals are recalculated from SQL Server on reconnect; per-user unread data is not stored in the shared user-directory cache.

The authenticated conversation API exposes unread counts per peer and accepts a `upToMessageId` cursor to mark messages read. The cursor must belong to the conversation, and receipt writes are idempotent. Existing messages are backfilled as read for current participants during migration because their historical read state is unknown. The chat marks a cursor after its message becomes sufficiently visible, displays unread badges beside contacts, and shows “Đã xem” for the latest outgoing message the other participant has read. Group-chat UI is not included.

`GET /api/v1/messages` is retired and returns `410 LEGACY_MESSAGES_RETIRED` because it loaded an entire conversation. Use `GET /api/v1/conversations/:conversationId/messages?beforeMessageId=<cursor>` instead; the cursor route returns at most 30 messages per page. The legacy `POST /api/v1/messages` remains available for older clients.

Participants can search message text within their current conversation using `GET /api/v1/conversations/:conversationId/messages/search?q=...&beforeMessageId=...`. Queries are trimmed and must contain 2–100 characters. Results include the sender and timestamp, with at most 30 matches per page and an exclusive `nextCursor` for older matches. Search reads the database, including messages not loaded in the browser, and does not mark results as read. Check query latency with production-sized conversations before choosing a full-text index.

- `GET /api/v1/users` lists users available to the authenticated user with a current `isOnline` flag; `GET /api/v1/users/me` returns the current user.

- `GET /api/v1/messages?receiverId={userId}` lists direct messages; `POST /api/v1/messages` creates one.
- `PUT /api/v1/conversations/direct/:otherUserId` gets or creates the current user's direct conversation.
- `GET /api/v1/conversations/unread-summary` returns the authenticated user's unread counts.
- `GET` and `POST /api/v1/conversations/:conversationId/messages` list and create conversation messages.
- `PUT /api/v1/conversations/:conversationId/read-receipt` accepts `{ "upToMessageId": 123 }`.
- Socket.IO emits `conversationRead` to the other conversation participants after a read update.
- Socket.IO emits `presenceChanged` with `{ userId, isOnline }` when a user gains their first connection or loses their last one. The chat refreshes presence after reconnecting.

### Avatar storage

Configure `FILE_STORAGE_API_BASE_URL` (HTTPS URL ending in `/api/v1`), `FILE_STORAGE_PROJECT_ID` (project UUID), `FILE_STORAGE_API_KEY`, and `FILE_STORAGE_FOLDER_NAME` on the **server only**. Set the folder name to an existing folder in the project, such as `dev` in development and `prod` in production. Uploads fail when the folder name is missing or invalid; the storage service returns 404 if the named folder does not exist. The key needs `files:write` and `files:read` scopes. In Docker Compose these values come from the root `.env`; do not put the key in the client environment. Run the database migration before starting the API.

Authenticated users can send a PNG, JPEG, or WebP image up to 5 MB with `PUT /api/v1/users/me/avatar` using the image MIME type as `Content-Type` and raw image bytes as the request body. The API uploads one file to File Storage Platform, waits for `ready`, and stores its returned file UUID in `Users.avatarFileId`. `GET /api/v1/users/:userId/avatar` serves the private 320 px WebP thumbnail through the authenticated API. If the platform still responds with `202` after a bounded retry, or the thumbnail endpoint is temporarily unavailable, the server serves the original image with `Cache-Control: private, no-store` so the browser can request the thumbnail again on its next page load. The storage API key remains on the server. A user without an avatar receives 404 from the image endpoint.

Before upload, the browser downsizes large avatars to at most 256 × 256 pixels and uses WebP when it produces a smaller file. Avatars outside the viewport wait until they approach it, and visible instances share one in-page request per file ID. The download URL includes the file ID and thumbnail version, so the browser may privately cache the image for seven days and fetch a new one when the avatar changes. Conditional browser requests receive a 304 response without contacting File Storage Platform. The server also keeps up to 16 MiB of thumbnails in protected process memory and revalidates stale copies with the platform's `If-None-Match`/`304` support. `chat_file_storage_time_to_headers_seconds` measures the upstream response time for uploads, thumbnails, and original downloads; compare it with the API request duration log to locate remaining latency.

### Chat file attachments

File Storage Platform's InstaBox Free gateway accepts at most 32 MiB per request. The worker uses one-shot upload for files no larger than 30 MiB **after** MP4 remux; larger files use a server-side storage session and sequential 4 MiB parts, up to the existing 512 MiB file limit. The session ID, exact upload source, and next poll time are stored in SQL Server so the worker can continue after restart. A lost part response is reconciled using the storage session's offset and SHA-256 before retrying. Only storage `ready` creates a chat attachment. The legacy one-request `PUT /api/v1/conversations/:conversationId/attachments` now returns 413 above 30 MiB; current clients use the chunked endpoint.

Apply the latest database migration before deploying. Keep `CHAT_UPLOAD_TMP_DIR` on a persistent volume so an in-progress session can read the same file after restart. The existing `FILE_STORAGE_API_KEY` needs `files:write`, and `FILE_STORAGE_FOLDER_NAME` must refer to an existing folder. No new Compose environment variable is required.

Chat messages can include up to five PNG, JPEG, WebP, PDF, MP4, or ZIP files, each up to 512 MiB, with optional text. The browser creates an upload session with `POST /api/v1/conversations/:conversationId/attachment-uploads`, sends sequential 4 MiB chunks to `PUT /api/v1/attachment-uploads/:uploadId/chunks` with `Content-Range`, then calls `POST /api/v1/attachment-uploads/:uploadId/complete`. The server returns `202` immediately and a background worker remuxes MP4 if needed, uploads the complete file to File Storage Platform, and creates an attachment. The client polls `GET /api/v1/attachment-uploads/:uploadId` until `ready`; two files can proceed in parallel. Chunk retries in the same tab resume from the server offset. After a reload, completed transfers remain visible while processing; an incomplete transfer requires the user to select the file again. The old one-request `PUT /api/v1/conversations/:conversationId/attachments` remains available for older tabs during rollout. `POST /api/v1/conversations/:conversationId/messages` accepts `{ "message": "", "attachmentIds": ["..."], "clientMessageId": "uuid" }`. A file must belong to the sender and conversation, and a message can contain files without text.

For MP4 uploads, the server checks whether the `moov` metadata follows the media data. If so, FFmpeg remuxes the temporary file with `-c copy -movflags +faststart` before the upload to storage; already optimized MP4 files pass through. This changes the container layout without transcoding codecs. The Docker server image includes FFmpeg; local server development requires `ffmpeg` in `PATH` or `FFMPEG_PATH` pointing to the executable. The stored file size may differ slightly from the original and must remain within 512 MiB. Existing uploaded videos are unchanged and need to be reuploaded to benefit.

The server keeps recently viewed image thumbnails and complete files up to 1 MiB in a 16 MiB process-memory cache for five minutes. It revalidates stale entries with the storage service's ETag and 304 response. Every request still validates the file ticket and conversation membership before serving cached bytes; responses remain `private, no-store` in the browser. Large files and video byte ranges continue to stream from storage. The `chat_file_storage_time_to_headers_seconds` metric distinguishes upstream attachment downloads and thumbnails from cache hits, which make no upstream request.

Run the attachment migration before enabling the feature. Set `CHAT_FILE_TICKET_SECRET` to a new random value of at least 32 characters. Configure `FILE_STORAGE_CLEANUP_API_KEY` as a separate server-side project key with `files:delete` so canceled and expired unattached files can be moved to trash and permanently removed. The ordinary storage key still needs `files:write` and `files:read`. Avatar and chat uploads use the same existing folder configured by `FILE_STORAGE_FOLDER_NAME`. Never expose either API key to the client. File preview and download tickets expire after 10 minutes; the chat API checks conversation membership before issuing a ticket and again for each file request. Video delivery proxies byte ranges through the chat server, so server bandwidth scales with viewing traffic.

For production, keep `CHAT_UPLOAD_TMP_DIR` on the existing disk-backed `chat_upload_tmp` volume and deploy the new SQL migration before accepting chunked uploads. Reserve at least 3 GiB free per server instance: sessions are limited to 2 GiB of reservations and require another 1 GiB free; MP4 reserves twice its source size for faststart remuxing. Set the ingress body limit above 4 MiB (5 MiB is a practical minimum) and its timeout above the duration of one chunk request; completion returns promptly and no longer waits for FFmpeg or storage. The original 512 MiB endpoint is retained temporarily for older tabs. Use one server replica with this local volume; multiple replicas require shared storage and distributed chunk locking. Check File Storage Platform's configured per-file limit with a 512 MiB staging upload before rollout. If a worker loses the upstream upload response, the session becomes `uncertain` and is not automatically uploaded again. Ask File Storage Platform for an idempotency key or upload lookup by request ID to resolve such cases without duplicate files.

Admin accounts can set `isActive` with `PATCH /api/v1/admin/users/:userId/status` and `{ "isActive": false }`; inactive accounts cannot log in, refresh, use authenticated APIs, or connect via Socket.IO. Calls carry a server-issued `callId` on every signaling event, and the server authorizes both participants against the Redis call session.

Message times use the browser's local time in `HH:mm` format. Messages are grouped under “Hôm nay”, “Hôm qua”, a Vietnamese weekday for recent days, or `dd/MM/yyyy` for older dates. Messages with a null legacy timestamp appear under “Không rõ thời gian” and do not receive a fabricated time.

The client uses TanStack Query to cache chat and admin responses in browser memory. Chat history uses 30-message pages and loads earlier messages when scrolling to the top while preserving the visible scroll position. Queries are considered fresh for up to 30 seconds by default and unused data is garbage-collected after five minutes. Logging out clears the client query cache.

## Local Development

### Client structure

The React client is organized by product feature under `client/src/features`: `auth` owns sign-in, registration, and the auth store; `chat` owns conversations, messaging, read receipts, and call media; `admin` owns user and audit views. Shared HTTP configuration, query keys, layout, and reusable controls live under `client/src/shared`. Keep server payload conversion in feature API or view-model modules rather than presentational components. The visual rules and semantic tokens are documented in `client/DESIGN.md`.

Run `npm --prefix client test -- --watchAll=false` and `npm --prefix client run build` after client changes. The root pre-commit hook runs the full server/client validation gate.

The infrastructure can be started with Docker while running the client and server directly. Put `DB_HOST=localhost`, `DB_PORT=1433`, `DB_USER=sa`, `DB_PASSWORD`, `DB_NAME=ChatDb`, `KAFKA_BROKERS=localhost:29092`, and a random `JWT_ACCESS_SECRET` of at least 32 bytes in the root `.env` file. For local HTTP, use `COOKIE_SECURE=false`. Start the database, Redis, and Kafka with `docker compose up -d db redis kafka`, then run:

```bash
cd server
npm install
npm start
```

In another terminal:

```bash
cd client
npm install
npm start
```

The server exposes `/livez` for process liveness and `/readyz` for DB, Redis, and Kafka readiness. Set `METRICS_TOKEN` to enable `/metrics`; scrape it with `Authorization: Bearer <token>`. Metrics include active sockets, rejected socket events, dependency state, rate limits, and Kafka consumer lag. Logs are structured JSON through Pino. To run a local load benchmark against a running server, set `LOAD_TEST_TOKEN` to a valid access token, optionally set `LOAD_TEST_URL`, `LOAD_TEST_CLIENTS`, and `LOAD_TEST_DURATION_MS`, then run `npm --prefix server run test:load`.

## Pre-commit Checks

The Husky pre-commit hook formats staged source/configuration files with Prettier, then runs the server tests, client tests, and client production build. A formatting or validation failure stops the commit. To enable the hook for local development, install the root tooling and both app dependencies:

```bash
npm install
npm --prefix server ci
npm --prefix client ci
```

Run formatting on staged files with `npm run format:staged`, or run tests and the build with `npm run validate`. Pull requests to `main` run the same validation in GitHub Actions without deployment credentials. Protect `main` with the `validate` check required before merge; only the separate push-to-`main` workflow deploys.

The deploy workflow requires GitHub Actions secrets `VPS_SSH_PRIVATE_KEY` and `VPS_KNOWN_HOSTS` before merging a deployment change. Install the public half of a dedicated SSH key for the deployment user on the VPS, store only its private half in `VPS_SSH_PRIVATE_KEY`, and verify the VPS SSH host fingerprint through a trusted channel before storing the exact host-key line (including `[host]:port` for a nonstandard port) in `VPS_KNOWN_HOSTS`. The workflow builds images tagged with the full commit SHA and passes a temporary Compose image override to the VPS; the separate VPS Compose file can keep its existing image declarations. A failed readiness check restores the image references used by the previous containers. The Docker Hub login on the VPS uses temporary credentials that are removed after the deploy script exits.

Review the [separate VPS configuration](docs/operations/vps-config-review.md) before merging this deployment change, especially Instabox port exposure and the new SSH secrets. Deployment readiness uses the existing public API and client origins.

`npm start` in the server applies pending migrations automatically. To run migrations manually, use `npm run db:migrate`; to undo the latest migration, use `npm run db:migrate:undo`. The initial baseline migration intentionally does not drop tables when undone, so it cannot accidentally delete data in an existing database.

## Configuration

- Ensure that the backend server is running on `http://localhost:5000`.
- The frontend application runs on `http://localhost:3000`.

## API Responses

Successful endpoints return `{ "success": true, "data": ..., "message": ... }`. Errors return `{ "success": false, "data": null, "error": { "code": "...", "message": "..." } }`. HTTP status codes remain meaningful; logout is a JSON `200` response, and unknown routes use the same error envelope.

## Admin and Audit Logs

The admin dashboard is available at `/admin` to authenticated users with the `admin` role. Admins can view all registered accounts with their current Socket.IO online/offline state, and browse audit events with pagination and event-type filtering. Admin API access is enforced by the server, not only by the client route. The protected `GET /api/v1/admin/stats` endpoint returns total users, currently online users, and audit events from the preceding 24 hours. While the first audit-log page is open, the client polls `GET /api/v1/admin/logs/updates?afterEventId=...` every 10 seconds for new metadata; incremental reads do not create audit-view events.

The audit log records registration, successful and failed login, logout, online/offline transitions, admin dashboard views, and message-send metadata. Message entries contain sender and recipient user IDs and event time only; message text is never stored in audit logs. Passwords, access/refresh tokens, cookies, IP addresses, and request bodies are not recorded. Audit entries are retained for 30 days and expired entries are removed at server startup and periodically while it is running.

## Usage

1. **Register**: Navigate to the registration page and create a new account.

2. **Login**: After registration, log in to the application using the newly created account.

3. **Select a user to chat**:
   - After successful login, you will see a list of users.
   - Select a user from the list to start a conversation.

4. **Send a message**:
   - Type your message in the input field and press Enter or click the "Send" button to send the message.

5. **Call**:
   - Click "Call" button to send a request to call.
   - After request is accepted, call popup will be displayed.

6. **Call Video**:
   - Click "Video Call" button to send a request to call video.
   - After request is accepted, video call popup will be displayed.

7. **Logout**:

- Click the "Logout" button to log out and return to the login page.

## Contributing

Feel free to open issues or submit pull requests if you find any bugs or want to add new features.

## Contact

For any questions or feedback, please reach out to [vothanhnhan106@gmail.com](mailto:vothanhnhan106@gmail.com).

##### &#169; 2024.N-I-V-Z. All rights reserved.
