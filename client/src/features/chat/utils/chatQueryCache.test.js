import { queryKeys } from "../../../shared/api/queryKeys";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { waitFor } from "@testing-library/react";
import {
  appendConversationMessage,
  appendSocketMessage,
  applyConversationRead,
  applyMessageChange,
} from "./chatQueryCache";

function createQueryClient(initialKey, initialValue) {
  const cache = new Map([[JSON.stringify(initialKey), initialValue]]);
  return {
    cache,
    getQueryData(key) {
      return cache.get(JSON.stringify(key));
    },
    setQueryData(key, value) {
      cache.set(JSON.stringify(key), value);
    },
    invalidateQueries() {},
  };
}

test("direct conversation query keys are shared by both participants", () => {
  expect(queryKeys.directConversation(9, 4)).toEqual(
    queryKeys.directConversation(4, 9),
  );
});

test("Socket.IO message updates the corresponding cached conversation once", () => {
  const queryKey = queryKeys.conversation(44);
  const existing = [
    { MessageId: 1, SenderId: 4, MessageText: "first", ConversationId: 44 },
  ];
  const queryClient = createQueryClient(queryKey, {
    pages: [{ items: existing, hasMore: false, nextCursor: null }],
    pageParams: [null],
  });
  const event = {
    senderId: 9,
    receiverId: 4,
    conversationId: 44,
    messageId: 2,
    message: "reply",
  };

  expect(appendSocketMessage(queryClient, 4, event)).toBe(true);
  expect(queryClient.getQueryData(queryKey).pages[0].items).toEqual([
    ...existing,
    {
      MessageId: 2,
      ConversationId: 44,
      SenderId: 9,
      MessageText: "reply",
      replyToMessageId: null,
      replyTo: null,
      editedAt: null,
      deletedAt: null,
      revision: 0,
      Timestamp: null,
      readReceipts: [],
    },
  ]);
  expect(appendSocketMessage(queryClient, 4, event)).toBe(true);
  expect(queryClient.getQueryData(queryKey).pages[0].items).toHaveLength(2);
});

test("group Socket.IO messages are accepted without a direct receiver ID", () => {
  const key = queryKeys.conversation(88);
  const client = createQueryClient(key, {
    pages: [{ items: [], hasMore: false, nextCursor: null }],
    pageParams: [null],
  });
  expect(
    appendSocketMessage(client, 9, {
      kind: "group",
      groupId: 12,
      senderId: 7,
      conversationId: 88,
      messageId: 51,
      message: "hello group",
    }),
  ).toBe(true);
  expect(client.getQueryData(key).pages[0].items[0]).toMatchObject({
    ConversationId: 88,
    SenderId: 7,
    MessageText: "hello group",
  });
});

test("message changes replace text, revoke files and ignore older revisions", () => {
  const key = queryKeys.conversation(44);
  const client = createQueryClient(key, {
    pages: [
      {
        items: [
          {
            MessageId: 2,
            SenderId: 9,
            MessageText: "secret",
            attachments: [{ attachmentId: "a" }],
            revision: 0,
          },
          {
            MessageId: 3,
            SenderId: 4,
            replyToMessageId: 2,
            replyTo: { MessageId: 2, MessageText: "secret" },
          },
        ],
      },
    ],
  });
  const event = {
    conversationId: 44,
    messageId: 2,
    senderId: 9,
    receiverId: 4,
    revision: 2,
    deletedAt: "now",
    message: null,
  };
  expect(applyMessageChange(client, 4, event)).toBe(true);
  expect(client.getQueryData(key).pages[0].items[0]).toMatchObject({
    MessageText: null,
    attachments: [],
    revision: 2,
  });
  expect(
    client.getQueryData(key).pages[0].items[1].replyTo.MessageText,
  ).toBeNull();
  expect(
    applyMessageChange(client, 4, {
      ...event,
      revision: 1,
      deletedAt: null,
      message: "old",
    }),
  ).toBe(false);
});

test("an older edit cannot restore a removed reply preview", () => {
  const key = queryKeys.conversation(44);
  const client = createQueryClient(key, {
    pages: [
      {
        items: [
          {
            MessageId: 3,
            SenderId: 4,
            replyToMessageId: 2,
            replyTo: {
              MessageId: 2,
              MessageText: null,
              deletedAt: "now",
              revision: 2,
            },
          },
        ],
      },
    ],
  });
  applyMessageChange(client, 4, {
    conversationId: 44,
    messageId: 2,
    senderId: 9,
    receiverId: 4,
    revision: 1,
    message: "old",
    deletedAt: null,
  });
  expect(client.getQueryData(key).pages[0].items[0].replyTo).toMatchObject({
    MessageText: null,
    revision: 2,
  });
});

test("a delayed reply response cannot restore quoted text after unsend", () => {
  const key = queryKeys.conversation(44);
  const client = createQueryClient(key, {
    pages: [
      {
        items: [
          {
            MessageId: 2,
            SenderId: 9,
            MessageText: null,
            deletedAt: "now",
            revision: 2,
          },
        ],
      },
    ],
  });
  appendConversationMessage(client, 44, {
    MessageId: 3,
    SenderId: 4,
    MessageText: "reply",
    replyToMessageId: 2,
    replyTo: { MessageId: 2, MessageText: "secret", revision: 0 },
  });
  expect(client.getQueryData(key).pages[0].items[1].replyTo).toMatchObject({
    MessageText: null,
    deletedAt: "now",
    revision: 2,
  });
});

test("unsend cancels a pending stale history fetch before refetching", async () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const key = queryKeys.conversation(44);
  const resolvers = [];
  const observer = new QueryObserver(queryClient, {
    queryKey: key,
    queryFn: () => new Promise((resolve) => resolvers.push(resolve)),
  });
  const unsubscribe = observer.subscribe(() => {});
  try {
    await waitFor(() => expect(resolvers).toHaveLength(1));
    applyMessageChange(queryClient, 4, {
      conversationId: 44,
      messageId: 2,
      senderId: 9,
      receiverId: 4,
      revision: 1,
      deletedAt: "now",
      message: null,
    });
    await waitFor(() => expect(resolvers).toHaveLength(2));
    resolvers[0]({
      pages: [{ items: [{ MessageId: 2, MessageText: "secret" }] }],
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(queryClient.getQueryData(key)).toBeUndefined();
    resolvers[1]({
      pages: [
        {
          items: [
            { MessageId: 2, MessageText: null, deletedAt: "now", revision: 1 },
          ],
        },
      ],
    });
    await waitFor(() =>
      expect(
        queryClient.getQueryData(key).pages[0].items[0].MessageText,
      ).toBeNull(),
    );
  } finally {
    unsubscribe();
    queryClient.clear();
  }
});

test("unsend protects a populated history cache from a stale refetch", async () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const key = queryKeys.conversation(44);
  queryClient.setQueryData(key, {
    pages: [
      {
        items: [
          { MessageId: 2, SenderId: 9, MessageText: "secret", revision: 0 },
        ],
      },
    ],
  });
  const resolvers = [];
  const observer = new QueryObserver(queryClient, {
    queryKey: key,
    staleTime: Infinity,
    queryFn: () => new Promise((resolve) => resolvers.push(resolve)),
  });
  const unsubscribe = observer.subscribe(() => {});
  try {
    void observer.refetch();
    await waitFor(() => expect(resolvers).toHaveLength(1));
    applyMessageChange(queryClient, 4, {
      conversationId: 44,
      messageId: 2,
      senderId: 9,
      receiverId: 4,
      revision: 1,
      deletedAt: "now",
      message: null,
    });
    await waitFor(() => expect(resolvers).toHaveLength(2));
    resolvers[0]({
      pages: [
        { items: [{ MessageId: 2, MessageText: "secret", revision: 0 }] },
      ],
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(
      queryClient.getQueryData(key).pages[0].items[0].MessageText,
    ).toBeNull();
    resolvers[1]({
      pages: [
        {
          items: [
            { MessageId: 2, MessageText: null, deletedAt: "now", revision: 1 },
          ],
        },
      ],
    });
    await waitFor(() =>
      expect(
        queryClient.getQueryData(key).pages[0].items[0].MessageText,
      ).toBeNull(),
    );
  } finally {
    unsubscribe();
    queryClient.clear();
  }
});

test("unsend cancels a stale search fetch before it can show removed text", async () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const key = ["message-search", 44, "secret"];
  const resolvers = [];
  const observer = new QueryObserver(queryClient, {
    queryKey: key,
    queryFn: () => new Promise((resolve) => resolvers.push(resolve)),
  });
  const unsubscribe = observer.subscribe(() => {});
  try {
    await waitFor(() => expect(resolvers).toHaveLength(1));
    applyMessageChange(queryClient, 4, {
      conversationId: 44,
      messageId: 2,
      senderId: 9,
      receiverId: 4,
      revision: 1,
      deletedAt: "now",
      message: null,
    });
    await waitFor(() => expect(resolvers).toHaveLength(2));
    resolvers[0]({
      pages: [{ items: [{ MessageId: 2, MessageText: "secret" }] }],
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(queryClient.getQueryData(key)).toBeUndefined();
    resolvers[1]({ pages: [{ items: [] }] });
    await waitFor(() =>
      expect(queryClient.getQueryData(key).pages[0].items).toEqual([]),
    );
  } finally {
    unsubscribe();
    queryClient.clear();
  }
});

test("unsend immediately removes stale search results even without cached history", () => {
  const key = ["message-search", 44, "secret"];
  const client = createQueryClient(key, {
    pages: [{ items: [{ MessageId: 2, MessageText: "secret" }] }],
  });
  const invalidated = [];
  client.invalidateQueries = ({ queryKey }) => invalidated.push(queryKey);
  client.getQueriesData = ({ queryKey }) =>
    [...client.cache]
      .filter(([encoded]) => {
        const parsed = JSON.parse(encoded);
        return parsed[0] === queryKey[0] && parsed[1] === queryKey[1];
      })
      .map(([encoded, value]) => [JSON.parse(encoded), value]);
  applyMessageChange(client, 4, {
    conversationId: 44,
    messageId: 2,
    senderId: 9,
    receiverId: 4,
    revision: 1,
    deletedAt: "now",
  });
  expect(client.getQueryData(key).pages[0].items).toEqual([]);
  expect(client.getQueryData(queryKeys.conversation(44))).toBeUndefined();
  expect(invalidated).toContainEqual(queryKeys.conversation(44));
});

test("conversation read events update only messages up to the read cursor", () => {
  const queryKey = queryKeys.conversation(44);
  const queryClient = createQueryClient(queryKey, {
    pages: [
      {
        items: [
          { MessageId: 1, SenderId: 4, readReceipts: [] },
          { MessageId: 2, SenderId: 9, readReceipts: [] },
          { MessageId: 3, SenderId: 4, readReceipts: [] },
          { MessageId: 4, SenderId: 4, readReceipts: [] },
        ],
      },
    ],
  });

  expect(applyConversationRead(queryClient, 44, 9, 3, "read-at")).toBe(true);
  expect(queryClient.getQueryData(queryKey).pages[0].items).toEqual([
    {
      MessageId: 1,
      SenderId: 4,
      readReceipts: [{ UserId: 9, readAt: "read-at" }],
    },
    { MessageId: 2, SenderId: 9, readReceipts: [] },
    {
      MessageId: 3,
      SenderId: 4,
      readReceipts: [{ UserId: 9, readAt: "read-at" }],
    },
    { MessageId: 4, SenderId: 4, readReceipts: [] },
  ]);
  expect(applyConversationRead(queryClient, 44, 9, 3, "read-at")).toBe(false);
});

test("Socket.IO message for a room not yet cached does not create partial history", () => {
  const queryKey = queryKeys.conversation(44);
  const queryClient = {
    getQueryData: () => undefined,
    setQueryData: () => {
      throw new Error("Uncached room must not be initialized from one message");
    },
  };

  expect(
    appendSocketMessage(queryClient, 4, {
      senderId: 9,
      receiverId: 4,
      conversationId: 44,
      messageId: 2,
      message: "reply",
    }),
  ).toBe(false);
  expect(queryKey).toEqual(["conversation", 44]);
});
