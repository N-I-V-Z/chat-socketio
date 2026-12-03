import api from "../../shared/api/client";

export async function listAdminUsers() {
  const response = await api.get("/api/v1/admin/users");
  return response.data.data;
}

export async function getAdminStats() {
  const response = await api.get("/api/v1/admin/stats");
  return response.data.data;
}

export async function getAuditLogs(
  page,
  pageSize,
  eventType,
  recordView = true,
) {
  const response = await api.get("/api/v1/admin/logs", {
    params: {
      page,
      pageSize,
      ...(eventType ? { eventType } : {}),
      ...(!recordView ? { recordView: false } : {}),
    },
  });
  return response.data.data;
}

export async function getAuditLogUpdates(afterEventId) {
  const response = await api.get("/api/v1/admin/logs/updates", {
    params: { afterEventId },
  });
  return response.data.data;
}
