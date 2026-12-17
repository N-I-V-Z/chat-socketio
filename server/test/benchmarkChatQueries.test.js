const assert = require("node:assert/strict");
const test = require("node:test");

test("benchmark bounds runs, reports nearest-rank p95, and never logs query data", async () => {
  const { measureChatQueries } = require("../scripts/benchmark-chat-queries");
  let tick = 0;
  const calls = [];
  const logs = [];
  const result = await measureChatQueries({
    sequelize: { getDialect: () => "mssql" },
    conversationId: 55,
    userId: 7,
    searchTerm: "private needle",
    runs: 3,
    searchMessages: async (...args) => {
      calls.push(["search", ...args]);
      tick += 2;
      return { items: [{ MessageText: "secret body" }] };
    },
    getUnreadSummary: async (...args) => {
      calls.push(["unread", ...args]);
      tick += 4;
      return [{ peerName: "private name" }];
    },
    now: () => tick,
    logger: (line) => logs.push(line),
  });
  assert.deepEqual(result, { searchP95Ms: 2, unreadP95Ms: 4, plans: [] });
  assert.equal(calls.length, 6);
  assert.deepEqual(calls[0], ["search", 7, 55, "private needle"]);
  assert.deepEqual(calls[1], ["unread", 7]);
  assert.doesNotMatch(JSON.stringify(logs), /private|needle|secret/);
  await assert.rejects(() => measureChatQueries({ runs: 101 }), /runs/);
  await assert.rejects(() => measureChatQueries({ runs: 0 }), /runs/);
});

test("opt-in Query Store diagnostic is read-only and excludes SQL text and plan XML", async () => {
  const {
    queryStoreDiagnostics,
  } = require("../scripts/benchmark-chat-queries");
  const plans = await queryStoreDiagnostics(
    {
      query: async (sql, options) => {
        assert.match(sql.trim(), /^SELECT/i);
        assert.match(sql, /runtime_stats_interval/);
        assert.match(sql, /start_time/);
        assert.doesNotMatch(sql, /\b(?:INSERT|UPDATE|DELETE|EXEC)\b/i);
        assert.equal(options.logging, false);
        assert.ok(options.replacements.since instanceof Date);
        return [
          {
            kind: "search",
            query_id: 1,
            plan_id: 2,
            planHash: "0x01",
            executions: 4,
            avgLogicalReads: 9,
            query_sql_text: "secret",
            query_plan: "secret",
          },
        ];
      },
    },
    {
      since: new Date("2026-12-17T00:00:00Z"),
      until: new Date("2026-12-17T00:01:00Z"),
    },
  );
  assert.deepEqual(plans, [
    {
      kind: "search",
      queryId: 1,
      planId: 2,
      planHash: "0x01",
      executions: 4,
      avgLogicalReads: 9,
    },
  ]);
});

test("benchmark suppresses default Sequelize SQL logging and restores it on failure", async () => {
  const { measureChatQueries } = require("../scripts/benchmark-chat-queries");
  const output = [];
  const original = (sql) => output.push(sql);
  const sequelize = {
    getDialect: () => "mssql",
    options: { logging: original },
  };
  await assert.rejects(
    () =>
      measureChatQueries({
        sequelize,
        conversationId: 1,
        userId: 2,
        searchTerm: "secret term",
        runs: 1,
        searchMessages: async () => {
          if (sequelize.options.logging)
            sequelize.options.logging("SQL secret term");
          throw new Error("failed");
        },
        getUnreadSummary: async () => [],
      }),
    /failed/,
  );
  assert.deepEqual(output, []);
  assert.equal(sequelize.options.logging, original);
});
