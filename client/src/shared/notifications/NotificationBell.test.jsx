import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import NotificationBell from "./NotificationBell";
import { getUnreadSummary } from "../../features/chat/api";

jest.mock("../../features/chat/api", () => ({
  getUnreadSummary: jest.fn(),
}));

beforeEach(() => {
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
