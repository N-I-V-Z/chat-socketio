import type {
  ChatMessage,
  FriendshipInvitation,
  MessagePage,
  NotificationPage,
  UnreadSummaryItem,
} from "./types";

type RecordValue = Record<string, unknown>;
const record = (value: unknown): RecordValue => {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    throw new Error("Invalid chat response");
  return value as RecordValue;
};
const id = (value: unknown): number => {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1)
    throw new Error("Invalid response ID");
  return value;
};
const count = (value: unknown): number => {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0)
    throw new Error("Invalid response count");
  return value;
};
const nonnegative = (value: unknown): number => count(value);
const nullableId = (value: unknown): number | null =>
  value === null ? null : id(value);
const optional = <T>(
  value: unknown,
  parse: (value: unknown) => T,
): T | undefined => (value === undefined ? undefined : parse(value));
const string = (value: unknown): string => {
  if (typeof value !== "string") throw new Error("Invalid response string");
  return value;
};
const nullableString = (value: unknown): string | null =>
  value === null ? null : string(value);
const cursor = (value: unknown): number | null =>
  value === null ? null : id(value);
const list = (value: unknown): unknown[] => {
  if (!Array.isArray(value)) throw new Error("Invalid response list");
  return value;
};
const flag = (value: unknown): boolean => {
  if (typeof value !== "boolean") throw new Error("Invalid response flag");
  return value;
};

export function normalizeMessagePage(value: unknown): MessagePage {
  const page = record(value);
  const items: ChatMessage[] = list(page.items).map((item) => {
    const message = record(item);
    const replyTo = optional(message.replyTo, (value) => {
      if (value === null) return null;
      const reply = record(value);
      return {
        ...reply,
        MessageId: id(reply.MessageId),
        SenderId: optional(reply.SenderId, id),
        MessageText: nullableString(reply.MessageText),
        deletedAt: optional(reply.deletedAt, nullableString),
        revision: optional(reply.revision, nonnegative),
      };
    });
    const readReceipts = optional(message.readReceipts, (value) =>
      list(value).map((entry) => {
        const receipt = record(entry);
        return {
          ...receipt,
          UserId: id(receipt.UserId),
          readAt: nullableString(receipt.readAt),
        };
      }),
    );
    return {
      ...message,
      MessageId: id(message.MessageId),
      SenderId: id(message.SenderId),
      MessageText: nullableString(message.MessageText),
      ConversationId: optional(message.ConversationId, id),
      Timestamp: optional(message.Timestamp, nullableString),
      revision: optional(message.revision, nonnegative),
      replyToMessageId: optional(message.replyToMessageId, nullableId),
      replyTo,
      editedAt: optional(message.editedAt, nullableString),
      deletedAt: optional(message.deletedAt, nullableString),
      attachments: optional(message.attachments, (value) =>
        list(value).map((entry) => {
          const attachment = record(entry);
          return {
            ...attachment,
            attachmentId: string(attachment.attachmentId),
            originalName: string(attachment.originalName),
            contentType: string(attachment.contentType),
            sizeBytes: nonnegative(attachment.sizeBytes),
            position: nonnegative(attachment.position),
          };
        }),
      ),
      readReceipts,
    };
  });
  const hasMore = flag(page.hasMore);
  const nextCursor = cursor(page.nextCursor);
  if (hasMore && nextCursor === null) throw new Error("Missing message cursor");
  return { ...page, items, hasMore, nextCursor };
}

export function normalizeUnreadSummary(value: unknown): UnreadSummaryItem[] {
  return list(value).map((item) => {
    const row = record(item);
    return {
      ...row,
      conversationId: id(row.conversationId),
      ...(row.conversationKind === "group"
        ? {
            conversationKind: "group" as const,
            groupId: id(row.groupId),
            groupName: string(row.groupName),
          }
        : {
            conversationKind: "direct" as const,
            peerUserId: id(row.peerUserId),
          }),
      peerName: string(row.peerName),
      unreadCount: count(row.unreadCount),
      latestMessageAt: nullableString(row.latestMessageAt),
    };
  });
}

export function normalizeNotificationPage(value: unknown): NotificationPage {
  const page = record(value);
  const items = list(page.items).map((item) => {
    const row = record(item);
    return {
      ...row,
      notificationId: id(row.notificationId),
      type: string(row.type),
      actorId: id(row.actorId),
      actorName: string(row.actorName),
      conversationId:
        row.conversationId === null ? null : id(row.conversationId),
      ...(row.conversationKind === "group"
        ? {
            conversationKind: "group" as const,
            groupId: id(row.groupId),
            conversationName: string(row.conversationName),
          }
        : {}),
      createdAt: nullableString(row.createdAt),
      readAt: nullableString(row.readAt),
    };
  });
  const hasMore = flag(page.hasMore);
  const nextCursor = cursor(page.nextCursor);
  if (hasMore && nextCursor === null)
    throw new Error("Missing notification cursor");
  return {
    ...page,
    items,
    hasMore,
    nextCursor,
    unreadFriendCount: count(page.unreadFriendCount),
  };
}

export function normalizeFriendInvitations(value: unknown): {
  friends: FriendshipInvitation[];
  sent: FriendshipInvitation[];
  received: FriendshipInvitation[];
} {
  const groups = record(value);
  const normalize = (entries: unknown): FriendshipInvitation[] =>
    list(entries).map((entry) => {
      const row = record(entry);
      return {
        ...row,
        invitationId: id(row.invitationId),
        userId: id(row.userId),
        userName: string(row.userName),
        avatarFileId: nullableString(row.avatarFileId),
        createdAt: nullableString(row.createdAt),
      };
    });
  return {
    ...groups,
    friends: normalize(groups.friends),
    sent: normalize(groups.sent),
    received: normalize(groups.received),
  };
}
