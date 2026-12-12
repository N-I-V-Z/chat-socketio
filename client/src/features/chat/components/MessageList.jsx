import React, { memo, useEffect, useMemo, useRef } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { formatMessageTime, toValidDate } from "../utils/messageDateFormat";
import AttachmentCard from "./AttachmentCard";

function MessageItem({
  currentUserId,
  isAnimating,
  isLatestSeen,
  msg,
  sameAsNext,
  sameAsPrevious,
  shouldReduceMotion,
}) {
  const isSent = Number(msg.senderId) === currentUserId;
  const date = toValidDate(msg.Timestamp);
  const time = formatMessageTime(msg.Timestamp);

  return (
    <motion.div
      data-chat-message
      data-message-id={msg.MessageId}
      data-message-cluster-last={!sameAsNext || undefined}
      initial={
        shouldReduceMotion || !isAnimating
          ? false
          : { opacity: 0, y: 12, scale: 0.96 }
      }
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={
        shouldReduceMotion
          ? { duration: 0 }
          : { type: "spring", stiffness: 440, damping: 30 }
      }
      className={`flex ${isSent ? "justify-end" : "justify-start"} ${sameAsPrevious ? "-mt-2" : ""}`}
    >
      <div className="flex max-w-[85%] flex-col sm:max-w-[68%]">
        {msg.message && (
          <p
            className={[
              "whitespace-pre-wrap break-words rounded-[1.25rem] border px-4 py-2.5 text-sm leading-6 shadow-[0_12px_30px_-24px_rgba(0,0,0,0.9)]",
              isSent
                ? `border-cyan-100/10 bg-gradient-to-br from-cyan-500 via-blue-500 to-indigo-500 text-white ${!sameAsNext ? "rounded-br-md" : ""}`
                : `border-white/[0.07] bg-white/[0.055] text-ink ${!sameAsNext ? "rounded-bl-md" : ""}`,
            ].join(" ")}
          >
            {msg.message}
          </p>
        )}
        {msg.attachments?.length > 0 && (
          <div className="mt-1 space-y-2">
            {msg.attachments.map((attachment) => (
              <AttachmentCard
                key={attachment.attachmentId}
                attachment={attachment}
              />
            ))}
          </div>
        )}
        {(time || isLatestSeen) && (
          <div
            className={`mt-1 flex items-center gap-2 font-mono text-[10px] tabular-nums text-muted ${isSent ? "justify-end" : "justify-start"}`}
          >
            {time && date && <time dateTime={date.toISOString()}>{time}</time>}
            {isLatestSeen && <span>Đã xem</span>}
          </div>
        )}
      </div>
    </motion.div>
  );
}

const MemoizedMessageItem = memo(
  MessageItem,
  (previous, next) =>
    previous.currentUserId === next.currentUserId &&
    previous.isAnimating === next.isAnimating &&
    previous.isLatestSeen === next.isLatestSeen &&
    previous.sameAsNext === next.sameAsNext &&
    previous.sameAsPrevious === next.sameAsPrevious &&
    previous.shouldReduceMotion === next.shouldReduceMotion &&
    previous.msg.MessageId === next.msg.MessageId &&
    previous.msg.senderId === next.msg.senderId &&
    previous.msg.message === next.msg.message &&
    previous.msg.attachments === next.msg.attachments &&
    previous.msg.Timestamp === next.msg.Timestamp,
);

function MessageList({
  currentUserId,
  isSearchOpen,
  hasMessages,
  isDirectConversationPending,
  isDirectConversationSuccess,
  isFetchingPreviousPage,
  isFetchPreviousPageError,
  isMessagesPending,
  loadOlderMessages,
  messageGroups,
  messageListRef,
  onScroll,
  selectedUserName,
  latestSeenMessageId,
}) {
  const shouldReduceMotion = useReducedMotion();
  const hasLoadedMessagesRef = useRef(false);
  const latestMessageIdRef = useRef(0);
  const animatingMessageIds = useMemo(() => {
    if (!hasLoadedMessagesRef.current) return new Set();
    return new Set(
      messageGroups
        .flatMap((group) => group.messages)
        .map((message) => Number(message.MessageId))
        .filter(
          (messageId) =>
            Number.isSafeInteger(messageId) &&
            messageId > latestMessageIdRef.current,
        ),
    );
  }, [messageGroups]);

  useEffect(() => {
    const messageIds = messageGroups
      .flatMap((group) => group.messages)
      .map((message) => Number(message.MessageId))
      .filter(Number.isSafeInteger);
    if (messageIds.length === 0) return;
    latestMessageIdRef.current = messageIds.reduce(
      (latestMessageId, messageId) => Math.max(latestMessageId, messageId),
      latestMessageIdRef.current,
    );
    hasLoadedMessagesRef.current = true;
  }, [messageGroups]);

  return (
    <div
      ref={messageListRef}
      onScroll={onScroll}
      className={
        isSearchOpen
          ? "hidden"
          : "flex-1 space-y-3 overflow-y-auto bg-gradient-to-b from-white/[0.015] to-transparent px-4 py-5 sm:px-7 sm:py-7 xl:px-10"
      }
      role="log"
      aria-label={`Tin nhắn với ${selectedUserName}`}
      aria-live="polite"
      aria-relevant="additions"
    >
      {isFetchingPreviousPage && (
        <div className="py-2 text-center text-xs text-muted" role="status">
          Đang tải tin nhắn cũ hơn...
        </div>
      )}
      {isFetchPreviousPageError && (
        <div
          className="flex items-center justify-center gap-2 py-2 text-sm text-danger"
          role="alert"
        >
          <span>Không thể tải tin nhắn cũ hơn.</span>
          <button
            type="button"
            onClick={loadOlderMessages}
            className="font-semibold underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger"
          >
            Thử lại
          </button>
        </div>
      )}
      {(isDirectConversationPending ||
        (isDirectConversationSuccess && isMessagesPending)) && (
        <div className="space-y-3" role="status">
          <span className="block h-10 w-2/3 animate-pulse rounded-2xl bg-surface-muted motion-reduce:animate-none" />
          <span className="ml-auto block h-10 w-1/2 animate-pulse rounded-2xl bg-accent/10 motion-reduce:animate-none" />
          <span className="sr-only">Đang tải tin nhắn</span>
        </div>
      )}
      {!isMessagesPending && isDirectConversationSuccess && !hasMessages && (
        <div className="grid min-h-full place-items-center py-10 text-center">
          <div className="max-w-sm">
            <p className="text-base font-bold">Chưa có tin nhắn</p>
            <p className="mt-2 text-sm leading-6 text-muted">
              Gửi lời chào đầu tiên để bắt đầu cuộc trò chuyện.
            </p>
          </div>
        </div>
      )}
      {messageGroups.map((group) => (
        <React.Fragment key={group.key}>
          <div
            className="flex items-center justify-center py-2"
            role="separator"
            aria-label={group.label}
            data-message-day
          >
            <span className="rounded-full border border-white/[0.08] bg-surface/75 px-3 py-1 text-xs font-medium text-muted backdrop-blur-md">
              {group.label}
            </span>
          </div>
          {group.messages.map((msg, index) => {
            const previousMessage = group.messages[index - 1];
            const nextMessage = group.messages[index + 1];
            const sameAsPrevious =
              previousMessage &&
              Number(previousMessage.senderId) === Number(msg.senderId);
            const sameAsNext =
              nextMessage &&
              Number(nextMessage.senderId) === Number(msg.senderId);
            const isLatestSeen =
              Number(msg.senderId) === currentUserId &&
              Number(msg.MessageId) === latestSeenMessageId;

            return (
              <MemoizedMessageItem
                key={msg.MessageId ?? `${msg.senderId}-${index}`}
                currentUserId={currentUserId}
                isAnimating={animatingMessageIds.has(Number(msg.MessageId))}
                isLatestSeen={isLatestSeen}
                msg={msg}
                sameAsNext={sameAsNext}
                sameAsPrevious={sameAsPrevious}
                shouldReduceMotion={shouldReduceMotion}
              />
            );
          })}
        </React.Fragment>
      ))}
    </div>
  );
}

export default memo(MessageList);
