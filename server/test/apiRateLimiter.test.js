const assert = require("node:assert/strict");
const http = require("node:http");
const express = require("express");
const test = require("node:test");
const apiRateLimiter = require("../middleware/apiRateLimiter");

function get(origin) {
  return new Promise((resolve, reject) => {
    const request = http.get(`${origin}/resource`, (response) => {
      response.resume();
      response.on("end", () => resolve(response.statusCode));
    });
    request.on("error", reject);
  });
}

test("shared API rate limiter rejects requests over the configured limit", async () => {
  const app = express();
  app.use(
    apiRateLimiter.create({
      limit: 2,
      windowMs: 60 * 1000,
    }),
  );
  app.get("/resource", (_req, res) => res.sendStatus(200));

  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });
  const origin = `http://127.0.0.1:${server.address().port}`;

  try {
    assert.equal(await get(origin), 200);
    assert.equal(await get(origin), 200);
    assert.equal(await get(origin), 429);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});
