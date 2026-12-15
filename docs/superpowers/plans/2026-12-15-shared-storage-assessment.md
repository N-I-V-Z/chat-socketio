# Shared Storage Assessment Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Produce a concrete, reviewable decision on whether shared upload staging is justified and feasible with the current VPS resources.

**Architecture:** Gather facts about the existing single-replica upload path and the separate VPS deployment first. Compare continuing with one replica, a shared filesystem and object storage using the same workload and failure criteria. Stop at a decision record; implementation requires a separately approved design and plan.

**Tech Stack:** Existing Node.js upload service, SQL Server metadata, Docker deployment on VPS, File Storage Platform for final attachments.

**Spec:** `docs/superpowers/specs/2026-12-15-codebase-audit-roadmap-design.md` (S1).

## Global Constraints

- This is a discussion and feasibility assessment, not approval to change upload code or VPS deployment.
- The repository's `docker-compose.yml` is local-only; inspect the actual VPS Compose separately and redact credentials.
- Do not provision another SQL Server for this assessment.
- Preserve current limits for the comparison: 4 MiB chunks, 512 MiB/file, 2 GiB staging reservation and 1 GiB minimum free space.
- Keep one API replica while upload files and locks remain local to one process/host.

## Review Focus

- A shared mount becomes unavailable during a chunk: identify whether the current offset can remain authoritative and how requests fail (Task 2).
- Worker restarts after upload completion: identify the durable state needed to prevent a duplicate attachment (Task 2).
- Object storage charges and outbound traffic exceed the VPS budget: record the cost with the expected monthly volume (Task 2).
- Two replicas share bytes but still use local `Set` locks: mark the option incomplete until distributed coordination is designed (Task 2).
- The measured traffic does not justify multiple replicas: explicitly retain the current one-replica architecture (Task 3).

---

### Task 1: Record current workload and deployment constraints

**Files:** Create `docs/architecture/upload-storage-options.md`; inspect `server/services/attachmentUploadService.js`, `server/services/videoFaststart.js` and the actual VPS deployment configuration. Do not copy secrets into the document.

**Interfaces:** The document records current API/worker replica count, VPS CPU/RAM/free disk, upload concurrency, daily/monthly upload bytes, p95 upload size, staging lifetime, failure rate and File Storage Platform role. Unknown values are marked as measurements still needed rather than guessed.

- [ ] **Step 1: Inventory code paths.** Record where chunks, optimized video files, upload metadata, process locks and worker state live today, with file/function references.
- [ ] **Step 2: Measure deployment.** With authorized access, collect redacted `docker compose config`, volume mounts and resource/traffic figures from the actual VPS; note any unavailable metric.
- [ ] **Step 3: Verify facts.** Ask the owner to confirm the resource budget, expected growth and whether multiple API replicas are a real requirement.
- [ ] **Step 4: Commit.** Commit the fact sheet with `docs(upload): record staging workload and constraints`.

### Task 2: Compare feasible storage and coordination options

**Files:** Modify `docs/architecture/upload-storage-options.md`.

**Interfaces:** A comparison table covers: current single replica; shared filesystem or network volume; object storage for staging. For each, state monthly fixed and traffic cost, storage durability, read/write latency, consistency of chunk offsets, capacity checks, cleanup, backup/recovery, permissions/security, worker failover, implementation effort and VPS fit. Distinguish temporary staging from File Storage Platform's final storage.

- [ ] **Step 1: Calculate capacity and cost.** Use the measured workload and provider quotes; include a simple peak-concurrency estimate and note unpriced items.
- [ ] **Step 2: Trace failure cases.** For each option, trace interrupted chunk, retry, lost response, worker crash and unavailable storage, recording the needed metadata/locking changes.
- [ ] **Step 3: Review prerequisites.** For any multi-replica option, list shared bytes, distributed chunk lock, durable worker lease/fencing, idempotent final attachment creation and rollout/rollback needs.
- [ ] **Step 4: Verify comparison.** Review assumptions and cost arithmetic with the owner; correct anything based on the local Compose instead of VPS facts.
- [ ] **Step 5: Commit.** Commit the comparison with `docs(upload): compare staging storage options`.

### Task 3: Decide whether to proceed

**Files:** Create `docs/architecture/decisions/upload-staging.md`; update `docs/architecture/upload-storage-options.md` with the decision link.

**Interfaces:** Decision record says `defer`, `stay single replica`, or `design shared staging`, with evidence, budget, triggers for reevaluation and open questions. `design shared staging` is a design mandate only; it does not authorize deployment.

- [ ] **Step 1: Draft decision.** Recommend one option using the agreed workload, cost and operational constraints; state what would change that recommendation.
- [ ] **Step 2: Discuss with owner.** Confirm the decision and resolve open questions before treating it as accepted.
- [ ] **Step 3: Verify scope.** If shared staging is chosen, create a separate implementation spec and plan for storage, distributed locks, worker leases, tests and VPS rollout; otherwise keep one replica.
- [ ] **Step 4: Commit.** Commit the decision with `docs(upload): record staging architecture decision`.
