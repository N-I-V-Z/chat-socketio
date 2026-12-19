import { act, renderHook } from "@testing-library/react";
import useChatRealtimeMessages from "./useChatRealtimeMessages";

vi.mock("../utils/chatQueryCache", () => ({
  appendSocketMessage: vi.fn(),
  applyConversationRead: vi.fn(),
  applyMessageChange: vi.fn(),
}));

test("unsending the only unread incoming message refreshes unread summary", () => {
  const listeners = new Map();
  const socket = {
    on: vi.fn((event, listener) => listeners.set(event, listener)),
    off: vi.fn((event) => listeners.delete(event)),
  };
  const queryClient = {
    invalidateQueries: vi.fn(),
    setQueryData: vi.fn(),
  };
  const { unmount } = renderHook(() =>
    useChatRealtimeMessages({
      socket,
      queryClient,
      currentUserIdRef: { current: 7 },
    }),
  );

  act(() =>
    listeners.get("messageChanged")({
      messageId: 18,
      conversationId: 55,
      senderId: 9,
      receiverId: 7,
      deletedAt: "2026-12-15T10:00:00Z",
      revision: 2,
    }),
  );

  expect(queryClient.invalidateQueries).toHaveBeenCalledWith({
    queryKey: ["conversation-unread", 7],
  });
  unmount();
});

test("an incoming message refreshes contact preferences so archived chat reappears", () => {
  const listeners = new Map();
  const socket = {
    on: (event, listener) => listeners.set(event, listener),
    off: vi.fn(),
  };
  const queryClient = { invalidateQueries: vi.fn(), setQueryData: vi.fn() };
  const { unmount } = renderHook(() =>
    useChatRealtimeMessages({
      socket,
      queryClient,
      currentUserIdRef: { current: 7 },
    }),
  );
  act(() =>
    listeners.get("receiveMessage")({
      senderId: 9,
      receiverId: 7,
      conversationId: 55,
      messageId: 18,
    }),
  );
  expect(queryClient.invalidateQueries).toHaveBeenCalledWith({
    queryKey: ["chat-users", 7],
  });
  unmount();
});
