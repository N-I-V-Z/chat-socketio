# Dependency security status (2026-12-18)

This work takes priority over group chat. GitHub showed 59 open Dependabot alerts on `main` before this branch: 44 client, 12 server, 3 root. All were transitive dependencies. GitHub will recalculate its alert count only after the changed lockfiles reach `main`; do not compare that pre-merge count to a local npm count as if they measured the same thing.

## Local npm audit results

| Manifest | Before                                  | After                       | Production dependency audit after |
| -------- | --------------------------------------- | --------------------------- | --------------------------------- |
| Root     | 1 critical                              | 0                           | 0                                 |
| Server   | 1 critical, 6 high, 8 moderate          | 7 moderate                  | 7 moderate                        |
| Client   | 2 critical, 19 high, 47 moderate, 5 low | 15 high, 46 moderate, 4 low | 0                                 |

The client audit total includes tools that run during build, tests or local development. `react-scripts` and Testing Library are now dev dependencies; the final client Docker stage copies only static build output into Nginx. The full client audit still matters to developers and CI, especially when processing untrusted inputs or exposing a development server.

## What changed

- The server lockfile now resolves patched Socket.IO/Engine.IO/WebSocket packages and `mssql` 12 with Tedious 20. Tedious 20 requires Node 22, so the server image uses `node:22-alpine`.
- The client uses React Router 7 to resolve its browser-side advisories. Jest needs an explicit `react-router/dom` mapping and `TextEncoder` setup with the old Create React App test runner.
- A targeted override updates `websocket-driver` to the patched 0.8 line. Root tooling lockfile now resolves a patched `cross-spawn`.
- Pull-request validation blocks new high or critical npm advisories in root tooling and server/client production dependencies. It deliberately does not ignore lower-severity findings; this document records them.

## Residual advisories and decisions

- **Server: 7 moderate.** `editorconfig`, `glob`, `js-beautify`, `minimatch`, and `sequelize-cli` are in the migration CLI path installed by the current production start command. `sequelize` and `uuid` remain because Sequelize 6 pins an affected UUID major; npm's proposed `--force` action would downgrade Sequelize to 3. Do not apply that incompatible downgrade. Review a migration-runner split and upstream Sequelize fix separately.
- **Client: 65 dev/build findings, including 15 high.** They come through Create React App's `react-scripts` toolchain and its dependencies including SVGO, PostCSS and webpack dev server. `npm audit fix --force` proposes `react-scripts@0.0.0`, which would break build and tests. Retire Create React App in a separate, tested migration before group chat; see the companion plan.
- **GitHub alert scope may lag.** Wait for the default branch dependency graph to refresh after merge before reporting the final GitHub alert count. Do not dismiss an advisory solely because it is in dev dependencies.

Representative unresolved advisory IDs: server `glob` [GHSA-3g3m-2fjr-6pw4](https://github.com/advisories/GHSA-3g3m-2fjr-6pw4), `minimatch` [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249), `uuid` [GHSA-w5hq-g745-h8pq](https://github.com/advisories/GHSA-w5hq-g745-h8pq); client build tools `svgo` [GHSA-2p49-hgcm-8545](https://github.com/advisories/GHSA-2p49-hgcm-8545), `postcss` [GHSA-7fh5-64p2-3v2j](https://github.com/advisories/GHSA-7fh5-64p2-3v2j), `webpack-dev-server` [GHSA-9jgg-88mc-972h](https://github.com/advisories/GHSA-9jgg-88mc-972h). The complete current list is available from `npm audit --prefix server --json` and `npm audit --prefix client --json`.

## Verification performed

- Clean `npm ci` for root, server and client.
- 219 server tests, 130 client tests, TypeScript check and production client build passed through `npm run validate`.
- Local Node 22 process connected to the existing Docker SQL Server and ran `SELECT 1` using the updated driver.
- Server Node 22 Docker image built with `npm ci --omit=dev` and ffmpeg.
- All three new CI audit commands returned success; the server command reports moderate findings without failing the high-severity gate.

No VPS Compose or `chat-deployment` file was changed. Before publishing a new server image, smoke-test login, message send/history, attachments and Socket.IO with the local containers, then have the user test the branch. The existing branch workflow requires confirmation before push or PR.
