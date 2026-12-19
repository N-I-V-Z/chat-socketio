import { act, renderHook } from "@testing-library/react";
import useChatCalls from "./useChatCalls";

const mockMedia = {
  localVideoRef: { current: null },
  remoteVideoRef: { current: null },
  remoteAudioRef: { current: null },
  peerConnectionRef: { current: null },
  stopLocalMedia: vi.fn(),
  closePeerConnection: vi.fn(),
  initializePeerConnection: vi.fn(),
  addIceCandidateSafely: vi.fn(),
  flushIceCandidateQueue: vi.fn(),
};
vi.mock("./useCallMedia", () => ({ default: () => mockMedia }));

test("incoming call follows its caller across a peer switch and cleans up listeners", () => {
  vi.useFakeTimers();
  const listeners = new Map();
  const socket = {
    connected: true,
    on: vi.fn((event, handler) => listeners.set(event, handler)),
    off: vi.fn((event) => listeners.delete(event)),
    emit: vi.fn(),
  };
  const receiverIdRef = { current: "2" };
  const onPeerSelected = vi.fn();
  const { result, unmount } = renderHook(() =>
    useChatCalls({ socket, receiverIdRef, toast: vi.fn(), onPeerSelected }),
  );
  act(() =>
    listeners.get("videoCallRequest")({
      from: "4",
      video: true,
      callId: "call-1",
    }),
  );
  receiverIdRef.current = "3";
  act(() => result.current.acceptIncomingCall());
  expect(onPeerSelected).toHaveBeenCalledWith("4");
  expect(socket.emit).toHaveBeenCalledWith(
    "callAccepted",
    { to: "4", callId: "call-1" },
    expect.any(Function),
  );
  unmount();
  expect(listeners.size).toBe(0);
  vi.runOnlyPendingTimers();
  vi.useRealTimers();
});

test("ring timeout ends the call with the originally requested peer", () => {
  vi.useFakeTimers();
  const socket = {
    connected: true,
    on: vi.fn(),
    off: vi.fn(),
    emit: vi.fn((event, _payload, callback) => {
      if (event === "videoCallRequest")
        callback({ ok: true, callId: "call-1" });
    }),
  };
  const receiverIdRef = { current: "2" };
  const toast = vi.fn();
  const onPeerSelected = vi.fn();
  const { result, unmount } = renderHook(() =>
    useChatCalls({ socket, receiverIdRef, toast, onPeerSelected }),
  );
  act(() => result.current.requestCall(false));
  receiverIdRef.current = "3";
  act(() => vi.advanceTimersByTime(60000));
  expect(socket.emit).toHaveBeenCalledWith("callEnded", {
    to: "2",
    callId: "call-1",
  });
  unmount();
  vi.useRealTimers();
});
