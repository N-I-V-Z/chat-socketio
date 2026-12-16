import { act, renderHook } from "@testing-library/react";
import useChatCalls from "./useChatCalls";

jest.mock("./useCallMedia", () => () => ({
  localVideoRef: { current: null }, remoteVideoRef: { current: null }, remoteAudioRef: { current: null },
  peerConnectionRef: { current: null }, stopLocalMedia: jest.fn(), closePeerConnection: jest.fn(),
  initializePeerConnection: jest.fn(), addIceCandidateSafely: jest.fn(), flushIceCandidateQueue: jest.fn(),
}));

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
