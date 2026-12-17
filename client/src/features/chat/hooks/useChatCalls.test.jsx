import { act, renderHook } from "@testing-library/react";
import useChatCalls from "./useChatCalls";

const mockMedia = {
  localVideoRef: { current: null }, remoteVideoRef: { current: null }, remoteAudioRef: { current: null },
  peerConnectionRef: { current: null }, stopLocalMedia: jest.fn(), closePeerConnection: jest.fn(),
  initializePeerConnection: jest.fn(), addIceCandidateSafely: jest.fn(), flushIceCandidateQueue: jest.fn(),
};
jest.mock("./useCallMedia", () => () => mockMedia);

test("incoming call follows its caller across a peer switch and cleans up listeners", () => {
  jest.useFakeTimers();
  const listeners = new Map();
  const socket = {
    connected: true,
    on: jest.fn((event, handler) => listeners.set(event, handler)),
    off: jest.fn((event) => listeners.delete(event)),
    emit: jest.fn(),
  };
  const receiverIdRef = { current: "2" };
  const onPeerSelected = jest.fn();
  const { result, unmount } = renderHook(() => useChatCalls({ socket, receiverIdRef, toast: jest.fn(), onPeerSelected }));
  act(() => listeners.get("videoCallRequest")({ from: "4", video: true, callId: "call-1" }));
  receiverIdRef.current = "3";
  act(() => result.current.acceptIncomingCall());
  expect(onPeerSelected).toHaveBeenCalledWith("4");
  expect(socket.emit).toHaveBeenCalledWith("callAccepted", { to: "4", callId: "call-1" }, expect.any(Function));
  unmount();
  expect(listeners.size).toBe(0);
  jest.runOnlyPendingTimers();
  jest.useRealTimers();
});

test("ring timeout ends the call with the originally requested peer", () => {
  jest.useFakeTimers();
  const socket = {
    connected: true,
    on: jest.fn(),
    off: jest.fn(),
    emit: jest.fn((event, _payload, callback) => {
      if (event === "videoCallRequest") callback({ ok: true, callId: "call-1" });
    }),
  };
  const receiverIdRef = { current: "2" };
  const toast = jest.fn();
  const onPeerSelected = jest.fn();
  const { result, unmount } = renderHook(() =>
    useChatCalls({ socket, receiverIdRef, toast, onPeerSelected }),
  );
  act(() => result.current.requestCall(false));
  receiverIdRef.current = "3";
  act(() => jest.advanceTimersByTime(60000));
  expect(socket.emit).toHaveBeenCalledWith("callEnded", { to: "2", callId: "call-1" });
  unmount();
  jest.useRealTimers();
});
