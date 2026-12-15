import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation } from "react-router-dom";
import NotificationBell from "./NotificationBell";
import {
  getUnreadSummary,
  listFriendNotifications,
  markFriendNotificationsRead,
} from "../../features/chat/api";

jest.mock("../../features/chat/api", () => ({
  getUnreadSummary: jest.fn(),
  listFriendNotifications: jest.fn(),
  markFriendNotificationsRead: jest.fn(),
}));

beforeEach(() => {
  listFriendNotifications.mockResolvedValue([]);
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
      invitationId: 12,
      type: "friend_invitation",
      actorId: 9,
      actorName: "An",
      createdAt: new Date(Date.now() - 60_000).toISOString(),
      readAt: null,
    },
    {
      invitationId: 13,
      type: "friend_accepted",
      actorId: 10,
      actorName: "Bình",
      createdAt: new Date(Date.now() - 120_000).toISOString(),
      readAt: null,
    },
  ];
  listFriendNotifications.mockImplementation(async () => items);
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
    expect(markFriendNotificationsRead).toHaveBeenCalledWith([12, 13]),
  );
});

test("accepted invitation notification opens the new friend's chat", async () => {
  getUnreadSummary.mockResolvedValue([]);
  listFriendNotifications.mockResolvedValue([
    {
      invitationId: 13,
      type: "friend_accepted",
      actorId: 10,
      actorName: "Bình",
      createdAt: new Date().toISOString(),
      readAt: new Date().toISOString(),
    },
  ]);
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

afterEach(() => jest.clearAllMocks());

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
