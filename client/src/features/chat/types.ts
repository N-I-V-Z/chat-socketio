export interface MessageReply {
  MessageId: number;
  SenderId?: number;
  MessageText: string | null;
  deletedAt?: string | null;
  revision?: number;
}

export interface ChatMessage {
  MessageId: number;
  SenderId: number;
  MessageText: string | null;
  ConversationId?: number;
  Timestamp?: string | null;
  revision?: number;
  replyToMessageId?: number | null;
  replyTo?: MessageReply | null;
  editedAt?: string | null;
  deletedAt?: string | null;
  attachments?: Array<{
    attachmentId: string;
    originalName: string;
    contentType: string;
    sizeBytes: number;
    position: number;
  }>;
  readReceipts?: Array<{ UserId: number; readAt: string | null }>;
}

export interface MessagePage {
  items: ChatMessage[];
  hasMore: boolean;
  nextCursor: number | null;
}

export interface UnreadSummaryItem {
  conversationId: number;
  peerUserId?: number;
  peerName: string;
  conversationKind?: "direct" | "group";
  groupId?: number;
  groupName?: string;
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
    conversationKind?: "direct" | "group";
    groupId?: number;
    conversationName?: string;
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
