import { memo, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useSearchParams } from "react-router-dom";
import { motion, useReducedMotion } from "framer-motion";
import {
  Archive,
  BellOff,
  Camera,
  ContactRound,
  MoreVertical,
  Search,
  UserPlus,
  UserRoundPlus,
  Users,
} from "lucide-react";
import { useDispatch } from "react-redux";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { login } from "../../auth/store/actions/authAction";
import {
  listFriendInvitations,
  setConversationPreference,
  uploadAvatar,
} from "../api";
import { queryKeys } from "../../../shared/api/queryKeys";
import { prepareAvatar } from "../utils/prepareAvatar";
import { useToast } from "../../../shared/ui/ToastProvider";
import Avatar from "../../../shared/ui/Avatar";
import { cn } from "../../../shared/ui/cn";
import FriendshipsPanel from "./FriendshipsPanel";
import GroupsPanel from "./GroupsPanel";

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
  selectedGroupId,
  unreadCountByGroup,
  onSelectGroup,
}) {
  const [search, setSearch] = useState("");
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const [openPreferenceMenu, setOpenPreferenceMenu] = useState(null);
  const [menuPosition, setMenuPosition] = useState(null);
  const [busyPreferenceId, setBusyPreferenceId] = useState(null);
  const [showArchived, setShowArchived] = useState(false);
  const [searchParams] = useSearchParams();
  const inviteRoute = searchParams.get("friends") === "invitations";
  const peerRoute = searchParams.has("userId");
  const groupRoute = searchParams.has("groupId");
  const [mode, setMode] = useState(
    inviteRoute ? "invitations" : groupRoute ? "groups" : "contacts",
  );
  useEffect(() => {
    if (inviteRoute) setMode("invitations");
    else if (groupRoute) setMode("groups");
    else if (peerRoute) setMode("contacts");
  }, [inviteRoute, peerRoute, groupRoute]);
  useEffect(() => {
    if (openPreferenceMenu === null) return undefined;
    const close = () => setOpenPreferenceMenu(null);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [openPreferenceMenu]);
  const fileInputRef = useRef(null);
  const dispatch = useDispatch();
  const queryClient = useQueryClient();
  const toast = useToast();
  const shouldReduceMotion = useReducedMotion();
  const invitationsQuery = useQuery({
    queryKey: ["friend-invitations", user?.userId],
    queryFn: listFriendInvitations,
    enabled: Boolean(user?.userId),
  });
  const receivedCount = invitationsQuery.data?.received?.length || 0;
  const filteredUsers = userList.filter((listedUser) =>
    listedUser.userName
      ?.toLocaleLowerCase()
      .includes(search.trim().toLocaleLowerCase()),
  );
  const activeUsers = filteredUsers.filter(
    (listedUser) => !listedUser.archived,
  );
  const archivedUsers = filteredUsers.filter(
    (listedUser) => listedUser.archived,
  );

  const changePreference = async (listedUser, values) => {
    const peerId = Number(listedUser.userId);
    setBusyPreferenceId(peerId);
    try {
      const result = await setConversationPreference(
        listedUser.conversationId,
        values,
      );
      queryClient.setQueryData(
        queryKeys.chatUsers(Number(user.userId)),
        (current) =>
          Array.isArray(current)
            ? current.map((item) =>
                Number(item.userId) === peerId
                  ? {
                      ...item,
                      muted: Boolean(result.muted),
                      archived: Boolean(result.archived),
                    }
                  : item,
              )
            : current,
      );
      setOpenPreferenceMenu(null);
      await queryClient.invalidateQueries({
        queryKey: queryKeys.chatUsers(Number(user.userId)),
      });
    } catch {
      toast(
        "Không thể thay đổi tùy chọn hội thoại. Vui lòng thử lại.",
        "error",
      );
    } finally {
      setBusyPreferenceId(null);
    }
  };

  const preferenceMenu = (listedUser) => {
    if (!listedUser.conversationId) return null;
    const peerId = Number(listedUser.userId);
    return (
      <div className="absolute right-2 top-1/2 z-10 -translate-y-1/2">
        <button
          type="button"
          aria-label={`Tùy chọn cho ${listedUser.userName}`}
          title={`Tùy chọn cho ${listedUser.userName}`}
          aria-expanded={openPreferenceMenu === peerId}
          disabled={busyPreferenceId !== null}
          onClick={(event) => {
            if (openPreferenceMenu === peerId) {
              setOpenPreferenceMenu(null);
              return;
            }
            const rect = event.currentTarget.getBoundingClientRect();
            setMenuPosition({
              left: Math.max(
                8,
                Math.min(rect.right - 176, window.innerWidth - 184),
              ),
              top:
                rect.bottom + 96 > window.innerHeight
                  ? Math.max(8, rect.top - 96)
                  : rect.bottom + 4,
            });
            setOpenPreferenceMenu(peerId);
          }}
          className={cn(
            "grid size-9 place-items-center rounded-lg bg-surface text-muted transition-opacity hover:bg-white/[0.06] hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 disabled:opacity-50 group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100",
            openPreferenceMenu === peerId ? "opacity-100" : "opacity-0",
          )}
        >
          <MoreVertical aria-hidden="true" className="size-4" />
        </button>
        {openPreferenceMenu === peerId &&
          menuPosition &&
          createPortal(
            <div
              className="fixed z-50 min-w-44 rounded-xl border border-white/15 bg-surface p-1 shadow-float"
              style={menuPosition}
            >
              <button
                type="button"
                onClick={() =>
                  void changePreference(listedUser, {
                    muted: !listedUser.muted,
                  })
                }
                className="w-full rounded-lg px-3 py-2 text-left text-xs text-ink hover:bg-white/[0.06]"
              >
                {listedUser.muted ? "Bật thông báo" : "Tắt thông báo"}{" "}
                {listedUser.userName}
              </button>
              <button
                type="button"
                onClick={() =>
                  void changePreference(listedUser, {
                    archived: !listedUser.archived,
                  })
                }
                className="w-full rounded-lg px-3 py-2 text-left text-xs text-ink hover:bg-white/[0.06]"
              >
                {listedUser.archived ? "Bỏ lưu trữ" : "Lưu trữ"}{" "}
                {listedUser.userName}
              </button>
            </div>,
            document.body,
          )}
      </div>
    );
  };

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

      <div className="flex gap-1 border-b border-white/[0.08] px-4 py-3 lg:px-5">
        <button
          type="button"
          onClick={() => setMode("contacts")}
          aria-label="Liên hệ"
          title="Liên hệ"
          aria-current={mode === "contacts" ? "page" : undefined}
          className={cn(
            "grid size-10 shrink-0 place-items-center rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300",
            mode === "contacts"
              ? "bg-cyan-300/10 text-cyan-200"
              : "text-muted hover:bg-white/[0.05] hover:text-ink",
          )}
        >
          <ContactRound aria-hidden="true" className="size-5" />
        </button>
        <button
          type="button"
          onClick={() => setMode("groups")}
          aria-label="Nhóm"
          title="Nhóm"
          aria-current={mode === "groups" ? "page" : undefined}
          className={cn(
            "grid size-10 shrink-0 place-items-center rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300",
            mode === "groups"
              ? "bg-cyan-300/10 text-cyan-200"
              : "text-muted hover:bg-white/[0.05] hover:text-ink",
          )}
        >
          <Users aria-hidden="true" className="size-5" />
        </button>
        <button
          type="button"
          onClick={() => setMode("invitations")}
          aria-label="Lời mời kết bạn"
          title="Lời mời kết bạn"
          aria-current={mode === "invitations" ? "page" : undefined}
          className={cn(
            "relative grid size-10 shrink-0 place-items-center rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300",
            mode === "invitations"
              ? "bg-cyan-300/10 text-cyan-200"
              : "text-muted hover:bg-white/[0.05] hover:text-ink",
          )}
        >
          <UserRoundPlus aria-hidden="true" className="size-5" />
          {receivedCount > 0 && (
            <span className="absolute -right-1 -top-1 rounded-full bg-cyan-300 px-1.5 py-0.5 text-[10px] text-slate-950">
              {receivedCount}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setMode("add")}
          aria-label="Thêm bạn mới"
          title="Thêm bạn mới"
          className={cn(
            "ml-auto grid size-10 shrink-0 place-items-center rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300",
            mode === "add"
              ? "bg-cyan-300/10 text-cyan-200"
              : "text-muted hover:bg-white/[0.05] hover:text-ink",
          )}
        >
          <UserPlus aria-hidden="true" className="size-5" />
        </button>
      </div>

      {mode === "contacts" ? (
        <>
          <div className="flex items-center justify-between px-5 pb-3 pt-6 lg:px-6">
            <h2 className="text-sm font-bold tracking-[-0.02em]">Liên hệ</h2>
            {!isUserListPending && (
              <span className="rounded-full border border-white/[0.08] bg-white/[0.04] px-2.5 py-1 font-mono text-[10px] font-medium text-muted">
                {userList
                  .filter((item) => !item.archived)
                  .length.toString()
                  .padStart(2, "0")}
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
            {activeUsers.map((listedUser) => {
              const isSelected = Number(listedUser.userId) === selectedUserId;
              const isOnline =
                isSocketConnected && listedUser.isOnline === true;
              const presenceLabel = !isSocketConnected
                ? "Trạng thái chưa khả dụng"
                : isOnline
                  ? "Đang hoạt động"
                  : "Không hoạt động";
              const unreadCount =
                unreadCountByPeer.get(Number(listedUser.userId)) || 0;
              return (
                <li key={listedUser.userId} className="group relative">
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
                      "flex min-h-16 min-w-0 w-full items-center gap-3 rounded-xl border py-2 pl-3 pr-12 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400",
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
                    {listedUser.muted && (
                      <BellOff
                        aria-label="Đã tắt thông báo"
                        className="size-4 shrink-0 text-muted"
                      />
                    )}
                    {unreadCount > 0 && (
                      <span
                        aria-label={`${unreadCount} tin nhắn chưa đọc`}
                        className="ml-auto grid min-w-6 place-items-center rounded-full border border-cyan-100/20 bg-gradient-to-br from-cyan-400 to-blue-500 px-2 py-0.5 font-mono text-[10px] font-bold text-slate-950 shadow-[0_0_20px_-10px_rgba(6,182,212,0.9)]"
                      >
                        {unreadCount > 99 ? "99+" : unreadCount}
                      </span>
                    )}
                  </motion.button>
                  {preferenceMenu(listedUser)}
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
              activeUsers.length === 0 && (
                <li className="px-2 py-3 text-sm text-muted">
                  {userList.length === 0
                    ? "Chưa có bạn bè. Nhấn Thêm bạn mới để tìm bạn."
                    : archivedUsers.length > 0
                      ? "Các hội thoại còn lại đã được lưu trữ."
                      : "Không tìm thấy người liên hệ."}
                </li>
              )}
            {archivedUsers.length > 0 && (
              <li className="border-t border-white/10 pt-3">
                <button
                  type="button"
                  aria-expanded={showArchived}
                  onClick={() => setShowArchived((current) => !current)}
                  className="min-h-10 w-full rounded-lg px-3 text-left text-xs font-semibold text-muted hover:bg-white/[0.04] hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
                >
                  Đã lưu trữ ({archivedUsers.length})
                </button>
                {showArchived && (
                  <ul className="mt-2 space-y-1.5">
                    {archivedUsers.map((listedUser) => {
                      const unreadCount =
                        unreadCountByPeer.get(Number(listedUser.userId)) || 0;
                      return (
                        <li key={listedUser.userId} className="group relative">
                          <button
                            type="button"
                            onClick={() => onSelectUser(listedUser.userId)}
                            className="flex min-h-12 min-w-0 w-full items-center gap-2 rounded-xl py-2 pl-3 pr-12 text-left text-sm text-ink hover:bg-white/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
                          >
                            <Archive
                              aria-hidden="true"
                              className="size-4 shrink-0 text-muted"
                            />
                            <span className="min-w-0 flex-1 truncate">
                              {listedUser.userName}
                            </span>
                            {listedUser.muted && (
                              <BellOff
                                aria-label="Đã tắt thông báo"
                                className="size-4 shrink-0 text-muted"
                              />
                            )}
                            {unreadCount > 0 && (
                              <span
                                aria-label={`${unreadCount} tin nhắn chưa đọc`}
                                className="rounded-full bg-cyan-300 px-2 text-xs font-bold text-slate-950"
                              >
                                {unreadCount > 99 ? "99+" : unreadCount}
                              </span>
                            )}
                          </button>
                          {preferenceMenu(listedUser)}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </li>
            )}
          </ul>
        </>
      ) : mode === "groups" ? (
        <GroupsPanel
          userId={user?.userId}
          userList={userList}
          selectedGroupId={selectedGroupId}
          unreadCountByGroup={unreadCountByGroup}
          onSelectGroup={onSelectGroup}
        />
      ) : (
        <FriendshipsPanel mode={mode} userId={user?.userId} />
      )}
    </aside>
  );
}

export default memo(ChatSidebar);
