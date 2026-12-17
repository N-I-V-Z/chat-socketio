# Chat query baseline

Status: **measurement pending** (2026-12-17). The available Docker environment has no chat SQL Server container, and no representative staging dataset or connection was provided. No latency, reads, or index benefit is inferred.

## Budget and dataset record

| Field                                           | Value                      |
| ----------------------------------------------- | -------------------------- |
| Environment / SQL Server version                | Pending                    |
| Conversation message count / search match count | Pending                    |
| User conversation count / unread message count  | Pending                    |
| Search p95 budget (ms)                          | To be agreed before tuning |
| Unread p95 budget (ms)                          | To be agreed before tuning |
| Search p95 measured (ms)                        | Pending                    |
| Unread p95 measured (ms)                        | Pending                    |
| Search / unread logical reads                   | Pending                    |
| Query Store plan IDs and hashes                 | Pending                    |

## Run on representative staging data

Use an existing staging SQL Server with a long conversation and realistic unread distribution. Use a read-only database login with `VIEW DATABASE STATE` or the SQL Server version's equivalent Query Store viewing permission if diagnostics are needed. Set the server's normal database configuration and `NODE_ENV` for that environment. Choose a user who is a participant and accepted friend in the chosen conversation. Avoid production load testing.

From the repository root, set `CHAT_BENCH_SEARCH_TERM` in the shell to a representative term, then run:

```powershell
node server/scripts/benchmark-chat-queries.js --conversation-id=55 --user-id=7 --runs=20
```

`runs` is 1–100; each run invokes the existing read-only `searchMessages` and `getUnreadSummary` service paths once. The output contains only p95 timings. Search results, message text, the term, and SQL text are discarded. Do not record the term in this document, command arguments, or shared logs.

For the separate opt-in Query Store diagnostic, add `--diagnostics=query-store`. It filters candidate statements to the benchmark time window and query shape. It returns plan IDs, plan hashes, execution counts, and average logical reads only when one candidate is found per query; otherwise the kind is marked `missing` or `ambiguous`. Query Store must already be enabled. Its runtime interval may include other executions, and recent statistics may not yet be flushed. Use the returned IDs in SQL Server Management Studio to inspect `sys.query_store_plan.query_plan` and the exact SQL text privately; verify each ID corresponds to this benchmark before recording a plan finding. The script does not export plan XML because it may contain literals. Query Store average reads are historical aggregates, not reads isolated to the timed runs.

Record the dataset size, run count, p95, matching plan IDs, logical reads, and date above. If a query exceeds its agreed budget or its plan shows an avoidable scan, evaluate an index or Full-Text Search migration separately with before/after measurements. Do not add an index based on the pending baseline.
