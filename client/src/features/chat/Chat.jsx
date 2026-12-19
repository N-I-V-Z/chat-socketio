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
  getGroup,
  getGroupMessages,
  getUnreadSummary,
  listChatUsers,
  sendGroupMessage,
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
  const [searchParams, setSearchParams] = useSearchParams();
  const notificationPeerId = Number(searchParams.get("userId"));
  const notificationGroupId = Number(searchParams.get("groupId"));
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
  const [activeGroupId, setActiveGroupId] = useState("");
  const [isMobileConversationOpen, setIsMobileConversationOpen] =
    useState(false);
  useEffect(() => {
    if (!Number.isSafeInteger(notificationPeerId) || notificationPeerId < 1)
      return;
    setReceiverId(String(notificationPeerId));
    setActiveGroupId("");
    setIsMobileConversationOpen(true);
  }, [notificationPeerId]);
  useEffect(() => {
    if (!Number.isSafeInteger(notificationGroupId) || notificationGroupId < 1)
      return;
    setReceiverId("");
    setActiveGroupId(String(notificationGroupId));
    setIsMobileConversationOpen(true);
  }, [notificationGroupId]);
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
  const draftKey = activeGroupId
    ? `group:${activeGroupId}`
    : String(receiverId);
  const normalizedGroupId = activeGroupId ? Number(activeGroupId) : null;
  const hasValidGroupId =
    Number.isSafeInteger(normalizedGroupId) && normalizedGroupId > 0;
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
    setActiveGroupId("");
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
  useEffect(() => {
    const refreshGroups = () => {
      void queryClient.invalidateQueries({
        queryKey: ["groups", currentUserId],
      });
      void queryClient.invalidateQueries({
        queryKey: ["group-invitations", currentUserId],
      });
      void queryClient.invalidateQueries({
        queryKey: ["group", normalizedGroupId],
      });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.unreadSummary(currentUserId),
      });
    };
    socket.on("groupChanged", refreshGroups);
    return () => socket.off("groupChanged", refreshGroups);
  }, [socket, queryClient, currentUserId, normalizedGroupId]);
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
  const groupQuery = useQuery({
    queryKey: hasValidGroupId
      ? ["group", normalizedGroupId]
      : ["group", "disabled"],
    queryFn: () => getGroup(normalizedGroupId),
    enabled: hasValidGroupId && hasValidUserId,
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
  const rawConversationId = hasValidGroupId
    ? groupQuery.data?.conversationId
    : directConversationQuery.data?.conversationId;
  const parsedConversationId =
    rawConversationId === undefined ? null : Number(rawConversationId);
  const conversationId =
    Number.isSafeInteger(parsedConversationId) && parsedConversationId > 0
      ? parsedConversationId
      : null;
  const hasValidConversationId = conversationId !== null;
  const hasValidChatTarget = hasValidReceiver || hasValidGroupId;
  const conversationStateQuery = hasValidGroupId
    ? groupQuery
    : directConversationQuery;
  const {
    attachmentsByPeer,
    setAttachmentsByPeer,
    chooseFiles,
    removeFile,
    retryFile,
  } = useChatUploads({
    receiverId: draftKey,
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
      hasValidGroupId
        ? getGroupMessages(normalizedGroupId, pageParam)
        : getConversationMessages(conversationId, pageParam),
    enabled: hasValidConversationId && hasValidUserId && hasValidChatTarget,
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
  const unreadCountByGroup = useMemo(
    () =>
      new Map(
        (unreadSummaryQuery.data || [])
          .filter((item) => item.conversationKind === "group")
          .map((item) => [Number(item.groupId), Number(item.unreadCount)]),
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
      hasValidGroupId
        ? {
            userId: null,
            userName: groupQuery.data?.name || "Nhóm",
            isGroup: true,
            groupId: normalizedGroupId,
          }
        : userList.find(
            (listedUser) => Number(listedUser.userId) === normalizedReceiverId,
          ),
    [
      groupQuery.data,
      hasValidGroupId,
      normalizedGroupId,
      normalizedReceiverId,
      userList,
    ],
  );
  const selectedUserName = selectedUser?.userName || "Cuộc trò chuyện";
  const selectUser = useCallback(
    (userId) => {
      setActiveGroupId("");
      setSearchParams({ userId: String(userId) });
      setReceiverId(userId);
      setIsMobileConversationOpen(true);
    },
    [setSearchParams],
  );
  const selectGroup = useCallback(
    (groupId) => {
      setReceiverId("");
      receiverIdRef.current = "";
      setActiveGroupId(String(groupId));
      setSearchParams({ groupId: String(groupId) });
      setIsMobileConversationOpen(true);
    },
    [setSearchParams],
  );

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
    groupId: hasValidGroupId ? normalizedGroupId : null,
    currentUserId,
    hasValidConversationId,
    messageListRef,
    queryClient,
    toast,
  });

  const sendMessageMutation = useMutation({
    mutationFn: ({
      conversationId: targetId,
      groupId: targetGroupId,
      message: text,
      attachmentIds,
      clientMessageId,
      replyToMessageId,
    }) =>
      targetGroupId
        ? sendGroupMessage(
            targetGroupId,
            text,
            attachmentIds,
            clientMessageId,
            replyToMessageId,
          )
        : sendConversationMessage(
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
          [variables.draftKey]: [],
        }));
        delete retryFileMessageRef.current[variables.draftKey];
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
      const key = variables.draftKey;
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
        !hasValidChatTarget ||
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
        groupId: hasValidGroupId ? normalizedGroupId : null,
        draftKey,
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
      hasValidChatTarget,
      hasValidGroupId,
      isSendingMessage,
      mutateMessage,
      normalizedReceiverId,
    ],
  );

  const handleBack = useCallback(() => {
    setIsMobileConversationOpen(false);
  }, []);
  const handleGroupLeft = useCallback(() => {
    setActiveGroupId("");
    setSearchParams({});
    setIsMobileConversationOpen(false);
  }, [setSearchParams]);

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
          selectedGroupId={normalizedGroupId}
          unreadCountByGroup={unreadCountByGroup}
          onSelectGroup={selectGroup}
        />

        <ChatConversation
          currentUserId={currentUserId}
          directConversationQuery={conversationStateQuery}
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
          isGroup={hasValidGroupId}
          groupId={hasValidGroupId ? normalizedGroupId : null}
          group={groupQuery.data}
          friends={userList}
          onGroupLeft={handleGroupLeft}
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
