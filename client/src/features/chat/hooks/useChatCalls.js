import { useCallback, useEffect, useRef, useState } from "react";
import useCallMedia from "./useCallMedia";

const useChatCalls = ({ socket, receiverIdRef, toast, onPeerSelected }) => {
  const [isCallModalVisible, setIsCallModalVisible] = useState(false);
  const [calling, setCalling] = useState(false);
  const [callHasVideo, setCallHasVideo] = useState(false);
  const [incomingCall, setIncomingCall] = useState(null);
  const callIdRef = useRef(null);
  const ringTimerRef = useRef(null);
  const incomingTimerRef = useRef(null);
  const pendingOfferRef = useRef(null);
  const applyOfferRef = useRef(null);

  const {
    localVideoRef,
    remoteVideoRef,
    remoteAudioRef,
    peerConnectionRef,
    stopLocalMedia,
    closePeerConnection,
    initializePeerConnection,
    addIceCandidateSafely,
    flushIceCandidateQueue,
  } = useCallMedia({
    socket,
    receiverIdRef,
    callIdRef,
    setCallHasVideo,
    setCalling,
    setIsCallModalVisible,
    toast,
  });

  const handleAcceptCall = useCallback(
    async (from, video, callId) => {
      callIdRef.current = callId;
      onPeerSelected(from);
      setIsCallModalVisible(true);

      socket.emit("callAccepted", { to: from, callId }, async (reply) => {
        if (callIdRef.current !== callId) return;
        if (!reply?.ok) {
          callIdRef.current = null;
          setIsCallModalVisible(false);
          toast("Cuộc gọi đã hết hạn hoặc không còn khả dụng.", "error");
          return;
        }
        const connection = await initializePeerConnection(video, false);
        const pending = pendingOfferRef.current;
        if (connection && pending?.callId === callId) {
          pendingOfferRef.current = null;
          await applyOfferRef.current?.(connection, pending.offer);
        }
      });
    },
    [initializePeerConnection, socket, toast, onPeerSelected],
  );

  // useEffect đăng ký sự kiện socket giờ đây chỉ chạy một lần duy nhất khi mount
  useEffect(() => {
    const listeners = [];
    const register = (event, handler) => {
      socket.on(event, handler);
      listeners.push([event, handler]);
    };
    register("videoCallRequest", (request) => {
      clearTimeout(incomingTimerRef.current);
      setIncomingCall(request);
      incomingTimerRef.current = setTimeout(() => setIncomingCall(null), 60000);
    });

    // Khi đối phương bấm chấp nhận cuộc gọi -> Bên gọi (Caller) bắt đầu khởi tạo PeerConnection và gửi Offer
    register("callAccepted", ({ from, video, callId }) => {
      if (callIdRef.current && callIdRef.current !== callId) return;
      clearTimeout(ringTimerRef.current);
      callIdRef.current = callId;
      onPeerSelected(from);
      setCalling(false);
      setIsCallModalVisible(true);
      initializePeerConnection(video, true);
    });

    register("callRejected", ({ callId }) => {
      if (callIdRef.current !== callId) return;
      clearTimeout(ringTimerRef.current);
      callIdRef.current = null;
      toast("Cuộc gọi đã bị từ chối.", "info");
      setCalling(false);
    });

    register("callEnded", ({ callId }) => {
      if (callIdRef.current !== callId) return;
      pendingOfferRef.current = null;
      clearTimeout(ringTimerRef.current);
      clearTimeout(incomingTimerRef.current);
      callIdRef.current = null;
      setIsCallModalVisible(false);
      setCalling(false);
      closePeerConnection();
      stopLocalMedia();
      setCallHasVideo(false);
      toast("Cuộc gọi đã kết thúc.", "info");
    });

    const abortSignaling = () => {
      if (callIdRef.current)
        socket.emit("callEnded", {
          to: receiverIdRef.current,
          callId: callIdRef.current,
        });
      callIdRef.current = null;
      pendingOfferRef.current = null;
      closePeerConnection();
      stopLocalMedia();
      setIsCallModalVisible(false);
      toast("Không thể thiết lập cuộc gọi. Vui lòng thử lại.", "error");
    };
    const applyOffer = async (activePeerConnection, offer) => {
      try {
        if (activePeerConnection.signalingState === "stable") {
          await activePeerConnection.setRemoteDescription(
            new RTCSessionDescription(offer),
          );

          await flushIceCandidateQueue(activePeerConnection);

          const answer = await activePeerConnection.createAnswer();
          await activePeerConnection.setLocalDescription(answer);
          socket.emit("answer", {
            answer,
            to: receiverIdRef.current,
            callId: callIdRef.current,
          });
        } else {
          console.warn(
            "Bỏ qua offer vì peer connection không ở trạng thái stable:",
            activePeerConnection.signalingState,
          );
        }
      } catch (error) {
        console.error("Could not accept the call offer", error);
        abortSignaling();
      }
    };
    applyOfferRef.current = applyOffer;
    register("offer", ({ offer, callId }) => {
      if (callIdRef.current !== callId) return;
      const activePeerConnection = peerConnectionRef.current;
      if (!activePeerConnection) {
        pendingOfferRef.current = { offer, callId };
        return;
      }
      void applyOffer(activePeerConnection, offer);
    });

    register("answer", async ({ answer }) => {
      const activePeerConnection = peerConnectionRef.current;
      if (!activePeerConnection) return;

      try {
        if (activePeerConnection.signalingState === "have-local-offer") {
          await activePeerConnection.setRemoteDescription(
            new RTCSessionDescription(answer),
          );

          await flushIceCandidateQueue(activePeerConnection);
        } else {
          console.warn(
            "Bỏ qua answer vì peer connection đang ở trạng thái:",
            activePeerConnection.signalingState,
          );
        }
      } catch (error) {
        console.error("Could not apply the call answer", error);
        abortSignaling();
      }
    });

    register("ice-candidate", async (candidate) => {
      const activePeerConnection = peerConnectionRef.current;
      if (!activePeerConnection || !candidate.iceCandidate) return;
      await addIceCandidateSafely(activePeerConnection, candidate.iceCandidate);
    });

    return () => {
      clearTimeout(ringTimerRef.current);
      clearTimeout(incomingTimerRef.current);
      pendingOfferRef.current = null;
      applyOfferRef.current = null;
      closePeerConnection();
      stopLocalMedia();
      listeners.forEach(([event, handler]) => socket.off(event, handler));
    };
  }, [
    addIceCandidateSafely,
    closePeerConnection,
    flushIceCandidateQueue,
    initializePeerConnection,
    onPeerSelected,
    peerConnectionRef,
    receiverIdRef,
    socket,
    stopLocalMedia,
    toast,
  ]);

  useEffect(() => {
    if (!isCallModalVisible) return undefined;
    const timer = setInterval(() => {
      if (!callIdRef.current) return;
      socket.emit("callHeartbeat", { callId: callIdRef.current }, (reply) => {
        if (reply?.ok) return;
        callIdRef.current = null;
        closePeerConnection();
        stopLocalMedia();
        setIsCallModalVisible(false);
        toast("Kết nối cuộc gọi đã kết thúc.", "error");
      });
    }, 20000);
    return () => clearInterval(timer);
  }, [closePeerConnection, isCallModalVisible, socket, stopLocalMedia, toast]);

  const requestCall = useCallback(
    (video) => {
      if (!socket.connected) {
        toast("Đang kết nối lại. Vui lòng thử gọi sau.", "info");
        return;
      }
      const targetPeerId = receiverIdRef.current;
      clearTimeout(ringTimerRef.current);
      ringTimerRef.current = setTimeout(() => {
        if (callIdRef.current)
          socket.emit("callEnded", {
            to: targetPeerId,
            callId: callIdRef.current,
          });
        callIdRef.current = null;
        setCalling(false);
        toast("Không có phản hồi từ người nhận.", "info");
      }, 60000);
      socket.emit(
        "videoCallRequest",
        {
          to: targetPeerId,
          video,
        },
        (result) => {
          if (result?.ok) callIdRef.current = result.callId;
          else {
            clearTimeout(ringTimerRef.current);
            setCalling(false);
            toast("Không thể bắt đầu cuộc gọi.", "error");
          }
        },
      );
      setCalling(true);
    },
    [receiverIdRef, socket, toast],
  );

  const handleCallCancel = useCallback(() => {
    pendingOfferRef.current = null;
    clearTimeout(ringTimerRef.current);
    setIsCallModalVisible(false);
    closePeerConnection();
    stopLocalMedia();
    setCallHasVideo(false);
    if (callIdRef.current)
      socket.emit("callEnded", { to: receiverIdRef.current, callId: callIdRef.current });
    callIdRef.current = null;
  }, [closePeerConnection, receiverIdRef, socket, stopLocalMedia]);

  const handleCallingCancel = useCallback(() => {
    pendingOfferRef.current = null;
    clearTimeout(ringTimerRef.current);
    if (callIdRef.current)
      socket.emit("callEnded", { to: receiverIdRef.current, callId: callIdRef.current });
    callIdRef.current = null;
    closePeerConnection();
    stopLocalMedia();
    setCalling(false);
    setIsCallModalVisible(false);
    setCallHasVideo(false);
  }, [closePeerConnection, receiverIdRef, socket, stopLocalMedia]);

  const acceptIncomingCall = useCallback(() => {
    if (!incomingCall) return;
    clearTimeout(incomingTimerRef.current);
    handleAcceptCall(
      incomingCall.from,
      incomingCall.video,
      incomingCall.callId,
    );
    setIncomingCall(null);
  }, [handleAcceptCall, incomingCall]);

  const rejectIncomingCall = useCallback(() => {
    if (incomingCall) {
      clearTimeout(incomingTimerRef.current);
      socket.emit("callRejected", {
        to: incomingCall.from,
        callId: incomingCall.callId,
      });
      setIncomingCall(null);
    }
  }, [incomingCall, socket]);

  return {
    localVideoRef, remoteVideoRef, remoteAudioRef, isCallModalVisible,
    calling, callHasVideo, incomingCall, requestCall, handleCallCancel,
    handleCallingCancel, acceptIncomingCall, rejectIncomingCall,
  };
};

export default useChatCalls;
