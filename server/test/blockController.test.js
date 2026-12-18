const assert = require("node:assert/strict");
const test = require("node:test");
const blocks = require("../services/blockService");
const controller = require("../controller/blockController");
const router = require("../routes/blockRouter");

test("block routes require authentication and protect mutations by origin", () => {
  const paths = router.stack
    .filter((layer) => layer.route)
    .map(
      (layer) =>
        `${Object.keys(layer.route.methods)[0].toUpperCase()} ${layer.route.path}`,
    );
  assert.deepEqual(paths, ["GET /", "POST /", "DELETE /:userId"]);
  assert.ok(
    router.stack.some(
      (layer) =>
        !layer.route &&
        layer.handle === require("../middleware/requireAccessToken"),
    ),
  );
  assert.ok(
    router.stack.filter((layer) => layer.route && layer.route.methods.post)[0]
      .route.stack.length >= 2,
  );
});

test("blocking refreshes both friend lists without sending a notification", async () => {
  const original = blocks.block;
  const emits = [];
  try {
    blocks.block = async (userId, blockedId) => {
      assert.deepEqual([userId, blockedId], [7, 9]);
      return { blockedUserId: 9 };
    };
    const req = {
      auth: { userId: 7 },
      body: { userId: 9 },
      app: {
        get: () => ({
          to: (room) => ({ emit: (event) => emits.push([room, event]) }),
        }),
      },
    };
    const res = {
      status() {
        return this;
      },
      json(body) {
        this.body = body;
        return this;
      },
    };
    await controller.block(req, res, (error) => {
      throw error;
    });
    assert.deepEqual(emits, [
      ["user:7", "friendshipChanged"],
      ["user:9", "friendshipChanged"],
    ]);
    assert.deepEqual(res.body.data, { blockedUserId: 9 });
  } finally {
    blocks.block = original;
  }
});
