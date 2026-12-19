import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Plus, Users, X } from "lucide-react";
import {
  cancelGroupInvitation,
  createGroup,
  listGroupInvitations,
  listGroups,
  respondToGroupInvitation,
} from "../api";
import { useToast } from "../../../shared/ui/ToastProvider";
import { cn } from "../../../shared/ui/cn";

function GroupsPanel({
  userId,
  userList,
  selectedGroupId,
  unreadCountByGroup,
  onSelectGroup,
}) {
  const [tab, setTab] = useState("groups");
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [inviteeIds, setInviteeIds] = useState([]);
  const queryClient = useQueryClient();
  const toast = useToast();
  const groupsQuery = useQuery({
    queryKey: ["groups", userId],
    queryFn: listGroups,
    enabled: Boolean(userId),
  });
  const invitationsQuery = useQuery({
    queryKey: ["group-invitations", userId],
    queryFn: listGroupInvitations,
    enabled: Boolean(userId),
  });
  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["groups", userId] }),
      queryClient.invalidateQueries({
        queryKey: ["group-invitations", userId],
      }),
    ]);
  };
  const createMutation = useMutation({
    mutationFn: createGroup,
    onSuccess: async (group) => {
      await refresh();
      setCreating(false);
      setName("");
      setInviteeIds([]);
      onSelectGroup(group.groupId);
      toast("Đã tạo nhóm và gửi lời mời.", "success");
    },
    onError: () => toast("Không thể tạo nhóm. Vui lòng thử lại.", "error"),
  });
  const invitationMutation = useMutation({
    mutationFn: ({ id, action }) => respondToGroupInvitation(id, action),
    onSuccess: refresh,
    onError: () => toast("Không thể cập nhật lời mời nhóm.", "error"),
  });
  const cancelMutation = useMutation({
    mutationFn: cancelGroupInvitation,
    onSuccess: refresh,
    onError: () => toast("Không thể gỡ lời mời nhóm.", "error"),
  });
  const groups = groupsQuery.data || [];
  const invitations = invitationsQuery.data || [];
  const incoming = invitations.filter(
    (item) => Number(item.inviteeId) === Number(userId),
  );
  const outgoing = invitations.filter(
    (item) => Number(item.inviterId) === Number(userId),
  );

  return (
    <section className="flex min-h-0 flex-1 flex-col" aria-label="Nhóm chat">
      <div className="flex items-center justify-between px-5 pb-3 pt-6 lg:px-6">
        <h2 className="text-sm font-bold">Nhóm</h2>
        <button
          type="button"
          onClick={() => setCreating(true)}
          aria-label="Tạo nhóm mới"
          title="Tạo nhóm mới"
          className="grid size-9 place-items-center rounded-lg text-cyan-200 hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
        >
          <Plus aria-hidden="true" className="size-5" />
        </button>
      </div>
      <div className="flex gap-1 px-4 pb-3">
        {[
          ["groups", "Nhóm của tôi"],
          [
            "invitations",
            `Lời mời${incoming.length ? ` (${incoming.length})` : ""}`,
          ],
        ].map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            aria-current={tab === key ? "page" : undefined}
            className={cn(
              "min-h-9 rounded-lg px-3 text-xs font-semibold",
              tab === key
                ? "bg-cyan-300/10 text-cyan-200"
                : "text-muted hover:text-ink",
            )}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === "groups" ? (
        <ul
          className="min-h-0 flex-1 space-y-1.5 overflow-y-auto px-3 pb-5"
          aria-label="Danh sách nhóm"
        >
          {groupsQuery.isPending && (
            <li role="status" className="p-3 text-sm text-muted">
              Đang tải nhóm…
            </li>
          )}
          {groupsQuery.isError && (
            <li role="alert" className="p-3 text-sm text-danger">
              Không thể tải danh sách nhóm.
              <button
                type="button"
                className="ml-2 underline"
                onClick={() => groupsQuery.refetch()}
              >
                Thử lại
              </button>
            </li>
          )}
          {groups.map((group) => {
            const unread = unreadCountByGroup.get(Number(group.groupId)) || 0;
            const selected = Number(group.groupId) === Number(selectedGroupId);
            return (
              <li key={group.groupId}>
                <button
                  type="button"
                  aria-current={selected ? "true" : undefined}
                  onClick={() => onSelectGroup(group.groupId)}
                  className={cn(
                    "flex min-h-16 w-full items-center gap-3 rounded-xl border px-3 py-2 text-left",
                    selected
                      ? "border-cyan-300/15 bg-cyan-300/[0.08]"
                      : "border-transparent hover:bg-white/[0.04]",
                  )}
                >
                  <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-indigo-400/10 text-indigo-200">
                    <Users aria-hidden="true" className="size-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">
                      {group.name}
                    </span>
                    <span className="block text-xs text-muted">
                      {group.myRole === "owner"
                        ? "Chủ nhóm"
                        : group.myRole === "admin"
                          ? "Quản trị viên"
                          : "Thành viên"}
                    </span>
                  </span>
                  {unread > 0 && (
                    <span className="rounded-full bg-cyan-300 px-2 py-0.5 text-xs font-bold text-slate-950">
                      {unread > 99 ? "99+" : unread}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
          {!groupsQuery.isPending &&
            !groupsQuery.isError &&
            groups.length === 0 && (
              <li className="px-3 py-5 text-sm text-muted">
                Bạn chưa tham gia nhóm nào.
              </li>
            )}
        </ul>
      ) : (
        <ul
          className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 pb-5"
          aria-label="Lời mời nhóm"
        >
          {invitationsQuery.isPending && (
            <li role="status" className="p-2 text-sm text-muted">
              Đang tải lời mời…
            </li>
          )}
          {invitationsQuery.isError && (
            <li role="alert" className="p-2 text-sm text-danger">
              Không thể tải lời mời nhóm.
            </li>
          )}
          {incoming.map((item) => (
            <li
              key={item.invitationId}
              className="flex items-center gap-2 rounded-xl border border-white/[0.08] p-3"
            >
              <span className="min-w-0 flex-1">
                <strong className="block truncate text-sm">
                  {item.Group?.name || item.groupName || "Nhóm"}
                </strong>
                <span className="text-xs text-muted">
                  Lời mời từ {item.Inviter?.userName || "thành viên"}
                </span>
              </span>
              <button
                type="button"
                aria-label="Chấp nhận lời mời nhóm"
                title="Chấp nhận"
                onClick={() =>
                  invitationMutation.mutate({
                    id: item.invitationId,
                    action: "accept",
                  })
                }
                className="grid size-9 place-items-center rounded-lg text-success hover:bg-success/10"
              >
                <Check className="size-4" />
              </button>
              <button
                type="button"
                aria-label="Từ chối lời mời nhóm"
                title="Từ chối"
                onClick={() =>
                  invitationMutation.mutate({
                    id: item.invitationId,
                    action: "decline",
                  })
                }
                className="grid size-9 place-items-center rounded-lg text-danger hover:bg-danger/10"
              >
                <X className="size-4" />
              </button>
            </li>
          ))}
          {outgoing.map((item) => (
            <li
              key={item.invitationId}
              className="flex items-center gap-2 rounded-xl border border-white/[0.08] p-3"
            >
              <span className="min-w-0 flex-1">
                <strong className="block truncate text-sm">
                  {item.Group?.name || item.groupName || "Nhóm"}
                </strong>
                <span className="text-xs text-muted">
                  Đang chờ {item.Invitee?.userName || "thành viên"}
                </span>
              </span>
              <button
                type="button"
                aria-label="Gỡ lời mời nhóm"
                title="Gỡ lời mời"
                onClick={() => cancelMutation.mutate(item.invitationId)}
                className="grid size-9 place-items-center rounded-lg text-muted hover:bg-white/[0.06]"
              >
                <X className="size-4" />
              </button>
            </li>
          ))}
          {!invitationsQuery.isPending &&
            !invitationsQuery.isError &&
            incoming.length + outgoing.length === 0 && (
              <li className="px-2 py-5 text-sm text-muted">
                Không có lời mời nhóm.
              </li>
            )}
        </ul>
      )}
      {creating && (
        <div
          className="fixed inset-0 z-[100] grid place-items-center bg-slate-950/70 p-4"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setCreating(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="create-group-title"
            className="w-full max-w-md rounded-2xl border border-white/10 bg-surface p-5 shadow-panel"
          >
            <div className="flex items-center justify-between">
              <h3 id="create-group-title" className="text-lg font-bold">
                Tạo nhóm
              </h3>
              <button
                type="button"
                aria-label="Đóng"
                onClick={() => setCreating(false)}
                className="grid size-9 place-items-center rounded-lg text-muted hover:bg-white/[0.06]"
              >
                <X className="size-4" />
              </button>
            </div>
            <label className="mt-4 block text-sm font-medium">
              Tên nhóm
              <input
                autoFocus
                maxLength={80}
                value={name}
                onChange={(event) => setName(event.target.value)}
                className="mt-2 min-h-11 w-full rounded-xl border border-white/10 bg-slate-950/40 px-3 text-ink outline-none focus:border-cyan-300/50"
              />
            </label>
            <fieldset className="mt-4 max-h-52 space-y-1 overflow-y-auto">
              <legend className="mb-2 text-sm font-medium">
                Mời ít nhất một người bạn
              </legend>
              {userList.map((friend) => (
                <label
                  key={friend.userId}
                  className="flex min-h-10 items-center gap-3 rounded-lg px-2 hover:bg-white/[0.04]"
                >
                  <input
                    type="checkbox"
                    checked={inviteeIds.includes(Number(friend.userId))}
                    onChange={(event) =>
                      setInviteeIds((ids) =>
                        event.target.checked
                          ? [...ids, Number(friend.userId)]
                          : ids.filter((id) => id !== Number(friend.userId)),
                      )
                    }
                  />
                  <span className="text-sm">{friend.userName}</span>
                </label>
              ))}
            </fieldset>
            <button
              type="button"
              disabled={
                !name.trim() ||
                inviteeIds.length === 0 ||
                createMutation.isPending
              }
              onClick={() =>
                createMutation.mutate({ name: name.trim(), inviteeIds })
              }
              className="mt-5 min-h-11 w-full rounded-xl bg-cyan-300 px-4 font-bold text-slate-950 disabled:opacity-50"
            >
              {createMutation.isPending ? "Đang tạo…" : "Tạo và gửi lời mời"}
            </button>
          </section>
        </div>
      )}
    </section>
  );
}

export default GroupsPanel;
