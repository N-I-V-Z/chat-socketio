import { QueryClient } from "@tanstack/react-query";
import { queryKeys } from "../api/queryKeys";
import {
  notifyNotificationChange,
  refreshNotificationFirstPage,
} from "./notificationHistoryCache";

function page(ids, nextCursor) {
  return {
    items: ids.map((notificationId) => ({ notificationId })),
    nextCursor,
    hasMore: nextCursor !== null,
    unreadFriendCount: 0,
  };
}

test("new events refresh only the first page without dropping or skipping loaded history", async () => {
  const client = new QueryClient();
  const oldFirst = page(
    Array.from({ length: 30 }, (_, index) => 100 - index),
    71,
  );
  const oldSecond = page(
    Array.from({ length: 30 }, (_, index) => 70 - index),
    41,
  );
  client.setQueryData(queryKeys.notificationHistory(7), {
    pages: [oldFirst, oldSecond],
    pageParams: [null, 71],
  });
  const fetchFirst = jest.fn(async () =>
    page(
      Array.from({ length: 30 }, (_, index) => 101 - index),
      72,
    ),
  );

  await refreshNotificationFirstPage(client, 7, fetchFirst);

  expect(fetchFirst).toHaveBeenCalledTimes(1);
  expect(fetchFirst).toHaveBeenCalledWith({ pageParam: null });
  const data = client.getQueryData(queryKeys.notificationHistory(7));
  expect(data.pages[0].items.map((item) => item.notificationId)).toEqual(
    Array.from({ length: 31 }, (_, index) => 101 - index),
  );
  expect(data.pages[1]).toBe(oldSecond);
  expect(data.pageParams).toEqual([null, 71]);
});

test("notification event marks badge and first page for refresh without fetching closed history", () => {
  const client = new QueryClient();
  client.setQueryData(queryKeys.unreadFriendCount(7), 0);
  notifyNotificationChange(client, 7);
  expect(client.getQueryData(queryKeys.notificationRefresh(7))).toBe(1);
  expect(
    client.getQueryState(queryKeys.unreadFriendCount(7)).isInvalidated,
  ).toBe(true);
  expect(client.getQueryData(queryKeys.notificationHistory(7))).toBeUndefined();
});
