import React, { memo, useEffect, useMemo, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { MoreVertical } from "lucide-react";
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
  onReply,
  onEdit,
  onUnsend,
  busyMessageId,
}) {
  const isSent = Number(msg.senderId) === currentUserId;
  const [isEditing, setIsEditing] = useState(false);
  const [editText, setEditText] = useState(msg.message || "");
  const [isConfirmingUnsend, setIsConfirmingUnsend] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [menuOpensBelow, setMenuOpensBelow] = useState(false);
  const [menuAlignRight, setMenuAlignRight] = useState(isSent);
  const [showTouchActions, setShowTouchActions] = useState(false);
  const actionAreaRef = useRef(null);
  const menuButtonRef = useRef(null);
  const menuRef = useRef(null);
  const isBusy = Number(busyMessageId) === Number(msg.MessageId);
  const date = toValidDate(msg.Timestamp);
  const time = formatMessageTime(msg.Timestamp);

  useEffect(() => {
    if (!isMenuOpen && !showTouchActions) return undefined;
    const handleOutsidePointer = (event) => {
      if (actionAreaRef.current?.contains(event.target)) return;
      setIsMenuOpen(false);
      setIsConfirmingUnsend(false);
      setShowTouchActions(false);
    };
    const handleEscape = (event) => {
      if (event.key !== "Escape") return;
      setIsMenuOpen(false);
      setIsConfirmingUnsend(false);
      menuButtonRef.current?.focus();
    };
    document.addEventListener("pointerdown", handleOutsidePointer);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("pointerdown", handleOutsidePointer);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [isMenuOpen, showTouchActions]);

  useEffect(() => {
    if (isMenuOpen)
      menuRef.current?.querySelector('[role="menuitem"]')?.focus();
  }, [isMenuOpen, isConfirmingUnsend]);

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
      <div
        ref={actionAreaRef}
        className={`group flex max-w-[92%] items-center gap-2 sm:max-w-[72%] ${isSent ? "flex-row-reverse" : ""}`}
        onTouchEnd={() => setShowTouchActions(true)}
      >
        <div className="min-w-0 flex-1">
          {msg.replyToMessageId && (
            <div className="mb-1 rounded-xl border-l-2 border-cyan-300/60 bg-white/[0.05] px-3 py-1.5 text-xs text-muted">
              <span className="font-semibold text-cyan-100">
                Trả lời tin nhắn
              </span>
              <p className="max-w-64 truncate">
                {msg.replyTo?.deletedAt
                  ? "Tin nhắn đã gỡ"
                  : msg.replyTo?.MessageText || "Tệp đính kèm"}
              </p>
            </div>
          )}
          {isEditing ? (
            <form
              className="rounded-xl border border-cyan-300/30 bg-surface p-2"
              onSubmit={async (event) => {
                event.preventDefault();
                if (
                  editText.trim() &&
                  (await onEdit(msg.MessageId, editText.trim()))
                )
                  setIsEditing(false);
              }}
            >
              <textarea
                aria-label="Chỉnh sửa tin nhắn"
                value={editText}
                maxLength={4000}
                onChange={(event) => setEditText(event.target.value)}
                className="min-h-20 w-full resize-y rounded-lg bg-black/20 p-2 text-sm text-ink"
              />
              <div className="mt-1 flex justify-end gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setIsEditing(false)}
                  className="rounded-lg px-2 py-1 text-muted"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={isBusy || !editText.trim()}
                  className="rounded-lg bg-cyan-500 px-2 py-1 font-semibold text-white"
                >
                  Lưu
                </button>
              </div>
            </form>
          ) : msg.deletedAt ? (
            <p className="rounded-xl border border-white/10 bg-white/[0.04] px-4 py-2 text-sm italic text-muted">
              Tin nhắn đã gỡ
            </p>
          ) : null}
          {!isEditing && !msg.deletedAt && msg.message && (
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
          {!msg.deletedAt && msg.attachments?.length > 0 && (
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
              {time && date && (
                <time dateTime={date.toISOString()}>{time}</time>
              )}
              {msg.editedAt && !msg.deletedAt && <span>Đã sửa</span>}
              {isLatestSeen && <span>Đã xem</span>}
            </div>
          )}
        </div>
        {!msg.deletedAt && !isEditing && (
          <div className="relative shrink-0 self-center">
            <button
              ref={menuButtonRef}
              type="button"
              aria-label={`Tùy chọn tin nhắn ${msg.MessageId}`}
              aria-haspopup="menu"
              aria-expanded={isMenuOpen}
              onClick={(event) => {
                const scrollArea =
                  actionAreaRef.current?.closest('[role="log"]');
                const trigger = event.currentTarget.getBoundingClientRect();
                const bounds = scrollArea?.getBoundingClientRect() ?? {
                  top: 0,
                  left: 0,
                  right: window.innerWidth,
                };
                const availableAbove = trigger.top - bounds.top;
                setMenuOpensBelow(availableAbove < 160);
                setMenuAlignRight(
                  isSent
                    ? trigger.right - 144 >= bounds.left + 8
                    : trigger.left + 144 > bounds.right - 8,
                );
                setIsMenuOpen((open) => !open);
                setIsConfirmingUnsend(false);
              }}
              className={`grid size-8 place-items-center rounded-lg border border-white/10 bg-surface/90 text-muted shadow-sm transition-opacity hover:border-white/20 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 ${isMenuOpen || showTouchActions ? "opacity-100" : "pointer-events-none opacity-0 group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100"}`}
            >
              <MoreVertical aria-hidden="true" className="size-4" />
            </button>
            {isMenuOpen && (
              <div
                ref={menuRef}
                role="menu"
                aria-label={`Thao tác tin nhắn ${msg.MessageId}`}
                onKeyDown={(event) => {
                  if (event.key !== "ArrowDown" && event.key !== "ArrowUp")
                    return;
                  const items = [
                    ...event.currentTarget.querySelectorAll(
                      '[role="menuitem"]',
                    ),
                  ].filter((item) => !item.disabled);
                  const currentIndex = items.indexOf(document.activeElement);
                  const nextIndex =
                    event.key === "ArrowDown"
                      ? (currentIndex + 1) % items.length
                      : (currentIndex - 1 + items.length) % items.length;
                  items[nextIndex]?.focus();
                  event.preventDefault();
                }}
                className={`absolute z-30 min-w-36 rounded-xl border border-white/10 bg-surface p-1.5 text-xs shadow-panel ${menuOpensBelow ? "top-full mt-2" : "bottom-full mb-2"} ${menuAlignRight ? "right-0" : "left-0"}`}
              >
                {isConfirmingUnsend ? (
                  <>
                    <p className="px-2 py-1.5 text-muted">
                      Gỡ tin nhắn cho cả hai phía?
                    </p>
                    <button
                      role="menuitem"
                      type="button"
                      disabled={isBusy}
                      onClick={() => {
                        onUnsend(msg.MessageId);
                        setIsConfirmingUnsend(false);
                        setIsMenuOpen(false);
                      }}
                      className="block w-full rounded-lg px-2 py-2 text-left text-danger hover:bg-white/[0.06]"
                    >
                      Xác nhận gỡ
                    </button>
                    <button
                      role="menuitem"
                      type="button"
                      onClick={() => setIsConfirmingUnsend(false)}
                      className="block w-full rounded-lg px-2 py-2 text-left text-muted hover:bg-white/[0.06]"
                    >
                      Hủy
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      role="menuitem"
                      type="button"
                      onClick={() => {
                        onReply(msg.MessageId);
                        setIsMenuOpen(false);
                      }}
                      className="block w-full rounded-lg px-2 py-2 text-left text-ink hover:bg-white/[0.06]"
                    >
                      Trả lời
                    </button>
                    {isSent && !msg.attachments?.length && !!msg.message && (
                      <button
                        role="menuitem"
                        type="button"
                        onClick={() => {
                          setEditText(msg.message);
                          setIsEditing(true);
                          setIsMenuOpen(false);
                        }}
                        className="block w-full rounded-lg px-2 py-2 text-left text-ink hover:bg-white/[0.06]"
                      >
                        Sửa
                      </button>
                    )}
                    {isSent && (
                      <button
                        role="menuitem"
                        type="button"
                        onClick={() => setIsConfirmingUnsend(true)}
                        className="block w-full rounded-lg px-2 py-2 text-left text-danger hover:bg-white/[0.06]"
                      >
                        Gỡ
                      </button>
                    )}
                  </>
                )}
              </div>
            )}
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
    previous.busyMessageId === next.busyMessageId &&
    previous.msg.MessageId === next.msg.MessageId &&
    previous.msg.senderId === next.msg.senderId &&
    previous.msg.message === next.msg.message &&
    previous.msg.replyTo === next.msg.replyTo &&
    previous.msg.deletedAt === next.msg.deletedAt &&
    previous.msg.editedAt === next.msg.editedAt &&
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
  onReply,
  onEdit,
  onUnsend,
  busyMessageId,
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
                onReply={onReply}
                onEdit={onEdit}
                onUnsend={onUnsend}
                busyMessageId={busyMessageId}
              />
            );
          })}
        </React.Fragment>
      ))}
    </div>
  );
}

export default memo(MessageList);
