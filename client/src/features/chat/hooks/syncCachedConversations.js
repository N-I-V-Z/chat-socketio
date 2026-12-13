import { getConversationMessagesAfter } from "../api";
import { reconcileMissedMessages } from "../utils/reconcileMissedMessages";

const MAX_RECOVERED_MESSAGES = 300;

export async function syncCachedConversations(queryClient, signal) {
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
      const messageIds = initialData.pages
        .flatMap((page) => page.items || [])
        .map((item) => Number(item.MessageId))
        .filter((id) => Number.isSafeInteger(id) && id > 0);
      if (!messageIds.length) {
        if (queryClient.getQueryData(queryKey) && !signal.aborted)
          await queryClient.resetQueries({ queryKey, exact: true });
        continue;
      }
      let cursor = messageIds.reduce((highest, id) => Math.max(highest, id), 0);
      let recovered = 0;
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
    } catch (error) {
      if (!signal.aborted) failed = true;
    }
  }
  return { failed };
}
