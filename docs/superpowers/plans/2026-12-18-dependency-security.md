# Dependency Security Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Reduce the 59 known Dependabot alerts while keeping the chat application build and runtime stable.

**Architecture:** Refresh each npm lockfile in isolation, starting with production server dependencies. Use compatible updates and targeted overrides only when the upstream dependency range cannot pick a fixed transitive release. Record remaining alerts and their actual execution paths.

**Tech Stack:** npm lockfiles, Node, React Scripts, SQL Server, Socket.IO, Docker.

**Spec:** `docs/superpowers/specs/2026-12-18-dependency-security.md`.

## Global Constraints

- Keep dependency changes on `fix/dependency-security`; do not mix group chat code.
- Do not use `npm audit fix --force` or dismiss alerts merely to lower the count.
- Commit server, client and root/audit documentation separately.
- Do not push or create a PR until the user tests this branch.

## Review Focus

- SQL and Socket.IO still connect after server dependency updates.
- Browser chat, routing and Web Push still build and work after client updates.
- `npm ci` resolves all three lockfiles without modifying them.
- Production images do not copy client build tooling into Nginx runtime.
- Residual alerts are enumerated with an upgrade path or concrete blocker.

### Task 1: Refresh server production dependencies

**Files:** `server/package.json`, `server/package-lock.json`, `server/Dockerfile` and a focused test.

- [x] Capture server alert baseline and dependency paths with `npm audit --json` and `npm ls`.
- [x] Apply compatible lockfile updates; upgrade `mssql` to the 12 line and server image to Node 22 to receive patched Tedious 20. Use narrow overrides only for safe transitive releases.
- [x] Run `npm ci --omit=dev` in the Docker build, server tests, `npm audit --omit=dev`, and local Docker SQL Server connection smoke test; inspect remaining server runtime alerts.
- [x] Commit server dependency changes.

### Task 2: Refresh browser and build dependencies

**Files:** `client/package.json`, `client/package-lock.json`.

- [x] Capture client alert baseline and identify packages shipped in the browser versus build-only packages.
- [x] Apply compatible updates; for React Scripts' fixed dependencies use only overrides whose major versions satisfy the consuming code or a tested targeted exception.
- [x] Run `npm ci`, client tests, typecheck, production build and `npm audit`; inspect residual alerts.
- [x] Commit client dependency changes.

### Task 3: Root tooling and risk register

**Files:** `package.json`, `package-lock.json`, `docs/operations/dependency-security.md`.

- [x] Update root tooling lockfile and re-audit all three manifests.
- [x] Document before/after alert counts, remaining packages and advisory families, runtime exposure, patch availability and deferred work.
- [ ] Run full `npm run validate`, review three Docker install paths and commit documentation/tooling separately.
- [ ] Request whole-branch review and user acceptance; push/PR only after confirmation.
