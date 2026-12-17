import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ShieldBan, UserMinus, UserPlus, X } from "lucide-react";
import {
  actOnFriendInvitation,
  blockUser,
  listFriendInvitations,
  lookupFriend,
  removeFriendship,
  sendFriendInvitation,
} from "../api";
import { useToast } from "../../../shared/ui/ToastProvider";
import Dialog from "../../../shared/ui/Dialog";
import { notifyNotificationChange } from "../../../shared/notifications/notificationHistoryCache";

const buttonClass =
  "min-h-9 rounded-lg border border-white/15 bg-white/[0.06] px-3 text-xs font-semibold text-ink transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 disabled:opacity-50";
const inputClass =
  "min-h-10 w-full rounded-xl border border-white/10 bg-black/15 px-3 text-sm text-ink placeholder:text-muted focus:border-cyan-300/40 focus:outline-none";

function ActionIconButton({
  label,
  icon: Icon,
  onClick,
  disabled,
  danger = false,
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className={`group/action relative grid size-9 shrink-0 place-items-center rounded-lg border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 disabled:opacity-50 ${danger ? "border-rose-300/20 bg-rose-300/[0.06] text-rose-200 hover:bg-rose-300/15" : "border-cyan-300/20 bg-cyan-300/[0.06] text-cyan-200 hover:bg-cyan-300/15"}`}
    >
      <Icon aria-hidden="true" className="size-4" />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute bottom-full right-0 z-10 mb-2 whitespace-nowrap rounded-md border border-white/10 bg-surface px-2 py-1 text-xs font-medium text-ink opacity-0 shadow-float transition-opacity group-hover/action:opacity-100 group-focus-visible/action:opacity-100"
      >
        {label}
      </span>
    </button>
  );
}

function FriendshipsPanel({ mode, userId }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [searchCode, setSearchCode] = useState("");
  const [found, setFound] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [friendToRemove, setFriendToRemove] = useState(null);
  const [userToBlock, setUserToBlock] = useState(null);
  useEffect(() => {
    setFriendToRemove(null);
    setUserToBlock(null);
  }, [mode]);
  const invitationsQuery = useQuery({
    queryKey: ["friend-invitations", userId],
    queryFn: listFriendInvitations,
    enabled: mode === "invitations",
  });

  const refresh = async () => {
    notifyNotificationChange(queryClient, userId);
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: ["friend-invitations", userId],
      }),
      queryClient.invalidateQueries({ queryKey: ["chat-users"] }),
    ]);
  };
  const search = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setFound(null);
    try {
      setFound(await lookupFriend(searchCode));
    } catch (cause) {
      setError(
        cause.response?.status === 404
          ? "Không tìm thấy người dùng với mã này."
          : "Không thể tìm bạn. Vui lòng thử lại.",
      );
    } finally {
      setBusy(false);
    }
  };
  const send = async () => {
    setBusy(true);
    try {
      await sendFriendInvitation(found.friendCode);
      setFound({ ...found, relationship: "sent" });
      await refresh();
      toast("Đã gửi lời mời kết bạn.", "success");
    } catch (cause) {
      toast(
        cause.response?.data?.error?.code === "INVITATION_RECEIVED"
          ? "Người này đã mời bạn. Hãy xem Lời mời kết bạn."
          : "Không thể gửi lời mời.",
        "error",
      );
    } finally {
      setBusy(false);
    }
  };
  const act = async (invitationId, action) => {
    setBusy(true);
    try {
      await actOnFriendInvitation(invitationId, action);
      await refresh();
      toast(
        action === "accept"
          ? "Đã chấp nhận lời mời."
          : action === "reject"
            ? "Đã từ chối lời mời."
            : "Đã gỡ lời mời.",
        "success",
      );
      return true;
    } catch {
      toast("Không thể xử lý lời mời. Vui lòng thử lại.", "error");
      return false;
    } finally {
      setBusy(false);
    }
  };
  const confirmUnfriend = async () => {
    if (!friendToRemove) return;
    setBusy(true);
    try {
      await removeFriendship(friendToRemove.invitationId);
      await refresh();
      if (Number(found?.userId) === Number(friendToRemove.userId))
        setFound(null);
      toast("Đã hủy kết bạn.", "success");
      setFriendToRemove(null);
    } catch {
      toast("Không thể hủy kết bạn. Vui lòng thử lại.", "error");
    } finally {
      setBusy(false);
    }
  };
  const confirmBlock = async () => {
    if (!userToBlock) return;
    setBusy(true);
    try {
      await blockUser(userToBlock.userId);
      if (Number(found?.userId) === Number(userToBlock.userId)) setFound(null);
      await refresh();
      setUserToBlock(null);
      toast("Đã chặn người dùng.", "success");
    } catch {
      toast("Không thể chặn người dùng. Vui lòng thử lại.", "error");
    } finally {
      setBusy(false);
    }
  };
  const blockDialog = (
    <Dialog
      open={Boolean(userToBlock)}
      onOpenChange={(open) => {
        if (!open && !busy) setUserToBlock(null);
      }}
      title="Chặn người dùng"
      description={`Chặn ${userToBlock?.userName || "người này"} sẽ hủy quan hệ bạn bè hoặc lời mời hiện có. Hai người sẽ không thể tìm mã của nhau, nhắn tin hay gọi điện cho đến khi bỏ chặn. Tin nhắn cũ vẫn được giữ.`}
      footer={
        <>
          <button
            type="button"
            disabled={busy}
            onClick={() => setUserToBlock(null)}
            className={buttonClass}
          >
            Giữ nguyên
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={confirmBlock}
            className={`${buttonClass} border-rose-300/30 bg-rose-300/10 text-rose-100 hover:bg-rose-300/20`}
          >
            Xác nhận chặn
          </button>
        </>
      }
    />
  );
  if (mode === "add")
    return (
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 pb-6 pt-5">
        <form onSubmit={search} className="space-y-3">
          <label
            htmlFor="friend-search-code"
            className="block text-sm font-bold"
          >
            Tìm bạn bằng mã
          </label>
          <input
            id="friend-search-code"
            className={inputClass}
            value={searchCode}
            onChange={(event) => setSearchCode(event.target.value)}
            placeholder="Nhập mã bạn bè"
            maxLength={32}
          />
          <button className={buttonClass} disabled={busy || !searchCode.trim()}>
            Tìm bạn
          </button>
        </form>
        {found && (
          <section className="flex items-center justify-between gap-3 rounded-2xl border border-cyan-300/20 bg-cyan-300/[0.05] p-4">
            <div className="min-w-0">
              <p className="truncate font-semibold">{found.userName}</p>
              <p className="mt-1 truncate text-xs text-muted">
                {found.friendCode}
              </p>
              {found.relationship === "sent" && (
                <p className="mt-1 text-xs text-muted">Đã gửi lời mời.</p>
              )}
              {found.relationship === "friend" && (
                <p className="mt-1 text-xs text-muted">Đã là bạn bè.</p>
              )}
            </div>
            <div className="flex shrink-0 gap-2">
              {found.relationship === "none" && (
                <ActionIconButton
                  label="Gửi lời mời"
                  icon={UserPlus}
                  disabled={busy}
                  onClick={send}
                />
              )}
              {found.relationship === "received" && (
                <ActionIconButton
                  label="Đồng ý lời mời"
                  icon={Check}
                  disabled={busy}
                  onClick={async () => {
                    if (await act(found.invitationId, "accept"))
                      setFound({
                        ...found,
                        relationship: "friend",
                        invitationId: null,
                      });
                  }}
                />
              )}
              <ActionIconButton
                label={`Chặn ${found.userName}`}
                icon={ShieldBan}
                danger
                disabled={busy}
                onClick={() => setUserToBlock(found)}
              />
            </div>
          </section>
        )}
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
        {blockDialog}
      </div>
    );

  const invitations = invitationsQuery.data || {
    sent: [],
    received: [],
    friends: [],
  };
  return (
    <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-5 pb-6 pt-5">
      {invitationsQuery.isPending && (
        <p role="status" className="text-sm text-muted">
          Đang tải lời mời...
        </p>
      )}
      {invitationsQuery.isError && (
        <button
          type="button"
          className={buttonClass}
          onClick={() => invitationsQuery.refetch()}
        >
          Không thể tải lời mời. Thử lại
        </button>
      )}
      <section>
        <h2 className="text-sm font-bold">
          Đã nhận ({invitations.received.length})
        </h2>
        {invitations.received.length === 0 && (
          <p className="mt-3 text-sm text-muted">Chưa có lời mời mới.</p>
        )}
        <ul className="mt-3 space-y-2">
          {invitations.received.map((item) => (
            <li
              key={item.invitationId}
              className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.04] p-3"
            >
              <p className="min-w-0 truncate text-sm font-semibold">
                {item.userName}
              </p>
              <div className="flex shrink-0 gap-2">
                <ActionIconButton
                  label="Đồng ý"
                  icon={Check}
                  disabled={busy}
                  onClick={() => act(item.invitationId, "accept")}
                />
                <ActionIconButton
                  label="Từ chối"
                  icon={X}
                  danger
                  disabled={busy}
                  onClick={() => act(item.invitationId, "reject")}
                />
                <ActionIconButton
                  label={`Chặn ${item.userName}`}
                  icon={ShieldBan}
                  danger
                  disabled={busy}
                  onClick={() => setUserToBlock(item)}
                />
              </div>
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h2 className="text-sm font-bold">
          Đã gửi ({invitations.sent.length})
        </h2>
        {invitations.sent.length === 0 && (
          <p className="mt-3 text-sm text-muted">Chưa gửi lời mời nào.</p>
        )}
        <ul className="mt-3 space-y-2">
          {invitations.sent.map((item) => (
            <li
              key={item.invitationId}
              className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.04] p-3"
            >
              <p className="truncate text-sm font-semibold">{item.userName}</p>
              <div className="flex shrink-0 gap-2">
                <ActionIconButton
                  label="Gỡ lời mời"
                  icon={X}
                  danger
                  disabled={busy}
                  onClick={() => act(item.invitationId, "cancel")}
                />
                <ActionIconButton
                  label={`Chặn ${item.userName}`}
                  icon={ShieldBan}
                  danger
                  disabled={busy}
                  onClick={() => setUserToBlock(item)}
                />
              </div>
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h2 className="text-sm font-bold">
          Bạn bè ({invitations.friends.length})
        </h2>
        {invitations.friends.length === 0 && (
          <p className="mt-3 text-sm text-muted">Chưa có bạn bè.</p>
        )}
        <ul className="mt-3 space-y-2">
          {invitations.friends.map((item) => (
            <li
              key={item.invitationId}
              className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.04] p-3"
            >
              <p className="min-w-0 truncate text-sm font-semibold">
                {item.userName}
              </p>
              <div className="flex shrink-0 gap-2">
                <ActionIconButton
                  label={`Hủy kết bạn với ${item.userName}`}
                  icon={UserMinus}
                  danger
                  disabled={busy}
                  onClick={() => setFriendToRemove(item)}
                />
                <ActionIconButton
                  label={`Chặn ${item.userName}`}
                  icon={ShieldBan}
                  danger
                  disabled={busy}
                  onClick={() => setUserToBlock(item)}
                />
              </div>
            </li>
          ))}
        </ul>
      </section>
      <Dialog
        open={Boolean(friendToRemove)}
        onOpenChange={(open) => {
          if (!open && !busy) setFriendToRemove(null);
        }}
        title="Hủy kết bạn"
        description={`Bạn sẽ không thể nhắn tin với ${friendToRemove?.userName || "người này"} cho đến khi kết bạn lại. Tin nhắn cũ vẫn được giữ.`}
        footer={
          <>
            <button
              type="button"
              disabled={busy}
              onClick={() => setFriendToRemove(null)}
              className={buttonClass}
            >
              Giữ bạn bè
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={confirmUnfriend}
              className={`${buttonClass} border-rose-300/30 bg-rose-300/10 text-rose-100 hover:bg-rose-300/20`}
            >
              Hủy kết bạn
            </button>
          </>
        }
      />
      {blockDialog}
    </div>
  );
}

export default FriendshipsPanel;
