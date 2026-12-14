import { act, renderHook } from "@testing-library/react";
import useCallMedia from "./useCallMedia";

test("uses call-scoped ICE servers and explains a failed connection", async () => {
  const track = { stop: jest.fn() };
  const stream = { getTracks: () => [track] };
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: { getUserMedia: jest.fn().mockResolvedValue(stream) },
  });
  const connection = {
    addTrack: jest.fn(),
    close: jest.fn(),
    signalingState: "stable",
    connectionState: "connecting",
  };
  global.RTCPeerConnection = jest.fn(() => connection);
  const socket = {
    emit: jest.fn((event, _payload, ack) => {
      if (event === "callIceServers")
        ack({
          ok: true,
          iceServers: [
            {
              urls: ["turn:turn.example.com:3478"],
              username: "exp:7",
              credential: "temporary",
            },
          ],
        });
      if (event === "callConnectionOutcome") ack({ ok: true });
    }),
  };
  const callIdRef = { current: "call-1" };
  const receiverIdRef = { current: 9 };
  const toast = jest.fn();
  const props = {
    socket,
    callIdRef,
    receiverIdRef,
    setCallHasVideo: jest.fn(),
    setCalling: jest.fn(),
    setIsCallModalVisible: jest.fn(),
    toast,
  };
  const { result } = renderHook(() => useCallMedia(props));
  await act(async () => {
    await result.current.initializePeerConnection(false);
  });
  expect(global.RTCPeerConnection).toHaveBeenCalledWith({
    iceServers: [
      {
        urls: ["turn:turn.example.com:3478"],
        username: "exp:7",
        credential: "temporary",
      },
    ],
  });

  connection.connectionState = "failed";
  act(() => connection.onconnectionstatechange());
  expect(socket.emit).toHaveBeenCalledWith(
    "callConnectionOutcome",
    expect.objectContaining({ callId: "call-1", outcome: "failed" }),
    expect.any(Function),
  );
  expect(socket.emit).toHaveBeenCalledWith("callEnded", {
    callId: "call-1",
    to: 9,
  });
  expect(track.stop).toHaveBeenCalledTimes(1);
  expect(toast).toHaveBeenCalledWith(
    "Không thể kết nối cuộc gọi. Hãy kiểm tra mạng và thử lại.",
    "error",
  );
});

test("reports a connected call once and tolerates a brief network interruption", async () => {
  jest.useFakeTimers();
  const stream = { getTracks: () => [{ stop: jest.fn() }] };
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: { getUserMedia: jest.fn().mockResolvedValue(stream) },
  });
  const connection = {
    addTrack: jest.fn(),
    close: jest.fn(),
    signalingState: "stable",
    connectionState: "connecting",
  };
  global.RTCPeerConnection = jest.fn(() => connection);
  const socket = {
    emit: jest.fn((event, _payload, ack) => {
      if (event === "callIceServers")
        ack({ ok: true, iceServers: [{ urls: "stun:stun.example.com" }] });
    }),
  };
  const props = {
    socket,
    callIdRef: { current: "call-2" },
    receiverIdRef: { current: 9 },
    setCallHasVideo: jest.fn(),
    setCalling: jest.fn(),
    setIsCallModalVisible: jest.fn(),
    toast: jest.fn(),
  };
  try {
    const { result } = renderHook(() => useCallMedia(props));
    await act(async () => {
      await result.current.initializePeerConnection(false);
    });
    connection.connectionState = "connected";
    act(() => connection.onconnectionstatechange());
    connection.connectionState = "disconnected";
    act(() => connection.onconnectionstatechange());
    connection.connectionState = "connected";
    act(() => connection.onconnectionstatechange());
    act(() => jest.advanceTimersByTime(10_000));
    expect(
      socket.emit.mock.calls.filter(
        ([event]) => event === "callConnectionOutcome",
      ),
    ).toHaveLength(1);
    expect(socket.emit).not.toHaveBeenCalledWith(
      "callEnded",
      expect.anything(),
    );
    expect(props.toast).not.toHaveBeenCalled();
    result.current.closePeerConnection();
    result.current.stopLocalMedia();
  } finally {
    jest.useRealTimers();
  }
});
