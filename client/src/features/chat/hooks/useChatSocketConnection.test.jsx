import { act, renderHook, waitFor } from "@testing-library/react";
import useChatSocketConnection from "./useChatSocketConnection";
import { syncCachedConversations } from "./syncCachedConversations";

jest.mock("react-redux", () => {
  const dispatch = jest.fn();
  return { useDispatch: () => dispatch };
});
jest.mock("react-router-dom", () => {
  const navigate = jest.fn();
  return { useNavigate: () => navigate };
});
jest.mock("./syncCachedConversations", () => ({
  syncCachedConversations: jest.fn(),
  cachedMessageCursors: jest.fn(() => new Map([[8, 10]])),
}));

function socket() {
  const listeners = new Map();
  return {
    connected: false,
    on: jest.fn((event, callback) => listeners.set(event, callback)),
    off: jest.fn((event) => listeners.delete(event)),
    connect: jest.fn(),
    disconnect: jest.fn(),
    fire(event, ...args) {
      listeners.get(event)?.(...args);
    },
  };
}

test("syncs only after reconnect and aborts pending work on disconnect", async () => {
  const chatSocket = socket();
  const queryClient = {
    invalidateQueries: jest.fn(),
    setQueryData: jest.fn(),
    removeQueries: jest.fn(),
  };
  const toast = jest.fn();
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
