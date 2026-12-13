import { getConversationMessages, getConversationMessagesAfter } from "../api";
import {
  reconcileCachedMessageUpdates,
  reconcileMissedMessages,
} from "../utils/reconcileMissedMessages";

const MAX_RECOVERED_MESSAGES = 300;

export function cachedMessageCursors(queryClient) {
  const cursors = new Map();
  for (const [key, data] of queryClient.getQueriesData({
    queryKey: ["conversation"],
  })) {
    const id = Number(key[1]);
    if (key.length !== 2 || !Number.isSafeInteger(id) || id < 1) continue;
    const messageIds = (data?.pages || [])
      .flatMap((page) => page.items || [])
      .map((item) => Number(item.MessageId))
      .filter((value) => Number.isSafeInteger(value) && value > 0);
    cursors.set(
      id,
      messageIds.length
        ? messageIds.reduce((highest, value) => Math.max(highest, value), 0)
        : null,
    );
  }
  return cursors;
}

export async function syncCachedConversations(
  queryClient,
  signal,
  options = {},
) {
  let failed = false;
  const cached = queryClient.getQueriesData({ queryKey: ["conversation"] });
  for (const [queryKey, initialData] of cached) {
    if (signal.aborted) break;
    const conversationId = Number(queryKey[1]);
    if (
      queryKey.length !== 2 ||
      !Number.isSafeInteger(conversationId) ||
      conversationId < 1 ||
      !initialData?.pages?.length
    )
      continue;
    try {
      if (options.resetOnReconnect) {
        if (!signal.aborted && queryClient.getQueryData(queryKey))
          await queryClient.resetQueries({ queryKey, exact: true });
        continue;
      }
      const messageIds = initialData.pages
        .flatMap((page) => page.items || [])
        .map((item) => Number(item.MessageId))
        .filter((id) => Number.isSafeInteger(id) && id > 0);
      if (!messageIds.length) {
        if (queryClient.getQueryData(queryKey) && !signal.aborted)
          await queryClient.resetQueries({ queryKey, exact: true });
        continue;
      }
      const initialCursor = messageIds.reduce(
        (highest, id) => Math.max(highest, id),
        0,
      );
      let cursor = options.startCursors?.get(conversationId) ?? initialCursor;
      let recovered = 0;
      let reset = false;
      for (;;) {
        const page = await getConversationMessagesAfter(
          conversationId,
          cursor,
          signal,
        );
        if (signal.aborted || !queryClient.getQueryData(queryKey)) break;
        if (!Array.isArray(page.items) || page.items.length > 30)
          throw new Error("Invalid message page");
        if (
          page.hasMore &&
          (recovered + page.items.length >= MAX_RECOVERED_MESSAGES ||
            !page.items.length)
        ) {
          await queryClient.resetQueries({ queryKey, exact: true });
          reset = true;
          break;
        }
        reconcileMissedMessages(queryClient, conversationId, page.items);
        recovered += page.items.length;
        if (!page.hasMore) break;
        const nextCursor = Number(page.nextCursor);
        if (!Number.isSafeInteger(nextCursor) || nextCursor <= cursor)
          throw new Error("Invalid message cursor");
        cursor = nextCursor;
      }
      if (reset || signal.aborted || !queryClient.getQueryData(queryKey))
        continue;
      const latestItems = queryClient
        .getQueryData(queryKey)
        .pages.flatMap((page) => page.items || []);
      const latestId = latestItems.reduce(
        (highest, item) => Math.max(highest, Number(item.MessageId) || 0),
        0,
      );
      const oldestId = messageIds.reduce(
        (oldest, id) => Math.min(oldest, id),
        Infinity,
      );
      let before = latestId + 1;
      while (!signal.aborted && queryClient.getQueryData(queryKey)) {
        const page = await getConversationMessages(
          conversationId,
          before,
          signal,
        );
        if (signal.aborted || !queryClient.getQueryData(queryKey)) break;
        if (!Array.isArray(page.items) || page.items.length > 30)
          throw new Error("Invalid history page");
        reconcileCachedMessageUpdates(queryClient, conversationId, page.items);
        if (
          !page.hasMore ||
          page.items.some((item) => Number(item.MessageId) <= oldestId)
        )
          break;
        const next = Number(page.nextCursor);
        if (!Number.isSafeInteger(next) || next >= before)
          throw new Error("Invalid history cursor");
        before = next;
      }
    } catch (error) {
      if (!signal.aborted) failed = true;
    }
  }
  return { failed };
}
