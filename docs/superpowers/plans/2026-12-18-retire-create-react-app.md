# Retire Create React App Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remove the remaining high-severity client build/dev advisories by replacing the unmaintained Create React App toolchain while preserving the chat UI and its tests.

**Architecture:** Migrate the static React build to Vite and the Jest suite to Vitest or an independently maintained Jest setup. Keep the Nginx final image and public API root behavior; remove `react-scripts` only after parity checks pass.

**Tech Stack:** React, Vite, npm, Testing Library, Docker, Nginx.

**Spec:** `docs/superpowers/specs/2026-12-18-dependency-security.md`.

## Global Constraints

- Start on a new branch from updated `main` only after the dependency-security branch is accepted and merged.
- Do not change VPS Compose or `chat-deployment` silently.
- Keep current route behavior, Web Push service worker, API URL injection, tests and production static Nginx serving.
- Ask the user to test before push or PR; group chat stays paused until this migration is assessed.

## Review Focus

- API root in local dev and Docker build matches current behavior.
- Service worker registration and Web Push continue to work on HTTPS.
- All existing tests run without Create React App's Jest configuration.
- Deep links and client-side routes work through Nginx fallback.
- Final client lockfile has no high/critical build-tool advisory, or remaining advisories have a specific documented blocker.

### Task 1: Replace build and dev server

**Files:** `client/package.json`, `client/package-lock.json`, `client/index.html`, `client/vite.config.*`, `client/Dockerfile`, client entry and environment helper.

- [x] Add Vite configuration and move the HTML entry without changing route paths or API-root behavior.
- [x] Preserve public assets and the Push service worker path; run development and production builds.
- [x] Remove `react-scripts` only when the new build serves the app correctly; commit build migration.

### Task 2: Migrate tests

**Files:** client test setup and existing `*.test.jsx` suites.

- [x] Replace CRA's test runner with Vitest, retaining Testing Library assertions and mocks.
- [x] Run the full client suite and TypeScript check; fix compatibility issues without weakening assertions.
- [x] Commit test migration separately.

### Task 3: Audit and acceptance

**Files:** `docs/operations/dependency-security.md`, CI and Docker configuration as needed.

- [x] Run clean client `npm ci`, tests, production build and full `npm audit` (0 advisories).
- [ ] Build the client Docker image and smoke-test routing, login, chat and Web Push in browser. Docker Desktop was unavailable locally; browser acceptance remains with the user.
- [ ] Request whole-branch review and user acceptance; push/PR after confirmation.
