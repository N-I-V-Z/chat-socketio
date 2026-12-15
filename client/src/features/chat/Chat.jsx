import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useSelector } from "react-redux";
import { useSearchParams } from "react-router-dom";
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import io from "socket.io-client";
import config from "../../shared/config/config";
import { getAccessToken } from "../../shared/api/client";
import {
  getConversationMessages,
  getDirectConversation,
  getUnreadSummary,
  listChatUsers,
  sendConversationMessage,
  uploadConversationAttachment,
  listConversationAttachmentUploads,
  getAttachmentUpload,
  cancelAttachmentUpload,
  attachmentContentType,
  discardConversationAttachment,
} from "./api";
import { queryKeys } from "../../shared/api/queryKeys";
import { appendConversationMessage } from "./utils/chatQueryCache";
import { groupMessagesByDay } from "./utils/messageDateFormat";
import ChatConversation from "./components/ChatConversation";
import ChatSidebar from "./components/ChatSidebar";
import CallDialogs from "./components/CallDialogs";
import useReadReceipts from "./hooks/useReadReceipts";
import useCallMedia from "./hooks/useCallMedia";
import useChatSocketConnection from "./hooks/useChatSocketConnection";
import useChatRealtimeMessages from "./hooks/useChatRealtimeMessages";
import { useToast } from "../../shared/ui/ToastProvider";

const EMPTY_MESSAGES = [];
const EMPTY_USERS = [];
const SCROLL_EDGE_PX = 72;
const BOTTOM_THRESHOLD_PX = 96;

const Chat = () => {
  const [searchParams] = useSearchParams();
  const notificationPeerId = Number(searchParams.get("userId"));
  const queryClient = useQueryClient();
  const toast = useToast();
  const socket = useMemo(
    () =>
      io(config.API_ROOT, {
        autoConnect: false,
        auth: (callback) => callback({ token: getAccessToken() }),
      }),
    [],
  );
  const [receiverId, setReceiverId] = useState("");
  const [isMobileConversationOpen, setIsMobileConversationOpen] =
    useState(false);
  useEffect(() => {
    if (!Number.isSafeInteger(notificationPeerId) || notificationPeerId < 1)
      return;
    setReceiverId(String(notificationPeerId));
    setIsMobileConversationOpen(true);
  }, [notificationPeerId]);
  const draftsRef = useRef({});
  const [attachmentsByPeer, setAttachmentsByPeer] = useState({});
  const retryFileMessageRef = useRef({});
  const removedUploadIdsRef = useRef(new Set());
  const uploadQueueRef = useRef({ active: 0, pending: [] });
  const draftRestoreIdRef = useRef(0);
  const [draftRestore, setDraftRestore] = useState(null);
  const [lastSuccessfulSend, setLastSuccessfulSend] = useState(null);
  const [isCallModalVisible, setIsCallModalVisible] = useState(false);
  const [calling, setCalling] = useState(false);
  const [callHasVideo, setCallHasVideo] = useState(false);
  const [incomingCall, setIncomingCall] = useState(null);
  const { user } = useSelector((state) => state.auth);
  const currentUserId = Number(user?.userId);
  const hasValidUserId =
    Number.isSafeInteger(currentUserId) && currentUserId > 0;
  const normalizedReceiverId = receiverId ? Number(receiverId) : null;
  const draftKey = String(receiverId);
  const hasValidReceiver =
    Number.isSafeInteger(normalizedReceiverId) && normalizedReceiverId > 0;
  const messageListRef = useRef(null);
  const isNearBottomRef = useRef(true);
  const scrollAnchorRef = useRef(null);
  const initialScrollConversationRef = useRef(null);
  const initialScrollCompletedRef = useRef(false);
  const olderFetchInFlightRef = useRef(false);
  const callIdRef = useRef(null);
  const ringTimerRef = useRef(null);
  const incomingTimerRef = useRef(null);
  const pendingOfferRef = useRef(null);
  const applyOfferRef = useRef(null);

  const receiverIdRef = useRef(receiverId);
  receiverIdRef.current = receiverId;

  const currentUserIdRef = useRef(currentUserId);
  currentUserIdRef.current = currentUserId;
  const isSocketConnected = useChatSocketConnection({
    socket,
    currentUserId,
    queryClient,
    toast,
  });
  useChatRealtimeMessages({ socket, queryClient, currentUserIdRef });
  useEffect(() => {
    const refreshFriends = () => {
      void queryClient.invalidateQueries({ queryKey: ["chat-users"] });
      void queryClient.invalidateQueries({ queryKey: ["friend-invitations"] });
      void queryClient.invalidateQueries({
        queryKey: ["notification-history"],
      });
    };
    socket.on("friendshipChanged", refreshFriends);
    const refreshNotifications = () => {
      void queryClient.invalidateQueries({
        queryKey: ["notification-history"],
      });
    };
    socket.on("notificationsChanged", refreshNotifications);
    return () => {
      socket.off("friendshipChanged", refreshFriends);
      socket.off("notificationsChanged", refreshNotifications);
    };
  }, [socket, queryClient]);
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

  const userListQuery = useQuery({
    queryKey: hasValidUserId
      ? queryKeys.chatUsers(currentUserId)
      : ["chat-users", "disabled"],
    queryFn: listChatUsers,
    enabled: hasValidUserId,
  });
  const unreadSummaryQuery = useQuery({
    queryKey: hasValidUserId
      ? queryKeys.unreadSummary(currentUserId)
      : ["conversation-unread", "disabled"],
    queryFn: getUnreadSummary,
    enabled: hasValidUserId,
  });
  const directConversationQueryKey =
    hasValidReceiver && hasValidUserId
      ? queryKeys.directConversation(currentUserId, normalizedReceiverId)
      : ["direct-conversation", "disabled"];
  const directConversationQuery = useQuery({
    queryKey: directConversationQueryKey,
    queryFn: () => getDirectConversation(normalizedReceiverId),
    enabled: hasValidReceiver && hasValidUserId,
  });
  const rawConversationId = directConversationQuery.data?.conversationId;
  const parsedConversationId =
    rawConversationId === undefined ? null : Number(rawConversationId);
  const conversationId =
    Number.isSafeInteger(parsedConversationId) && parsedConversationId > 0
      ? parsedConversationId
      : null;
  const hasValidConversationId = conversationId !== null;
  useEffect(() => {
    if (!hasValidConversationId || !hasValidUserId) return;
    let stopped = false;
    const restore = async () => {
      try {
        const sessions =
          await listConversationAttachmentUploads(conversationId);
        if (stopped || !Array.isArray(sessions)) return;
        setAttachmentsByPeer((current) => {
          const existing = current[draftKey] || [];
          const known = new Set(existing.map((entry) => entry.uploadId));
          const restored = sessions
            .filter((session) => !known.has(session.uploadId))
            .map((session) => ({
              localId: session.uploadId,
              uploadId: session.uploadId,
              file: { name: session.originalName },
              attachmentId: session.attachmentId,
              uncertain: session.status === "uncertain",
              status:
                session.status === "ready"
                  ? "ready"
                  : ["failed", "uncertain", "receiving"].includes(
                        session.status,
                      )
                    ? "error"
                    : "uploading",
              needsFile: ["failed", "uncertain", "receiving"].includes(
                session.status,
              ),
              progress: 100,
            }));
          return restored.length
            ? { ...current, [draftKey]: [...existing, ...restored] }
            : current;
        });
      } catch {
        /* Retain the local draft if restoration is unavailable. */
      }
    };
    void restore();
    return () => {
      stopped = true;
    };
  }, [conversationId, draftKey, hasValidConversationId, hasValidUserId]);
  useEffect(() => {
    if (!hasValidConversationId) return;
    const poll = async () => {
      const active = (attachmentsByPeer[draftKey] || []).filter(
        (item) =>
          item.uploadId && item.status === "uploading" && item.progress >= 100,
      );
      for (const item of active) {
        try {
          const session = await getAttachmentUpload(item.uploadId);
          if (
            !["ready", "failed", "uncertain", "canceled"].includes(
              session.status,
            )
          )
            continue;
          setAttachmentsByPeer((current) => ({
            ...current,
            [draftKey]: (current[draftKey] || []).map((entry) =>
              entry.localId === item.localId
                ? {
                    ...entry,
                    status: session.status === "ready" ? "ready" : "error",
                    attachmentId: session.attachmentId,
                    uncertain: session.status === "uncertain",
                  }
                : entry,
            ),
          }));
        } catch {
          /* The next poll can recover a temporary network error. */
        }
      }
    };
    const timer = setInterval(() => {
      void poll();
    }, 2500);
    return () => clearInterval(timer);
  }, [attachmentsByPeer, conversationId, draftKey, hasValidConversationId]);
  const conversationQueryKey = hasValidConversationId
    ? queryKeys.conversation(conversationId)
    : ["conversation", "disabled"];
  const messagesQuery = useInfiniteQuery({
    queryKey: conversationQueryKey,
    queryFn: ({ pageParam }) =>
      getConversationMessages(conversationId, pageParam),
    enabled: hasValidConversationId && hasValidUserId,
    initialPageParam: null,
    getPreviousPageParam: (firstPage) =>
      firstPage.hasMore ? firstPage.nextCursor : undefined,
    getNextPageParam: () => undefined,
  });
  const {
    data: messagePages,
    fetchPreviousPage,
    hasPreviousPage,
    isFetchingPreviousPage,
  } = messagesQuery;
  const userList = userListQuery.data || EMPTY_USERS;
  useEffect(() => {
    if (!userListQuery.isSuccess || !receiverId) return;
    if (!userList.some((item) => Number(item.userId) === Number(receiverId))) {
      setReceiverId("");
      setIsMobileConversationOpen(false);
    }
  }, [receiverId, userList, userListQuery.isSuccess]);
  const messages = useMemo(
    () =>
      messagesQuery.data?.pages.flatMap((page) =>
        page.items.map((item) => ({
          MessageId: item.MessageId,
          senderId: Number(item.SenderId),
          message: item.MessageText,
          attachments: item.attachments || [],
          replyToMessageId: item.replyToMessageId ?? null,
          replyTo: item.replyTo ?? null,
          editedAt: item.editedAt ?? null,
          deletedAt: item.deletedAt ?? null,
          revision: item.revision ?? 0,
          Timestamp: item.Timestamp ?? null,
          readReceipts: item.readReceipts || [],
        })),
      ) || EMPTY_MESSAGES,
    [messagesQuery.data],
  );
  const unreadCountByPeer = useMemo(
    () =>
      new Map(
        (unreadSummaryQuery.data || []).map(({ peerUserId, unreadCount }) => [
          Number(peerUserId),
          Number(unreadCount),
        ]),
      ),
    [unreadSummaryQuery.data],
  );

  const latestSeenMessageId = useMemo(() => {
    if (!hasValidReceiver || messages.length === 0) return null;
    for (let i = messages.length - 1; i >= 0; i--) {
      const item = messages[i];
      if (
        Number(item.senderId) === currentUserId &&
        item.readReceipts.some(
          (receipt) => Number(receipt.UserId) === normalizedReceiverId,
        )
      ) {
        return Number(item.MessageId) || 0;
      }
    }
    return null;
  }, [currentUserId, hasValidReceiver, messages, normalizedReceiverId]);

  const messageGroups = useMemo(() => groupMessagesByDay(messages), [messages]);
  const selectedUser = useMemo(
    () =>
      userList.find(
        (listedUser) => Number(listedUser.userId) === normalizedReceiverId,
      ),
    [normalizedReceiverId, userList],
  );
  const selectedUserName = selectedUser?.userName || "Cuộc trò chuyện";
  const selectUser = useCallback((userId) => {
    setReceiverId(userId);
    setIsMobileConversationOpen(true);
  }, []);

  const loadOlderMessages = useCallback(() => {
    const container = messageListRef.current;
    if (
      !container ||
      !hasPreviousPage ||
      isFetchingPreviousPage ||
      olderFetchInFlightRef.current
    ) {
      return;
    }

    olderFetchInFlightRef.current = true;
    const pageCount = messagePages?.pages.length || 0;
    scrollAnchorRef.current = {
      scrollHeight: container.scrollHeight,
      scrollTop: container.scrollTop,
    };

    fetchPreviousPage()
      .then((result) => {
        if (
          result.isFetchPreviousPageError ||
          (result.data?.pages.length || 0) <= pageCount
        ) {
          scrollAnchorRef.current = null;
        }
      })
      .catch(() => {
        scrollAnchorRef.current = null;
      })
      .finally(() => {
        olderFetchInFlightRef.current = false;
      });
  }, [
    fetchPreviousPage,
    hasPreviousPage,
    isFetchingPreviousPage,
    messagePages,
  ]);

  const handleMessageListScroll = useCallback(
    (event) => {
      const container = event.currentTarget;
      isNearBottomRef.current =
        container.scrollHeight - container.scrollTop - container.clientHeight <=
        BOTTOM_THRESHOLD_PX;
      if (container.scrollTop <= SCROLL_EDGE_PX) {
        loadOlderMessages();
      }
    },
    [loadOlderMessages],
  );

  useLayoutEffect(() => {
    const container = messageListRef.current;
    if (initialScrollConversationRef.current !== conversationId) {
      initialScrollConversationRef.current = conversationId;
      initialScrollCompletedRef.current = false;
      isNearBottomRef.current = true;
      scrollAnchorRef.current = null;
    }
    if (!container || !hasValidConversationId || !messagesQuery.data) {
      return;
    }

    if (scrollAnchorRef.current) {
      const anchor = scrollAnchorRef.current;
      container.scrollTop =
        anchor.scrollTop + container.scrollHeight - anchor.scrollHeight;
      scrollAnchorRef.current = null;
      isNearBottomRef.current = false;
      return;
    }

    if (!initialScrollCompletedRef.current) {
      container.scrollTop = container.scrollHeight;
      initialScrollCompletedRef.current = true;
      isNearBottomRef.current = true;
      return;
    }

    if (isNearBottomRef.current) {
      container.scrollTop = container.scrollHeight;
    }
  }, [conversationId, hasValidConversationId, messagesQuery.data]);

  useReadReceipts({
    conversationId,
    currentUserId,
    hasValidConversationId,
    messageListRef,
    queryClient,
    toast,
  });

  const sendMessageMutation = useMutation({
    mutationFn: ({
      conversationId: targetId,
      message: text,
      attachmentIds,
      clientMessageId,
      replyToMessageId,
    }) =>
      sendConversationMessage(
        targetId,
        text,
        attachmentIds,
        clientMessageId,
        replyToMessageId,
      ),
    onSuccess: (savedMessage, variables) => {
      if (variables.attachmentIds?.length) {
        setAttachmentsByPeer((current) => ({
          ...current,
          [String(variables.receiverId)]: [],
        }));
        delete retryFileMessageRef.current[String(variables.receiverId)];
      }
      appendConversationMessage(
        queryClient,
        variables.conversationId,
        savedMessage,
      );
      setLastSuccessfulSend({
        conversationId: variables.conversationId,
        replyToMessageId: variables.replyToMessageId,
      });
    },
    onError: (_error, variables) => {
      const key = String(variables.receiverId);
      const restoredDraft = draftsRef.current[key]
        ? `${variables.message}\n${draftsRef.current[key]}`
        : variables.message;
      draftsRef.current[key] = restoredDraft;
      const restoration = {
        id: ++draftRestoreIdRef.current,
        key,
        value: restoredDraft,
      };
      setDraftRestore(restoration);
      toast("Tin nhắn chưa được gửi. Vui lòng thử lại.", "error");
    },
  });
  const { isPending: isSendingMessage, mutate: mutateMessage } =
    sendMessageMutation;

  const uploadSelectedFile = useCallback(
    async (key, targetConversationId, item) => {
      if (removedUploadIdsRef.current.delete(item.localId)) return;
      try {
        const attachment = await uploadConversationAttachment(
          targetConversationId,
          item.file,
          (event) => {
            const progress = event.total
              ? Math.round((event.loaded / event.total) * 100)
              : 0;
            setAttachmentsByPeer((current) => ({
              ...current,
              [key]: (current[key] || []).map((entry) =>
                entry.localId === item.localId ? { ...entry, progress } : entry,
              ),
            }));
          },
          (uploadId) => {
            if (removedUploadIdsRef.current.has(item.localId)) {
              void cancelAttachmentUpload(uploadId).catch(() => {});
              return;
            }
            setAttachmentsByPeer((current) => ({
              ...current,
              [key]: (current[key] || []).map((entry) =>
                entry.localId === item.localId ? { ...entry, uploadId } : entry,
              ),
            }));
          },
          () => !removedUploadIdsRef.current.has(item.localId),
        );
        if (removedUploadIdsRef.current.delete(item.localId)) {
          try {
            await discardConversationAttachment(attachment.attachmentId);
          } catch {
            toast("Không thể dọn file đã bỏ. Vui lòng thử lại sau.", "error");
          }
          return;
        }
        setAttachmentsByPeer((current) => ({
          ...current,
          [key]: (current[key] || []).map((entry) =>
            entry.localId === item.localId
              ? {
                  ...entry,
                  status: "ready",
                  attachmentId: attachment.attachmentId,
                  progress: 100,
                }
              : entry,
          ),
        }));
      } catch (error) {
        if (removedUploadIdsRef.current.delete(item.localId)) return;
        const uncertain = error.code === "UPLOAD_RESULT_UNKNOWN";
        setAttachmentsByPeer((current) => ({
          ...current,
          [key]: (current[key] || []).map((entry) =>
            entry.localId === item.localId
              ? { ...entry, status: "error", uncertain }
              : entry,
          ),
        }));
        toast(
          uncertain
            ? "Chưa rõ kết quả lưu file. Vui lòng kiểm tra trước khi tải lại."
            : "Không thể upload file. Vui lòng thử lại.",
          "error",
        );
      }
    },
    [toast],
  );

  const enqueueUpload = useCallback(
    (key, targetConversationId, item) => {
      const queue = uploadQueueRef.current;
      queue.pending.push({ key, targetConversationId, item });
      const startNext = () => {
        while (queue.active < 2 && queue.pending.length) {
          const next = queue.pending.shift();
          queue.active += 1;
          const release = () => {
            queue.active -= 1;
            startNext();
          };
          void uploadSelectedFile(
            next.key,
            next.targetConversationId,
            next.item,
          ).then(release, release);
        }
      };
      startNext();
    },
    [uploadSelectedFile],
  );

  const chooseFiles = useCallback(
    (fileList) => {
      if (!hasValidConversationId || !fileList) return;
      const key = draftKey;
      const allowed = new Set([
        "image/png",
        "image/jpeg",
        "image/webp",
        "application/pdf",
        "video/mp4",
        "application/zip",
      ]);
      const selected = Array.from(fileList).filter((file) => {
        if (
          !allowed.has(attachmentContentType(file)) ||
          file.size < 1 ||
          file.size > 512 * 1024 * 1024
        ) {
          toast(
            "File phải thuộc định dạng hỗ trợ và không quá 512 MiB.",
            "error",
          );
          return false;
        }
        return true;
      });
      const available = Math.max(0, 5 - (attachmentsByPeer[key]?.length || 0));
      if (selected.length > available)
        toast("Mỗi tin nhắn được đính kèm tối đa 5 file.", "error");
      const items = selected.slice(0, available).map((file) => ({
        localId: crypto.randomUUID(),
        file,
        status: "uploading",
        progress: 0,
      }));
      setAttachmentsByPeer((current) => ({
        ...current,
        [key]: [...(current[key] || []), ...items],
      }));
      items.forEach((item) => enqueueUpload(key, conversationId, item));
    },
    [
      attachmentsByPeer,
      conversationId,
      draftKey,
      hasValidConversationId,
      toast,
      enqueueUpload,
    ],
  );

  const removeFile = useCallback(
    (localId) => {
      const item = (attachmentsByPeer[draftKey] || []).find(
        (entry) => entry.localId === localId,
      );
      if (item?.attachmentId)
        void discardConversationAttachment(item.attachmentId).catch(() =>
          toast("Không thể dọn file đã bỏ. Vui lòng thử lại sau.", "error"),
        );
      else if (item?.status === "uploading") {
        removedUploadIdsRef.current.add(localId);
        if (item.uploadId)
          void cancelAttachmentUpload(item.uploadId).catch(() => {});
      } else if (item?.uploadId)
        void cancelAttachmentUpload(item.uploadId).catch(() => {});
      setAttachmentsByPeer((current) => ({
        ...current,
        [draftKey]: (current[draftKey] || []).filter(
          (item) => item.localId !== localId,
        ),
      }));
    },
    [attachmentsByPeer, draftKey, toast],
  );

  const retryFile = useCallback(
    (localId) => {
      const item = (attachmentsByPeer[draftKey] || []).find(
        (entry) => entry.localId === localId,
      );
      if (!item || !hasValidConversationId) return;
      if (item.uncertain) {
        toast(
          "Kết quả lưu file chưa rõ. Vui lòng kiểm tra trước khi tải lại.",
          "error",
        );
        return;
      }
      if (!(item.file instanceof File)) {
        toast("Vui lòng chọn lại file để tải lên.", "error");
        return;
      }
      if (item.uploadId)
        void cancelAttachmentUpload(item.uploadId).catch(() => {});
      setAttachmentsByPeer((current) => ({
        ...current,
        [draftKey]: (current[draftKey] || []).map((entry) =>
          entry.localId === localId
            ? { ...entry, status: "uploading", progress: 0 }
            : entry,
        ),
      }));
      enqueueUpload(draftKey, conversationId, item);
    },
    [
      attachmentsByPeer,
      conversationId,
      draftKey,
      hasValidConversationId,
      enqueueUpload,
      toast,
    ],
  );

  const handleAcceptCall = useCallback(
    async (from, video, callId) => {
      callIdRef.current = callId;
      setReceiverId(from);
      receiverIdRef.current = from;
      setIsMobileConversationOpen(true);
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
    [initializePeerConnection, socket, toast],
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
      setReceiverId(from);
      receiverIdRef.current = from;
      setIsMobileConversationOpen(true);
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
    peerConnectionRef,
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

  const sendMessage = useCallback(
    (draft, replyToMessageId = null) => {
      const text = draft.trim();
      const attachments = attachmentsByPeer[draftKey] || [];
      if (
        (!text && !attachments.length) ||
        attachments.some((item) => item.status !== "ready") ||
        !hasValidReceiver ||
        !hasValidConversationId ||
        isSendingMessage
      ) {
        return false;
      }

      const attachmentIds = attachments.map((item) => item.attachmentId);
      const fingerprint = `${conversationId}:${text}:${attachmentIds.join(",")}`;
      const previous = retryFileMessageRef.current[draftKey];
      const clientMessageId = attachmentIds.length
        ? previous?.fingerprint === fingerprint
          ? previous.id
          : crypto.randomUUID()
        : null;
      if (clientMessageId)
        retryFileMessageRef.current[draftKey] = {
          fingerprint,
          id: clientMessageId,
        };

      mutateMessage({
        receiverId: normalizedReceiverId,
        conversationId,
        message: text,
        attachmentIds,
        clientMessageId,
        replyToMessageId,
      });
      return true;
    },
    [
      attachmentsByPeer,
      conversationId,
      draftKey,
      hasValidConversationId,
      hasValidReceiver,
      isSendingMessage,
      mutateMessage,
      normalizedReceiverId,
    ],
  );

  const requestCall = useCallback(
    (video) => {
      if (!socket.connected) {
        toast("Đang kết nối lại. Vui lòng thử gọi sau.", "info");
        return;
      }
      clearTimeout(ringTimerRef.current);
      ringTimerRef.current = setTimeout(() => {
        if (callIdRef.current)
          socket.emit("callEnded", {
            to: receiverId,
            callId: callIdRef.current,
          });
        callIdRef.current = null;
        setCalling(false);
        toast("Không có phản hồi từ người nhận.", "info");
      }, 60000);
      socket.emit(
        "videoCallRequest",
        {
          to: receiverId,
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
    [receiverId, socket, toast],
  );

  const handleCallCancel = useCallback(() => {
    pendingOfferRef.current = null;
    clearTimeout(ringTimerRef.current);
    setIsCallModalVisible(false);
    closePeerConnection();
    stopLocalMedia();
    setCallHasVideo(false);
    if (callIdRef.current)
      socket.emit("callEnded", { to: receiverId, callId: callIdRef.current });
    callIdRef.current = null;
  }, [closePeerConnection, receiverId, socket, stopLocalMedia]);

  const handleCallingCancel = useCallback(() => {
    pendingOfferRef.current = null;
    clearTimeout(ringTimerRef.current);
    if (callIdRef.current)
      socket.emit("callEnded", { to: receiverId, callId: callIdRef.current });
    callIdRef.current = null;
    closePeerConnection();
    stopLocalMedia();
    setCalling(false);
    setIsCallModalVisible(false);
    setCallHasVideo(false);
  }, [closePeerConnection, receiverId, socket, stopLocalMedia]);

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

  const handleBack = useCallback(() => {
    setIsMobileConversationOpen(false);
  }, []);

  return (
    <main className="h-full min-h-0 bg-transparent text-ink">
      <div className="mx-auto grid h-full min-h-0 max-w-[1640px] grid-cols-1 grid-rows-1 gap-0 lg:grid-cols-[21rem_minmax(0,1fr)] lg:gap-4 lg:p-4 xl:gap-5 xl:p-6">
        <ChatSidebar
          isMobileConversationOpen={isMobileConversationOpen}
          isSocketConnected={isSocketConnected}
          isUnreadSummaryError={unreadSummaryQuery.isError}
          isUserListError={userListQuery.isError}
          isUserListPending={userListQuery.isPending}
          onRetryUnreadSummary={unreadSummaryQuery.refetch}
          onRetryUserList={userListQuery.refetch}
          onSelectUser={selectUser}
          unreadCountByPeer={unreadCountByPeer}
          user={user}
          userList={userList}
          selectedUserId={normalizedReceiverId}
        />

        <ChatConversation
          currentUserId={currentUserId}
          directConversationQuery={directConversationQuery}
          draftKey={draftKey}
          draftsRef={draftsRef}
          draftRestore={draftRestore}
          conversationId={conversationId}
          hasValidConversationId={hasValidConversationId}
          hasValidReceiver={hasValidReceiver}
          isMobileConversationOpen={isMobileConversationOpen}
          isSocketConnected={isSocketConnected}
          latestSeenMessageId={latestSeenMessageId}
          loadOlderMessages={loadOlderMessages}
          isFetchingPreviousPage={messagesQuery.isFetchingPreviousPage}
          isFetchPreviousPageError={messagesQuery.isFetchPreviousPageError}
          isMessagesPending={messagesQuery.isPending}
          messageGroups={messageGroups}
          messageListRef={messageListRef}
          messages={messages}
          messagesQuery={messagesQuery}
          onBack={handleBack}
          onMessageListScroll={handleMessageListScroll}
          onRequestCall={requestCall}
          onSendMessage={sendMessage}
          lastSuccessfulSend={lastSuccessfulSend}
          attachments={attachmentsByPeer[draftKey] || []}
          onChooseFiles={chooseFiles}
          onRemoveFile={removeFile}
          onRetryFile={retryFile}
          selectedUser={selectedUser}
          selectedUserName={selectedUserName}
          isSendingMessage={isSendingMessage}
        />
      </div>

      <CallDialogs
        acceptIncomingCall={acceptIncomingCall}
        callHasVideo={callHasVideo}
        calling={calling}
        handleCallCancel={handleCallCancel}
        handleCallingCancel={handleCallingCancel}
        incomingCall={incomingCall}
        isCallModalVisible={isCallModalVisible}
        localVideoRef={localVideoRef}
        rejectIncomingCall={rejectIncomingCall}
        remoteAudioRef={remoteAudioRef}
        remoteVideoRef={remoteVideoRef}
        selectedUserName={selectedUserName}
      />
    </main>
  );
};

export default Chat;
