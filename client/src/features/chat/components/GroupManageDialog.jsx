import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Crown, UserMinus, UserPlus, X } from "lucide-react";
import {
  inviteGroupMember,
  leaveGroup,
  removeGroupMember,
  setGroupMemberRole,
  transferGroupOwner,
} from "../api";
import { useToast } from "../../../shared/ui/ToastProvider";

function GroupManageDialog({ group, friends, userId, onClose, onLeft }) {
  const [inviteeId, setInviteeId] = useState("");
  const [ownerId, setOwnerId] = useState("");
  const queryClient = useQueryClient();
  const toast = useToast();
  const groupId = Number(group.groupId);
  const role = group.myRole;
  const members = group.Members || [];
  const memberIds = new Set(members.map((member) => Number(member.userId)));
  const inviteCandidates = friends.filter(
    (friend) => !memberIds.has(Number(friend.userId)),
  );
  const canManage = role === "owner" || role === "admin";
  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["group", groupId] }),
      queryClient.invalidateQueries({ queryKey: ["groups"] }),
    ]);
  };
  const inviteMutation = useMutation({
    mutationFn: () => inviteGroupMember(groupId, Number(inviteeId)),
    onSuccess: async () => {
      setInviteeId("");
      await refresh();
      toast("Đã gửi lời mời vào nhóm.", "success");
    },
    onError: () => toast("Không thể mời thành viên này vào nhóm.", "error"),
  });
  const removeMutation = useMutation({
    mutationFn: (memberId) => removeGroupMember(groupId, memberId),
    onSuccess: refresh,
    onError: () => toast("Không thể gỡ thành viên khỏi nhóm.", "error"),
  });
  const transferMutation = useMutation({
    mutationFn: () => transferGroupOwner(groupId, Number(ownerId)),
    onSuccess: async () => {
      await refresh();
      setOwnerId("");
      toast("Đã chuyển quyền chủ nhóm.", "success");
    },
    onError: () => toast("Không thể chuyển quyền chủ nhóm.", "error"),
  });
  const roleMutation = useMutation({
    mutationFn: ({ memberId, nextRole }) =>
      setGroupMemberRole(groupId, memberId, nextRole),
    onSuccess: refresh,
    onError: () => toast("Không thể thay đổi quyền thành viên.", "error"),
  });
  const leaveMutation = useMutation({
    mutationFn: () => leaveGroup(groupId),
    onSuccess: async () => {
      await refresh();
      onClose();
      onLeft();
      toast("Bạn đã rời nhóm.", "success");
    },
    onError: () =>
      toast("Chủ nhóm cần chuyển quyền trước khi rời nhóm.", "error"),
  });

  return (
    <div
      className="fixed inset-0 z-[100] grid place-items-center bg-slate-950/70 p-4"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="group-members-title"
        className="w-full max-w-lg rounded-2xl border border-white/10 bg-surface p-5 shadow-panel"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="group-members-title" className="text-lg font-bold">
              {group.name}
            </h2>
            <p className="mt-1 text-sm text-muted">
              Thành viên và quyền trong nhóm
            </p>
          </div>
          <button
            type="button"
            aria-label="Đóng"
            onClick={onClose}
            className="grid size-9 shrink-0 place-items-center rounded-lg text-muted hover:bg-white/[0.06]"
          >
            <X className="size-4" />
          </button>
        </div>
        <ul
          className="mt-4 max-h-60 space-y-1 overflow-y-auto"
          aria-label="Thành viên nhóm"
        >
          {members.map((member) => {
            const memberId = Number(member.userId);
            const memberRole = member.role;
            const canRemove =
              canManage &&
              memberId !== Number(userId) &&
              (memberRole === "member" ||
                (role === "owner" && memberRole === "admin"));
            return (
              <li
                key={memberId}
                className="flex min-h-12 items-center gap-3 rounded-xl px-2"
              >
                <span className="min-w-0 flex-1 truncate text-sm font-medium">
                  {member.User?.userName || `Người dùng #${memberId}`}
                </span>
                <span className="flex items-center gap-1 text-xs text-muted">
                  {memberRole === "owner" && (
                    <Crown className="size-3.5 text-amber-300" />
                  )}
                  {memberRole === "owner"
                    ? "Chủ nhóm"
                    : memberRole === "admin"
                      ? "Quản trị viên"
                      : "Thành viên"}
                </span>
                {Number(member.unreadCount) > 0 && (
                  <span className="rounded-full bg-cyan-300/10 px-2 py-1 text-[11px] font-semibold text-cyan-200">
                    {member.unreadCount} chưa đọc
                  </span>
                )}
                {role === "owner" && memberRole !== "owner" && (
                  <button
                    type="button"
                    aria-label={
                      memberRole === "admin"
                        ? `Hạ quyền ${member.User?.userName || "thành viên"}`
                        : `Cấp quyền quản trị cho ${member.User?.userName || "thành viên"}`
                    }
                    title={
                      memberRole === "admin"
                        ? "Hạ quyền quản trị"
                        : "Cấp quyền quản trị"
                    }
                    onClick={() =>
                      roleMutation.mutate({
                        memberId,
                        nextRole: memberRole === "admin" ? "member" : "admin",
                      })
                    }
                    className="grid size-9 place-items-center rounded-lg text-amber-200 hover:bg-amber-200/10"
                  >
                    <Crown className="size-4" />
                  </button>
                )}
                {canRemove && (
                  <button
                    type="button"
                    aria-label={`Gỡ ${member.User?.userName || "thành viên"}`}
                    onClick={() => removeMutation.mutate(memberId)}
                    className="grid size-9 place-items-center rounded-lg text-danger hover:bg-danger/10"
                  >
                    <UserMinus className="size-4" />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
        {canManage && (
          <div className="mt-4 border-t border-white/[0.08] pt-4">
            <label className="block text-sm font-medium">
              Mời bạn bè
              <select
                value={inviteeId}
                onChange={(event) => setInviteeId(event.target.value)}
                className="mt-2 min-h-11 w-full rounded-xl border border-white/10 bg-slate-950/40 px-3 text-ink"
              >
                <option value="">Chọn bạn bè</option>
                {inviteCandidates.map((friend) => (
                  <option key={friend.userId} value={friend.userId}>
                    {friend.userName}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              disabled={!inviteeId || inviteMutation.isPending}
              onClick={() => inviteMutation.mutate()}
              className="mt-2 inline-flex min-h-10 items-center gap-2 rounded-lg bg-cyan-300 px-3 text-sm font-semibold text-slate-950 disabled:opacity-50"
            >
              <UserPlus className="size-4" />
              Gửi lời mời
            </button>
          </div>
        )}
        {role === "owner" && (
          <div className="mt-4 border-t border-white/[0.08] pt-4">
            <label className="block text-sm font-medium">
              Chuyển quyền chủ nhóm
              <select
                value={ownerId}
                onChange={(event) => setOwnerId(event.target.value)}
                className="mt-2 min-h-11 w-full rounded-xl border border-white/10 bg-slate-950/40 px-3 text-ink"
              >
                <option value="">Chọn thành viên</option>
                {members
                  .filter((member) => Number(member.userId) !== Number(userId))
                  .map((member) => (
                    <option key={member.userId} value={member.userId}>
                      {member.User?.userName || `Người dùng #${member.userId}`}
                    </option>
                  ))}
              </select>
            </label>
            <button
              type="button"
              disabled={!ownerId || transferMutation.isPending}
              onClick={() => {
                if (window.confirm("Chuyển quyền chủ nhóm cho thành viên này?"))
                  transferMutation.mutate();
              }}
              className="mt-2 min-h-10 rounded-lg border border-white/10 px-3 text-sm font-semibold text-ink disabled:opacity-50"
            >
              Chuyển quyền
            </button>
          </div>
        )}
        <div className="mt-4 flex justify-end border-t border-white/[0.08] pt-4">
          <button
            type="button"
            onClick={() => {
              if (window.confirm("Bạn có chắc muốn rời nhóm?"))
                leaveMutation.mutate();
            }}
            className="min-h-10 rounded-lg px-3 text-sm font-semibold text-danger hover:bg-danger/10"
          >
            Rời nhóm
          </button>
        </div>
      </section>
    </div>
  );
}

export default GroupManageDialog;
