import api from "../../shared/api/client";
import {
  getConversationMessages,
  getUnreadSummary,
  getNotificationPage,
  listFriendInvitations,
} from "./api";

jest.mock("../../shared/api/client", () => ({
  __esModule: true,
  default: { get: jest.fn() },
}));

const reply = (data) => api.get.mockResolvedValueOnce({ data: { data } });

afterEach(() => jest.clearAllMocks());

test("message page requires a cursor and message IDs", async () => {
  reply({ items: [{ MessageId: 3 }], hasMore: false, nextCursor: null });
  await expect(getConversationMessages(1)).resolves.toMatchObject({
    nextCursor: null,
  });
  reply({ items: [], hasMore: false });
  await expect(getConversationMessages(1)).rejects.toThrow();
  reply({ items: [{}], hasMore: false, nextCursor: null });
  await expect(getConversationMessages(1)).rejects.toThrow();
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
