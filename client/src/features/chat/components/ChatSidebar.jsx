import { useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Search } from "lucide-react";
import { cn } from "../../../shared/ui/cn";

function ChatSidebar({
  isMobileConversationOpen,
  isSocketConnected,
  onSelectUser,
  unreadCountByPeer,
  unreadSummaryQuery,
  user,
  userList,
  userListQuery,
  selectedUserId,
}) {
  const [search, setSearch] = useState("");
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const shouldReduceMotion = useReducedMotion();
  const filteredUsers = userList.filter((listedUser) =>
    listedUser.userName
      ?.toLocaleLowerCase()
      .includes(search.trim().toLocaleLowerCase()),
  );

  return (
    <aside
      aria-label="Danh sách liên hệ"
      className={cn(
        "min-h-0 flex-col overflow-hidden border-white/10 bg-surface/75 backdrop-blur-xl lg:rounded-[1.65rem] lg:border lg:shadow-panel",
        isMobileConversationOpen ? "hidden lg:flex" : "flex",
      )}
    >
      <div className="flex items-center justify-between gap-3 border-b border-white/[0.08] px-5 py-6 lg:px-6 lg:py-7">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-cyan-300">
            Không gian của bạn
          </p>
          <h1 className="mt-2 text-2xl font-bold tracking-[-0.05em]">
            Trò chuyện
          </h1>
        </div>
        <span className="grid size-11 shrink-0 place-items-center rounded-2xl border border-white/10 bg-gradient-to-br from-cyan-300/15 to-indigo-400/10 text-sm font-bold text-cyan-100">
          {user?.userName?.slice(0, 1)?.toLocaleUpperCase() || "?"}
        </span>
      </div>

      <div className="flex items-center justify-between px-5 pb-3 pt-6 lg:px-6">
        <h2 className="text-sm font-bold tracking-[-0.02em]">Liên hệ</h2>
        {!userListQuery.isPending && (
          <span className="rounded-full border border-white/[0.08] bg-white/[0.04] px-2.5 py-1 font-mono text-[10px] font-medium text-muted">
            {userList.length.toString().padStart(2, "0")}
          </span>
        )}
      </div>

      <motion.label
        className="mx-4 mb-3 flex min-h-11 items-center gap-2.5 rounded-xl border border-white/[0.08] bg-black/10 px-3 text-muted transition-[border-color,box-shadow] focus-within:border-cyan-300/30 focus-within:shadow-[0_0_26px_-18px_rgba(6,182,212,0.9)]"
        animate={{
          scale: !shouldReduceMotion && isSearchFocused ? 1.015 : 1,
        }}
        transition={{ type: "spring", stiffness: 360, damping: 26 }}
      >
        <Search
          aria-hidden="true"
          className="size-4 shrink-0"
          strokeWidth={1.8}
        />
        <span className="sr-only">Tìm kiếm liên hệ</span>
        <input
          type="search"
          aria-label="Tìm kiếm liên hệ"
          placeholder="Tìm nhanh liên hệ..."
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          onFocus={() => setIsSearchFocused(true)}
          onBlur={() => setIsSearchFocused(false)}
          className="min-w-0 flex-1 bg-transparent text-sm text-ink placeholder:text-muted/70 focus:outline-none"
        />
        <kbd className="hidden rounded-md border border-white/[0.08] px-1.5 py-0.5 font-mono text-[9px] text-muted/70 sm:inline">
          /
        </kbd>
      </motion.label>

      <ul
        aria-label="Danh sách người dùng"
        className="min-h-0 flex-1 space-y-1.5 overflow-y-auto px-3 pb-5 lg:px-4"
      >
        {userListQuery.isPending && (
          <li className="space-y-2 px-2 py-3" role="status">
            <span className="block h-11 animate-pulse rounded-xl bg-white/[0.05] motion-reduce:animate-none" />
            <span className="block h-11 animate-pulse rounded-xl bg-white/[0.05] motion-reduce:animate-none" />
            <span className="sr-only">Đang tải danh sách người dùng</span>
          </li>
        )}
        {userListQuery.isError && (
          <li className="px-2 py-3 text-sm text-danger" role="alert">
            <p>Không thể tải danh sách người dùng.</p>
            <button
              type="button"
              onClick={() => userListQuery.refetch()}
              className="mt-2 font-semibold underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger"
            >
              Thử lại
            </button>
          </li>
        )}
        {filteredUsers.map((listedUser) => {
          const isSelected = Number(listedUser.userId) === selectedUserId;
          const isOnline = isSocketConnected && listedUser.isOnline === true;
          const presenceLabel = !isSocketConnected
            ? "Trạng thái chưa khả dụng"
            : isOnline
              ? "Đang hoạt động"
              : "Không hoạt động";
          const unreadCount =
            unreadCountByPeer.get(Number(listedUser.userId)) || 0;
          return (
            <li key={listedUser.userId}>
              <motion.button
                type="button"
                aria-current={isSelected ? "true" : undefined}
                aria-describedby={`contact-presence-${listedUser.userId}`}
                onClick={() => onSelectUser(listedUser.userId)}
                whileHover={
                  shouldReduceMotion ? undefined : { x: 2, scale: 1.005 }
                }
                whileTap={shouldReduceMotion ? undefined : { scale: 0.985 }}
                transition={{ type: "spring", stiffness: 440, damping: 28 }}
                className={cn(
                  "flex min-h-16 w-full items-center gap-3 rounded-xl border px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400",
                  isSelected
                    ? "border-cyan-300/15 bg-cyan-300/[0.08] text-cyan-100"
                    : "border-transparent text-ink hover:border-white/[0.06] hover:bg-white/[0.04]",
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "relative grid size-10 shrink-0 place-items-center rounded-2xl text-sm font-bold",
                    unreadCount > 0 &&
                      "ring-2 ring-cyan-300/50 ring-offset-2 ring-offset-surface",
                    isSelected
                      ? "bg-gradient-to-br from-cyan-400 to-blue-500 text-white"
                      : "bg-white/[0.07] text-white/75",
                  )}
                >
                  {listedUser.userName?.slice(0, 1)?.toLocaleUpperCase() || "?"}
                  <span
                    className={cn(
                      "absolute -bottom-0.5 -right-0.5 size-3 rounded-full border-2 border-surface",
                      isOnline
                        ? "animate-pulse bg-success motion-reduce:animate-none"
                        : "bg-muted/65",
                    )}
                  />
                </span>
                <span className="truncate text-sm font-semibold">
                  {listedUser.userName}
                </span>
                {unreadCount > 0 && (
                  <span
                    aria-label={`${unreadCount} tin nhắn chưa đọc`}
                    className="ml-auto grid min-w-6 place-items-center rounded-full border border-cyan-100/20 bg-gradient-to-br from-cyan-400 to-blue-500 px-2 py-0.5 font-mono text-[10px] font-bold text-slate-950 shadow-[0_0_20px_-10px_rgba(6,182,212,0.9)]"
                  >
                    {unreadCount > 99 ? "99+" : unreadCount}
                  </span>
                )}
              </motion.button>
              <span
                id={`contact-presence-${listedUser.userId}`}
                className="sr-only"
              >
                {presenceLabel}
              </span>
            </li>
          );
        })}
        {unreadSummaryQuery.isError && (
          <li className="px-2 py-3 text-sm text-danger" role="alert">
            <p>Không thể tải số tin nhắn chưa đọc.</p>
            <button
              type="button"
              onClick={() => unreadSummaryQuery.refetch()}
              className="mt-2 font-semibold underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger"
            >
              Thử lại
            </button>
          </li>
        )}
        {!userListQuery.isPending &&
          !userListQuery.isError &&
          filteredUsers.length === 0 && (
            <li className="px-2 py-3 text-sm text-muted">
              {userList.length === 0
                ? "Chưa có người dùng khác."
                : "Không tìm thấy người liên hệ."}
            </li>
          )}
      </ul>
    </aside>
  );
}

export default ChatSidebar;
