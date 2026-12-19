import React from "react";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation } from "react-router-dom";
import NotificationBell from "./NotificationBell";
import { queryKeys } from "../api/queryKeys";
import { notifyNotificationChange } from "./notificationHistoryCache";
import {
  getUnreadSummary,
  getNotificationPage,
  getUnreadFriendCount,
  markFriendNotificationsRead,
} from "../../features/chat/api";

vi.mock("../../features/chat/api", () => ({
  getUnreadSummary: vi.fn(),
  getNotificationPage: vi.fn(),
  getUnreadFriendCount: vi.fn(),
  markFriendNotificationsRead: vi.fn(),
}));

beforeEach(() => {
  getUnreadFriendCount.mockResolvedValue(0);
  getNotificationPage.mockResolvedValue({
    items: [],
    nextCursor: null,
    hasMore: false,
    unreadFriendCount: 0,
  });
  markFriendNotificationsRead.mockResolvedValue({ readCount: 0 });
  getUnreadSummary.mockResolvedValue([
    {
      peerUserId: 9,
      peerName: "An",
      conversationId: 3,
      unreadCount: 2,
      latestMessageAt: new Date(Date.now() - 90_000).toISOString(),
    },
    {
      peerUserId: 10,
      peerName: "Bình",
      conversationId: 4,
      unreadCount: 3,
      latestMessageAt: new Date(Date.now() - 120_000).toISOString(),
    },
  ]);
});

test("bell includes invitations and acceptances and marks them read on open", async () => {
  getUnreadSummary.mockResolvedValue([]);
  let items = [
    {
      notificationId: 12,
      type: "friend_invitation",
      actorId: 9,
      actorName: "An",
      createdAt: new Date(Date.now() - 60_000).toISOString(),
      readAt: null,
    },
    {
      notificationId: 13,
      type: "friend_accepted",
      actorId: 10,
      actorName: "Bình",
      createdAt: new Date(Date.now() - 120_000).toISOString(),
      readAt: null,
    },
  ];
  getNotificationPage.mockImplementation(async () => ({
    items,
    nextCursor: null,
    hasMore: false,
    unreadFriendCount: items.filter((item) => !item.readAt).length,
  }));
  getUnreadFriendCount.mockImplementation(
    async () => items.filter((item) => !item.readAt).length,
  );
  markFriendNotificationsRead.mockImplementation(async () => {
    items = items.map((item) => ({
      ...item,
      readAt: new Date().toISOString(),
    }));
    return { readCount: 2 };
  });

  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <NotificationBell userId={7} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const bell = await screen.findByRole("button", {
    name: /Thông báo, 2 chưa đọc/,
  });
  fireEvent.click(bell);
  expect(await screen.findByText(/đã gửi lời mời kết bạn/)).toBeTruthy();
  expect(screen.getByText(/đã đồng ý lời mời kết bạn/)).toBeTruthy();
  await waitFor(() =>
    expect(markFriendNotificationsRead).toHaveBeenCalledWith(),
  );
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: /Thông báo, 0 chưa đọc/ }),
    ).toBeTruthy(),
  );
  expect(screen.getByText(/đã gửi lời mời kết bạn/)).toBeTruthy();
});

test("bell displays a group invitation with the group name", async () => {
  getUnreadSummary.mockResolvedValue([]);
  getUnreadFriendCount.mockResolvedValue(1);
  getNotificationPage.mockResolvedValue({
    items: [
      {
        notificationId: 14,
        type: "group_invitation",
        actorId: 9,
        actorName: "An",
        conversationId: 88,
        conversationKind: "group",
        groupId: 12,
        conversationName: "Design team",
        createdAt: new Date().toISOString(),
        readAt: null,
      },
    ],
    nextCursor: null,
    hasMore: false,
    unreadFriendCount: 1,
  });
  markFriendNotificationsRead.mockResolvedValue({ readCount: 1 });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <NotificationBell userId={7} />
      </MemoryRouter>
    </QueryClientProvider>,
  );

  fireEvent.click(
    await screen.findByRole("button", { name: /Thông báo, 1 chưa đọc/ }),
  );
  expect(await screen.findByText(/đã mời bạn vào nhóm/)).toBeTruthy();
  expect(screen.getByText("Design team")).toBeTruthy();
});

test("history stays unloaded until the bell opens", async () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <NotificationBell userId={7} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await waitFor(() => expect(getUnreadFriendCount).toHaveBeenCalledTimes(1));
  expect(getNotificationPage).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: /Thông báo/ }));
  await waitFor(() => expect(getNotificationPage).toHaveBeenCalledTimes(1));
});

test("an event refreshes only the first loaded history page", async () => {
  getUnreadSummary.mockResolvedValue([]);
  const item = (notificationId) => ({
    notificationId,
    type: "message",
    actorId: 9,
    actorName: "An",
    createdAt: new Date().toISOString(),
    readAt: new Date().toISOString(),
  });
  const olderPage = {
    items: [item(1)],
    nextCursor: null,
    hasMore: false,
    unreadFriendCount: 0,
  };
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData(queryKeys.notificationHistory(7), {
    pages: [
      { items: [item(2)], nextCursor: 2, hasMore: true, unreadFriendCount: 0 },
      olderPage,
    ],
    pageParams: [null, 2],
  });
  getNotificationPage.mockResolvedValue({
    items: [item(3), item(2)],
    nextCursor: null,
    hasMore: false,
    unreadFriendCount: 0,
  });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <NotificationBell userId={7} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  expect(getNotificationPage).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: /Thông báo/ }));
  await waitFor(() => expect(getNotificationPage).toHaveBeenCalledTimes(1));
  act(() => notifyNotificationChange(queryClient, 7));
  await waitFor(() => expect(getNotificationPage).toHaveBeenCalledTimes(2));
  expect(
    getNotificationPage.mock.calls.every(([args]) => args.pageParam === null),
  ).toBe(true);
  expect(
    queryClient.getQueryData(queryKeys.notificationHistory(7)).pages[1],
  ).toBe(olderPage);
});

test("accepted invitation notification opens the new friend's chat", async () => {
  getUnreadSummary.mockResolvedValue([]);
  getNotificationPage.mockResolvedValue({
    items: [
      {
        notificationId: 13,
        type: "friend_accepted",
        actorId: 10,
        actorName: "Bình",
        createdAt: new Date().toISOString(),
        readAt: new Date().toISOString(),
      },
    ],
    nextCursor: null,
    hasMore: false,
    unreadFriendCount: 0,
  });
  function LocationLabel() {
    const location = useLocation();
    return <output data-testid="location">{location.search}</output>;
  }
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <NotificationBell userId={7} />
        <LocationLabel />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: /Thông báo/ }));
  fireEvent.click(
    await screen.findByRole("button", {
      name: /Bình đã đồng ý lời mời kết bạn/,
    }),
  );
  expect(screen.getByTestId("location").textContent).toBe("?userId=10");
});

afterEach(() => vi.clearAllMocks());

test("bell shows aggregate unread count and grouped conversations", async () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <NotificationBell userId={7} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await waitFor(() =>
    expect(screen.getByRole("button", { name: /Thông báo.*5/ })).toBeTruthy(),
  );
  fireEvent.click(screen.getByRole("button", { name: /Thông báo.*5/ }));
  expect(
    await screen.findByText("Bạn có 2 tin nhắn chưa đọc từ", { exact: false }),
  ).toBeTruthy();
  expect(screen.getByText("An")).toBeTruthy();
  expect(screen.getByText("Bình")).toBeTruthy();
  expect(screen.getByText("1 phút trước")).toBeTruthy();
  expect(screen.getByText(/5 tin nhắn chưa đọc/)).toBeTruthy();
});

test("bell only shows unread messages, without push settings", async () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <NotificationBell userId={7} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: /Thông báo/ }));
  await screen.findByRole("dialog", { name: "Thông báo" });
  expect(
    screen.queryByRole("button", {
      name: /Bật thông báo web|Tắt thông báo web/,
    }),
  ).toBeNull();
});

test("notification panel escapes the sidebar stacking layer", async () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const { getByTestId } = render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <aside data-testid="sidebar">
          <NotificationBell userId={7} />
        </aside>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: /Thông báo/ }));
  const panel = await screen.findByRole("dialog", { name: "Thông báo" });
  expect(getByTestId("sidebar").contains(panel)).toBe(false);
  fireEvent.pointerDown(panel);
  expect(screen.getByRole("dialog", { name: "Thông báo" })).toBe(panel);
});

test("scrolling loads older notification history and keeps read messages", async () => {
  getUnreadSummary.mockResolvedValue([]);
  const observe = vi.fn();
  const disconnect = vi.fn();
  let onIntersection;
  const originalObserver = global.IntersectionObserver;
  global.IntersectionObserver = class {
    constructor(callback) {
      onIntersection = callback;
    }
    observe = observe;
    disconnect = disconnect;
  };
  getNotificationPage.mockImplementation(async ({ pageParam }) =>
    pageParam
      ? {
          items: [
            {
              notificationId: 1,
              type: "message",
              actorId: 9,
              actorName: "An",
              readAt: new Date().toISOString(),
              createdAt: new Date().toISOString(),
            },
          ],
          nextCursor: null,
          hasMore: false,
          unreadFriendCount: 0,
        }
      : {
          items: [
            {
              notificationId: 31,
              type: "friend_invitation",
              actorId: 10,
              actorName: "Bình",
              readAt: new Date().toISOString(),
              createdAt: new Date().toISOString(),
            },
          ],
          nextCursor: 31,
          hasMore: true,
          unreadFriendCount: 0,
        },
  );
  try {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <NotificationBell userId={7} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: /Thông báo/ }));
    expect(
      await screen.findByRole("button", {
        name: /Bình.*đã gửi lời mời kết bạn/,
      }),
    ).toBeTruthy();
    expect(observe).toHaveBeenCalled();
    act(() => onIntersection([{ isIntersecting: true }]));
    expect(
      await screen.findByRole("button", { name: /An.*đã gửi một tin nhắn/ }),
    ).toBeTruthy();
    expect(getNotificationPage).toHaveBeenCalledWith(
      expect.objectContaining({ pageParam: 31 }),
    );
  } finally {
    global.IntersectionObserver = originalObserver;
  }
});
