const assert = require("node:assert/strict");
const test = require("node:test");
const controller = require("../controller/pushSubscriptionController");
const pushSubscriptions = require("../services/pushSubscriptionService");

test("push registration uses the signed-in session without reading the auth-only cookie", async () => {
  const familyId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const body = {
    endpoint: "https://fcm.googleapis.com/fcm/send/device",
    keys: {},
  };
  const original = pushSubscriptions.register;
  let call;
  pushSubscriptions.register = async (...args) => {
    call = args;
    return { enabled: true };
  };
  try {
    const response = {
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(payload) {
        this.payload = payload;
        return this;
      },
    };
    await controller.register(
      { auth: { userId: 7, familyId }, body, cookies: {} },
      response,
      (error) => {
        if (error) throw error;
      },
    );
    assert.deepEqual(call, [7, body, familyId]);
    assert.equal(response.statusCode, 201);
  } finally {
    pushSubscriptions.register = original;
  }
});
