const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function worker(openClients) {
  const handlers = new Map();
  const notices = [];
  const self = {
    addEventListener: (name, handler) => handlers.set(name, handler),
    clients: { matchAll: async () => openClients, openWindow: async () => {} },
    registration: {
      showNotification: async (title, options) =>
        notices.push({ title, options }),
    },
    location: { origin: "https://chat.example.com" },
  };
  vm.runInNewContext(
    fs.readFileSync(
      path.resolve(__dirname, "../../client/public/push-sw.js"),
      "utf8",
    ),
    { self },
  );
  return { handlers, notices };
}

test("service worker shows one generic summary when no tab is visible", async () => {
  const { handlers, notices } = worker([]);
  let pending;
  handlers.get("push")({
    data: { json: () => ({ type: "unread-summary", unreadCount: 5 }) },
    waitUntil: (promise) => {
      pending = promise;
    },
  });
  await pending;
  assert.equal(notices.length, 1);
  assert.match(notices[0].options.body, /5 tin nhắn chưa đọc/);
  assert.equal(notices[0].options.tag, "chat-unread-summary");
  assert.equal(JSON.stringify(notices[0]).includes("messageId"), false);
});

test("service worker suppresses system notification while a chat tab is visible", async () => {
  const { handlers, notices } = worker([{ visibilityState: "visible" }]);
  let pending;
  handlers.get("push")({
    data: { json: () => ({ type: "unread-summary", unreadCount: 2 }) },
    waitUntil: (promise) => {
      pending = promise;
    },
  });
  await pending;
  assert.equal(notices.length, 0);
});
