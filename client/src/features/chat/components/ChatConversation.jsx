import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  MessageCircle,
  Phone,
  Search,
  Users,
  Video,
} from "lucide-react";
import { cn } from "../../../shared/ui/cn";
import Button from "../../../shared/ui/Button";
import ChatInput from "./ChatInput";
import MessageList from "./MessageList";
import Avatar from "../../../shared/ui/Avatar";
import MessageSearch from "./MessageSearch";
import { editConversationMessage, unsendConversationMessage } from "../api";
import { applyMessageChange } from "../utils/chatQueryCache";
import { useToast } from "../../../shared/ui/ToastProvider";
import GroupManageDialog from "./GroupManageDialog";

function ChatConversation({
  currentUserId,
  directConversationQuery,
  draftKey,
  draftsRef,
  draftRestore,
  conversationId,
  hasValidConversationId,
  hasValidReceiver,
  isGroup = false,
  groupId = null,
  group,
  friends = [],
  onGroupLeft,
  isMobileConversationOpen,
  isSocketConnected,
  isSendingMessage,
  latestSeenMessageId,
  loadOlderMessages,
  isFetchingPreviousPage,
  isFetchPreviousPageError,
  isMessagesPending,
  messageGroups,
  messageListRef,
  messages,
  messagesQuery,
  onBack,
  onMessageListScroll,
  onRequestCall,
  onSendMessage,
  lastSuccessfulSend,
  attachments,
  onChooseFiles,
  onRemoveFile,
  onRetryFile,
  selectedUser,
  selectedUserName,
}) {
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [replyTargetId, setReplyTargetId] = useState(null);
  const [busyMessageId, setBusyMessageId] = useState(null);
  const [showGroupManagement, setShowGroupManagement] = useState(false);
  const activeConversationIdRef = useRef(conversationId);
  activeConversationIdRef.current = conversationId;
  const queryClient = useQueryClient();
  const toast = useToast();
  useEffect(() => {
    setIsSearchOpen(false);
    setReplyTargetId(null);
    setBusyMessageId(null);
  }, [conversationId, groupId]);
  useEffect(() => {
    if (Number(lastSuccessfulSend?.conversationId) !== Number(conversationId))
      return;
    setReplyTargetId((current) =>
      Number(current) === Number(lastSuccessfulSend.replyToMessageId)
        ? null
        : current,
    );
  }, [conversationId, lastSuccessfulSend]);
  const replyTarget = messages.find(
    (item) =>
      Number(item.MessageId) === Number(replyTargetId) && !item.deletedAt,
  );
  const handleSend = (draft) => {
    return onSendMessage(draft, replyTarget ? replyTargetId : null);
  };
  const handleEdit = async (messageId, text) => {
    if (busyMessageId) return false;
    setBusyMessageId(messageId);
    try {
      const changed = await editConversationMessage(
        conversationId,
        messageId,
        text,
      );
      applyMessageChange(queryClient, currentUserId, {
        ...changed,
        messageId,
        senderId: currentUserId,
        receiverId: selectedUser.userId,
        message: changed.MessageText,
        conversationId,
      });
      return true;
    } catch {
      toast("Không thể sửa tin nhắn. Vui lòng thử lại.", "error");
      return false;
    } finally {
      if (Number(activeConversationIdRef.current) === Number(conversationId))
        setBusyMessageId(null);
    }
  };
  const handleUnsend = async (messageId) => {
    if (busyMessageId) return;
    setBusyMessageId(messageId);
    try {
      const changed = await unsendConversationMessage(
        conversationId,
        messageId,
      );
      applyMessageChange(queryClient, currentUserId, {
        ...changed,
        messageId,
        senderId: currentUserId,
        receiverId: selectedUser.userId,
        message: null,
        conversationId,
      });
      if (Number(replyTargetId) === Number(messageId)) setReplyTargetId(null);
    } catch {
      toast("Không thể gỡ tin nhắn. Vui lòng thử lại.", "error");
    } finally {
      if (Number(activeConversationIdRef.current) === Number(conversationId))
        setBusyMessageId(null);
    }
  };
  return (
    <section
      aria-label="Cuộc trò chuyện"
      className={cn(
        "min-h-0 min-w-0 flex-col overflow-hidden border-white/10 bg-surface/75 backdrop-blur-none lg:rounded-[1.65rem] lg:border lg:shadow-panel lg:backdrop-blur-md",
        isMobileConversationOpen ? "flex" : "hidden lg:flex",
      )}
    >
      <header className="flex min-h-[5.5rem] flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] px-3 py-3 sm:px-6 xl:px-8">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <Button
            variant="quiet"
            aria-label="Quay lại danh sách liên hệ"
            onClick={onBack}
            className="size-10 min-h-10 shrink-0 rounded-lg px-2 lg:hidden"
          >
            <ArrowLeft
              aria-hidden="true"
              className="size-5"
              strokeWidth={1.8}
            />
          </Button>
          {selectedUser && (
            <span
              aria-hidden="true"
              className="relative grid size-10 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-cyan-300/20 to-indigo-400/15 text-sm font-bold text-cyan-100"
            >
              {isGroup ? (
                <Users aria-hidden="true" className="size-5" />
              ) : (
                <>
                  <Avatar
                    user={selectedUser}
                    className="absolute inset-0 rounded-2xl"
                  />
                  <span
                    className={cn(
                      "absolute -bottom-0.5 -right-0.5 size-3 rounded-full border-2 border-surface",
                      isSocketConnected && selectedUser.isOnline === true
                        ? "bg-success"
                        : "bg-slate-500",
                    )}
                  />
                </>
              )}
            </span>
          )}
          <div className="min-w-0">
            <p className="truncate text-base font-bold tracking-[-0.025em] sm:text-lg">
              {selectedUserName}
            </p>
            <p className="mt-0.5 truncate text-xs text-muted">
              {isGroup
                ? `${group?.Members?.length || 0} thành viên`
                : selectedUser
                  ? !isSocketConnected
                    ? "Trạng thái chưa khả dụng"
                    : selectedUser.isOnline
                      ? "Đang hoạt động"
                      : "Không hoạt động"
                  : "Chọn một người để bắt đầu"}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isGroup && group && (
            <Button
              variant="secondary"
              type="button"
              onClick={() => setShowGroupManagement(true)}
              aria-label="Thành viên và cài đặt nhóm"
              className="min-h-10 rounded-lg px-3"
            >
              <Users aria-hidden="true" className="size-4" />
              <span className="hidden sm:inline">Thành viên</span>
            </Button>
          )}
          {hasValidConversationId && (
            <Button
              variant="secondary"
              type="button"
              aria-label={
                isSearchOpen
                  ? "Đóng tìm kiếm tin nhắn"
                  : "Tìm trong cuộc trò chuyện"
              }
              aria-expanded={isSearchOpen}
              onClick={() => setIsSearchOpen((open) => !open)}
              className="min-h-10 rounded-lg px-3"
            >
              <Search aria-hidden="true" className="size-4" />
              <span className="hidden sm:inline">Tìm tin nhắn</span>
            </Button>
          )}
          {hasValidReceiver && !isGroup && (
            <>
              <Button
                variant="secondary"
                onClick={() => onRequestCall(false)}
                disabled={!isSocketConnected}
                aria-label={`Gọi thoại cho ${selectedUserName}`}
                className="min-h-10 rounded-lg px-3"
              >
                <Phone
                  aria-hidden="true"
                  className="size-4"
                  strokeWidth={1.8}
                />
                <span className="hidden sm:inline">Gọi thoại</span>
              </Button>
              <Button
                variant="secondary"
                onClick={() => onRequestCall(true)}
                disabled={!isSocketConnected}
                aria-label={`Gọi video cho ${selectedUserName}`}
                className="min-h-10 rounded-lg px-3"
              >
                <Video
                  aria-hidden="true"
                  className="size-4"
                  strokeWidth={1.8}
                />
                <span className="hidden sm:inline">Gọi video</span>
              </Button>
            </>
          )}
        </div>
      </header>

      {hasValidReceiver || isGroup ? (
        <>
          {(directConversationQuery.isError ||
            (messagesQuery.isError && !messagesQuery.data)) && (
            <div
              className="flex items-center justify-between gap-3 border-b border-danger/20 bg-danger/[0.06] px-4 py-3 text-sm text-danger sm:px-6"
              role="alert"
            >
              <span>
                {directConversationQuery.isError
                  ? "Không thể mở cuộc trò chuyện."
                  : "Không thể tải tin nhắn."}
              </span>
              <button
                type="button"
                onClick={() =>
                  directConversationQuery.isError
                    ? directConversationQuery.refetch()
                    : messagesQuery.refetch()
                }
                className="shrink-0 font-semibold underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger"
              >
                Thử lại
              </button>
            </div>
          )}
          <div
            className={isSearchOpen ? "flex min-h-0 flex-1 flex-col" : "hidden"}
          >
            {isSearchOpen && (
              <MessageSearch
                conversationId={conversationId}
                groupId={groupId}
                currentUserId={currentUserId}
                selectedUserName={selectedUserName}
              />
            )}
          </div>
          <MessageList
            key="message-list"
            conversationId={conversationId}
            isSearchOpen={isSearchOpen}
            currentUserId={currentUserId}
            isDirectConversationPending={directConversationQuery.isPending}
            isDirectConversationSuccess={directConversationQuery.isSuccess}
            isFetchingPreviousPage={isFetchingPreviousPage}
            isFetchPreviousPageError={isFetchPreviousPageError}
            isMessagesPending={isMessagesPending}
            loadOlderMessages={loadOlderMessages}
            hasMessages={messages.length > 0}
            messageGroups={messageGroups}
            messageListRef={messageListRef}
            onScroll={onMessageListScroll}
            selectedUserName={selectedUserName}
            latestSeenMessageId={latestSeenMessageId}
            onReply={setReplyTargetId}
            onEdit={handleEdit}
            onUnsend={handleUnsend}
            busyMessageId={busyMessageId}
          />
          <ChatInput
            key={draftKey}
            canSend={hasValidConversationId}
            draftKey={draftKey}
            draftsRef={draftsRef}
            draftRestore={draftRestore}
            isSending={isSendingMessage}
            onSendMessage={handleSend}
            replyTarget={replyTarget}
            onCancelReply={() => setReplyTargetId(null)}
            attachments={attachments}
            onChooseFiles={onChooseFiles}
            onRemoveFile={onRemoveFile}
            onRetryFile={onRetryFile}
          />
        </>
      ) : (
        <div className="grid flex-1 place-items-center px-6 py-12 text-center">
          <div className="max-w-sm">
            <span
              aria-hidden="true"
              className="mx-auto mb-5 grid size-16 place-items-center rounded-2xl border border-cyan-300/15 bg-cyan-300/[0.07] text-cyan-200"
            >
              <MessageCircle className="size-8" strokeWidth={1.6} />
            </span>
            <p className="text-xl font-bold tracking-[-0.035em]">
              Chọn một người để trò chuyện
            </p>
            <p className="mt-3 text-sm leading-6 text-muted">
              Chọn một liên hệ để bắt đầu cuộc trò chuyện riêng tư.
            </p>
          </div>
        </div>
      )}
      {showGroupManagement && group && (
        <GroupManageDialog
          group={group}
          friends={friends}
          userId={currentUserId}
          onClose={() => setShowGroupManagement(false)}
          onLeft={onGroupLeft}
        />
      )}
    </section>
  );
}

export default ChatConversation;
