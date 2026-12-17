"use strict";

const MAX_RUNS = 100;

function p95(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.ceil(sorted.length * 0.95) - 1];
}

async function measureChatQueries({
  sequelize,
  conversationId,
  userId,
  searchTerm,
  runs = 20,
  searchMessages,
  getUnreadSummary,
  now = () => Number(process.hrtime.bigint()) / 1e6,
  logger = () => {},
} = {}) {
  if (!Number.isSafeInteger(runs) || runs < 1 || runs > MAX_RUNS) {
    throw new RangeError(`runs must be an integer from 1 to ${MAX_RUNS}`);
  }
  if (!sequelize || sequelize.getDialect() !== "mssql") {
    throw new Error("A SQL Server Sequelize instance is required");
  }
  if (
    ![conversationId, userId].every((id) => Number.isSafeInteger(id) && id > 0)
  ) {
    throw new Error("Valid conversationId and userId are required");
  }
  if (
    typeof searchTerm !== "string" ||
    !searchTerm.trim() ||
    searchTerm.length > 200
  ) {
    throw new Error("searchTerm must contain 1–200 characters");
  }
  searchMessages ||=
    require("../services/messageHistoryService").searchMessages;
  getUnreadSummary ||=
    require("../services/readReceiptService").getUnreadSummary;
  const searchTimes = [];
  const unreadTimes = [];
  // This CLI owns its Sequelize instance. Restore the setting even if a query fails.
  const priorLogging = sequelize.options?.logging;
  if (sequelize.options) sequelize.options.logging = false;
  try {
    for (let index = 0; index < runs; index += 1) {
      let start = now();
      await searchMessages(userId, conversationId, searchTerm);
      searchTimes.push(now() - start);
      start = now();
      await getUnreadSummary(userId);
      unreadTimes.push(now() - start);
    }
  } finally {
    if (sequelize.options) sequelize.options.logging = priorLogging;
  }
  const result = {
    searchP95Ms: p95(searchTimes),
    unreadP95Ms: p95(unreadTimes),
    plans: [],
  };
  logger(
    JSON.stringify({
      runs,
      searchP95Ms: result.searchP95Ms,
      unreadP95Ms: result.unreadP95Ms,
    }),
  );
  return result;
}

// Query Store is read-only here. Plan XML and query text stay in SQL Server;
// identifiers let an operator inspect the matching plans in SSMS.
async function queryStoreDiagnostics(sequelize, { since, until }) {
  if (!(since instanceof Date) || !(until instanceof Date) || since >= until) {
    throw new Error("A valid diagnostic time window is required");
  }
  const { QueryTypes } = require("sequelize");
  const rows = await sequelize.query(
    `
    SELECT CASE WHEN qt.query_sql_text LIKE '%CHARINDEX%' THEN 'search' ELSE 'unread' END AS kind,
      q.query_id, p.plan_id, CONVERT(varchar(34), p.query_plan_hash, 1) AS planHash,
      SUM(rs.count_executions) AS executions,
      SUM(rs.avg_logical_io_reads * rs.count_executions) / NULLIF(SUM(rs.count_executions), 0) AS avgLogicalReads
    FROM sys.query_store_query_text AS qt
    JOIN sys.query_store_query AS q ON q.query_text_id = qt.query_text_id
    JOIN sys.query_store_plan AS p ON p.query_id = q.query_id
    JOIN sys.query_store_runtime_stats AS rs ON rs.plan_id = p.plan_id
    JOIN sys.query_store_runtime_stats_interval AS interval ON interval.runtime_stats_interval_id = rs.runtime_stats_interval_id
    WHERE interval.start_time < :until AND interval.end_time > :since
      AND ((qt.query_sql_text LIKE '%CHARINDEX%' AND qt.query_sql_text LIKE '%MessageText%'
        AND qt.query_sql_text LIKE '%ConversationId%' AND qt.query_sql_text LIKE '%deletedAt%')
       OR (qt.query_sql_text LIKE '%MessageReadReceipts%' AND qt.query_sql_text LIKE '%ConversationParticipants%'
        AND qt.query_sql_text LIKE '%Friendships%' AND qt.query_sql_text LIKE '%unreadCount%'))
    GROUP BY CASE WHEN qt.query_sql_text LIKE '%CHARINDEX%' THEN 'search' ELSE 'unread' END,
      q.query_id, p.plan_id, p.query_plan_hash;`,
    { type: QueryTypes.SELECT, logging: false, replacements: { since, until } },
  );
  return rows.map(
    ({ kind, query_id, plan_id, planHash, executions, avgLogicalReads }) => ({
      kind,
      queryId: Number(query_id),
      planId: Number(plan_id),
      planHash,
      executions: Number(executions),
      avgLogicalReads: Number(avgLogicalReads),
    }),
  );
}

module.exports = { measureChatQueries, queryStoreDiagnostics, p95, MAX_RUNS };

if (require.main === module) {
  (async () => {
    const args = Object.fromEntries(
      process.argv.slice(2).map((arg) => {
        const match = /^--([a-z-]+)=(.*)$/.exec(arg);
        if (!match) throw new Error("Use --key=value arguments");
        return [match[1], match[2]];
      }),
    );
    const db = require("../models");
    try {
      const since = new Date();
      const result = await measureChatQueries({
        sequelize: db.sequelize,
        conversationId: Number(args["conversation-id"]),
        userId: Number(args["user-id"]),
        searchTerm: process.env.CHAT_BENCH_SEARCH_TERM,
        runs: args.runs === undefined ? 20 : Number(args.runs),
      });
      const until = new Date();
      if (args.diagnostics === "query-store") {
        result.plans = await queryStoreDiagnostics(db.sequelize, {
          since,
          until,
        });
        for (const kind of ["search", "unread"]) {
          const matches = result.plans.filter((plan) => plan.kind === kind);
          if (matches.length !== 1) {
            result.plans = result.plans.filter((plan) => plan.kind !== kind);
            result.plans.push({
              kind,
              status: matches.length ? "ambiguous" : "missing",
            });
          }
        }
      } else if (args.diagnostics !== undefined) {
        throw new Error("diagnostics must be query-store");
      }
      process.stdout.write(`${JSON.stringify(result)}\n`);
    } finally {
      await db.sequelize.close();
    }
  })().catch(() => {
    process.stderr.write(
      "Chat query benchmark failed; check arguments, access, and database state.\n",
    );
    process.exitCode = 1;
  });
}
