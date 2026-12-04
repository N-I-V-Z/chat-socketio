import { memo, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Camera, Search } from "lucide-react";
import { useDispatch } from "react-redux";
import { useQueryClient } from "@tanstack/react-query";
import { login } from "../../auth/store/actions/authAction";
import { uploadAvatar } from "../api";
import { prepareAvatar } from "../utils/prepareAvatar";
import { useToast } from "../../../shared/ui/ToastProvider";
import Avatar from "../../../shared/ui/Avatar";
import { cn } from "../../../shared/ui/cn";

function ChatSidebar({
  isMobileConversationOpen,
  isSocketConnected,
  isUnreadSummaryError,
  isUserListError,
  isUserListPending,
  onRetryUnreadSummary,
  onRetryUserList,
  onSelectUser,
  unreadCountByPeer,
  user,
  userList,
  selectedUserId,
}) {
  const [search, setSearch] = useState("");
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const fileInputRef = useRef(null);
  const dispatch = useDispatch();
  const queryClient = useQueryClient();
  const toast = useToast();
  const shouldReduceMotion = useReducedMotion();
  const filteredUsers = userList.filter((listedUser) =>
    listedUser.userName
      ?.toLocaleLowerCase()
      .includes(search.trim().toLocaleLowerCase()),
  );

  const handleAvatarChange = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (
      !["image/png", "image/jpeg", "image/webp"].includes(file.type) ||
      file.size > 5 * 1024 * 1024 ||
      file.size === 0
    ) {
      toast("Chọn ảnh PNG, JPEG hoặc WebP dưới 5 MB.", "error");
      return;
    }
    setIsUploadingAvatar(true);
    try {
      const optimizedFile = await prepareAvatar(file);
      const updatedUser = await uploadAvatar(optimizedFile);
      dispatch(login(updatedUser));
      await queryClient.invalidateQueries({ queryKey: ["chat-users"] });
      toast("Đã cập nhật ảnh đại diện.", "success");
    } catch {
      toast("Không thể cập nhật ảnh đại diện. Vui lòng thử lại.", "error");
    } finally {
      setIsUploadingAvatar(false);
    }
  };

  return (
    <aside
      aria-label="Danh sách liên hệ"
      className={cn(
        "min-h-0 flex-col overflow-hidden border-white/10 bg-surface/75 backdrop-blur-none lg:rounded-[1.65rem] lg:border lg:shadow-panel lg:backdrop-blur-md",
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
        <div className="relative shrink-0">
          <Avatar
            user={user}
            className="size-11 rounded-2xl border border-white/10 bg-gradient-to-br from-cyan-300/15 to-indigo-400/10 text-sm font-bold text-cyan-100"
          />
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="sr-only"
            aria-label="Chọn ảnh đại diện"
            onChange={handleAvatarChange}
          />
          <button
            type="button"
            disabled={isUploadingAvatar}
            onClick={() => fileInputRef.current?.click()}
            aria-label="Đổi ảnh đại diện"
            title="Đổi ảnh đại diện"
            className="absolute -bottom-2 -right-2 grid size-7 place-items-center rounded-full border border-white/20 bg-surface text-cyan-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 disabled:opacity-50"
          >
            <Camera aria-hidden="true" className="size-4" />
          </button>
        </div>
      </div>

      <div className="flex items-center justify-between px-5 pb-3 pt-6 lg:px-6">
        <h2 className="text-sm font-bold tracking-[-0.02em]">Liên hệ</h2>
        {!isUserListPending && (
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
        {isUserListPending && (
          <li className="space-y-2 px-2 py-3" role="status">
            <span className="block h-11 animate-pulse rounded-xl bg-white/[0.05] motion-reduce:animate-none" />
            <span className="block h-11 animate-pulse rounded-xl bg-white/[0.05] motion-reduce:animate-none" />
            <span className="sr-only">Đang tải danh sách người dùng</span>
          </li>
        )}
        {isUserListError && (
          <li className="px-2 py-3 text-sm text-danger" role="alert">
            <p>Không thể tải danh sách người dùng.</p>
            <button
              type="button"
              onClick={onRetryUserList}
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
                  <Avatar
                    user={listedUser}
                    className="absolute inset-0 rounded-2xl"
                  />
                  <span
                    className={cn(
                      "absolute -bottom-0.5 -right-0.5 size-3 rounded-full border-2 border-surface",
                      isOnline ? "bg-success" : "bg-muted/65",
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
        {isUnreadSummaryError && (
          <li className="px-2 py-3 text-sm text-danger" role="alert">
            <p>Không thể tải số tin nhắn chưa đọc.</p>
            <button
              type="button"
              onClick={onRetryUnreadSummary}
              className="mt-2 font-semibold underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger"
            >
              Thử lại
            </button>
          </li>
        )}
        {!isUserListPending &&
          !isUserListError &&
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

export default memo(ChatSidebar);
