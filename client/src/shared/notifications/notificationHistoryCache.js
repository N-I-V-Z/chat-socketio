import { queryKeys } from "../api/queryKeys";

export function notifyNotificationChange(queryClient, userId) {
  const id = Number(userId);
  if (!Number.isSafeInteger(id) || id < 1) return;
  void queryClient.invalidateQueries({
    queryKey: queryKeys.unreadFriendCount(id),
  });
  queryClient.setQueryData(
    queryKeys.notificationRefresh(id),
    (value) => Number(value || 0) + 1,
  );
}

const refreshVersions = new WeakMap();

export async function refreshNotificationFirstPage(
  queryClient,
  userId,
  fetchPage,
) {
  const id = Number(userId);
  if (!Number.isSafeInteger(id) || id < 1) return;
  const versions = refreshVersions.get(queryClient) || new Map();
  refreshVersions.set(queryClient, versions);
  const version = (versions.get(id) || 0) + 1;
  versions.set(id, version);
  const first = await fetchPage({ pageParam: null });
  if (versions.get(id) !== version) return;

  queryClient.setQueryData(queryKeys.notificationHistory(id), (current) => {
    if (!current?.pages?.length) return { pages: [first], pageParams: [null] };
    const previous = current.pages[0];
    const byId = new Map();
    for (const item of previous.items || [])
      byId.set(String(item.notificationId), item);
    for (const item of first.items || [])
      byId.set(String(item.notificationId), item);
    const items = [...byId.values()].sort(
      (a, b) => Number(b.notificationId) - Number(a.notificationId),
    );
    return {
      ...current,
      pages: [
        {
          ...first,
          items,
          nextCursor: previous.nextCursor,
          hasMore: previous.hasMore,
        },
        ...current.pages.slice(1),
      ],
    };
  });
}
