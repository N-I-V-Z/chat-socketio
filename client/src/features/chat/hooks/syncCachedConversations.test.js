import { QueryClient } from "@tanstack/react-query";
import { getConversationMessagesAfter } from "../api";
import { syncCachedConversations } from "./syncCachedConversations";

jest.mock("../api", () => ({ getConversationMessagesAfter: jest.fn() }));

function clientWith(items) {
  const client = new QueryClient();
  client.setQueryData(["conversation", 8], {
    pages: [{ items, hasMore: false, nextCursor: null }],
    pageParams: [null],
  });
  return client;
}

test("recovers 35 messages over two pages without duplicating a socket message", async () => {
  const client = clientWith([{ MessageId: 10 }, { MessageId: 11 }]);
  const first = Array.from({ length: 30 }, (_, i) => ({ MessageId: i + 12 }));
  const second = Array.from({ length: 5 }, (_, i) => ({ MessageId: i + 42 }));
  getConversationMessagesAfter.mockImplementationOnce(async () => {
    const current = client.getQueryData(["conversation", 8]);
    client.setQueryData(["conversation", 8], {
      ...current,
      pages: [
        {
          ...current.pages[0],
          items: [
            ...current.pages[0].items,
            { MessageId: 12, MessageText: "socket" },
          ],
        },
      ],
    });
    return { items: first, hasMore: true, nextCursor: 41 };
  });
  getConversationMessagesAfter.mockResolvedValueOnce({
    items: second,
    hasMore: false,
    nextCursor: null,
  });
  const result = await syncCachedConversations(
    client,
    new AbortController().signal,
  );
  expect(result.failed).toBe(false);
  expect(
    getConversationMessagesAfter.mock.calls.map((call) => call[1]),
  ).toEqual([11, 41]);
  const items = client.getQueryData(["conversation", 8]).pages[0].items;
  expect(items.map((item) => item.MessageId)).toEqual(
    Array.from({ length: 37 }, (_, i) => i + 10),
  );
  expect(
    items.find((item) => item.MessageId === 12).MessageText,
  ).toBeUndefined();
});

test("empty conversation refetches the latest page", async () => {
  const client = clientWith([]);
  const reset = jest.spyOn(client, "resetQueries").mockResolvedValue();
  await syncCachedConversations(client, new AbortController().signal);
  expect(reset).toHaveBeenCalledWith({
    queryKey: ["conversation", 8],
    exact: true,
  });
  expect(getConversationMessagesAfter).not.toHaveBeenCalled();
});

test("over 300 missed messages resets the conversation to a contiguous latest page", async () => {
  const client = clientWith([{ MessageId: 1 }]);
  const reset = jest.spyOn(client, "resetQueries").mockResolvedValue();
  getConversationMessagesAfter.mockImplementation(async (_, cursor) => ({
    items: Array.from({ length: 30 }, (_, i) => ({
      MessageId: cursor + i + 1,
    })),
    hasMore: true,
    nextCursor: cursor + 30,
  }));
  await syncCachedConversations(client, new AbortController().signal);
  expect(getConversationMessagesAfter).toHaveBeenCalledTimes(10);
  expect(reset).toHaveBeenCalledWith({
    queryKey: ["conversation", 8],
    exact: true,
  });
});

test("removed cache is not recreated after a pending request", async () => {
  const client = clientWith([{ MessageId: 1 }]);
  let finish;
  getConversationMessagesAfter.mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const pending = syncCachedConversations(client, new AbortController().signal);
  client.removeQueries({ queryKey: ["conversation", 8] });
  finish({ items: [{ MessageId: 2 }], hasMore: false, nextCursor: null });
  await pending;
  expect(client.getQueryData(["conversation", 8])).toBeUndefined();
});

test("upstream errors preserve cache and report failure", async () => {
  const client = clientWith([{ MessageId: 1 }]);
  getConversationMessagesAfter.mockRejectedValue(new Error("offline"));
  const result = await syncCachedConversations(
    client,
    new AbortController().signal,
  );
  expect(result.failed).toBe(true);
  expect(client.getQueryData(["conversation", 8]).pages[0].items).toEqual([
    { MessageId: 1 },
  ]);
});

afterEach(() => getConversationMessagesAfter.mockReset());
