import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useReducedMotion } from "framer-motion";
import { ArrowUpRight, Paperclip, X, RotateCw } from "lucide-react";
import Button from "../../../shared/ui/Button";

function ChatInput({
  canSend,
  draftKey,
  draftsRef,
  draftRestore,
  isSending,
  onSendMessage,
  attachments = [],
  onChooseFiles,
  onRemoveFile,
  onRetryFile,
  replyTarget,
  onCancelReply,
}) {
  const textareaRef = useRef(null);
  const fileInputRef = useRef(null);
  const observedRestoreIdRef = useRef(draftRestore?.id || 0);
  const [message, setMessage] = useState(
    () => draftsRef.current[draftKey] || "",
  );
  const shouldReduceMotion = useReducedMotion();

  useEffect(() => {
    if (!draftRestore || draftRestore.id <= observedRestoreIdRef.current) {
      return;
    }

    observedRestoreIdRef.current = draftRestore.id;
    if (draftRestore.key === draftKey) {
      setMessage(draftRestore.value);
    }
  }, [draftKey, draftRestore]);

  useLayoutEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = "auto";
    const nextHeight = Math.min(Math.max(textarea.scrollHeight, 40), 128);
    textarea.style.height = `${nextHeight}px`;
    textarea.style.overflowY = textarea.scrollHeight > 128 ? "auto" : "hidden";
  }, [message]);

  const handleChange = (event) => {
    const nextMessage = event.target.value;
    setMessage(nextMessage);
    draftsRef.current[draftKey] = nextMessage;
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    if (onSendMessage(message)) {
      setMessage("");
      draftsRef.current[draftKey] = "";
    }
  };

  const handleKeyDown = (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      handleSubmit(event);
    }
  };

  return (
    <form
      className="border-t border-white/[0.08] bg-surface/65 p-3 backdrop-blur-none sm:px-6 sm:py-4 sm:backdrop-blur-sm xl:px-8"
      onSubmit={handleSubmit}
    >
      {replyTarget && (
        <div className="mb-2 flex items-center gap-3 rounded-xl border-l-2 border-cyan-300/60 bg-white/[0.05] px-3 py-2 text-xs">
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-cyan-100">Đang trả lời</p>
            <p className="truncate text-muted">
              {replyTarget.message || "Tệp đính kèm"}
            </p>
          </div>
          <button
            type="button"
            aria-label="Hủy trả lời"
            onClick={onCancelReply}
            className="rounded-lg p-1 text-muted hover:text-ink"
          >
            <X className="size-4" />
          </button>
        </div>
      )}
      <div className="flex items-end gap-2">
        <label
          htmlFor="chat-message"
          onPointerDown={(event) => {
            if (event.target !== textareaRef.current) {
              textareaRef.current?.focus();
            }
          }}
          className="flex min-h-14 min-w-0 flex-1 cursor-text items-end rounded-2xl border border-white/10 bg-black/15 p-2 transition-[border-color,box-shadow] focus-within:border-cyan-300/35 focus-within:ring-2 focus-within:ring-cyan-400/15"
        >
          <span className="sr-only">Tin nhắn mới</span>
          <textarea
            ref={textareaRef}
            id="chat-message"
            rows={1}
            value={message}
            onChange={handleChange}
            onKeyDown={handleKeyDown}
            placeholder="Nhập tin nhắn..."
            className="max-h-32 min-h-10 w-full resize-none overflow-hidden bg-transparent px-2 py-2 text-sm leading-6 text-ink placeholder:text-muted focus:outline-none focus-visible:ring-0 focus-visible:ring-offset-0"
          />
        </label>
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept="image/png,image/jpeg,image/webp,application/pdf,video/mp4,application/zip"
          className="sr-only"
          aria-label="Chọn file đính kèm"
          onChange={(event) => {
            onChooseFiles?.(event.target.files);
            event.target.value = "";
          }}
        />
        <Button
          type="button"
          variant="secondary"
          aria-label="Đính kèm file"
          title="Đính kèm file"
          disabled={!canSend || isSending || attachments.length >= 5}
          onClick={() => fileInputRef.current?.click()}
          className="size-14 min-h-14 shrink-0 rounded-2xl px-0"
        >
          <Paperclip aria-hidden="true" className="size-5" />
        </Button>
        <Button
          type="submit"
          variant={
            message.trim() || attachments.length ? "primary" : "secondary"
          }
          aria-label="Gửi tin nhắn"
          title="Gửi tin nhắn"
          disabled={
            isSending ||
            (!message.trim() && !attachments.length) ||
            !canSend ||
            attachments.some((item) => item.status !== "ready")
          }
          whileHover={
            shouldReduceMotion
              ? undefined
              : {
                  rotate: message.trim() ? 3 : 0,
                  scale: message.trim() ? 1.04 : 1,
                }
          }
          className="size-14 min-h-14 shrink-0 rounded-2xl px-0"
        >
          <ArrowUpRight
            aria-hidden="true"
            className="size-5 transition-transform group-hover:rotate-[-8deg]"
            strokeWidth={1.8}
          />
        </Button>
      </div>
      {attachments.length > 0 && (
        <ul className="mt-2 space-y-1 px-2 text-xs" aria-label="File đính kèm">
          {attachments.map((item) => (
            <li
              key={item.localId}
              className="flex items-center gap-2 rounded-lg bg-white/5 px-2 py-1"
            >
              <span className="min-w-0 flex-1 truncate">{item.file.name}</span>
              <span>
                {item.status === "ready"
                  ? "Sẵn sàng"
                  : item.status === "error"
                    ? item.uncertain
                      ? "Cần kiểm tra file"
                      : item.needsFile
                        ? "Cần chọn lại file"
                        : "Lỗi upload"
                    : item.progress >= 100
                      ? "Đang xử lý..."
                      : `${item.progress || 0}%`}
              </span>
              {item.status === "error" && !item.uncertain && (
                <button
                  type="button"
                  disabled={isSending}
                  onClick={() => onRetryFile(item.localId)}
                  aria-label={`Thử lại ${item.file.name}`}
                >
                  <RotateCw className="size-4" />
                </button>
              )}
              <button
                type="button"
                disabled={isSending}
                onClick={() => onRemoveFile(item.localId)}
                aria-label={`Bỏ ${item.file.name}`}
              >
                <X className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2 px-2 text-xs text-muted">
        Nhấn Enter để gửi, Shift + Enter để xuống dòng
      </p>
    </form>
  );
}

export default ChatInput;
