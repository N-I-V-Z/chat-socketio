import { useCallback, useRef } from "react";

function useCallMedia({
  socket,
  receiverIdRef,
  callIdRef,
  setCallHasVideo,
  setCalling,
  setIsCallModalVisible,
  toast,
}) {
  const localVideoRef = useRef(null);
  const remoteVideoRef = useRef(null);
  const remoteAudioRef = useRef(null);
  const localStreamRef = useRef(null);
  const peerConnectionRef = useRef(null);
  const iceCandidateQueueRef = useRef([]);
  const callGenerationRef = useRef(0);
  const connectionTimerRef = useRef(null);
  const disconnectTimerRef = useRef(null);

  const clearConnectionTimers = useCallback(() => {
    clearTimeout(connectionTimerRef.current);
    clearTimeout(disconnectTimerRef.current);
    connectionTimerRef.current = null;
    disconnectTimerRef.current = null;
  }, []);

  const stopLocalMedia = useCallback(() => {
    callGenerationRef.current += 1;
    clearConnectionTimers();
    localStreamRef.current?.getTracks().forEach((track) => track.stop());
    localStreamRef.current = null;
    for (const mediaRef of [localVideoRef, remoteVideoRef, remoteAudioRef]) {
      if (mediaRef.current) mediaRef.current.srcObject = null;
    }
  }, [clearConnectionTimers]);

  const closePeerConnection = useCallback(() => {
    clearConnectionTimers();
    peerConnectionRef.current?.close();
    peerConnectionRef.current = null;
  }, [clearConnectionTimers]);

  const requestIceServers = useCallback(
    () =>
      new Promise((resolve, reject) => {
        const callId = callIdRef.current;
        if (!callId) {
          reject(new Error("CALL_UNAVAILABLE"));
          return;
        }
        const timer = setTimeout(
          () => reject(new Error("ICE_CONFIG_TIMEOUT")),
          5000,
        );
        socket.emit("callIceServers", { callId }, (reply) => {
          clearTimeout(timer);
          if (!reply?.ok || !Array.isArray(reply.iceServers)) {
            reject(new Error(reply?.code || "ICE_CONFIG_UNAVAILABLE"));
            return;
          }
          resolve(reply.iceServers);
        });
      }),
    [callIdRef, socket],
  );

  const addIceCandidateSafely = useCallback(async (connection, candidate) => {
    try {
      if (connection.remoteDescription?.type) {
        await connection.addIceCandidate(new RTCIceCandidate(candidate));
      } else {
        iceCandidateQueueRef.current.push(candidate);
      }
    } catch (error) {
      console.error("Could not add the ICE candidate", error);
    }
  }, []);

  const flushIceCandidateQueue = useCallback(async (connection) => {
    while (iceCandidateQueueRef.current.length > 0) {
      const candidate = iceCandidateQueueRef.current.shift();
      try {
        await connection.addIceCandidate(new RTCIceCandidate(candidate));
      } catch (error) {
        console.error("Could not add queued ICE candidate", error);
      }
    }
  }, []);

  const initializePeerConnection = useCallback(
    async (video, shouldCreateOffer = false) => {
      const generation = ++callGenerationRef.current;
      setCallHasVideo(Boolean(video));
      iceCandidateQueueRef.current = [];
      closePeerConnection();
      let connection;
      const abortSetup = (message) => {
        if (callIdRef.current)
          socket.emit("callEnded", {
            to: receiverIdRef.current,
            callId: callIdRef.current,
          });
        callIdRef.current = null;
        closePeerConnection();
        stopLocalMedia();
        setCalling(false);
        setIsCallModalVisible(false);
        toast(message, "error");
      };
      try {
        const iceServers = await requestIceServers();
        if (generation !== callGenerationRef.current) return null;
        connection = new RTCPeerConnection({ iceServers });
      } catch (error) {
        if (generation !== callGenerationRef.current) return null;
        abortSetup(
          error.message === "TURN_UNAVAILABLE"
            ? "Máy chủ TURN chưa được cấu hình đúng. Vui lòng thử lại sau."
            : "Không thể lấy cấu hình kết nối cuộc gọi. Vui lòng thử lại.",
        );
        return null;
      }
      const startedAt = Date.now();
      let outcomeReported = false;
      let failureHandled = false;
      const reportOutcome = (outcome, afterReport) => {
        if (outcomeReported || !callIdRef.current) {
          afterReport?.();
          return;
        }
        outcomeReported = true;
        const payload = {
          callId: callIdRef.current,
          outcome,
          elapsedMs: Math.min(60000, Date.now() - startedAt),
        };
        if (!afterReport) {
          socket.emit("callConnectionOutcome", payload);
          return;
        }
        let completed = false;
        const finish = () => {
          if (completed) return;
          completed = true;
          clearTimeout(timer);
          if (generation === callGenerationRef.current) afterReport();
        };
        const timer = setTimeout(finish, 1000);
        socket.emit("callConnectionOutcome", payload, finish);
      };
      const failConnection = () => {
        if (generation !== callGenerationRef.current || failureHandled) return;
        failureHandled = true;
        reportOutcome("failed", () =>
          abortSetup(
            "Không thể kết nối cuộc gọi. Hãy kiểm tra mạng và thử lại.",
          ),
        );
      };
      connection.onconnectionstatechange = () => {
        if (generation !== callGenerationRef.current) return;
        if (connection.connectionState === "connected") {
          clearConnectionTimers();
          reportOutcome("connected");
        } else if (connection.connectionState === "failed") {
          failConnection();
        } else if (connection.connectionState === "disconnected") {
          clearTimeout(disconnectTimerRef.current);
          disconnectTimerRef.current = setTimeout(failConnection, 10000);
        }
      };
      connection.oniceconnectionstatechange = () => {
        if (connection.iceConnectionState === "failed") failConnection();
      };
      connection.onicecandidate = (event) => {
        if (event.candidate) {
          socket.emit("ice-candidate", {
            iceCandidate: event.candidate,
            to: receiverIdRef.current,
            callId: callIdRef.current,
          });
        }
      };
      connection.ontrack = (event) => {
        const mediaElement = video
          ? remoteVideoRef.current
          : remoteAudioRef.current;
        if (mediaElement) mediaElement.srcObject = event.streams[0];
      };

      let mediaReady = false;
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: video ?? false,
          audio: true,
        });
        if (generation !== callGenerationRef.current) {
          stream.getTracks().forEach((track) => track.stop());
          connection.close();
          return null;
        }
        localStreamRef.current = stream;
        mediaReady = true;
        if (localVideoRef.current) localVideoRef.current.srcObject = stream;
        stream.getTracks().forEach((track) => {
          if (connection.signalingState !== "closed") {
            connection.addTrack(track, stream);
          }
        });
        peerConnectionRef.current = connection;
        connectionTimerRef.current = setTimeout(failConnection, 30000);

        if (shouldCreateOffer) {
          const offer = await connection.createOffer();
          await connection.setLocalDescription(offer);
          if (generation !== callGenerationRef.current) return null;
          socket.emit("offer", {
            offer,
            to: receiverIdRef.current,
            callId: callIdRef.current,
          });
        }
        return connection;
      } catch (error) {
        connection.close();
        if (generation !== callGenerationRef.current) return null;
        clearConnectionTimers();
        const message =
          error.name === "NotAllowedError"
            ? "Vui lòng cấp quyền dùng micro hoặc camera để gọi."
            : error.name === "NotFoundError"
              ? "Không tìm thấy micro hoặc camera để gọi."
              : mediaReady
                ? "Không thể thiết lập cuộc gọi. Vui lòng thử lại."
                : "Không thể truy cập micro hoặc camera.";
        if (mediaReady) reportOutcome("failed", () => abortSetup(message));
        else abortSetup(message);
        return null;
      }
    },
    [
      callIdRef,
      closePeerConnection,
      clearConnectionTimers,
      requestIceServers,
      receiverIdRef,
      setCallHasVideo,
      setCalling,
      setIsCallModalVisible,
      socket,
      stopLocalMedia,
      toast,
    ],
  );

  return {
    localVideoRef,
    remoteVideoRef,
    remoteAudioRef,
    peerConnectionRef,
    stopLocalMedia,
    closePeerConnection,
    initializePeerConnection,
    addIceCandidateSafely,
    flushIceCandidateQueue,
  };
}

export default useCallMedia;
