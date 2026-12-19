const assert = require("node:assert/strict");
const test = require("node:test");
const authController = require("../controller/authController");
const authService = require("../services/authService");

test("refresh parses the refresh cookie from the raw header", async () => {
  const original = authService.refreshSession;
  let receivedToken;
  authService.refreshSession = async (token, response) => {
    receivedToken = token;
    assert.equal(response, res);
    return { accessToken: "access" };
  };
  const res = {
    statusCode: null,
    payload: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.payload = payload;
      return this;
    },
  };

  try {
    await authController.refresh(
      {
        headers: {
          cookie: `${authService.REFRESH_COOKIE}=refresh-token; other=value`,
        },
      },
      res,
      (error) => {
        throw error;
      },
    );
    assert.equal(receivedToken, "refresh-token");
    assert.equal(res.statusCode, 200);
  } finally {
    authService.refreshSession = original;
  }
});
