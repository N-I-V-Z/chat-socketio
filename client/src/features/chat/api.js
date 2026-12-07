import api from "../../shared/api/client";

export function attachmentContentType(file) {
  if (
    file.name?.toLowerCase().endsWith(".zip") &&
    ["", "application/x-zip-compressed", "application/zip"].includes(file.type)
  )
    return "application/zip";
  return file.type;
}

export async function listChatUsers() {
  const response = await api.get("/api/v1/users");
  return response.data.data;
}

export async function uploadAvatar(file) {
  const response = await api.put("/api/v1/users/me/avatar", file, {
    headers: { "Content-Type": file.type },
  });
  return response.data.data;
}

export async function getUnreadSummary() {
  const response = await api.get("/api/v1/conversations/unread-summary");
  return response.data.data;
}

export async function getDirectConversation(otherUserId) {
  const response = await api.put(`/api/v1/conversations/direct/${otherUserId}`);
  const conversationId = Number(response.data?.data?.conversationId);
  if (!Number.isSafeInteger(conversationId) || conversationId < 1) {
    throw new Error("The direct conversation response is invalid.");
  }
  return { conversationId };
}

export async function getConversationMessages(conversationId, beforeMessageId) {
  const response = await api.get(
    `/api/v1/conversations/${conversationId}/messages`,
    { params: beforeMessageId == null ? undefined : { beforeMessageId } },
  );
  return response.data.data;
}

export async function uploadConversationAttachment(
  conversationId,
  file,
  onUploadProgress,
) {
  const response = await api.put(
    `/api/v1/conversations/${conversationId}/attachments`,
    file,
    {
      headers: {
        "Content-Type": attachmentContentType(file),
        "X-File-Name": encodeURIComponent(file.name),
      },
      onUploadProgress,
      timeout: 90 * 60 * 1000,
    },
  );
  return response.data.data;
}

export async function getAttachmentTicket(attachmentId) {
  const response = await api.post(`/api/v1/attachments/${attachmentId}/ticket`);
  return `${api.defaults.baseURL}/api/v1/attachments/${attachmentId}/content?ticket=${encodeURIComponent(response.data.data.ticket)}`;
}

export async function discardConversationAttachment(attachmentId) {
  await api.delete(`/api/v1/attachments/${attachmentId}`);
}

export async function sendConversationMessage(
  conversationId,
  message,
  attachmentIds,
  clientMessageId,
) {
  const response = await api.post(
    `/api/v1/conversations/${conversationId}/messages`,
    attachmentIds?.length || clientMessageId
      ? { message, attachmentIds, clientMessageId }
      : { message },
  );
  return response.data.data;
}

export async function markConversationRead(conversationId, upToMessageId) {
  const response = await api.put(
    `/api/v1/conversations/${conversationId}/read-receipt`,
    { upToMessageId },
  );
  return response.data.data;
}
