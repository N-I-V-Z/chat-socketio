import api from "../../shared/api/client";
import {
  getConversationMessages,
  getConversationMessagesAfter,
  searchConversationMessages,
  getUnreadSummary,
  getNotificationPage,
  getUnreadFriendCount,
  listFriendInvitations,
} from "./api";

jest.mock("../../shared/api/client", () => ({
  __esModule: true,
  default: { get: jest.fn() },
}));

const reply = (data) => api.get.mockResolvedValueOnce({ data: { data } });

afterEach(() => jest.clearAllMocks());

test("message page requires a cursor and message IDs", async () => {
  reply({
    items: [{ MessageId: 3, SenderId: 2, MessageText: "Hi" }],
    hasMore: false,
    nextCursor: null,
  });
  await expect(getConversationMessages(1)).resolves.toMatchObject({
    nextCursor: null,
  });
  reply({ items: [], hasMore: false });
  await expect(getConversationMessages(1)).rejects.toThrow();
  reply({ items: [{}], hasMore: false, nextCursor: null });
  await expect(getConversationMessages(1)).rejects.toThrow();
});

test("after and search pages validate message fields and preserve nullable timestamps", async () => {
  const item = {
    MessageId: 3,
    SenderId: 2,
    MessageText: null,
    Timestamp: null,
    revision: 0,
    replyToMessageId: null,
    editedAt: null,
    deletedAt: null,
    attachments: [],
    readReceipts: [],
  };
  const page = { items: [item], hasMore: false, nextCursor: null };
  reply(page);
  await expect(getConversationMessagesAfter(1, 2)).resolves.toMatchObject(page);
  reply({ ...page, items: [{ ...item, SenderId: undefined }] });
  await expect(getConversationMessagesAfter(1, 2)).rejects.toThrow();
  reply({ ...page, items: [{ ...item, MessageText: 17 }] });
  await expect(searchConversationMessages(1, "text")).rejects.toThrow();
  reply({ ...page, items: [{ ...item, Timestamp: {} }] });
  await expect(searchConversationMessages(1, "text")).rejects.toThrow();
  reply({ ...page, items: [{ ...item, revision: -1 }] });
  await expect(getConversationMessagesAfter(1, 2)).rejects.toThrow();
  reply({
    ...page,
    items: [{ ...item, attachments: [{ originalName: "x" }] }],
  });
  await expect(getConversationMessagesAfter(1, 2)).rejects.toThrow();
});

test("unread summary requires count and IDs", async () => {
  reply([
    {
      conversationId: 1,
      peerUserId: 2,
      peerName: "A",
      unreadCount: 0,
      latestMessageAt: null,
    },
  ]);
  await expect(getUnreadSummary()).resolves.toHaveLength(1);
  reply([{ conversationId: 1, peerUserId: 2 }]);
  await expect(getUnreadSummary()).rejects.toThrow();
});

test("notifications accept nullable readAt and require cursor, count, IDs", async () => {
  const item = {
    notificationId: 1,
    actorId: 2,
    type: "friend_invitation",
    actorName: "A",
    conversationId: null,
    createdAt: "2026-01-01",
    readAt: null,
  };
  reply({
    items: [item],
    nextCursor: null,
    hasMore: false,
    unreadFriendCount: 1,
  });
  await expect(getNotificationPage()).resolves.toMatchObject({ items: [item] });
  reply({ items: [item], hasMore: false, unreadFriendCount: 1 });
  await expect(getNotificationPage()).rejects.toThrow();
  reply({ items: [item], nextCursor: null, hasMore: false });
  await expect(getNotificationPage()).rejects.toThrow();
});

test("friend badge count uses the lightweight endpoint and rejects malformed values", async () => {
  reply({ unreadFriendCount: 3 });
  await expect(getUnreadFriendCount()).resolves.toBe(3);
  expect(api.get).toHaveBeenCalledWith("/api/v1/notifications/unread-count");
  reply({ unreadFriendCount: -1 });
  await expect(getUnreadFriendCount()).rejects.toThrow();
  reply({});
  await expect(getUnreadFriendCount()).rejects.toThrow();
});

test("invitations require IDs and allow nullable createdAt", async () => {
  const item = {
    invitationId: 1,
    userId: 2,
    userName: "A",
    avatarFileId: null,
    createdAt: null,
  };
  reply({ friends: [], sent: [item], received: [] });
  await expect(listFriendInvitations()).resolves.toMatchObject({
    sent: [item],
  });
  reply({
    friends: [],
    sent: [{ ...item, invitationId: undefined }],
    received: [],
  });
  await expect(listFriendInvitations()).rejects.toThrow();
});
