const assert = require("node:assert/strict");
const test = require("node:test");
const metrics = require("../services/metrics");

test("operational metrics expose bounded labels for critical paths", async () => {
  const names = [
    "chat_http_5xx_total",
    "chat_outbox_publish_failures_total",
    "chat_outbox_oldest_pending_age_seconds",
    "chat_upload_job_failures_total",
    "chat_upload_worker_tick_failures_total",
    "chat_upload_oldest_queued_age_seconds",
    "chat_upload_staging_free_bytes",
    "chat_query_duration_seconds",
  ];
  for (const name of names) {
    const metric = metrics.register.getSingleMetric(name);
    assert.ok(metric, `${name} must be registered`);
    assert.ok(
      metric.labelNames.every((label) => ["method", "query"].includes(label)),
      `${name} must not expose request or user data in labels`,
    );
  }
});
