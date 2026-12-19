import { queryKeys } from "../../../shared/api/queryKeys";

function appendUniqueMessage(messages, message) {
  if (
    message.MessageId !== null &&
    message.MessageId !== undefined &&
    messages.some(
      (existing) => String(existing.MessageId) === String(message.MessageId),
    )
  ) {
    return messages;
  }
  return [...messages, message];
}

function appendInfiniteMessage(queryData, message) {
  if (
    !queryData ||
    !Array.isArray(queryData.pages) ||
    queryData.pages.length === 0
  ) {
    return queryData;
  }

  if (
    queryData.pages.some(
      (page) =>
        Array.isArray(page.items) &&
        page.items.some(
          (existing) =>
            existing.MessageId !== null &&
            existing.MessageId !== undefined &&
            String(existing.MessageId) === String(message.MessageId),
        ),
    )
  ) {
    return queryData;
  }

  const lastPageIndex = queryData.pages.length - 1;
  const lastPage = queryData.pages[lastPageIndex];
  if (!Array.isArray(lastPage.items)) {
    return queryData;
  }

  const replyTarget =
    message.replyToMessageId == null
      ? null
      : queryData.pages
          .flatMap((page) => page.items || [])
          .find(
            (item) =>
              Number(item.MessageId) === Number(message.replyToMessageId),
          );
  const replyTo =
    replyTarget &&
    (replyTarget.deletedAt ||
      Number(replyTarget.revision || 0) >
        Number(message.replyTo?.revision || 0))
      ? {
          MessageId: replyTarget.MessageId,
          SenderId: replyTarget.SenderId,
          MessageText: replyTarget.deletedAt ? null : replyTarget.MessageText,
          deletedAt: replyTarget.deletedAt ?? null,
          revision: Number(replyTarget.revision || 0),
        }
      : message.replyTo;
  const reconciledMessage =
    replyTo === message.replyTo ? message : { ...message, replyTo };
  const pages = [...queryData.pages];
  pages[lastPageIndex] = {
    ...lastPage,
    items: appendUniqueMessage(lastPage.items, reconciledMessage),
  };
  return { ...queryData, pages };
}

function cancelAndInvalidate(queryClient, queryKey) {
  if (typeof queryClient.cancelQueries !== "function") {
    queryClient.invalidateQueries({ queryKey });
    return;
  }
  void Promise.resolve(queryClient.cancelQueries({ queryKey }))
    .then(() => queryClient.invalidateQueries({ queryKey }))
    .catch(() => {});
}

function appendConversationMessage(queryClient, conversationId, message) {
  const queryKey = queryKeys.conversation(conversationId);
  const currentData = queryClient.getQueryData(queryKey);
  if (!currentData || !Array.isArray(currentData.pages)) {
    return false;
  }

  const nextData = appendInfiniteMessage(currentData, message);
  if (nextData !== currentData) {
    queryClient.setQueryData(queryKey, nextData);
  }
  return true;
}

function appendSocketMessage(queryClient, currentUserId, event) {
  const userId = Number(currentUserId);
  const senderId = Number(event.senderId);
  const receiverId = Number(event.receiverId);
  const conversationId = Number(event.conversationId);
  const isGroup = event.kind === "group";

  if (
    !Number.isSafeInteger(userId) ||
    userId < 1 ||
    !Number.isSafeInteger(senderId) ||
    senderId < 1 ||
    (!isGroup && (!Number.isSafeInteger(receiverId) || receiverId < 1)) ||
    !Number.isSafeInteger(conversationId) ||
    conversationId < 1 ||
    (typeof event.message !== "string" && event.deletedAt == null)
  ) {
    return false;
  }

  if (!isGroup && senderId !== userId && receiverId !== userId) {
    return false;
  }

  return appendConversationMessage(queryClient, conversationId, {
    MessageId: event.messageId ?? null,
    ConversationId: conversationId,
    SenderId: senderId,
    MessageText: event.message,
    replyToMessageId: event.replyToMessageId ?? null,
    replyTo: event.replyTo ?? null,
    editedAt: event.editedAt ?? null,
    deletedAt: event.deletedAt ?? null,
    revision: Number(event.revision || 0),
    ...(event.attachments?.length ? { attachments: event.attachments } : {}),
    Timestamp: event.timestamp ?? null,
    readReceipts: [],
  });
}

function invalidateMessageSearch(queryClient, conversationId, messageId) {
  if (typeof queryClient.getQueriesData !== "function") return;
  for (const [searchKey, searchData] of queryClient.getQueriesData({
    queryKey: ["message-search", conversationId],
  })) {
    if (!searchData?.pages) continue;
    const searchPages = searchData.pages.map((page) => ({
      ...page,
      items:
        page.items?.filter((item) => Number(item.MessageId) !== messageId) ||
        [],
    }));
    queryClient.setQueryData(searchKey, { ...searchData, pages: searchPages });
  }
  cancelAndInvalidate(queryClient, ["message-search", conversationId]);
}

function applyMessageChange(queryClient, currentUserId, event) {
  const userId = Number(currentUserId);
  const conversationId = Number(event?.conversationId);
  const messageId = Number(event?.messageId ?? event?.MessageId);
  const senderId = Number(event?.senderId ?? event?.SenderId);
  const revision = Number(event?.revision);
  const isGroup = event?.kind === "group";
  if (
    ![userId, conversationId, messageId, senderId].every(
      (id) => Number.isSafeInteger(id) && id > 0,
    ) ||
    !Number.isSafeInteger(revision) ||
    revision < 1 ||
    (!isGroup && senderId !== userId && Number(event.receiverId) !== userId)
  )
    return false;
  const queryKey = queryKeys.conversation(conversationId);
  const current = queryClient.getQueryData(queryKey);
  if (!current?.pages) {
    cancelAndInvalidate(queryClient, queryKey);
    invalidateMessageSearch(queryClient, conversationId, messageId);
    return false;
  }
  let changed = false;
  const pages = current.pages.map((page) => {
    if (!Array.isArray(page.items)) return page;
    const items = page.items.map((item) => {
      if (Number(item.MessageId) === messageId) {
        if (Number(item.revision || 0) >= revision) return item;
        changed = true;
        return {
          ...item,
          MessageText: event.deletedAt
            ? null
            : (event.message ?? event.MessageText),
          attachments: event.deletedAt
            ? []
            : (event.attachments ?? item.attachments),
          editedAt: event.editedAt ?? null,
          deletedAt: event.deletedAt ?? null,
          revision,
          replyToMessageId: event.replyToMessageId ?? item.replyToMessageId,
          replyTo: event.replyTo ?? item.replyTo,
        };
      }
      if (
        Number(item.replyToMessageId) === messageId &&
        Number(item.replyTo?.revision || 0) < revision
      ) {
        changed = true;
        return {
          ...item,
          replyTo: {
            ...item.replyTo,
            MessageId: messageId,
            MessageText: event.deletedAt
              ? null
              : (event.message ?? event.MessageText),
            deletedAt: event.deletedAt ?? null,
            revision,
          },
        };
      }
      return item;
    });
    return items.some((item, index) => item !== page.items[index])
      ? { ...page, items }
      : page;
  });
  if (changed) queryClient.setQueryData(queryKey, { ...current, pages });
  cancelAndInvalidate(queryClient, queryKey);
  invalidateMessageSearch(queryClient, conversationId, messageId);
  return changed;
}

function applyConversationRead(
  queryClient,
  conversationId,
  readerId,
  upToMessageId,
  readAt,
) {
  const parsedReaderId = Number(readerId);
  const parsedCursor = Number(upToMessageId);
  if (
    !Number.isSafeInteger(parsedReaderId) ||
    parsedReaderId < 1 ||
    !Number.isSafeInteger(parsedCursor) ||
    parsedCursor < 1
  ) {
    return false;
  }

  const queryKey = queryKeys.conversation(conversationId);
  const queryData = queryClient.getQueryData(queryKey);
  if (!queryData || !Array.isArray(queryData.pages)) {
    return false;
  }

  let changed = false;
  const pages = queryData.pages.map((page) => {
    if (!Array.isArray(page.items)) return page;
    const items = page.items.map((item) => {
      if (
        Number(item.MessageId) > parsedCursor ||
        Number(item.SenderId) === parsedReaderId
      ) {
        return item;
      }

      const readReceipts = Array.isArray(item.readReceipts)
        ? item.readReceipts
        : [];
      if (
        readReceipts.some(
          (receipt) => Number(receipt.UserId) === parsedReaderId,
        )
      ) {
        return item;
      }

      changed = true;
      return {
        ...item,
        readReceipts: [...readReceipts, { UserId: parsedReaderId, readAt }],
      };
    });
    return items.some((item, index) => item !== page.items[index])
      ? { ...page, items }
      : page;
  });

  if (changed) queryClient.setQueryData(queryKey, { ...queryData, pages });
  return changed;
}

export {
  appendConversationMessage,
  appendSocketMessage,
  appendUniqueMessage,
  applyConversationRead,
  applyMessageChange,
};
