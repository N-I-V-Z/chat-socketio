import React from "react";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import "@testing-library/jest-dom";
import { configureStore } from "@reduxjs/toolkit";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import io from "socket.io-client";
import api, {
  clearAccessToken,
  refreshAccessToken,
} from "../../shared/api/client";
import rootReducer from "../auth/store/reduces/rootReducer";
import { ToastProvider } from "../../shared/ui/ToastProvider";
import Chat from "./Chat";
import { attachmentContentType } from "./api";

vi.mock("socket.io-client", () => ({
  __esModule: true,
  default: vi.fn(),
}));

vi.mock("../../shared/ui/Dialog", () => {
  const React = require("react");
  return {
    __esModule: true,
    default: ({ open, title, description, children, footer }) =>
      open
        ? React.createElement(
            "section",
            { role: "dialog", "aria-label": title },
            React.createElement("p", null, description),
            children,
            footer,
          )
        : null,
  };
});

vi.mock("../../shared/api/client", () => ({
  __esModule: true,
  default: {
    post: vi.fn(),
    get: vi.fn(),
    put: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
  clearAccessToken: vi.fn(),
  getAccessToken: vi.fn(),
  refreshAccessToken: vi.fn(),
}));

const mockSocket = {
  on: vi.fn(),
  off: vi.fn(),
  connect: vi.fn(),
  disconnect: vi.fn(),
  emit: vi.fn(),
};

let queryClient;
let intersectionObservers;
let uploadSequence;
let serverMessageText;
let serverDeletedAt;
let serverRevision;

class MockIntersectionObserver {
  constructor(callback, options) {
    this.callback = callback;
    this.options = options;
    this.targets = [];
    intersectionObservers.push(this);
  }

  observe(target) {
    this.targets.push(target);
  }

  disconnect() {}

  trigger(target, intersectionRatio = 0.75) {
    this.callback([{ target, isIntersecting: true, intersectionRatio }]);
  }
}

function renderChat(initialEntry = "/chat", { strict = false } = {}) {
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const store = configureStore({
    reducer: rootReducer,
    preloadedState: {
      auth: {
        isLoggedIn: true,
        user: { userId: 7, userName: "nivz", role: "user" },
      },
    },
  });

  const content = (
    <QueryClientProvider client={queryClient}>
      <Provider store={store}>
        <MemoryRouter initialEntries={[initialEntry]}>
          <ToastProvider>
            <Chat />
          </ToastProvider>
        </MemoryRouter>
      </Provider>
    </QueryClientProvider>
  );
  return render(
    strict ? <React.StrictMode>{content}</React.StrictMode> : content,
  );
}

beforeEach(() => {
  intersectionObservers = [];
  uploadSequence = 0;
  serverMessageText = "Tin nhắn của tôi";
  serverDeletedAt = null;
  serverRevision = 0;
  refreshAccessToken.mockReset();
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: () => ({
      matches: false,
      addListener() {},
      removeListener() {},
      addEventListener() {},
      removeEventListener() {},
    }),
  });
  Object.defineProperty(window, "IntersectionObserver", {
    configurable: true,
    writable: true,
    value: MockIntersectionObserver,
  });
  io.mockReturnValue(mockSocket);
  api.post.mockImplementation((path, payload) => {
    if (path === "/api/v1/conversations/55/attachment-uploads") {
      return Promise.resolve({
        data: {
          data: {
            uploadId: `test-upload-${++uploadSequence}`,
            nextOffset: 0,
            chunkSizeBytes: 4,
          },
        },
      });
    }
    if (path === "/api/v1/conversations/55/messages") {
      return Promise.resolve({
        data: {
          data: {
            MessageId: 3,
            ConversationId: 55,
            SenderId: 7,
            MessageText: payload.message,
            replyToMessageId: payload.replyToMessageId ?? null,
            replyTo:
              payload.replyToMessageId === 2
                ? {
                    MessageId: 2,
                    SenderId: 9,
                    MessageText: "Tin nhắn của bạn",
                    deletedAt: null,
                  }
                : null,
          },
        },
      });
    }
    if (path === "/api/v1/groups/12/messages") {
      return Promise.resolve({
        data: {
          data: {
            MessageId: 3,
            ConversationId: 88,
            SenderId: 7,
            MessageText: payload.message,
          },
        },
      });
    }
    return Promise.resolve({ data: { data: {} } });
  });
  api.put.mockImplementation((_path, payload) => {
    if (_path.endsWith("/chunks"))
      return Promise.resolve({ data: { data: { nextOffset: payload.size } } });
    if (_path === "/api/v1/conversations/direct/9") {
      return Promise.resolve({
        data: { data: { conversationId: 55 } },
      });
    }
    if (_path === "/api/v1/conversations/55/read-receipt") {
      return Promise.resolve({
        data: {
          data: {
            conversationId: 55,
            upToMessageId: payload.upToMessageId,
            readAt: "2026-01-02T03:04:05Z",
          },
        },
      });
    }
    if (_path === "/api/v1/groups/12/read-receipt") {
      return Promise.resolve({
        data: {
          data: { conversationId: 88, upToMessageId: payload.upToMessageId },
        },
      });
    }
    return Promise.resolve({ data: { data: {} } });
  });
  api.patch.mockImplementation((_path, payload) => {
    serverMessageText = payload.message;
    serverRevision = 1;
    return Promise.resolve({
      data: {
        data: {
          MessageId: 1,
          ConversationId: 55,
          SenderId: 7,
          MessageText: payload.message,
          revision: 1,
          editedAt: "2026-12-12T10:00:00Z",
        },
      },
    });
  });
  api.delete.mockImplementation(() => {
    serverMessageText = null;
    serverDeletedAt = "2026-12-12T10:01:00Z";
    serverRevision = 2;
    return Promise.resolve({
      data: {
        data: {
          MessageId: 1,
          ConversationId: 55,
          SenderId: 7,
          MessageText: null,
          revision: 2,
          deletedAt: "2026-12-12T10:01:00Z",
        },
      },
    });
  });
  api.get.mockImplementation((path) =>
    Promise.resolve({
      data: {
        data: path.startsWith("/api/v1/attachment-uploads/")
          ? {
              status: "ready",
              attachmentId: "33333333-3333-4333-8333-333333333333",
            }
          : path === "/api/v1/users"
            ? [{ userId: 9, userName: "member" }]
            : path === "/api/v1/groups"
              ? [
                  {
                    groupId: 12,
                    conversationId: 88,
                    name: "Design team",
                    myRole: "owner",
                  },
                ]
              : path === "/api/v1/groups/invitations"
                ? []
                : path === "/api/v1/groups/12"
                  ? {
                      groupId: 12,
                      conversationId: 88,
                      name: "Design team",
                      myRole: "owner",
                      Members: [
                        {
                          userId: 7,
                          role: "owner",
                          User: { userId: 7, userName: "nivz" },
                        },
                      ],
                    }
                  : path === "/api/v1/groups/12/messages"
                    ? { items: [], hasMore: false, nextCursor: null }
                    : path === "/api/v1/friends/invitations"
                      ? { friends: [], sent: [], received: [] }
                      : path === "/api/v1/conversations/55/attachment-uploads"
                        ? []
                        : path === "/api/v1/conversations/unread-summary"
                          ? []
                          : {
                              items: [
                                {
                                  MessageId: 1,
                                  ConversationId: 55,
                                  SenderId: 7,
                                  MessageText: serverMessageText,
                                  deletedAt: serverDeletedAt,
                                  revision: serverRevision,
                                  readReceipts: [],
                                },
                                {
                                  MessageId: 2,
                                  ConversationId: 55,
                                  SenderId: 9,
                                  MessageText: "Tin nhắn của bạn",
                                  readReceipts: [],
                                },
                              ],
                              hasMore: false,
                              nextCursor: null,
                            },
      },
    }),
  );
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  queryClient?.clear();
  vi.clearAllMocks();
});

test("opens the contact selected from the notification bell", async () => {
  renderChat("/chat?userId=9");
  await waitFor(() =>
    expect(api.put).toHaveBeenCalledWith("/api/v1/conversations/direct/9"),
  );
});

test("shows sidebar tabs as icon-only buttons with hover titles", async () => {
  renderChat();

  for (const title of ["Liên hệ", "Nhóm", "Lời mời kết bạn"]) {
    const button = await screen.findByRole("button", { name: title });
    expect(button).toHaveAttribute("title", title);
    expect(button.textContent).toBe("");
  }
});

test("opens friend invitations from a notification link", async () => {
  renderChat("/chat?friends=invitations");
  expect(
    await screen.findByRole("heading", { name: "Đã nhận (0)" }),
  ).toBeTruthy();
  expect(
    screen
      .getByRole("button", { name: "Lời mời kết bạn" })
      .getAttribute("aria-current"),
  ).toBe("page");
});

test("keeps sent and received messages on their respective sides", async () => {
  renderChat();

  fireEvent.click(await screen.findByRole("button", { name: "member" }));

  const sentMessage = await screen.findByText("Tin nhắn của tôi");
  const receivedMessage = await screen.findByText("Tin nhắn của bạn");

  expect(sentMessage.closest("[data-chat-message]")).toHaveClass("justify-end");
  expect(receivedMessage.closest("[data-chat-message]")).toHaveClass(
    "justify-start",
  );
  await waitFor(() => {
    expect(api.put).toHaveBeenCalledWith("/api/v1/conversations/direct/9");
    expect(api.get).toHaveBeenCalledWith("/api/v1/conversations/55/messages", {
      params: undefined,
    });
  });
});

test("replies to a message and edits then unsends an authored message", async () => {
  renderChat();
  fireEvent.click(await screen.findByText("member"));
  const mine = (await screen.findByText("Tin nhắn của tôi")).closest(
    "[data-chat-message]",
  );
  const theirs = screen
    .getByText("Tin nhắn của bạn")
    .closest("[data-chat-message]");
  const sentOptions = within(mine).getByRole("button", {
    name: "Tùy chọn tin nhắn 1",
  });
  const receivedOptions = within(theirs).getByRole("button", {
    name: "Tùy chọn tin nhắn 2",
  });
  expect(
    within(mine).queryByRole("menuitem", { name: "Sửa" }),
  ).not.toBeInTheDocument();
  expect(sentOptions).toHaveClass("opacity-0", "group-hover:opacity-100");
  expect(sentOptions.parentElement.parentElement).toHaveClass(
    "flex-row-reverse",
  );
  expect(receivedOptions.parentElement.parentElement).not.toHaveClass(
    "flex-row-reverse",
  );
  expect(sentOptions.parentElement).not.toContainElement(
    within(mine).getByText("Tin nhắn của tôi"),
  );
  fireEvent.touchEnd(within(theirs).getByText("Tin nhắn của bạn"));
  expect(receivedOptions).toHaveClass("opacity-100");
  fireEvent.click(receivedOptions);
  fireEvent.keyDown(document, { key: "Escape" });
  expect(
    within(theirs).queryByRole("menuitem", { name: "Trả lời" }),
  ).not.toBeInTheDocument();
  expect(receivedOptions).toHaveFocus();
  fireEvent.click(receivedOptions);
  fireEvent.pointerDown(document.body);
  expect(
    within(theirs).queryByRole("menuitem", { name: "Trả lời" }),
  ).not.toBeInTheDocument();
  fireEvent.click(receivedOptions);
  expect(
    within(theirs).getByRole("menuitem", { name: "Trả lời" }),
  ).toBeInTheDocument();
  expect(
    within(theirs).queryByRole("menuitem", { name: "Sửa" }),
  ).not.toBeInTheDocument();
  expect(
    within(theirs).queryByRole("menuitem", { name: "Gỡ" }),
  ).not.toBeInTheDocument();
  fireEvent.click(within(theirs).getByRole("menuitem", { name: "Trả lời" }));
  expect(screen.getByText("Đang trả lời")).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Tin nhắn mới"), {
    target: { value: "Phản hồi" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Gửi tin nhắn" }));
  await waitFor(() =>
    expect(api.post).toHaveBeenCalledWith(
      "/api/v1/conversations/55/messages",
      expect.objectContaining({ replyToMessageId: 2, message: "Phản hồi" }),
    ),
  );
  const sentReply = await screen.findByText("Phản hồi");
  expect(
    within(sentReply.closest("[data-chat-message]")).getByText(
      "Tin nhắn của bạn",
    ),
  ).toBeInTheDocument();
  fireEvent.click(sentOptions);
  expect(within(mine).getByRole("menuitem", { name: "Trả lời" })).toHaveFocus();
  fireEvent.keyDown(within(mine).getByRole("menu"), { key: "ArrowDown" });
  expect(within(mine).getByRole("menuitem", { name: "Sửa" })).toHaveFocus();
  fireEvent.click(within(mine).getByRole("menuitem", { name: "Sửa" }));
  fireEvent.change(within(mine).getByLabelText("Chỉnh sửa tin nhắn"), {
    target: { value: "Đã đổi" },
  });
  fireEvent.click(within(mine).getByRole("button", { name: "Lưu" }));
  await waitFor(() =>
    expect(api.patch).toHaveBeenCalledWith(
      "/api/v1/conversations/55/messages/1",
      { message: "Đã đổi" },
    ),
  );
  await waitFor(() =>
    expect(
      within(mine).getByRole("button", { name: "Tùy chọn tin nhắn 1" }),
    ).toBeInTheDocument(),
  );
  await waitFor(() =>
    expect(within(mine).getByText("Đã đổi")).toBeInTheDocument(),
  );
  fireEvent.click(
    within(mine).getByRole("button", { name: "Tùy chọn tin nhắn 1" }),
  );
  fireEvent.click(within(mine).getByRole("menuitem", { name: "Gỡ" }));
  expect(within(mine).queryByRole("menu")).not.toBeInTheDocument();
  const confirmation = screen.getByRole("dialog", { name: "Gỡ tin nhắn?" });
  expect(confirmation).toHaveTextContent(
    "Nội dung tin nhắn sẽ được gỡ cho cả hai phía.",
  );
  fireEvent.click(within(confirmation).getByRole("button", { name: "Hủy" }));
  expect(
    screen.queryByRole("dialog", { name: "Gỡ tin nhắn?" }),
  ).not.toBeInTheDocument();
  expect(api.delete).not.toHaveBeenCalled();
  fireEvent.click(
    within(mine).getByRole("button", { name: "Tùy chọn tin nhắn 1" }),
  );
  fireEvent.click(within(mine).getByRole("menuitem", { name: "Gỡ" }));
  fireEvent.click(
    within(screen.getByRole("dialog", { name: "Gỡ tin nhắn?" })).getByRole(
      "button",
      { name: "Gỡ tin nhắn" },
    ),
  );
  await waitFor(() =>
    expect(within(mine).getByText("Tin nhắn đã gỡ")).toBeInTheDocument(),
  );
  expect(api.delete).toHaveBeenCalledWith(
    "/api/v1/conversations/55/messages/1",
  );
});

test("failed reply keeps its target when the draft is retried", async () => {
  renderChat();
  fireEvent.click(await screen.findByText("member"));
  const theirs = (await screen.findByText("Tin nhắn của bạn")).closest(
    "[data-chat-message]",
  );
  fireEvent.click(
    within(theirs).getByRole("button", { name: "Tùy chọn tin nhắn 2" }),
  );
  fireEvent.click(within(theirs).getByRole("menuitem", { name: "Trả lời" }));
  api.post.mockRejectedValueOnce(new Error("network unavailable"));
  fireEvent.change(screen.getByLabelText("Tin nhắn mới"), {
    target: { value: "Thử lại" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Gửi tin nhắn" }));
  await waitFor(() =>
    expect(screen.getByLabelText("Tin nhắn mới")).toHaveValue("Thử lại"),
  );
  expect(screen.getByText("Đang trả lời")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Gửi tin nhắn" }));
  await waitFor(() =>
    expect(api.post).toHaveBeenLastCalledWith(
      "/api/v1/conversations/55/messages",
      expect.objectContaining({ message: "Thử lại", replyToMessageId: 2 }),
    ),
  );
});

test("searches unloaded messages and pages older matches without marking them read", async () => {
  const baseGet = api.get.getMockImplementation();
  api.get.mockImplementation((path, options) => {
    if (path === "/api/v1/conversations/55/messages/search") {
      return Promise.resolve({
        data: {
          data: options?.params?.beforeMessageId
            ? {
                items: [
                  {
                    MessageId: 10,
                    SenderId: 7,
                    MessageText: "Báo cáo cũ hơn",
                    Timestamp: "2026-11-01T10:00:00Z",
                  },
                ],
                hasMore: false,
                nextCursor: null,
              }
            : {
                items: [
                  {
                    MessageId: 120,
                    SenderId: 9,
                    MessageText: "Báo cáo tháng 12",
                    Timestamp: "2026-12-01T10:00:00Z",
                  },
                  {
                    MessageId: 119,
                    SenderId: 7,
                    MessageText: "Báo cáo không ngày",
                    Timestamp: null,
                  },
                ],
                hasMore: true,
                nextCursor: 120,
              },
        },
      });
    }
    return baseGet(path, options);
  });
  renderChat();
  fireEvent.click(await screen.findByRole("button", { name: "member" }));
  fireEvent.click(
    await screen.findByRole("button", { name: "Tìm trong cuộc trò chuyện" }),
  );
  fireEvent.change(
    screen.getByRole("searchbox", { name: "Tìm nội dung tin nhắn" }),
    { target: { value: "Báo cáo" } },
  );
  const results = await screen.findByRole("region", {
    name: "Kết quả tìm kiếm",
  });
  expect(
    await within(results).findByText("Báo cáo tháng 12"),
  ).toBeInTheDocument();
  expect(within(results).getByText("member")).toBeInTheDocument();
  expect(within(results).getByText(/2026/)).toBeInTheDocument();
  expect(within(results).getByText("Không rõ thời gian")).toBeInTheDocument();
  expect(
    screen.queryByText("Báo cáo tháng 12", {
      selector: "[data-chat-message] *",
    }),
  ).not.toBeInTheDocument();
  fireEvent.click(
    within(results).getByRole("button", { name: "Xem thêm kết quả" }),
  );
  expect(
    await within(results).findByText("Báo cáo cũ hơn"),
  ).toBeInTheDocument();
  expect(api.get).toHaveBeenCalledWith(
    "/api/v1/conversations/55/messages/search",
    { params: { q: "Báo cáo", beforeMessageId: 120 } },
  );
  expect(api.put).not.toHaveBeenCalledWith(
    "/api/v1/conversations/55/read-receipt",
    { upToMessageId: 120 },
  );
});

test("changing conversation closes the previous message search", async () => {
  const baseGet = api.get.getMockImplementation();
  const basePut = api.put.getMockImplementation();
  api.get.mockImplementation((path, options) => {
    if (path === "/api/v1/users")
      return Promise.resolve({
        data: {
          data: [
            { userId: 9, userName: "member" },
            { userId: 10, userName: "other" },
          ],
        },
      });
    if (path === "/api/v1/conversations/55/messages/search")
      return Promise.resolve({
        data: {
          data: {
            items: [
              {
                MessageId: 120,
                SenderId: 9,
                MessageText: "Kết quả riêng",
                Timestamp: "2026-12-01T10:00:00Z",
              },
            ],
            hasMore: false,
            nextCursor: null,
          },
        },
      });
    if (path === "/api/v1/conversations/56/attachment-uploads")
      return Promise.resolve({ data: { data: [] } });
    if (path === "/api/v1/conversations/56/messages")
      return Promise.resolve({
        data: { data: { items: [], hasMore: false, nextCursor: null } },
      });
    return baseGet(path, options);
  });
  api.put.mockImplementation((path, payload) =>
    path === "/api/v1/conversations/direct/10"
      ? Promise.resolve({ data: { data: { conversationId: 56 } } })
      : basePut(path, payload),
  );
  renderChat();
  fireEvent.click(await screen.findByRole("button", { name: "member" }));
  fireEvent.click(
    await screen.findByRole("button", { name: "Tìm trong cuộc trò chuyện" }),
  );
  fireEvent.change(
    screen.getByRole("searchbox", { name: "Tìm nội dung tin nhắn" }),
    { target: { value: "Kết quả" } },
  );
  expect(await screen.findByText("Kết quả riêng")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "other" }));
  expect(
    await screen.findByRole("button", { name: "Tìm trong cuộc trò chuyện" }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("region", { name: "Kết quả tìm kiếm" }),
  ).not.toBeInTheDocument();
});

test("closing search keeps message visibility tracking and scroll position", async () => {
  renderChat();
  fireEvent.click(await screen.findByRole("button", { name: "member" }));
  await screen.findByText("Tin nhắn của bạn");
  const log = screen.getByRole("log", { name: "Tin nhắn với member" });
  log.scrollTop = 73;
  fireEvent.click(
    screen.getByRole("button", { name: "Tìm trong cuộc trò chuyện" }),
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Đóng tìm kiếm tin nhắn" }),
  );
  const restoredLog = screen.getByRole("log", { name: "Tin nhắn với member" });
  expect(restoredLog).toBe(log);
  expect(restoredLog.scrollTop).toBe(73);
  const target = restoredLog.querySelector('[data-message-id="2"]');
  const observer = intersectionObservers.find((item) =>
    item.targets.includes(target),
  );
  expect(observer).toBeDefined();
  act(() => observer.trigger(target));
  await waitFor(() =>
    expect(api.put).toHaveBeenCalledWith(
      "/api/v1/conversations/55/read-receipt",
      { upToMessageId: 2 },
    ),
  );
});

test("repeated search toggles in StrictMode keep one message scroll area", async () => {
  renderChat("/chat", { strict: true });
  fireEvent.click(await screen.findByRole("button", { name: "member" }));
  await screen.findByText("Tin nhắn của bạn");
  for (let attempt = 0; attempt < 7; attempt += 1) {
    fireEvent.click(
      screen.getByRole("button", { name: "Tìm trong cuộc trò chuyện" }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Đóng tìm kiếm tin nhắn" }),
    );
    expect(document.querySelectorAll('[role="log"]')).toHaveLength(1);
  }
});

test("message scroll area stays mounted when a conversation finishes opening", async () => {
  const basePut = api.put.getMockImplementation();
  let resolveConversation;
  api.put.mockImplementation((path, payload) =>
    path === "/api/v1/conversations/direct/9"
      ? new Promise((resolve) => {
          resolveConversation = resolve;
        })
      : basePut(path, payload),
  );
  renderChat();
  fireEvent.click(await screen.findByRole("button", { name: "member" }));
  const initialLog = screen.getByRole("log", { name: "Tin nhắn với member" });
  await act(async () => {
    resolveConversation({ data: { data: { conversationId: 55 } } });
  });
  await screen.findByText("Tin nhắn của bạn");
  expect(screen.getByRole("log", { name: "Tin nhắn với member" })).toBe(
    initialLog,
  );
});

test("repeating a search refreshes results after a new matching message", async () => {
  const baseGet = api.get.getMockImplementation();
  let searches = 0;
  api.get.mockImplementation((path, options) => {
    if (path === "/api/v1/conversations/55/messages/search") {
      searches += 1;
      return Promise.resolve({
        data: {
          data: {
            items:
              searches === 1
                ? []
                : [
                    {
                      MessageId: 120,
                      SenderId: 9,
                      MessageText: "Tin vừa gửi",
                      Timestamp: "2026-12-01T10:00:00Z",
                    },
                  ],
            hasMore: false,
            nextCursor: null,
          },
        },
      });
    }
    return baseGet(path, options);
  });
  renderChat();
  queryClient.setDefaultOptions({
    queries: { retry: false, staleTime: 30_000 },
  });
  fireEvent.click(await screen.findByRole("button", { name: "member" }));
  fireEvent.click(
    await screen.findByRole("button", { name: "Tìm trong cuộc trò chuyện" }),
  );
  fireEvent.change(
    screen.getByRole("searchbox", { name: "Tìm nội dung tin nhắn" }),
    { target: { value: "Tin vừa" } },
  );
  expect(
    await screen.findByText("Không tìm thấy tin nhắn phù hợp."),
  ).toBeInTheDocument();
  fireEvent.click(
    screen.getByRole("button", { name: "Đóng tìm kiếm tin nhắn" }),
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Tìm trong cuộc trò chuyện" }),
  );
  fireEvent.change(
    screen.getByRole("searchbox", { name: "Tìm nội dung tin nhắn" }),
    { target: { value: "Tin vừa" } },
  );
  expect(await screen.findByText("Tin vừa gửi")).toBeInTheDocument();
});

test("switches between the contact list and conversation view", async () => {
  renderChat();

  const contacts = await screen.findByRole("complementary", {
    name: "Danh sách liên hệ",
  });
  const conversation = screen.getByRole("region", {
    name: "Cuộc trò chuyện",
  });

  expect(contacts).not.toHaveClass("hidden");
  expect(conversation).toHaveClass("hidden");

  fireEvent.click(await screen.findByRole("button", { name: "member" }));

  expect(contacts).toHaveClass("hidden");
  expect(conversation).toHaveClass("flex");
  expect(
    screen.getByRole("button", { name: "Quay lại danh sách liên hệ" }),
  ).toBeInTheDocument();

  fireEvent.click(
    screen.getByRole("button", { name: "Quay lại danh sách liên hệ" }),
  );

  expect(contacts).not.toHaveClass("hidden");
  expect(conversation).toHaveClass("hidden");
});

test("loads older messages on upward scroll and preserves the visible anchor", async () => {
  const makePage = (startId, endId) =>
    Array.from({ length: endId - startId + 1 }, (_, index) => {
      const MessageId = startId + index;
      return {
        MessageId,
        ConversationId: 55,
        SenderId: 9,
        MessageText: `message-${MessageId}`,
      };
    });
  api.get.mockImplementation((path, options) => {
    if (path === "/api/v1/users") {
      return Promise.resolve({
        data: { data: [{ userId: 9, userName: "member" }] },
      });
    }
    if (path === "/api/v1/conversations/unread-summary") {
      return Promise.resolve({ data: { data: [] } });
    }
    const beforeMessageId = options?.params?.beforeMessageId;
    const items = beforeMessageId === 71 ? makePage(41, 70) : makePage(71, 100);
    return Promise.resolve({
      data: {
        data: {
          items,
          hasMore: true,
          nextCursor: items[0].MessageId,
        },
      },
    });
  });

  renderChat();
  fireEvent.click(await screen.findByRole("button", { name: "member" }));
  await screen.findByText("message-100");

  const messageList = screen.getByRole("log", {
    name: "Tin nhắn với member",
  });
  Object.defineProperty(messageList, "scrollHeight", {
    configurable: true,
    get: () => messageList.querySelectorAll("[data-chat-message]").length * 40,
  });
  Object.defineProperty(messageList, "clientHeight", {
    configurable: true,
    value: 200,
  });
  messageList.scrollTop = 0;
  fireEvent.scroll(messageList);

  await screen.findByText("message-41");
  await waitFor(() => {
    expect(api.get).toHaveBeenCalledWith("/api/v1/conversations/55/messages", {
      params: { beforeMessageId: 71 },
    });
    expect(messageList.scrollTop).toBe(1200);
  });
});

test("sends through the conversation API and keeps one composer focus ring", async () => {
  api.post.mockImplementation((path, payload) => {
    if (path === "/api/v1/conversations/55/messages") {
      return Promise.resolve({
        data: {
          data: {
            MessageId: 3,
            ConversationId: 55,
            SenderId: 7,
            MessageText: payload.message,
          },
        },
      });
    }
    return Promise.resolve({ data: { data: {} } });
  });

  renderChat();
  fireEvent.click(await screen.findByRole("button", { name: "member" }));

  const textarea = await screen.findByLabelText("Tin nhắn mới");
  const sendButton = screen.getByRole("button", { name: "Gửi tin nhắn" });
  await screen.findByText("Tin nhắn của tôi");
  expect(textarea).toHaveClass("focus-visible:ring-0");
  fireEvent.pointerDown(textarea.closest("label"));
  fireEvent.click(textarea.closest("label"));
  expect(textarea).toHaveFocus();
  fireEvent.change(textarea, { target: { value: "Hello" } });
  await waitFor(() => expect(sendButton).toBeEnabled());
  fireEvent.click(sendButton);

  await waitFor(() => {
    expect(api.post).toHaveBeenCalledWith("/api/v1/conversations/55/messages", {
      message: "Hello",
    });
  });
  expect(mockSocket.emit).not.toHaveBeenCalledWith(
    "sendMessage",
    expect.anything(),
  );
});

test("uploads a file and sends a file-only message using its attachment ID", async () => {
  Object.defineProperty(global, "crypto", {
    configurable: true,
    value: {
      randomUUID: vi
        .fn()
        .mockReturnValueOnce("11111111-1111-4111-8111-111111111111")
        .mockReturnValueOnce("22222222-2222-4222-8222-222222222222"),
    },
  });
  api.put.mockImplementation((path) => {
    if (path === "/api/v1/conversations/direct/9")
      return Promise.resolve({ data: { data: { conversationId: 55 } } });
    if (path.endsWith("/chunks"))
      return Promise.resolve({
        data: {
          data: { nextOffset: 3 },
        },
      });
    return Promise.resolve({ data: { data: {} } });
  });
  renderChat();
  fireEvent.click(await screen.findByRole("button", { name: "member" }));
  await screen.findByText("Tin nhắn của tôi");
  fireEvent.change(screen.getByLabelText("Chọn file đính kèm"), {
    target: {
      files: [new File(["pdf"], "report.pdf", { type: "application/pdf" })],
    },
  });
  await waitFor(() => expect(screen.getByText("Sẵn sàng")).toBeInTheDocument());
  fireEvent.click(screen.getByRole("button", { name: "Gửi tin nhắn" }));
  await waitFor(() =>
    expect(api.post).toHaveBeenCalledWith("/api/v1/conversations/55/messages", {
      message: "",
      attachmentIds: ["33333333-3333-4333-8333-333333333333"],
      clientMessageId: "22222222-2222-4222-8222-222222222222",
    }),
  );
});

test("normalizes the Windows ZIP MIME type for storage uploads", () => {
  expect(
    attachmentContentType({
      name: "archive.zip",
      type: "application/x-zip-compressed",
    }),
  ).toBe("application/zip");
});

test("uploads two files at once and starts the next when a slot is free", async () => {
  let nextId = 0;
  Object.defineProperty(global, "crypto", {
    configurable: true,
    value: {
      randomUUID: () =>
        `00000000-0000-4000-8000-${String(++nextId).padStart(12, "0")}`,
    },
  });
  const pending = [];
  api.put.mockImplementation((path) => {
    if (path === "/api/v1/conversations/direct/9")
      return Promise.resolve({ data: { data: { conversationId: 55 } } });
    if (path.endsWith("/chunks"))
      return new Promise((resolve) => pending.push(resolve));
    return Promise.resolve({ data: { data: {} } });
  });
  renderChat();
  fireEvent.click(await screen.findByRole("button", { name: "member" }));
  await screen.findByText("Tin nhắn của tôi");
  fireEvent.change(screen.getByLabelText("Chọn file đính kèm"), {
    target: {
      files: ["a.pdf", "b.pdf", "c.pdf"].map(
        (name) => new File(["pdf"], name, { type: "application/pdf" }),
      ),
    },
  });
  await waitFor(() => expect(pending).toHaveLength(2));
  pending[1]({
    data: { data: { nextOffset: 3 } },
  });
  await waitFor(() => expect(pending).toHaveLength(3));
  pending[2]({
    data: { data: { nextOffset: 3 } },
  });
  pending[0]({
    data: { data: { nextOffset: 3 } },
  });
  await waitFor(() => expect(screen.getAllByText("Sẵn sàng")).toHaveLength(3));
});

test("restores the draft when a message send fails", async () => {
  api.post.mockRejectedValueOnce(new Error("network unavailable"));

  renderChat();
  fireEvent.click(await screen.findByRole("button", { name: "member" }));
  await screen.findByText("Tin nhắn của tôi");

  const textarea = await screen.findByLabelText("Tin nhắn mới");
  fireEvent.change(textarea, {
    target: { value: "Please retry this message" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Gửi tin nhắn" }));

  await waitFor(() => {
    expect(textarea).toHaveValue("Please retry this message");
    expect(
      screen.getByText("Tin nhắn chưa được gửi. Vui lòng thử lại."),
    ).toBeInTheDocument();
  });
});

test("keeps a draft with its recipient when switching conversations", async () => {
  const originalGet = api.get.getMockImplementation();
  api.get.mockImplementation((path, options) =>
    path === "/api/v1/users"
      ? Promise.resolve({
          data: {
            data: [
              { userId: 9, userName: "member" },
              { userId: 10, userName: "second" },
            ],
          },
        })
      : originalGet(path, options),
  );

  renderChat();
  fireEvent.click(await screen.findByRole("button", { name: "member" }));
  fireEvent.change(screen.getByLabelText("Tin nhắn mới"), {
    target: { value: "Chỉ gửi cho member" },
  });
  fireEvent.click(screen.getByRole("button", { name: "second" }));
  expect(screen.getByLabelText("Tin nhắn mới")).toHaveValue("");
  fireEvent.click(screen.getByRole("button", { name: "member" }));
  expect(screen.getByLabelText("Tin nhắn mới")).toHaveValue(
    "Chỉ gửi cho member",
  );
});

test("gates call actions while disconnected without a header status", async () => {
  renderChat();
  fireEvent.click(await screen.findByRole("button", { name: "member" }));
  const callButton = screen.getByRole("button", {
    name: "Gọi thoại cho member",
  });
  expect(screen.queryByText("Đang kết nối lại")).not.toBeInTheDocument();
  expect(callButton).toBeDisabled();

  const onConnect = mockSocket.on.mock.calls.find(
    ([event]) => event === "connect",
  )[1];
  act(() => onConnect());
  expect(screen.queryByText("Đã kết nối")).not.toBeInTheDocument();
  expect(screen.queryByText("Đang kết nối lại")).not.toBeInTheDocument();
  expect(callButton).toBeEnabled();
});

test("shows contact presence and updates it from realtime events", async () => {
  const originalGet = api.get.getMockImplementation();
  let memberOnline = true;
  api.get.mockImplementation((path, options) =>
    path === "/api/v1/users"
      ? Promise.resolve({
          data: {
            data: [
              { userId: 9, userName: "member", isOnline: memberOnline },
              { userId: 10, userName: "second", isOnline: false },
            ],
          },
        })
      : originalGet(path, options),
  );

  renderChat();
  const member = await screen.findByRole("button", { name: "member" });
  const second = screen.getByRole("button", { name: "second" });
  const memberDot = member.querySelector(".absolute.rounded-full");
  const secondDot = second.querySelector(".absolute.rounded-full");
  const onConnect = mockSocket.on.mock.calls.find(
    ([event]) => event === "connect",
  )[1];
  act(() => onConnect());
  await waitFor(() => expect(memberDot).toHaveClass("bg-success"));
  expect(secondDot).toHaveClass("bg-muted/65");

  fireEvent.click(member);
  const conversation = screen.getByRole("region", { name: "Cuộc trò chuyện" });
  expect(within(conversation).getByText("Đang hoạt động")).toBeInTheDocument();

  memberOnline = false;
  const onPresenceChanged = mockSocket.on.mock.calls.find(
    ([event]) => event === "presenceChanged",
  )[1];
  act(() => onPresenceChanged({ userId: 9, isOnline: false }));
  await waitFor(() => expect(memberDot).toHaveClass("bg-muted/65"));
  expect(within(conversation).getByText("Không hoạt động")).toBeInTheDocument();
});

test("clears cached private data when socket refresh is rejected", async () => {
  refreshAccessToken.mockRejectedValue({ response: { status: 401 } });
  renderChat();
  queryClient.setQueryData(["conversation", 55], { privateMessage: "secret" });
  const onConnectError = mockSocket.on.mock.calls.find(
    ([event]) => event === "connect_error",
  )[1];

  await act(async () => {
    onConnectError({ data: { code: "ACCESS_TOKEN_EXPIRED" } });
  });

  expect(clearAccessToken).toHaveBeenCalled();
  expect(queryClient.getQueryData(["conversation", 55])).toBeUndefined();
});

test("restores a failed message to the original recipient", async () => {
  api.post.mockRejectedValue(new Error("network failure"));
  renderChat();
  fireEvent.click(await screen.findByRole("button", { name: "member" }));
  await screen.findByText("Tin nhắn của tôi");
  fireEvent.change(screen.getByLabelText("Tin nhắn mới"), {
    target: { value: "Thử lại" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Gửi tin nhắn" }));
  await waitFor(() =>
    expect(screen.getByLabelText("Tin nhắn mới")).toHaveValue("Thử lại"),
  );
});

test("stops audio tracks and closes the peer connection on unmount", async () => {
  mockSocket.emit.mockImplementation((event, _payload, ack) => {
    if (event === "callIceServers")
      ack({ ok: true, iceServers: [{ urls: "stun:stun.example.com" }] });
  });
  const track = { stop: vi.fn() };
  const stream = { getTracks: () => [track] };
  const getUserMedia = vi.fn().mockResolvedValue(stream);
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: { getUserMedia },
  });
  const connection = {
    addTrack: vi.fn(),
    close: vi.fn(),
    createOffer: vi.fn().mockResolvedValue({ type: "offer" }),
    setLocalDescription: vi.fn().mockResolvedValue(),
    signalingState: "stable",
  };
  global.RTCPeerConnection = vi.fn(function () {
    return connection;
  });

  const view = renderChat();
  const onAccepted = mockSocket.on.mock.calls.find(
    ([event]) => event === "callAccepted",
  )[1];
  await act(async () => {
    onAccepted({ from: 9, video: false, callId: "call-1" });
  });
  await waitFor(() => expect(getUserMedia).toHaveBeenCalled());
  view.unmount();
  expect(track.stop).toHaveBeenCalledTimes(1);
  expect(connection.close).toHaveBeenCalled();
});

test("holds an early offer until the callee finishes opening local media", async () => {
  let resolveMedia;
  const getUserMedia = vi.fn(
    () =>
      new Promise((resolve) => {
        resolveMedia = resolve;
      }),
  );
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: { getUserMedia },
  });
  const connection = {
    addTrack: vi.fn(),
    close: vi.fn(),
    signalingState: "stable",
    setRemoteDescription: vi.fn().mockResolvedValue(),
    createAnswer: vi.fn().mockResolvedValue({ type: "answer", sdp: "v=0" }),
    setLocalDescription: vi.fn().mockResolvedValue(),
  };
  global.RTCPeerConnection = vi.fn(function () {
    return connection;
  });
  global.RTCSessionDescription = vi.fn(function (value) {
    return value;
  });
  mockSocket.emit.mockImplementation((event, _payload, ack) => {
    if (event === "callAccepted") ack({ ok: true });
    if (event === "callIceServers")
      ack({ ok: true, iceServers: [{ urls: "stun:stun.example.com" }] });
  });

  const view = renderChat();
  const onIncoming = mockSocket.on.mock.calls.find(
    ([event]) => event === "videoCallRequest",
  )[1];
  act(() =>
    onIncoming({ from: 9, name: "member", video: false, callId: "call-1" }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Nghe máy" }));
  await waitFor(() => expect(getUserMedia).toHaveBeenCalled());

  const onOffer = mockSocket.on.mock.calls.find(
    ([event]) => event === "offer",
  )[1];
  act(() =>
    onOffer({ callId: "call-1", offer: { type: "offer", sdp: "v=0" } }),
  );
  await act(async () => {
    resolveMedia({ getTracks: () => [{ stop: vi.fn() }] });
  });
  await waitFor(() =>
    expect(connection.setRemoteDescription).toHaveBeenCalled(),
  );
  expect(mockSocket.emit).toHaveBeenCalledWith(
    "answer",
    expect.objectContaining({ callId: "call-1" }),
  );
  view.unmount();
});

test("shows the unread count beside the matching contact", async () => {
  api.get.mockImplementation((path) =>
    Promise.resolve({
      data: {
        data:
          path === "/api/v1/users"
            ? [{ userId: 9, userName: "member" }]
            : path === "/api/v1/conversations/unread-summary"
              ? [
                  {
                    conversationId: 55,
                    peerUserId: 9,
                    peerName: "member",
                    unreadCount: 2,
                    latestMessageAt: null,
                  },
                ]
              : { items: [], hasMore: false, nextCursor: null },
      },
    }),
  );

  renderChat();

  expect(await screen.findByLabelText("2 tin nhắn chưa đọc")).toHaveTextContent(
    "2",
  );
});

test("filters contacts locally while preserving the original contact list", async () => {
  const originalGet = api.get.getMockImplementation();
  api.get.mockImplementation((path, options) =>
    path === "/api/v1/users"
      ? Promise.resolve({
          data: {
            data: [
              { userId: 9, userName: "member" },
              { userId: 10, userName: "second" },
            ],
          },
        })
      : originalGet(path, options),
  );

  renderChat();
  await screen.findByRole("button", { name: "member" });
  const search = await screen.findByRole("searchbox", {
    name: "Tìm kiếm liên hệ",
  });
  fireEvent.change(search, { target: { value: "sec" } });

  expect(screen.getByRole("button", { name: "second" })).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "member" }),
  ).not.toBeInTheDocument();
  expect(api.get).toHaveBeenCalledWith("/api/v1/users");
});

test("marks the highest visible message read once after a short debounce", async () => {
  renderChat();
  fireEvent.click(await screen.findByRole("button", { name: /member/ }));
  await screen.findByText("Tin nhắn của bạn");

  const target = document.querySelector('[data-message-id="2"]');
  const observer = intersectionObservers.find((item) =>
    item.targets.includes(target),
  );
  expect(observer.options.root).toBe(
    screen.getByRole("log", { name: "Tin nhắn với member" }),
  );

  act(() => {
    observer.trigger(target);
    observer.trigger(target);
  });

  await waitFor(() => {
    expect(api.put).toHaveBeenCalledWith(
      "/api/v1/conversations/55/read-receipt",
      {
        upToMessageId: 2,
      },
    );
  });
  expect(
    api.put.mock.calls.filter(
      ([path]) => path === "/api/v1/conversations/55/read-receipt",
    ),
  ).toHaveLength(1);
});

test("shows seen state from read receipts in the message page", async () => {
  api.get.mockImplementation((path) =>
    Promise.resolve({
      data: {
        data:
          path === "/api/v1/users"
            ? [{ userId: 9, userName: "member" }]
            : path === "/api/v1/conversations/unread-summary"
              ? []
              : {
                  items: [
                    {
                      MessageId: 1,
                      ConversationId: 55,
                      SenderId: 7,
                      MessageText: "Tin nhắn của tôi",
                      readReceipts: [
                        { UserId: 9, readAt: "2026-01-02T03:04:05Z" },
                      ],
                    },
                    {
                      MessageId: 2,
                      ConversationId: 55,
                      SenderId: 9,
                      MessageText: "Tin nhắn của bạn",
                      readReceipts: [],
                    },
                  ],
                  hasMore: false,
                  nextCursor: null,
                },
      },
    }),
  );

  renderChat();
  fireEvent.click(await screen.findByRole("button", { name: /member/ }));

  expect(await screen.findByText("Đã xem")).toBeInTheDocument();
});

test("groups dated messages and leaves legacy null timestamps without a clock", async () => {
  const timestamp = new Date();
  timestamp.setHours(8, 5, 0, 0);
  api.get.mockImplementation((path) =>
    Promise.resolve({
      data: {
        data:
          path === "/api/v1/users"
            ? [{ userId: 9, userName: "member" }]
            : path === "/api/v1/conversations/unread-summary"
              ? []
              : {
                  items: [
                    {
                      MessageId: 1,
                      ConversationId: 55,
                      SenderId: 7,
                      MessageText: "Tin nhắn có giờ",
                      Timestamp: timestamp.toISOString(),
                      readReceipts: [],
                    },
                    {
                      MessageId: 2,
                      ConversationId: 55,
                      SenderId: 9,
                      MessageText: "Tin nhắn cũ",
                      Timestamp: null,
                      readReceipts: [],
                    },
                  ],
                  hasMore: false,
                  nextCursor: null,
                },
      },
    }),
  );

  renderChat();
  fireEvent.click(await screen.findByRole("button", { name: /member/ }));

  expect(
    await screen.findByRole("separator", { name: "Hôm nay" }),
  ).toBeInTheDocument();
  expect(screen.getByText("08:05")).toHaveAttribute(
    "dateTime",
    timestamp.toISOString(),
  );
  expect(
    screen.getByRole("separator", { name: "Không rõ thời gian" }),
  ).toBeInTheDocument();
  expect(screen.getByText("Tin nhắn cũ").parentElement).not.toHaveTextContent(
    /08:05/,
  );
});

test("only rounds the tail corner on the last message from a sender", async () => {
  const timestamp = new Date("2026-01-02T03:04:05Z").toISOString();
  api.get.mockImplementation((path) =>
    Promise.resolve({
      data: {
        data:
          path === "/api/v1/users"
            ? [{ userId: 9, userName: "member" }]
            : path === "/api/v1/conversations/unread-summary"
              ? []
              : {
                  items: [
                    {
                      MessageId: 1,
                      ConversationId: 55,
                      SenderId: 7,
                      MessageText: "Tin nhắn đầu",
                      Timestamp: timestamp,
                      readReceipts: [],
                    },
                    {
                      MessageId: 2,
                      ConversationId: 55,
                      SenderId: 7,
                      MessageText: "Tin nhắn cuối",
                      Timestamp: timestamp,
                      readReceipts: [],
                    },
                    {
                      MessageId: 3,
                      ConversationId: 55,
                      SenderId: 9,
                      MessageText: "Tin nhắn phản hồi",
                      Timestamp: timestamp,
                      readReceipts: [],
                    },
                  ],
                  hasMore: false,
                  nextCursor: null,
                },
      },
    }),
  );

  renderChat();
  fireEvent.click(await screen.findByRole("button", { name: "member" }));

  expect(await screen.findByText("Tin nhắn đầu")).not.toHaveClass(
    "rounded-br-md",
  );
  expect(screen.getByText("Tin nhắn cuối")).toHaveClass("rounded-br-md");
  expect(screen.getByText("Tin nhắn phản hồi")).toHaveClass("rounded-bl-md");
});

test("a selected group loads and sends through the group message API without call controls", async () => {
  renderChat("/chat?groupId=12");
  const input = await screen.findByPlaceholderText("Nhập tin nhắn...");
  const conversation = screen.getByRole("region", { name: "Cuộc trò chuyện" });
  expect(
    await within(conversation).findByText("Design team"),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Gọi thoại cho Design team" }),
  ).not.toBeInTheDocument();
  fireEvent.change(input, { target: { value: "hello group" } });
  fireEvent.click(screen.getByRole("button", { name: "Gửi tin nhắn" }));
  await waitFor(() =>
    expect(api.post).toHaveBeenCalledWith("/api/v1/groups/12/messages", {
      message: "hello group",
    }),
  );
});
