const assert = require("node:assert/strict");
const test = require("node:test");
const { validateProductionConfig } = require("../config/runtimeConfig");

test("production rejects an insecure refresh cookie or disabled SQL encryption", () => {
  assert.throws(
    () =>
      validateProductionConfig({
        NODE_ENV: "production",
        COOKIE_SECURE: "false",
      }),
    /COOKIE_SECURE/,
  );
  assert.throws(
    () =>
      validateProductionConfig({ NODE_ENV: "production", DB_ENCRYPT: "false" }),
    /DB_ENCRYPT/,
  );
});

test("production defaults encrypt transport and keeps certificate policy explicit", () => {
  assert.deepEqual(validateProductionConfig({ NODE_ENV: "production" }), {
    cookieSecure: true,
    dbEncrypt: true,
    dbTrustServerCertificate: true,
  });
  assert.deepEqual(
    validateProductionConfig({
      NODE_ENV: "production",
      COOKIE_SECURE: "true",
      DB_ENCRYPT: "true",
      DB_TRUST_SERVER_CERTIFICATE: "false",
    }),
    {
      cookieSecure: true,
      dbEncrypt: true,
      dbTrustServerCertificate: false,
    },
  );
});

test("local development keeps HTTP and SQL defaults", () => {
  assert.deepEqual(validateProductionConfig({ NODE_ENV: "development" }), {
    cookieSecure: false,
    dbEncrypt: false,
    dbTrustServerCertificate: true,
  });
});
