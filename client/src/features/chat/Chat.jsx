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
} from "./api";
import { queryKeys } from "../../shared/api/queryKeys";
import { appendConversationMessage } from "./utils/chatQueryCache";
import { groupMessagesByDay } from "./utils/messageDateFormat";
import ChatConversation from "./components/ChatConversation";
import ChatSidebar from "./components/ChatSidebar";
import CallDialogs from "./components/CallDialogs";
import useReadReceipts from "./hooks/useReadReceipts";
import useChatCalls from "./hooks/useChatCalls";
import useChatUploads from "./hooks/useChatUploads";
import useChatSocketConnection from "./hooks/useChatSocketConnection";
import useChatRealtimeMessages from "./hooks/useChatRealtimeMessages";
import { useToast } from "../../shared/ui/ToastProvider";
import { notifyNotificationChange } from "../../shared/notifications/notificationHistoryCache";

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
  const retryFileMessageRef = useRef({});
  const draftRestoreIdRef = useRef(0);
  const [draftRestore, setDraftRestore] = useState(null);
  const [lastSuccessfulSend, setLastSuccessfulSend] = useState(null);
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
  const receiverIdRef = useRef(receiverId);
  receiverIdRef.current = receiverId;
  const onCallPeerSelected = useCallback((from) => {
    setReceiverId(from);
    receiverIdRef.current = from;
    setIsMobileConversationOpen(true);
  }, []);
  const {
    localVideoRef,
    remoteVideoRef,
    remoteAudioRef,
    isCallModalVisible,
    calling,
    callHasVideo,
    incomingCall,
    requestCall,
    handleCallCancel,
    handleCallingCancel,
    acceptIncomingCall,
    rejectIncomingCall,
  } = useChatCalls({
    socket,
    receiverIdRef,
    toast,
    onPeerSelected: onCallPeerSelected,
  });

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
      notifyNotificationChange(queryClient, currentUserId);
    };
    socket.on("friendshipChanged", refreshFriends);
    const refreshNotifications = () => {
      notifyNotificationChange(queryClient, currentUserId);
    };
    socket.on("notificationsChanged", refreshNotifications);
    return () => {
      socket.off("friendshipChanged", refreshFriends);
      socket.off("notificationsChanged", refreshNotifications);
    };
  }, [socket, queryClient, currentUserId]);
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
  const {
    attachmentsByPeer,
    setAttachmentsByPeer,
    chooseFiles,
    removeFile,
    retryFile,
  } = useChatUploads({
    receiverId,
    conversationId,
    currentUserId,
    queryClient,
    toast,
  });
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
