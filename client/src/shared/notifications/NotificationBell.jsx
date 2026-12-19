import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { Bell, X } from "lucide-react";
import {
  getUnreadSummary,
  getNotificationPage,
  getUnreadFriendCount,
  markFriendNotificationsRead,
} from "../../features/chat/api";
import { queryKeys } from "../api/queryKeys";
import { relativeTime } from "./relativeTime";
import {
  notifyNotificationChange,
  refreshNotificationFirstPage,
} from "./notificationHistoryCache";

function NotificationBell({ userId }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const wrapperRef = useRef(null);
  const panelRef = useRef(null);
  const listRef = useRef(null);
  const loadMoreRef = useRef(null);
  const markingReadRef = useRef(false);
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(Date.now());
  const enabled = Number.isSafeInteger(Number(userId)) && Number(userId) > 0;
  const historyKey = useMemo(
    () => queryKeys.notificationHistory(userId),
    [userId],
  );
  const unreadQuery = useQuery({
    queryKey: queryKeys.unreadSummary(userId),
    queryFn: getUnreadSummary,
    enabled,
    refetchInterval: 30_000,
  });
  const friendCountQuery = useQuery({
    queryKey: queryKeys.unreadFriendCount(userId),
    queryFn: getUnreadFriendCount,
    enabled,
    refetchInterval: 30_000,
  });
  const refreshQuery = useQuery({
    queryKey: queryKeys.notificationRefresh(userId),
    queryFn: () => 0,
    enabled: false,
    initialData: 0,
  });
  const historyQuery = useInfiniteQuery({
    queryKey: historyKey,
    queryFn: getNotificationPage,
    initialPageParam: null,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    enabled: enabled && open,
    staleTime: Infinity,
    refetchOnMount: false,
    refetchOnWindowFocus: false,
  });
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = historyQuery;
  const history = historyQuery.data?.pages.flatMap((page) => page.items) || [];
  const unseenFriends = friendCountQuery.data || 0;
  const unread = [...(unreadQuery.data || [])].sort(
    (a, b) =>
      new Date(b.latestMessageAt || 0).getTime() -
      new Date(a.latestMessageAt || 0).getTime(),
  );
  const unreadMessages = unread.reduce(
    (sum, item) => sum + Number(item.unreadCount || 0),
    0,
  );
  const total = unreadMessages + unseenFriends;

  useEffect(() => {
    if (!open || !enabled || !queryClient.getQueryData(historyKey)) return;
    void refreshNotificationFirstPage(queryClient, userId, getNotificationPage);
  }, [open, enabled, historyKey, queryClient, refreshQuery.data, userId]);

  useEffect(() => {
    if (!open || !unseenFriends || markingReadRef.current) return;
    markingReadRef.current = true;
    void markFriendNotificationsRead()
      .then(() => notifyNotificationChange(queryClient, userId))
      .catch(() => {})
      .finally(() => {
        markingReadRef.current = false;
      });
  }, [open, unseenFriends, queryClient, userId]);

  useEffect(() => {
    if (
      !open ||
      !hasNextPage ||
      !loadMoreRef.current ||
      !listRef.current ||
      typeof IntersectionObserver === "undefined"
    )
      return undefined;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting && !isFetchingNextPage) void fetchNextPage();
      },
      { root: listRef.current, rootMargin: "100px" },
    );
    observer.observe(loadMoreRef.current);
    return () => observer.disconnect();
  }, [open, hasNextPage, isFetchingNextPage, fetchNextPage]);

  useEffect(() => {
    if (!open) return undefined;
    setNow(Date.now());
    const interval = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(interval);
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const handleKey = (event) => {
      if (event.key === "Escape") setOpen(false);
    };
    const handlePointer = (event) => {
      if (
        !wrapperRef.current?.contains(event.target) &&
        !panelRef.current?.contains(event.target)
      )
        setOpen(false);
    };
    document.addEventListener("keydown", handleKey);
    document.addEventListener("pointerdown", handlePointer);
    return () => {
      document.removeEventListener("keydown", handleKey);
      document.removeEventListener("pointerdown", handlePointer);
    };
  }, [open]);

  const openItem = (item, isUnread) => {
    setOpen(false);
    navigate(
      item.conversationKind === "group" && item.groupId
        ? `/chat?groupId=${Number(item.groupId)}`
        : item.type === "friend_invitation"
          ? "/chat?friends=invitations"
          : `/chat?userId=${Number(isUnread ? item.peerUserId : item.actorId)}`,
    );
  };

  return (
    <div ref={wrapperRef} className="relative">
      <button
        type="button"
        aria-label={`Thông báo, ${total} chưa đọc`}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((value) => !value)}
        className="relative grid size-11 place-items-center rounded-xl text-white/70 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
      >
        <Bell aria-hidden="true" className="size-5" />
        {total > 0 && (
          <span
            aria-hidden="true"
            className="absolute -right-1 -top-1 grid min-w-5 place-items-center rounded-full bg-cyan-400 px-1 text-[10px] font-bold text-slate-950"
          >
            {total > 99 ? "99+" : total}
          </span>
        )}
      </button>
      {open &&
        createPortal(
          <section
            ref={panelRef}
            role="dialog"
            aria-label="Thông báo"
            className="fixed right-3 top-16 z-[100] w-[min(22rem,calc(100vw-1.5rem))] rounded-2xl border border-white/10 bg-surface p-4 text-ink shadow-panel lg:bottom-4 lg:left-24 lg:right-auto lg:top-auto"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-bold">Thông báo</h2>
                <p className="mt-1 text-sm text-muted">
                  {unreadMessages
                    ? `${unreadMessages} tin nhắn chưa đọc`
                    : "Không có tin nhắn chưa đọc"}
                  {unseenFriends > 0 &&
                    ` · ${unseenFriends} thông báo kết nối mới`}
                </p>
              </div>
              <button
                type="button"
                aria-label="Đóng thông báo"
                onClick={() => setOpen(false)}
                className="grid size-9 place-items-center rounded-lg hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
              >
                <X aria-hidden="true" className="size-4" />
              </button>
            </div>
            {(unreadQuery.isError || friendCountQuery.isError) && (
              <p role="alert" className="mt-3 text-sm text-danger">
                Không thể tải thông báo.{" "}
                <button
                  type="button"
                  onClick={() => {
                    void unreadQuery.refetch();
                    void friendCountQuery.refetch();
                  }}
                  className="underline"
                >
                  Thử lại
                </button>
              </p>
            )}
            {historyQuery.isError && (
              <p role="alert" className="mt-3 text-sm text-danger">
                Không thể tải lịch sử thông báo.{" "}
                <button
                  type="button"
                  onClick={() => historyQuery.refetch()}
                  className="underline"
                >
                  Thử lại
                </button>
              </p>
            )}
            <ul
              ref={listRef}
              className="mt-4 max-h-64 space-y-1 overflow-y-auto"
              aria-label="Danh sách thông báo"
            >
              {unread.map((item) => (
                <li key={`unread-${item.conversationId}`}>
                  <button
                    type="button"
                    onClick={() => openItem(item, true)}
                    className="flex min-h-11 w-full items-center rounded-xl px-3 py-2 text-left text-sm hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
                  >
                    <span className="min-w-0">
                      <span className="block">
                        Bạn có {item.unreadCount} tin nhắn chưa đọc từ{" "}
                        <strong>
                          {item.peerName || `Người dùng #${item.peerUserId}`}
                        </strong>
                      </span>
                      {item.latestMessageAt && (
                        <time
                          dateTime={item.latestMessageAt}
                          className="mt-1 block text-xs text-muted"
                        >
                          {relativeTime(item.latestMessageAt, now)}
                        </time>
                      )}
                    </span>
                  </button>
                </li>
              ))}
              {history.map((item) => (
                <li key={`history-${item.notificationId}`}>
                  <button
                    type="button"
                    onClick={() => openItem(item, false)}
                    className="flex min-h-11 w-full items-center rounded-xl px-3 py-2 text-left text-sm hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
                  >
                    <span className="min-w-0">
                      <span className="block">
                        {item.type === "message" &&
                        item.conversationKind === "group" ? (
                          <>
                            <strong>{item.conversationName}</strong> có tin nhắn
                            mới trong nhóm.
                          </>
                        ) : item.type === "message" ? (
                          <>
                            <strong>{item.actorName}</strong> đã gửi một tin
                            nhắn.
                          </>
                        ) : item.type === "group_invitation" ? (
                          <>
                            <strong>{item.actorName}</strong> đã mời bạn vào
                            nhóm <strong>{item.conversationName}</strong>.
                          </>
                        ) : item.type === "friend_invitation" ? (
                          <>
                            <strong>{item.actorName}</strong> đã gửi lời mời kết
                            bạn.
                          </>
                        ) : (
                          <>
                            <strong>{item.actorName}</strong> đã đồng ý lời mời
                            kết bạn.
                          </>
                        )}
                      </span>
                      {item.createdAt && (
                        <time
                          dateTime={item.createdAt}
                          className="mt-1 block text-xs text-muted"
                        >
                          {relativeTime(item.createdAt, now)}
                        </time>
                      )}
                    </span>
                  </button>
                </li>
              ))}
              {hasNextPage && (
                <li
                  ref={loadMoreRef}
                  className="py-2 text-center text-sm text-muted"
                >
                  <button
                    type="button"
                    onClick={() => fetchNextPage()}
                    disabled={isFetchingNextPage}
                    className="underline disabled:opacity-50"
                  >
                    {isFetchingNextPage ? "Đang tải..." : "Tải thêm thông báo"}
                  </button>
                </li>
              )}
            </ul>
            {!unread.length &&
              !history.length &&
              !historyQuery.isLoading &&
              !historyQuery.isError && (
                <p className="mt-4 text-sm text-muted">Chưa có thông báo.</p>
              )}
          </section>,
          document.body,
        )}
    </div>
  );
}

export default NotificationBell;
