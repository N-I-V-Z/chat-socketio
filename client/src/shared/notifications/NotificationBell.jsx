import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { Bell, X } from "lucide-react";
import {
  getUnreadSummary,
  listFriendNotifications,
  markFriendNotificationsRead,
} from "../../features/chat/api";
import { queryKeys } from "../api/queryKeys";
import { relativeTime } from "./relativeTime";

function NotificationBell({ userId }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const wrapperRef = useRef(null);
  const panelRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(Date.now());
  const unreadQuery = useQuery({
    queryKey: queryKeys.unreadSummary(userId),
    queryFn: getUnreadSummary,
    enabled: Number.isSafeInteger(Number(userId)) && Number(userId) > 0,
    refetchInterval: 30_000,
  });
  const friendQuery = useQuery({
    queryKey: ["friend-notifications", Number(userId)],
    queryFn: listFriendNotifications,
    enabled: Number.isSafeInteger(Number(userId)) && Number(userId) > 0,
    refetchInterval: 30_000,
  });
  const friendNotifications = friendQuery.data || [];
  const unseenFriends = friendNotifications.filter((item) => !item.readAt);
  const unread = [...(unreadQuery.data || [])].sort(
    (a, b) =>
      new Date(b.latestMessageAt || 0).getTime() -
      new Date(a.latestMessageAt || 0).getTime(),
  );
  const unreadMessages = unread.reduce(
    (sum, item) => sum + Number(item.unreadCount || 0),
    0,
  );
  const total = unreadMessages + unseenFriends.length;
  const entries = [
    ...unread.map((item) => ({
      kind: "message",
      item,
      at: item.latestMessageAt,
    })),
    ...friendNotifications.map((item) => ({
      kind: "friend",
      item,
      at: item.createdAt,
    })),
  ].sort((a, b) => (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0));

  useEffect(() => {
    if (!open) return;
    const ids = (friendQuery.data || [])
      .filter((item) => !item.readAt)
      .map((item) => item.invitationId);
    if (!ids.length) return;
    void markFriendNotificationsRead(ids)
      .then(() =>
        queryClient.invalidateQueries({
          queryKey: ["friend-notifications", Number(userId)],
        }),
      )
      .catch(() => {});
  }, [open, friendQuery.data, queryClient, userId]);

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
                  {unseenFriends.length > 0 &&
                    ` · ${unseenFriends.length} thông báo bạn bè mới`}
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
            {unreadQuery.isError && (
              <p role="alert" className="mt-3 text-sm text-danger">
                Không thể tải thông báo.{" "}
                <button
                  type="button"
                  onClick={() => unreadQuery.refetch()}
                  className="underline"
                >
                  Thử lại
                </button>
              </p>
            )}
            {friendQuery.isError && (
              <p role="alert" className="mt-3 text-sm text-danger">
                Không thể tải thông báo bạn bè.{" "}
                <button
                  type="button"
                  onClick={() => friendQuery.refetch()}
                  className="underline"
                >
                  Thử lại
                </button>
              </p>
            )}
            <ul
              className="mt-4 max-h-64 space-y-1 overflow-y-auto"
              aria-label="Danh sách thông báo"
            >
              {entries.map(({ kind, item }) => (
                <li
                  key={
                    kind === "friend"
                      ? `friend-${item.invitationId}`
                      : `message-${item.conversationId}`
                  }
                >
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      navigate(
                        kind === "message"
                          ? `/chat?userId=${Number(item.peerUserId)}`
                          : item.type === "friend_invitation"
                            ? "/chat?friends=invitations"
                            : `/chat?userId=${Number(item.actorId)}`,
                      );
                    }}
                    className="flex min-h-11 w-full items-center rounded-xl px-3 py-2 text-left text-sm hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
                  >
                    <span className="min-w-0">
                      <span className="block">
                        {kind === "message" ? (
                          <>
                            Bạn có {item.unreadCount} tin nhắn chưa đọc từ{" "}
                            <strong>
                              {item.peerName ||
                                `Người dùng #${item.peerUserId}`}
                            </strong>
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
                      {(kind === "message"
                        ? item.latestMessageAt
                        : item.createdAt) && (
                        <time
                          dateTime={
                            kind === "message"
                              ? item.latestMessageAt
                              : item.createdAt
                          }
                          className="mt-1 block text-xs text-muted"
                        >
                          {relativeTime(
                            kind === "message"
                              ? item.latestMessageAt
                              : item.createdAt,
                            now,
                          )}
                        </time>
                      )}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>,
          document.body,
        )}
    </div>
  );
}

export default NotificationBell;
