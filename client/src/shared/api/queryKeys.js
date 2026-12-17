export const queryKeys = {
  chatUsers: (userId) => ["chat-users", Number(userId)],
  directConversation: (firstUserId, secondUserId) => {
    const [lowerId, higherId] = [
      Number(firstUserId),
      Number(secondUserId),
    ].sort((first, second) => first - second);
    return ["direct-conversation", lowerId, higherId];
  },
  unreadSummary: (userId) => ["conversation-unread", Number(userId)],
  notificationHistory: (userId) => ["notification-history", Number(userId)],
  unreadFriendCount: (userId) => ["notification-unread-count", Number(userId)],
  notificationRefresh: (userId) => ["notification-refresh", Number(userId)],
  conversation: (conversationId) => ["conversation", Number(conversationId)],
  adminUsers: ["admin", "users"],
  adminStats: ["admin", "stats"],
  adminLogs: (page, pageSize, eventType) => [
    "admin",
    "logs",
    { page, pageSize, eventType: eventType || null },
  ],
  adminLogUpdates: ["admin", "log-updates"],
};
