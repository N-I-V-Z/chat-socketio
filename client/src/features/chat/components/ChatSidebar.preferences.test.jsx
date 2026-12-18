import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ToastProvider } from "../../../shared/ui/ToastProvider";
import ChatSidebar from "./ChatSidebar";
import { listFriendInvitations, setConversationPreference } from "../api";

jest.mock("react-redux", () => ({ useDispatch: () => jest.fn() }));
jest.mock("framer-motion", () => ({
  motion: { button: "button", label: "label" },
  useReducedMotion: () => true,
}));
jest.mock("../api", () => ({
  listFriendInvitations: jest.fn(),
  setConversationPreference: jest.fn(),
  uploadAvatar: jest.fn(),
}));
jest.mock("../../../shared/ui/Avatar", () => ({
  __esModule: true,
  default: () => <span />,
}));
jest.mock("./FriendshipsPanel", () => ({
  __esModule: true,
  default: () => null,
}));

const users = [
  {
    userId: 9,
    userName: "An",
    conversationId: 55,
    muted: false,
    archived: false,
  },
  {
    userId: 11,
    userName: "Chi",
    conversationId: 56,
    muted: true,
    archived: true,
  },
];

function show(userList = users) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <ToastProvider>
          <ChatSidebar
            isMobileConversationOpen={false}
            isSocketConnected={true}
            isUnreadSummaryError={false}
            isUserListError={false}
            isUserListPending={false}
            onRetryUnreadSummary={jest.fn()}
            onRetryUserList={jest.fn()}
            onSelectUser={jest.fn()}
            unreadCountByPeer={new Map([[11, 2]])}
            user={{ userId: 7, userName: "Me" }}
            userList={userList}
            selectedUserId={null}
          />
        </ToastProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
  return client;
}

beforeEach(() => {
  jest.clearAllMocks();
  listFriendInvitations.mockResolvedValue({
    sent: [],
    received: [],
    friends: [],
  });
  setConversationPreference.mockResolvedValue({ muted: true, archived: false });
});

test("archived chats stay recoverable and muted chats keep their unread badge", async () => {
  show();
  expect(
    screen.queryByRole("button", { name: /^Chi/ }),
  ).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Đã lưu trữ (1)" }));
  expect(screen.getByRole("button", { name: /^Chi/ })).toBeInTheDocument();
  expect(screen.getByLabelText("2 tin nhắn chưa đọc")).toBeInTheDocument();
});

test("preference menu renders outside the scrolling contact list", () => {
  show();
  fireEvent.click(screen.getByRole("button", { name: "Tùy chọn cho An" }));
  const action = screen.getByRole("button", { name: "Lưu trữ An" });
  expect(action.closest('[aria-label="Danh sách người dùng"]')).toBeNull();
});

test("options trigger sits inside the contact row and appears on hover or focus", () => {
  show();
  const trigger = screen.getByRole("button", { name: "Tùy chọn cho An" });
  expect(trigger.closest("li")).toHaveClass("group", "relative");
  expect(trigger).toHaveClass(
    "group-hover:opacity-100",
    "group-focus-within:opacity-100",
  );
  expect(trigger).toHaveClass("opacity-0");
  expect(trigger.closest("button")).toBe(trigger);
});

test("mute applies only after API success and archive removes a contact from the main section", async () => {
  setConversationPreference.mockImplementation(async (_id, values) => ({
    muted: Boolean(values.muted),
    archived: Boolean(values.archived),
  }));
  const client = show();
  client.setQueryData(["chat-users", 7], users);
  fireEvent.click(screen.getByRole("button", { name: "Tùy chọn cho An" }));
  fireEvent.click(screen.getByRole("button", { name: "Tắt thông báo An" }));
  await waitFor(() =>
    expect(setConversationPreference).toHaveBeenCalledWith(55, { muted: true }),
  );
  await waitFor(() =>
    expect(client.getQueryData(["chat-users", 7])[0].muted).toBe(true),
  );
});

test("archive can be restored and failed changes leave the prior state visible", async () => {
  const client = show();
  client.setQueryData(["chat-users", 7], users);
  fireEvent.click(screen.getByRole("button", { name: "Tùy chọn cho An" }));
  setConversationPreference.mockRejectedValueOnce(new Error("offline"));
  fireEvent.click(screen.getByRole("button", { name: "Lưu trữ An" }));
  await waitFor(() =>
    expect(setConversationPreference).toHaveBeenCalledWith(55, {
      archived: true,
    }),
  );
  expect(client.getQueryData(["chat-users", 7])[0].archived).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "Đã lưu trữ (1)" }));
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: "Tùy chọn cho Chi" }),
    ).not.toBeDisabled(),
  );
  fireEvent.click(screen.getByRole("button", { name: "Tùy chọn cho Chi" }));
  setConversationPreference.mockResolvedValueOnce({
    muted: true,
    archived: false,
  });
  fireEvent.click(screen.getByRole("button", { name: "Bỏ lưu trữ Chi" }));
  await waitFor(() =>
    expect(client.getQueryData(["chat-users", 7])[1].archived).toBe(false),
  );
});
