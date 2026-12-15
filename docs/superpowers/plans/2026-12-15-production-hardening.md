# Production Hardening Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make PR validation, deployment, production configuration and recovery independently verifiable.

**Architecture:** Treat the repository Compose file as local-only and inspect the separate VPS deployment configuration before changing it. Separate PR validation from deployment, deploy immutable image tags, and verify readiness before retaining a release. Store operational evidence and recovery instructions in the repository without placing credentials there.

**Tech Stack:** GitHub Actions, Docker Compose, Node.js, SQL Server, Prometheus metrics.

**Spec:** `docs/superpowers/specs/2026-12-15-codebase-audit-roadmap-design.md` (P1–P3, M5 vận hành).

## Global Constraints

- Work on a branch and PR; never commit or push directly to `main`.
- Preserve existing `/livez`, `/readyz`, `/metrics` behavior and secret names unless a task explicitly changes them.
- Never commit real credentials, SSH host keys from an unverified source, or production DB dumps.
- A deployment is successful only after the new server answers `/readyz` with HTTP 200; failures restore the previous image tag.
- Do not start an extra SQL Server for CI or tests; available resources do not support it.
- Never infer VPS ports, networks or SQL Server edition from the repository's local `docker-compose.yml`.

## Review Focus

- PR from a fork has no deploy secrets: validation runs, deployment does not run (Task 1).
- SSH endpoint key differs from pinned key: deployment stops before credentials are sent (Task 2).
- New image starts but `/readyz` stays 503: prior server/client tags are restored (Task 2).
- VPS Compose publishes SQL or Kafka to a public interface: the inventory records the actual setting and the deployment change closes it (Task 3).
- Backup file exists but is corrupt: `RESTORE VERIFYONLY` fails and reports an alert (Task 4).

---

### Task 1: Require validation on PR

**Files:** Create `.github/workflows/validate.yml`; modify `.github/workflows/deploy.yml`, `README.md`.

**Interfaces:** Consumes root `npm run validate`. Produces GitHub check `validate` for PR and a deploy job restricted to merged `main` changes.

- [ ] **Step 1: Write failing workflow check.** In `server/test/ciWorkflow.test.js`, parse the workflow files and assert `validate.yml` listens to `pull_request`, runs `npm ci` in root/server/client and `npm run validate`, and never references VPS/Docker Hub secrets; assert deploy workflow has no `pull_request` trigger.
- [ ] **Step 2: Verify failure.** Run `node --test server/test/ciWorkflow.test.js`; expect failure because `validate.yml` is absent.
- [ ] **Step 3: Implement workflows.** Add a PR validation job with explicit Node version and dependency cache. Keep deployment in the push-to-main workflow; document required branch protection check `validate` in `README.md`.
- [ ] **Step 4: Verify.** Run `node --test server/test/ciWorkflow.test.js` and `npm run validate`; expect PASS. Open a PR and confirm the validation job runs without deployment secrets.
- [ ] **Step 5: Commit.** Commit only workflow, focused test and documentation with `ci: validate pull requests before deployment`.

### Task 2: Immutable and authenticated deployment

**Files:** Modify `.github/workflows/deploy.yml`; create `server/test/deployWorkflow.test.js`; modify `README.md`.

**Interfaces:** Consumes `${{ github.sha }}`, verified SSH `known_hosts`, existing Docker Hub credentials and the **actual** VPS Compose image declarations after inspection. Produces client/server tags `:<full commit SHA>`, a recorded prior tag, readiness verification and rollback on failure.

- [ ] **Step 1: Write failing workflow check.** Assert the workflow has no `StrictHostKeyChecking=no`, `latest` deployment tag, or SCP of a Docker password file; requires pinned `known_hosts`, image tags from `github.sha`, a bounded `/readyz` probe, and a rollback branch on failed probe.
- [ ] **Step 2: Verify failure.** Run `node --test server/test/deployWorkflow.test.js`; expect current workflow to fail these checks.
- [ ] **Step 3: Implement deployment.** First inspect how the VPS Compose file selects image tags; wire its actual tag mechanism into the deployment without copying the local Compose file. Use a verified host key supplied through a protected secret, registry authentication that does not leave a password file on the VPS, immutable tags, `environment: production`, `concurrency` for deploys and health-based rollback. Pin third-party Actions to immutable SHAs or a workflow dependency lockfile.
- [ ] **Step 4: Verify.** Run focused test and `npm run validate`; in an existing staging environment if available, test both healthy deployment and intentional `/readyz` failure, confirming prior tag restoration. Do not run production deployment as a local test.
- [ ] **Step 5: Commit.** Commit workflow/test/docs with `ci: verify and roll back deployments`.

### Task 3: Inventory VPS deployment and enforce application TLS settings

**Files:** Create `docs/operations/vps-config-review.md`, `server/config/runtimeConfig.js`, `server/test/runtimeConfig.test.js`; modify `server/config/config.js`, `server/server.js`, `.env.example`, `README.md`. The actual VPS Compose file is outside this repository and is changed only after inspecting it.

**Interfaces:** `validateProductionConfig(env) -> { cookieSecure: true, dbEncrypt: true, dbTrustServerCertificate: false }` throws a startup error for unsafe production values. The VPS review runbook records only redacted `docker compose config`, published ports, firewall/reverse-proxy path, certificate availability and SQL edition; it makes no claim based on local Compose.

- [ ] **Step 1: Write failing tests.** Assert `NODE_ENV=production` with `COOKIE_SECURE=false`, `DB_ENCRYPT=false` or `DB_TRUST_SERVER_CERTIFICATE=true` fails startup validation; valid settings pass. Test that local mode keeps its current defaults.
- [ ] **Step 2: Verify failure.** Run `node --test server/test/runtimeConfig.test.js`; expect failure before the implementation.
- [ ] **Step 3: Implement config and review runbook.** Read trusted certificate policy from environment and validate production settings before server starts. Document commands to inspect the **actual** VPS Compose file and firewall after redacting secrets; record SQL edition and certificate setup. Arrange a trusted SQL certificate and configuration before enabling a startup guard that would otherwise prevent the existing deployment from starting. Do not create a new production Compose file in this repo or copy local settings onto VPS.
- [ ] **Step 4: Verify.** Run focused tests and `npm run validate`; confirm HTTPS refresh cookie has `Secure` in staging. With authorized VPS access, inspect `docker compose config` there and amend its existing deployment configuration only for verified exposed ports or unsafe settings; record the result without secrets.
- [ ] **Step 5: Commit.** Commit config/test/docs with `fix(config): enforce production transport settings`.

### Task 4: Backup and restore runbook

**Files:** Create `docs/operations/backup-restore.md`, `server/scripts/verify-backup.js`, `server/test/verifyBackup.test.js`; modify `README.md`.

**Interfaces:** `verifyBackup({ sequelize, backupPath, maxAgeHours }) -> { backupFinishedAt, sizeBytes }` checks SQL Server backup metadata and runs `RESTORE VERIFYONLY` against a path on the DB host. The runbook defines operator-selected RPO/RTO, an off-VPS copy and migration rollback sequence; a full restore drill is deferred until existing capacity permits.

- [ ] **Step 1: Write failing test.** Mock SQL responses and assert missing, zero-byte, stale and failed `RESTORE VERIFYONLY` backups reject; a recent valid backup returns metadata. Do not put a production backup in test fixtures.
- [ ] **Step 2: Verify failure.** Run `node --test server/test/verifyBackup.test.js`; expect missing script failure.
- [ ] **Step 3: Implement script and runbook.** Document SQL backup command, encryption/storage location, retention, `RESTORE VERIFYONLY`, off-VPS copy and the capacity needed for a future full restore drill. Wire verification failure into the existing monitoring path.
- [ ] **Step 4: Verify.** Run focused tests; on the existing DB host, verify the latest backup without restoring into a second SQL Server. Record timestamp and result without storing user data in the repo.
- [ ] **Step 5: Commit.** Commit script/test/runbook with `docs(ops): add tested backup and restore procedure`.

### Task 5: Release health and alerts

**Files:** Modify `server/services/metrics.js`, `server/services/kafkaChatPipeline.js`, `server/services/attachmentUploadService.js`, `server/services/messageService.js`, `server/services/readReceiptService.js`, `server/app.js`; create `docs/operations/alerts.md` and focused metrics tests.

**Interfaces:** Existing metric names remain; add bounded-cardinality metrics for outbox age, upload queue age/failures, HTTP 5xx, search/unread query duration and upload staging free bytes. Alert thresholds are documented with owner and response instructions.

- [ ] **Step 1: Write failing tests.** Verify each new metric is registered and updates on a failed outbox delivery, failed upload job and 5xx response; labels must not contain user IDs, message text or file names.
- [ ] **Step 2: Verify failure.** Run the new metrics tests; expect missing metric names.
- [ ] **Step 3: Implement instrumentation and alert runbook.** Add metrics at existing failure/queue boundaries, and document alert query, threshold and first response for each.
- [ ] **Step 4: Verify.** Run focused tests and `npm run validate`; check `/metrics` in staging through its token-protected endpoint.
- [ ] **Step 5: Commit.** Commit metrics/tests/docs with `feat(ops): expose release health signals`.
