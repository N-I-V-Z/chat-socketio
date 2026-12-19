const assert = require("node:assert/strict");
const test = require("node:test");
const requireAccessToken = require("../middleware/requireAccessToken");
const requireTrustedOrigin = require("../middleware/requireTrustedOrigin");
const apiRateLimiter = require("../middleware/apiRateLimiter");
const router = require("../routes/groupRouter");
const initRouters = require("../routes");

test("group routes are mounted under the versioned API path", () => {
  const paths = [];
  initRouters({
    use(path) {
      paths.push(path);
      return this;
    },
    get() {
      return this;
    },
  });
  assert.ok(paths.includes("/api/v1/groups"));
});

test("group reads require authentication and every mutation validates origin", () => {
  const auth = router.stack.find(
    (layer) => !layer.route && layer.handle === requireAccessToken,
  );
  assert.ok(auth);
  assert.equal(auth.handle, requireAccessToken);

  const mutations = router.stack.filter(
    ({ route }) =>
      route &&
      Object.keys(route.methods).some(
        (method) => method !== "get" && method !== "head",
      ),
  );
  assert.ok(mutations.length > 0);
  for (const layer of mutations) {
    assert.ok(
      layer.route.stack.some(({ handle }) => handle === requireTrustedOrigin),
      `${Object.keys(layer.route.methods)[0].toUpperCase()} ${layer.route.path} must validate origin`,
    );
  }
});

test("group invitation action routes include accept, decline, and requester cancel", () => {
  const routes = router.stack
    .filter(({ route }) => route)
    .map(({ route }) => ({ path: route.path, methods: route.methods }));
  assert.ok(
    routes.some(
      ({ path, methods }) =>
        path === "/invitations/:invitationId/accept" && methods.post,
    ),
  );
  assert.ok(
    routes.some(
      ({ path, methods }) =>
        path === "/invitations/:invitationId/decline" && methods.post,
    ),
  );
  assert.ok(
    routes.some(
      ({ path, methods }) =>
        path === "/invitations/:invitationId" && methods.delete,
    ),
  );
});

test("group message routes expose scoped history, search, send and read receipts", () => {
  const routes = router.stack
    .filter(({ route }) => route)
    .map(({ route }) => ({ path: route.path, methods: route.methods }));
  for (const [path, method] of [
    ["/:groupId/messages", "get"],
    ["/:groupId/messages/search", "get"],
    ["/:groupId/messages", "post"],
    ["/:groupId/read-receipt", "put"],
    ["/:groupId/members/:userId/role", "patch"],
  ]) {
    assert.ok(
      routes.some((route) => route.path === path && route.methods[method]),
    );
  }
});

test("group router uses the shared API rate limiter", () => {
  assert.ok(router.stack.some(({ handle }) => handle === apiRateLimiter));
});
