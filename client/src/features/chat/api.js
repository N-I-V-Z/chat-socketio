import api from "../../shared/api/client";
import {
  normalizeFriendInvitations,
  normalizeMessagePage,
  normalizeNotificationPage,
  normalizeUnreadSummary,
} from "./normalizers";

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

export async function getFriendCode() {
  const response = await api.get("/api/v1/friends/me");
  return response.data.data.friendCode;
}

export async function updateFriendCode(friendCode) {
  const response = await api.patch("/api/v1/friends/me/code", { friendCode });
  return response.data.data.friendCode;
}

export async function lookupFriend(code) {
  const response = await api.get("/api/v1/friends/lookup", {
    params: { code },
  });
  return response.data.data;
}

export async function listFriendInvitations() {
  const response = await api.get("/api/v1/friends/invitations");
  return normalizeFriendInvitations(response.data.data);
}

export async function getNotificationPage({ pageParam = null } = {}) {
  const response = await api.get("/api/v1/notifications", {
    params: pageParam ? { beforeId: pageParam } : {},
  });
  return normalizeNotificationPage(response.data.data);
}

export async function getUnreadFriendCount() {
  const response = await api.get("/api/v1/notifications/unread-count");
  const count = response.data?.data?.unreadFriendCount;
  if (!Number.isSafeInteger(count) || count < 0)
    throw new Error("Invalid notification count");
  return count;
}

export async function markFriendNotificationsRead() {
  const response = await api.post("/api/v1/notifications/read");
  return response.data.data;
}

export async function sendFriendInvitation(friendCode) {
  const response = await api.post("/api/v1/friends/invitations", {
    friendCode,
  });
  return response.data.data;
}

export async function actOnFriendInvitation(invitationId, action) {
  const path = `/api/v1/friends/invitations/${invitationId}`;
  const response =
    action === "cancel"
      ? await api.delete(path)
      : await api.post(`${path}/${action}`);
  return response.data.data;
}

export async function removeFriendship(friendshipId) {
  const response = await api.delete(`/api/v1/friends/${friendshipId}`);
  return response.data.data;
}

export async function listGroups() {
  const response = await api.get("/api/v1/groups");
  return response.data.data;
}

export async function getGroup(groupId) {
  const response = await api.get(`/api/v1/groups/${groupId}`);
  return response.data.data;
}

export async function createGroup(values) {
  const response = await api.post("/api/v1/groups", values);
  return response.data.data;
}

export async function listGroupInvitations() {
  const response = await api.get("/api/v1/groups/invitations");
  return response.data.data;
}

export async function respondToGroupInvitation(invitationId, action) {
  const response = await api.post(
    `/api/v1/groups/invitations/${invitationId}/${action}`,
  );
  return response.data.data;
}

export async function cancelGroupInvitation(invitationId) {
  const response = await api.delete(
    `/api/v1/groups/invitations/${invitationId}`,
  );
  return response.data.data;
}

export async function inviteGroupMember(groupId, userId) {
  const response = await api.post(`/api/v1/groups/${groupId}/invitations`, {
    userId,
  });
  return response.data.data;
}

export async function removeGroupMember(groupId, userId) {
  const response = await api.delete(
    `/api/v1/groups/${groupId}/members/${userId}`,
  );
  return response.data.data;
}

export async function setGroupMemberRole(groupId, userId, role) {
  const response = await api.patch(
    `/api/v1/groups/${groupId}/members/${userId}/role`,
    { role },
  );
  return response.data.data;
}

export async function transferGroupOwner(groupId, userId) {
  const response = await api.put(`/api/v1/groups/${groupId}/owner`, { userId });
  return response.data.data;
}

export async function leaveGroup(groupId) {
  const response = await api.post(`/api/v1/groups/${groupId}/leave`);
  return response.data.data;
}

export async function listBlockedUsers() {
  const response = await api.get("/api/v1/blocks");
  return response.data.data;
}

export async function blockUser(userId) {
  const response = await api.post("/api/v1/blocks", { userId });
  return response.data.data;
}

export async function unblockUser(userId) {
  const response = await api.delete(`/api/v1/blocks/${userId}`);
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
  return normalizeUnreadSummary(response.data.data);
}

export async function getDirectConversation(otherUserId) {
  const response = await api.put(`/api/v1/conversations/direct/${otherUserId}`);
  const conversationId = Number(response.data?.data?.conversationId);
  if (!Number.isSafeInteger(conversationId) || conversationId < 1) {
    throw new Error("The direct conversation response is invalid.");
  }
  return { conversationId };
}

export async function setConversationPreference(conversationId, values) {
  const response = await api.post(
    `/api/v1/conversations/${conversationId}/preferences`,
    values,
  );
  return response.data.data;
}

export async function getConversationMessages(
  conversationId,
  beforeMessageId,
  signal,
) {
  const response = await api.get(
    `/api/v1/conversations/${conversationId}/messages`,
    {
      params: beforeMessageId == null ? undefined : { beforeMessageId },
      signal,
    },
  );
  return normalizeMessagePage(response.data.data);
}

export async function getGroupMessages(groupId, beforeMessageId, signal) {
  const response = await api.get(`/api/v1/groups/${groupId}/messages`, {
    params: beforeMessageId == null ? undefined : { beforeMessageId },
    signal,
  });
  return normalizeMessagePage(response.data.data);
}

export async function searchGroupMessages(groupId, query, beforeMessageId) {
  const response = await api.get(`/api/v1/groups/${groupId}/messages/search`, {
    params: { q: query, ...(beforeMessageId ? { beforeMessageId } : {}) },
  });
  return normalizeMessagePage(response.data.data);
}

export async function sendGroupMessage(
  groupId,
  message,
  attachmentIds = [],
  clientMessageId = null,
  replyToMessageId = null,
) {
  const response = await api.post(`/api/v1/groups/${groupId}/messages`, {
    message,
    ...(attachmentIds.length ? { attachmentIds, clientMessageId } : {}),
    ...(replyToMessageId ? { replyToMessageId } : {}),
  });
  return response.data.data;
}

export async function markGroupRead(groupId, upToMessageId) {
  const response = await api.put(`/api/v1/groups/${groupId}/read-receipt`, {
    upToMessageId,
  });
  return response.data.data;
}

export async function getConversationMessagesAfter(
  conversationId,
  afterMessageId,
  signal,
) {
  const response = await api.get(
    `/api/v1/conversations/${conversationId}/messages`,
    {
      params: { afterMessageId },
      signal,
    },
  );
  return normalizeMessagePage(response.data.data);
}

export async function searchConversationMessages(
  conversationId,
  query,
  beforeMessageId,
) {
  const response = await api.get(
    `/api/v1/conversations/${conversationId}/messages/search`,
    {
      params: {
        q: query,
        ...(beforeMessageId == null ? {} : { beforeMessageId }),
      },
    },
  );
  return normalizeMessagePage(response.data.data);
}

export async function uploadConversationAttachment(
  conversationId,
  file,
  onUploadProgress,
  onSession,
  shouldContinue = () => true,
) {
  const session = (
    await api.post(
      `/api/v1/conversations/${conversationId}/attachment-uploads`,
      {
        originalName: file.name,
        contentType: attachmentContentType(file),
        sizeBytes: file.size,
      },
    )
  ).data.data;
  const base = `/api/v1/attachment-uploads/${session.uploadId}`;
  onSession?.(session.uploadId);
  let offset = session.nextOffset;
  try {
    while (offset < file.size) {
      if (!shouldContinue()) throw new Error("UPLOAD_CANCELED");
      const chunkStart = offset;
      const end = Math.min(offset + session.chunkSizeBytes, file.size);
      const chunk = file.slice(offset, end);
      let attempts = 0;
      for (;;) {
        try {
          const response = await api.put(`${base}/chunks`, chunk, {
            headers: {
              "Content-Type": "application/octet-stream",
              "Content-Range": `bytes ${chunkStart}-${end - 1}/${file.size}`,
            },
            timeout: 45000,
            onUploadProgress: (event) =>
              onUploadProgress?.({
                loaded: chunkStart + event.loaded,
                total: file.size,
              }),
          });
          offset = response.data.data.nextOffset;
          break;
        } catch (error) {
          attempts += 1;
          if (
            error.response?.status &&
            error.response.status < 500 &&
            error.response.status !== 409
          )
            throw error;
          const current = await api
            .get(base)
            .then((response) => response.data.data)
            .catch(() => null);
          if (current?.nextOffset >= end) {
            offset = current.nextOffset;
            break;
          }
          if (current && current.nextOffset !== offset) throw error;
          if (attempts >= 3) throw error;
          const waitMs = attempts * 1000;
          await new Promise((resolve) => setTimeout(resolve, waitMs));
        }
      }
      onUploadProgress?.({ loaded: offset, total: file.size });
    }
  } catch (error) {
    await api.delete(base).catch(() => {});
    throw error;
  }
  try {
    await api.post(`${base}/complete`);
  } catch (error) {
    const current = await api
      .get(base)
      .then((response) => response.data.data)
      .catch(() => null);
    if (!current || current.status === "receiving") throw error;
  }
  for (;;) {
    if (!shouldContinue()) throw new Error("UPLOAD_CANCELED");
    const status = (await api.get(base)).data.data;
    if (status.status === "ready") return { attachmentId: status.attachmentId };
    if (["failed", "uncertain", "canceled"].includes(status.status)) {
      /** @type {Error & { code?: string }} */
      const error = new Error(status.errorCode || "UPLOAD_PROCESSING_FAILED");
      error.code =
        status.status === "uncertain"
          ? "UPLOAD_RESULT_UNKNOWN"
          : status.errorCode;
      throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
}

export async function listConversationAttachmentUploads(conversationId) {
  const response = await api.get(
    `/api/v1/conversations/${conversationId}/attachment-uploads`,
  );
  return response.data.data;
}

export async function getAttachmentUpload(uploadId) {
  const response = await api.get(`/api/v1/attachment-uploads/${uploadId}`);
  return response.data.data;
}

export async function cancelAttachmentUpload(uploadId) {
  await api.delete(`/api/v1/attachment-uploads/${uploadId}`);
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
  replyToMessageId = null,
) {
  const response = await api.post(
    `/api/v1/conversations/${conversationId}/messages`,
    {
      message,
      ...(attachmentIds?.length ? { attachmentIds } : {}),
      ...(clientMessageId ? { clientMessageId } : {}),
      ...(replyToMessageId ? { replyToMessageId } : {}),
    },
  );
  return response.data.data;
}

export async function editConversationMessage(
  conversationId,
  messageId,
  message,
) {
  const response = await api.patch(
    `/api/v1/conversations/${conversationId}/messages/${messageId}`,
    { message },
  );
  return response.data.data;
}

export async function unsendConversationMessage(conversationId, messageId) {
  const response = await api.delete(
    `/api/v1/conversations/${conversationId}/messages/${messageId}`,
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
