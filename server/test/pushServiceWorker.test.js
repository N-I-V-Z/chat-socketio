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

test("service worker shows named unread summary and timestamp when no tab is visible", async () => {
  const { handlers, notices } = worker([]);
  let pending;
  handlers.get("push")({
    data: {
      json: () => ({
        type: "unread-summary",
        unreadCount: 5,
        senderNames: ["An"],
        otherSenderCount: 0,
        latestMessageAt: "2026-12-14T10:00:00.000Z",
      }),
    },
    waitUntil: (promise) => {
      pending = promise;
    },
  });
  await pending;
  assert.equal(notices.length, 1);
  assert.equal(notices[0].options.body, "Bạn có 5 tin nhắn chưa đọc từ An.");
  assert.equal(
    notices[0].options.timestamp,
    Date.parse("2026-12-14T10:00:00.000Z"),
  );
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

test("service worker summarizes multiple senders in one notification", async () => {
  const { handlers, notices } = worker([]);
  let pending;
  handlers.get("push")({
    data: {
      json: () => ({
        type: "unread-summary",
        unreadCount: 8,
        senderNames: ["An", "Bình"],
        otherSenderCount: 1,
      }),
    },
    waitUntil: (promise) => {
      pending = promise;
    },
  });
  await pending;
  assert.equal(
    notices[0].options.body,
    "Bạn có 8 tin nhắn chưa đọc từ An, Bình và 1 người khác.",
  );
});

test("service worker shows a friend invitation when the chat tab is hidden", async () => {
  const { handlers, notices } = worker([]);
  let pending;
  handlers.get("push")({
    data: {
      json: () => ({ type: "friendship", kind: "invitation", actorName: "An" }),
    },
    waitUntil: (promise) => {
      pending = promise;
    },
  });
  await pending;
  assert.equal(notices[0].title, "Lời mời kết bạn");
  assert.equal(notices[0].options.body, "An đã gửi lời mời kết bạn.");
});
