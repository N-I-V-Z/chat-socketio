import { queryKeys } from "../../../shared/api/queryKeys";

export function reconcileMissedMessages(queryClient, conversationId, items) {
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
      return incoming.get(id) || item;
    });
    return changed ? { ...page, items: updatedItems } : page;
  });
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
  queryClient.setQueryData(queryKey, { ...current, pages });
  return true;
}
