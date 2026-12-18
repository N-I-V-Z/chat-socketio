# Dependency Security Remediation

Prioritize this work before group chat. Baseline on 2026-12-18: 59 open GitHub Dependabot alerts, all transitive; 44 in client lockfile, 12 in server lockfile, 3 in root lockfile. Severity: 4 critical, 27 high, 25 medium, 3 low.

## Requirements

- Upgrade vulnerable dependencies within supported package ranges first; avoid `npm audit fix --force` or blindly replacing the client build system.
- Prioritize the server runtime (`engine.io`, `ws`, `tedious`) and browser runtime (`react-router`) ahead of build and development tooling.
- The patched Tedious 20 line requires Node >=22; upgrade the server image to Node 22 when updating `mssql` to 12, and verify against local Docker SQL Server before acceptance.
- Preserve reproducible `npm ci` for root, server and client, and keep the production server image working with `npm ci --omit=dev`.
- Record residual advisories, affected execution path, and upgrade blocker. Do not dismiss GitHub alerts without evidence.
- Run server tests, client tests, typecheck, production build and lockfile audits. Review UI smoke flows before requesting merge.
- Work on a new branch. Commit server, client and audit documentation separately. Ask the user to test before push/PR.
- Treat Create React App retirement as a follow-up security branch before group chat; do not force a broken `react-scripts` version to clear its build/dev advisories.
