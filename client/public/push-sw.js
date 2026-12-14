self.addEventListener("push", (event) => {
  event.waitUntil(
    (async () => {
      let payload;
      try {
        payload = event.data?.json();
      } catch {
        return;
      }
      const count = Number(payload?.unreadCount);
      if (
        payload?.type !== "unread-summary" ||
        !Number.isSafeInteger(count) ||
        count < 1
      )
        return;
      const windows = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      if (windows.some((client) => client.visibilityState === "visible"))
        return;
      await self.registration.showNotification("Tin nhắn chưa đọc", {
        body: `Bạn có ${count} tin nhắn chưa đọc.`,
        tag: "chat-unread-summary",
        renotify: false,
        data: { path: "chat" },
      });
    })(),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const target = new URL(
        event.notification.data?.path || "chat",
        self.registration.scope,
      ).href;
      const windows = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      const existing = windows.find((client) =>
        client.url.startsWith(self.registration.scope),
      );
      if (existing) {
        if (existing.navigate) await existing.navigate(target);
        await existing.focus();
      } else {
        await self.clients.openWindow(target);
      }
    })(),
  );
});
