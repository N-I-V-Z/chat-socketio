import { QueryClient } from "@tanstack/react-query";
import { getConversationMessages, getConversationMessagesAfter } from "../api";
import { syncCachedConversations } from "./syncCachedConversations";

jest.mock("../api", () => ({
  getConversationMessagesAfter: jest.fn(),
  getConversationMessages: jest.fn(),
}));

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

test("uses disconnect cursor even when a newer socket message entered the cache", async () => {
  const client = clientWith([
    { MessageId: 10 },
    { MessageId: 12, MessageText: "socket" },
  ]);
  getConversationMessagesAfter.mockResolvedValue({
    items: [{ MessageId: 11 }, { MessageId: 12, MessageText: "server" }],
    hasMore: false,
    nextCursor: null,
  });
  await syncCachedConversations(client, new AbortController().signal, {
    startCursors: new Map([[8, 10]]),
  });
  expect(getConversationMessagesAfter).toHaveBeenCalledWith(
    8,
    10,
    expect.any(Object),
  );
  expect(
    client
      .getQueryData(["conversation", 8])
      .pages[0].items.map((item) => item.MessageId),
  ).toEqual([10, 11, 12]);
});

test("refreshes cached edits made while the socket was offline", async () => {
  const client = clientWith([
    { MessageId: 10, MessageText: "old", revision: 0 },
  ]);
  getConversationMessagesAfter.mockResolvedValue({
    items: [],
    hasMore: false,
    nextCursor: null,
  });
  getConversationMessages.mockResolvedValue({
    items: [{ MessageId: 10, MessageText: "edited", revision: 1 }],
    hasMore: false,
    nextCursor: null,
  });
  await syncCachedConversations(client, new AbortController().signal);
  expect(
    client.getQueryData(["conversation", 8]).pages[0].items[0].MessageText,
  ).toBe("edited");
});

test("resets stale history after an interrupted recovery", async () => {
  const client = clientWith([{ MessageId: 10 }]);
  const reset = jest.spyOn(client, "resetQueries").mockResolvedValue();
  await syncCachedConversations(client, new AbortController().signal, {
    resetOnReconnect: true,
  });
  expect(reset).toHaveBeenCalledWith({
    queryKey: ["conversation", 8],
    exact: true,
  });
  expect(getConversationMessagesAfter).not.toHaveBeenCalled();
});

beforeEach(() =>
  getConversationMessages.mockResolvedValue({
    items: [],
    hasMore: false,
    nextCursor: null,
  }),
);
afterEach(() => {
  getConversationMessagesAfter.mockReset();
  getConversationMessages.mockReset();
});
