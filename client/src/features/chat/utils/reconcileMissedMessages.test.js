import {
  reconcileCachedMessageUpdates,
  reconcileMissedMessages,
} from "./reconcileMissedMessages";

function cache(data) {
  const client = {
    data,
    getQueryData: jest.fn(() => client.data),
    setQueryData: jest.fn((_, next) => {
      client.data = next;
    }),
  };
  return client;
}

test("replaces socket duplicates and preserves older pages and cursors", () => {
  const older = { items: [{ MessageId: 1 }], hasMore: true, nextCursor: 1 };
  const latest = {
    items: [{ MessageId: 2, MessageText: "socket" }],
    hasMore: false,
    nextCursor: null,
  };
  const client = cache({ pages: [older, latest], pageParams: [2, null] });
  reconcileMissedMessages(client, 8, [
    { MessageId: 2, MessageText: "server" },
    { MessageId: 3, MessageText: "third" },
  ]);
  expect(client.data.pages[0]).toBe(older);
  expect(client.data.pageParams).toEqual([2, null]);
  expect(client.data.pages[1].items.map((item) => item.MessageId)).toEqual([
    2, 3,
  ]);
  expect(client.data.pages[1].items[0].MessageText).toBe("server");
});

test("does not recreate a removed conversation cache", () => {
  const client = cache(undefined);
  reconcileMissedMessages(client, 8, [{ MessageId: 3 }]);
  expect(client.setQueryData).not.toHaveBeenCalled();
});

test("delayed server history preserves newer edits and read receipts from socket", () => {
  const client = cache({
    pages: [
      {
        items: [
          {
            MessageId: 2,
            MessageText: "new",
            revision: 2,
            readReceipts: [{ UserId: 7, readAt: "now" }],
          },
        ],
      },
    ],
    pageParams: [null],
  });
  reconcileCachedMessageUpdates(client, 8, [
    { MessageId: 2, MessageText: "old", revision: 1, readReceipts: [] },
  ]);
  expect(client.data.pages[0].items[0]).toMatchObject({
    MessageText: "new",
    revision: 2,
    readReceipts: [{ UserId: 7, readAt: "now" }],
  });
});
