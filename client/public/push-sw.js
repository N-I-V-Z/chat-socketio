self.addEventListener("push", (event) => {
  event.waitUntil(
    (async () => {
      let payload;
      try {
        payload = event.data?.json();
      } catch {
        return;
      }
      if (payload?.type === "friendship") {
        if (!["invitation", "accepted"].includes(payload.kind)) return;
        const windows = await self.clients.matchAll({
          type: "window",
          includeUncontrolled: true,
        });
        if (windows.some((client) => client.visibilityState === "visible"))
          return;
        const name =
          typeof payload.actorName === "string"
            ? payload.actorName
            : "Người dùng";
        await self.registration.showNotification(
          payload.kind === "invitation"
            ? "Lời mời kết bạn"
            : "Đã trở thành bạn bè",
          {
            body:
              payload.kind === "invitation"
                ? `${name} đã gửi lời mời kết bạn.`
                : `${name} đã chấp nhận lời mời kết bạn.`,
            tag: `friendship-${payload.kind}`,
            data: { path: "chat" },
          },
        );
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
      const names = [
        ...(Array.isArray(payload.senderNames) ? payload.senderNames : []),
        ...(Array.isArray(payload.groupNames) ? payload.groupNames : []),
      ]
        .filter((name) => typeof name === "string" && name.trim())
        .slice(0, 2);
      const otherCount = Number(payload.otherSenderCount) || 0;
      const namedSenders = names.join(
        names.length === 2 && otherCount === 0 ? " và " : ", ",
      );
      const senders =
        otherCount > 0
          ? [namedSenders, `${otherCount} người khác`]
              .filter(Boolean)
              .join(" và ")
          : namedSenders;
      const senderText = senders ? ` từ ${senders}` : "";
      const timestamp = Date.parse(payload.latestMessageAt);
      await self.registration.showNotification("Tin nhắn chưa đọc", {
        body: `Bạn có ${count} tin nhắn chưa đọc${senderText}.`,
        tag: "chat-unread-summary",
        renotify: false,
        ...(Number.isFinite(timestamp) ? { timestamp } : {}),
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
