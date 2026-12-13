import { queryKeys } from "../../../shared/api/queryKeys";

function mergeServerMessage(current, server) {
  const receipts = new Map(
    (server.readReceipts || []).map((receipt) => [
      String(receipt.UserId),
      receipt,
    ]),
  );
  for (const receipt of current.readReceipts || []) {
    if (
      !receipts.has(String(receipt.UserId)) ||
      (receipt.readAt && !receipts.get(String(receipt.UserId)).readAt)
    )
      receipts.set(String(receipt.UserId), receipt);
  }
  const preferred =
    Number(current.revision || 0) > Number(server.revision || 0)
      ? current
      : server;
  return { ...preferred, readReceipts: [...receipts.values()] };
}

function updateCachedMessages(queryClient, conversationId, items, appendNew) {
  const queryKey = queryKeys.conversation(conversationId);
  const current = queryClient.getQueryData(queryKey);
  if (!current?.pages?.length || !Array.isArray(items) || !items.length)
    return false;

  const incoming = new Map(items.map((item) => [String(item.MessageId), item]));
  const seen = new Set();
  const pages = current.pages.map((page) => {
    let changed = false;
    const updatedItems = page.items.map((item) => {
      const id = String(item.MessageId);
      seen.add(id);
      if (incoming.has(id)) changed = true;
      return incoming.has(id)
        ? mergeServerMessage(item, incoming.get(id))
        : item;
    });
    return changed ? { ...page, items: updatedItems } : page;
  });
  if (appendNew) {
    const newItems = items.filter((item) => !seen.has(String(item.MessageId)));
    if (newItems.length) {
      const latestIndex = pages.length - 1;
      pages[latestIndex] = {
        ...pages[latestIndex],
        items: [...pages[latestIndex].items, ...newItems].sort(
          (a, b) => Number(a.MessageId) - Number(b.MessageId),
        ),
      };
    }
  }
  queryClient.setQueryData(queryKey, { ...current, pages });
  return true;
}

export function reconcileMissedMessages(queryClient, conversationId, items) {
  return updateCachedMessages(queryClient, conversationId, items, true);
}

export function reconcileCachedMessageUpdates(
  queryClient,
  conversationId,
  items,
) {
  return updateCachedMessages(queryClient, conversationId, items, false);
}
