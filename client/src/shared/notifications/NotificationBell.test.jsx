import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import NotificationBell from "./NotificationBell";
import { getUnreadSummary, listChatUsers } from "../../features/chat/api";
import { enablePushNotifications, pushStatus } from "./pushClient";

jest.mock("../../features/chat/api", () => ({
  getUnreadSummary: jest.fn(),
  listChatUsers: jest.fn(),
}));
jest.mock("./pushClient", () => ({
  pushStatus: jest.fn(),
  enablePushNotifications: jest.fn(),
  disablePushNotifications: jest.fn(),
}));

beforeEach(() => {
  getUnreadSummary.mockResolvedValue([
    { peerUserId: 9, conversationId: 3, unreadCount: 2 },
    { peerUserId: 10, conversationId: 4, unreadCount: 3 },
  ]);
  listChatUsers.mockResolvedValue([
    { userId: 9, userName: "An" },
    { userId: 10, userName: "Bình" },
  ]);
  pushStatus.mockResolvedValue({ enabled: false, subscription: null });
  enablePushNotifications.mockResolvedValue({ endpoint: "device" });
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
  expect(await screen.findByText("An")).toBeTruthy();
  expect(screen.getByText("Bình")).toBeTruthy();
  expect(screen.getByText(/5 tin nhắn chưa đọc/)).toBeTruthy();
});

test("push is enabled only after clicking the explicit control", async () => {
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
  expect(enablePushNotifications).not.toHaveBeenCalled();
  const enable = await screen.findByRole("button", {
    name: /Bật thông báo web/,
  });
  await waitFor(() => expect(enable.disabled).toBe(false));
  fireEvent.click(enable);
  await waitFor(() => expect(enablePushNotifications).toHaveBeenCalledTimes(1));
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
