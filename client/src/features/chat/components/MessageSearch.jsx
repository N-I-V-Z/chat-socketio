import { useEffect, useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { searchConversationMessages, searchGroupMessages } from "../api";

const dateFormatter = new Intl.DateTimeFormat("vi-VN", {
  dateStyle: "medium",
  timeStyle: "short",
});

function MessageSearch({
  conversationId,
  groupId = null,
  currentUserId,
  selectedUserName,
}) {
  const [input, setInput] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setQuery(input.trim()), 250);
    return () => clearTimeout(timer);
  }, [input]);

  const isValid = query.length >= 2 && query.length <= 100;
  const search = useInfiniteQuery({
    queryKey: ["message-search", conversationId, groupId, query],
    queryFn: ({ pageParam }) =>
      groupId
        ? searchGroupMessages(groupId, query, pageParam)
        : searchConversationMessages(conversationId, query, pageParam),
    enabled: isValid,
    staleTime: 0,
    initialPageParam: null,
    getNextPageParam: (page) => (page.hasMore ? page.nextCursor : undefined),
  });
  const results = search.data?.pages.flatMap((page) => page.items) || [];
  const isCurrentQuery = input.trim() === query;

  return (
    <section
      aria-label="Kết quả tìm kiếm"
      className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6"
    >
      <label
        htmlFor="message-search-input"
        className="mb-2 block text-sm font-semibold text-ink"
      >
        Tìm nội dung tin nhắn
      </label>
      <input
        id="message-search-input"
        type="search"
        aria-label="Tìm nội dung tin nhắn"
        maxLength={100}
        value={input}
        onChange={(event) => setInput(event.target.value)}
        placeholder="Nhập ít nhất 2 ký tự..."
        className="min-h-11 w-full rounded-xl border border-white/15 bg-black/20 px-3 text-sm text-ink placeholder:text-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
      />
      {!isValid && (
        <p className="mt-4 text-sm text-muted">
          Nhập ít nhất 2 ký tự để tìm trong cuộc trò chuyện.
        </p>
      )}
      {isValid && isCurrentQuery && search.isPending && (
        <p role="status" className="mt-4 text-sm text-muted">
          Đang tìm kiếm...
        </p>
      )}
      {isValid && isCurrentQuery && search.isError && (
        <div role="alert" className="mt-4 text-sm text-danger">
          Không thể tìm tin nhắn.{" "}
          <button
            type="button"
            onClick={() => search.refetch()}
            className="underline"
          >
            Thử lại
          </button>
        </div>
      )}
      {isValid &&
        isCurrentQuery &&
        search.isSuccess &&
        results.length === 0 && (
          <p className="mt-4 text-sm text-muted">
            Không tìm thấy tin nhắn phù hợp.
          </p>
        )}
      {isValid && isCurrentQuery && results.length > 0 && (
        <ul className="mt-4 space-y-2" aria-label="Tin nhắn tìm thấy">
          {results.map((message) => {
            const date = message.Timestamp ? new Date(message.Timestamp) : null;
            return (
              <li
                key={message.MessageId}
                className="rounded-xl border border-white/[0.08] bg-white/[0.04] p-3"
              >
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                  <span className="font-semibold text-ink">
                    {Number(message.SenderId) === currentUserId
                      ? "Bạn"
                      : selectedUserName}
                  </span>
                  <time
                    dateTime={
                      !date || Number.isNaN(date.getTime())
                        ? undefined
                        : date.toISOString()
                    }
                  >
                    {!date || Number.isNaN(date.getTime())
                      ? "Không rõ thời gian"
                      : dateFormatter.format(date)}
                  </time>
                </div>
                <p className="mt-2 whitespace-pre-wrap break-words text-sm text-ink">
                  {message.MessageText}
                </p>
              </li>
            );
          })}
        </ul>
      )}
      {isValid && isCurrentQuery && search.hasNextPage && (
        <button
          type="button"
          onClick={() => search.fetchNextPage()}
          disabled={search.isFetchingNextPage}
          className="mt-4 min-h-11 rounded-xl border border-white/15 px-4 text-sm font-semibold text-ink disabled:opacity-50"
        >
          {search.isFetchingNextPage ? "Đang tải..." : "Xem thêm kết quả"}
        </button>
      )}
    </section>
  );
}

export default MessageSearch;
