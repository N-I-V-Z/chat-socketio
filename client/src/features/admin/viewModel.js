export const eventLabels = {
  "user.registered": "Đăng ký",
  "auth.login.succeeded": "Đăng nhập thành công",
  "auth.login.failed": "Đăng nhập thất bại",
  "auth.logout": "Đăng xuất",
  "presence.connected": "Online",
  "presence.disconnected": "Offline",
  "message.sent": "Gửi tin nhắn (chỉ metadata)",
  "admin.users.viewed": "Xem danh sách người dùng",
  "admin.audit_logs.viewed": "Xem audit log",
};

export const eventOptions = [
  { value: "", label: "Tất cả sự kiện" },
  ...Object.entries(eventLabels).map(([value, label]) => ({ value, label })),
];

export function formatDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Không xác định";
  return new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

export function getActorName(log) {
  return (
    log.actorUserName ||
    (log.actorUserId ? `ID ${log.actorUserId}` : "Không xác định")
  );
}

export function getOutcomeLabel(outcome) {
  if (outcome === "failure") {
    return {
      label: "Thất bại",
      className:
        "inline-flex min-h-7 items-center rounded-full border border-danger/20 bg-danger/[0.06] px-2.5 text-xs font-semibold text-danger",
    };
  }
  if (outcome === "success") {
    return {
      label: "Thành công",
      className:
        "inline-flex min-h-7 items-center rounded-full border border-success/20 bg-success/[0.06] px-2.5 text-xs font-semibold text-success",
    };
  }
  return {
    label: "Không rõ",
    className:
      "inline-flex min-h-7 items-center rounded-full border border-white/[0.08] bg-white/[0.035] px-2.5 text-xs font-medium text-muted",
  };
}

export function toAuditItem(log) {
  return {
    ...log,
    eventLabel: eventLabels[log.eventType] || log.eventType,
    occurredAtLabel: formatDate(log.occurredAt),
    actorName: getActorName(log),
    targetLabel: log.targetUserId ? `ID ${log.targetUserId}` : "Không có",
    outcome: getOutcomeLabel(log.outcome),
  };
}
