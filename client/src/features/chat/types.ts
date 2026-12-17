export interface MessagePage {
  items: Array<{ MessageId: number; [key: string]: unknown }>;
  hasMore: boolean;
  nextCursor: number | null;
}

export interface UnreadSummaryItem {
  conversationId: number;
  peerUserId: number;
  peerName: string;
  unreadCount: number;
  latestMessageAt: string | null;
}

export interface NotificationPage {
  items: Array<{
    notificationId: number;
    type: string;
    actorId: number;
    actorName: string;
    conversationId: number | null;
    createdAt: string | null;
    readAt: string | null;
  }>;
  nextCursor: number | null;
  hasMore: boolean;
  unreadFriendCount: number;
}

export interface FriendshipInvitation {
  invitationId: number;
  userId: number;
  userName: string;
  avatarFileId: string | null;
  createdAt: string | null;
}
