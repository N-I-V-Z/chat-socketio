import { act, renderHook, waitFor } from "@testing-library/react";
import useChatSocketConnection from "./useChatSocketConnection";
import { syncCachedConversations } from "./syncCachedConversations";

vi.mock("react-redux", () => {
  const dispatch = vi.fn();
  return { useDispatch: () => dispatch };
});
vi.mock("react-router-dom", () => {
  const navigate = vi.fn();
  return { useNavigate: () => navigate };
});
vi.mock("./syncCachedConversations", () => ({
  syncCachedConversations: vi.fn(),
  cachedMessageCursors: vi.fn(() => new Map([[8, 10]])),
}));

function socket() {
  const listeners = new Map();
  return {
    connected: false,
    on: vi.fn((event, callback) => listeners.set(event, callback)),
    off: vi.fn((event) => listeners.delete(event)),
    connect: vi.fn(),
    disconnect: vi.fn(),
    fire(event, ...args) {
      listeners.get(event)?.(...args);
    },
  };
}

test("syncs only after reconnect and aborts pending work on disconnect", async () => {
  const chatSocket = socket();
  const queryClient = {
    invalidateQueries: vi.fn(),
    setQueryData: vi.fn(),
    removeQueries: vi.fn(),
  };
  const toast = vi.fn();
  syncCachedConversations.mockImplementation(() => new Promise(() => {}));
  const { unmount } = renderHook(() =>
    useChatSocketConnection({
      socket: chatSocket,
      currentUserId: 7,
      queryClient,
      toast,
    }),
  );
  act(() => chatSocket.fire("connect"));
  expect(queryClient.setQueryData).toHaveBeenCalledWith(
    ["notification-refresh", 7],
    expect.any(Function),
  );
  expect(syncCachedConversations).not.toHaveBeenCalled();
  act(() => chatSocket.fire("disconnect", "transport close"));
  act(() => chatSocket.fire("connect"));
  await waitFor(() => expect(syncCachedConversations).toHaveBeenCalledTimes(1));
  const signal = syncCachedConversations.mock.calls[0][1];
  expect(signal.aborted).toBe(false);
  expect(syncCachedConversations.mock.calls[0].length).toBe(3);
  expect(syncCachedConversations.mock.calls[0][2]).toMatchObject({
    resetOnReconnect: false,
  });
  act(() => chatSocket.fire("disconnect", "transport close"));
  expect(signal.aborted).toBe(true);
  act(() => chatSocket.fire("connect"));
  expect(syncCachedConversations.mock.calls[1][2].resetOnReconnect).toBe(true);
  unmount();
  expect(queryClient.removeQueries).toHaveBeenCalledWith({
    queryKey: ["conversation"],
  });
});

afterEach(() => syncCachedConversations.mockReset());
