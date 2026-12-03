import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useReducedMotion } from "framer-motion";
import { ArrowUpRight } from "lucide-react";
import Button from "../../../shared/ui/Button";

function ChatInput({
  canSend,
  draftKey,
  draftsRef,
  draftRestore,
  isSending,
  onSendMessage,
}) {
  const textareaRef = useRef(null);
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
        <Button
          type="submit"
          variant={message.trim() ? "primary" : "secondary"}
          aria-label="Gửi tin nhắn"
          title="Gửi tin nhắn"
          disabled={isSending || !message.trim() || !canSend}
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
      <p className="mt-2 px-2 text-xs text-muted">
        Nhấn Enter để gửi, Shift + Enter để xuống dòng
      </p>
    </form>
  );
}

export default ChatInput;
