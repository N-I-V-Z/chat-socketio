import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { Bell, X } from "lucide-react";
import { getUnreadSummary, listChatUsers } from "../../features/chat/api";
import { queryKeys } from "../api/queryKeys";
import {
  disablePushNotifications,
  enablePushNotifications,
  pushStatus,
} from "./pushClient";

function NotificationBell({ userId }) {
  const navigate = useNavigate();
  const wrapperRef = useRef(null);
  const panelRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [push, setPush] = useState({ status: "loading", subscription: null });
  const [pushBusy, setPushBusy] = useState(false);
  const [pushError, setPushError] = useState("");
  const unreadQuery = useQuery({
    queryKey: queryKeys.unreadSummary(userId),
    queryFn: getUnreadSummary,
    enabled: Number.isSafeInteger(Number(userId)) && Number(userId) > 0,
    refetchInterval: 30_000,
  });
  const usersQuery = useQuery({
    queryKey: queryKeys.chatUsers(userId),
    queryFn: listChatUsers,
    enabled: open,
  });
  const unread = unreadQuery.data || [];
  const total = unread.reduce(
    (sum, item) => sum + Number(item.unreadCount || 0),
    0,
  );
  const users = new Map(
    (usersQuery.data || []).map((user) => [Number(user.userId), user]),
  );

  useEffect(() => {
    let active = true;
    pushStatus()
      .then(({ enabled, subscription, available }) => {
        if (active)
          setPush({
            status:
              available === false
                ? "unavailable"
                : enabled
                  ? "enabled"
                  : "disabled",
            subscription,
          });
      })
      .catch(() => {
        if (active) setPush({ status: "unsupported", subscription: null });
      });
    return () => {
      active = false;
    };
  }, [userId]);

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

  const togglePush = async () => {
    setPushBusy(true);
    setPushError("");
    try {
      if (push.status === "enabled") {
        await disablePushNotifications(push.subscription);
        setPush({ status: "disabled", subscription: null });
      } else {
        const subscription = await enablePushNotifications();
        setPush({ status: "enabled", subscription });
      }
    } catch (error) {
      setPushError(error.message || "Không thể thay đổi thông báo web.");
    } finally {
      setPushBusy(false);
    }
  };

  return (
    <div ref={wrapperRef} className="relative">
      <button
        type="button"
        aria-label={`Thông báo, ${total} tin nhắn chưa đọc`}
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
                  {total
                    ? `${total} tin nhắn chưa đọc`
                    : "Không có tin nhắn chưa đọc"}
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
            <ul
              className="mt-4 max-h-64 space-y-1 overflow-y-auto"
              aria-label="Hội thoại chưa đọc"
            >
              {unread.map((item) => (
                <li key={item.conversationId}>
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      navigate(`/chat?userId=${Number(item.peerUserId)}`);
                    }}
                    className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl px-3 text-left text-sm hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
                  >
                    <span className="truncate">
                      {users.get(Number(item.peerUserId))?.userName ||
                        `Người dùng #${item.peerUserId}`}
                    </span>
                    <span className="rounded-full bg-cyan-400/15 px-2 py-0.5 font-mono text-xs text-cyan-200">
                      {item.unreadCount}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <div className="mt-4 border-t border-white/10 pt-4">
              {push.status === "unsupported" ? (
                <p className="text-xs text-muted">
                  Trình duyệt này không hỗ trợ thông báo web.
                </p>
              ) : push.status === "unavailable" ? (
                <p className="text-xs text-muted">
                  Máy chủ chưa cấu hình thông báo web.
                </p>
              ) : (
                <button
                  type="button"
                  disabled={pushBusy || push.status === "loading"}
                  onClick={togglePush}
                  className="rounded-lg border border-cyan-300/30 px-3 py-2 text-sm font-semibold text-cyan-100 hover:bg-cyan-300/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 disabled:opacity-50"
                >
                  {push.status === "enabled"
                    ? "Tắt thông báo web trên thiết bị này"
                    : "Bật thông báo web"}
                </button>
              )}
              {pushError && (
                <p role="alert" className="mt-2 text-xs text-danger">
                  {pushError}
                </p>
              )}
            </div>
          </section>,
          document.body,
        )}
    </div>
  );
}

export default NotificationBell;
