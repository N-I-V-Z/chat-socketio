const assert = require("node:assert/strict");
const test = require("node:test");
const createApp = require("../app");
const metrics = require("../services/metrics");

test("liveness stays available while readiness reports dependency state", async () => {
  let ready = false;
  const server = createApp({ readiness: async () => ready }).listen(0);
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    assert.equal((await fetch(`${base}/livez`)).status, 200);
    assert.equal((await fetch(`${base}/readyz`)).status, 503);
    ready = true;
    assert.equal((await fetch(`${base}/readyz`)).status, 200);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("metrics require a bearer token when enabled", async () => {
  const previous = process.env.METRICS_TOKEN;
  process.env.METRICS_TOKEN = "test-metrics-secret";
  const server = createApp().listen(0);
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    assert.equal((await fetch(`${base}/metrics`)).status, 401);
    const response = await fetch(`${base}/metrics`, {
      headers: { authorization: "Bearer test-metrics-secret" },
    });
    assert.equal(response.status, 200);
    assert.match(await response.text(), /chat_socket_connections/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    if (previous === undefined) delete process.env.METRICS_TOKEN;
    else process.env.METRICS_TOKEN = previous;
  }
});

test("HTTP 5xx counter records failures without URL labels", async () => {
  const before = await metrics.http5xx.get();
  const previous =
    before.values.find((value) => value.labels.method === "GET")?.value || 0;
  const server = createApp({ readiness: async () => false }).listen(0);
  try {
    const response = await fetch(
      `http://127.0.0.1:${server.address().port}/readyz`,
    );
    assert.equal(response.status, 503);
    const after = await metrics.http5xx.get();
    const current = after.values.find((value) => value.labels.method === "GET");
    assert.equal(current.value, previous + 1);
    assert.deepEqual(Object.keys(current.labels), ["method"]);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
