import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, UserPlus, X } from "lucide-react";
import {
  actOnFriendInvitation,
  getFriendCode,
  listFriendInvitations,
  lookupFriend,
  sendFriendInvitation,
  updateFriendCode,
} from "../api";
import { useToast } from "../../../shared/ui/ToastProvider";

const buttonClass =
  "min-h-9 rounded-lg border border-white/15 bg-white/[0.06] px-3 text-xs font-semibold text-ink transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 disabled:opacity-50";
const inputClass =
  "min-h-10 w-full rounded-xl border border-white/10 bg-black/15 px-3 text-sm text-ink placeholder:text-muted focus:border-cyan-300/40 focus:outline-none";

function FriendshipsPanel({ mode, userId }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [searchCode, setSearchCode] = useState("");
  const [found, setFound] = useState(null);
  const [codeDraft, setCodeDraft] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const codeQuery = useQuery({
    queryKey: ["friend-code", userId],
    queryFn: getFriendCode,
    enabled: mode === "add",
  });
  const invitationsQuery = useQuery({
    queryKey: ["friend-invitations", userId],
    queryFn: listFriendInvitations,
    enabled: mode === "invitations",
  });

  const refresh = async () => {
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
  const saveCode = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const code = await updateFriendCode(codeDraft);
      queryClient.setQueryData(["friend-code", userId], code);
      setCodeDraft(null);
      toast("Đã cập nhật mã bạn bè.", "success");
    } catch (cause) {
      setError(
        cause.response?.data?.error?.code === "FRIEND_CODE_TAKEN"
          ? "Mã này đã được sử dụng."
          : "Mã cần có 4–32 ký tự chữ, số hoặc dấu gạch ngang.",
      );
    } finally {
      setBusy(false);
    }
  };

  if (mode === "add")
    return (
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 pb-6 pt-5">
        <section className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
          <h2 className="text-sm font-bold">Mã bạn bè của bạn</h2>
          <p className="mt-1 text-xs text-muted">
            Chia sẻ mã này để người khác tìm và gửi lời mời.
          </p>
          {codeQuery.isPending ? (
            <p className="mt-3 text-sm text-muted">Đang tải mã...</p>
          ) : codeQuery.isError ? (
            <p role="alert" className="mt-3 text-sm text-danger">
              Không thể tải mã bạn bè.
            </p>
          ) : (
            <>
              <div className="mt-3 flex items-center gap-2">
                <code className="min-w-0 flex-1 break-all rounded-lg bg-black/20 px-3 py-2 text-sm text-cyan-200">
                  {codeQuery.data}
                </code>
                <button
                  type="button"
                  aria-label="Sao chép mã bạn bè"
                  className={buttonClass}
                  onClick={() =>
                    navigator.clipboard
                      .writeText(codeQuery.data)
                      .then(() => toast("Đã sao chép mã.", "success"))
                      .catch(() => toast("Không thể sao chép mã.", "error"))
                  }
                >
                  <Copy aria-hidden="true" className="size-4" />
                </button>
              </div>
              <form onSubmit={saveCode} className="mt-3 flex gap-2">
                <input
                  className={inputClass}
                  aria-label="Mã bạn bè mới"
                  placeholder="Đổi mã bạn bè"
                  maxLength={32}
                  value={codeDraft ?? ""}
                  onChange={(event) => setCodeDraft(event.target.value)}
                />
                <button
                  className={buttonClass}
                  disabled={busy || !codeDraft?.trim()}
                >
                  Lưu
                </button>
              </form>
            </>
          )}
        </section>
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
          <section className="rounded-2xl border border-cyan-300/20 bg-cyan-300/[0.05] p-4">
            <p className="font-semibold">{found.userName}</p>
            <p className="mt-1 text-xs text-muted">{found.friendCode}</p>
            {found.relationship === "none" && (
              <button
                type="button"
                className={`${buttonClass} mt-3 inline-flex items-center gap-2`}
                disabled={busy}
                onClick={send}
              >
                <UserPlus className="size-4" aria-hidden="true" /> Gửi lời mời
              </button>
            )}
            {found.relationship === "sent" && (
              <p className="mt-3 text-xs text-muted">Đã gửi lời mời.</p>
            )}
            {found.relationship === "received" && (
              <button
                type="button"
                className={`${buttonClass} mt-3 inline-flex items-center gap-2`}
                disabled={busy}
                onClick={async () => {
                  if (await act(found.invitationId, "accept"))
                    setFound({
                      ...found,
                      relationship: "friend",
                      invitationId: null,
                    });
                }}
              >
                <Check className="size-4" aria-hidden="true" /> Đồng ý lời mời
              </button>
            )}
            {found.relationship === "friend" && (
              <p className="mt-3 text-xs text-muted">Đã là bạn bè.</p>
            )}
          </section>
        )}
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
      </div>
    );

  const invitations = invitationsQuery.data || { sent: [], received: [] };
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
              className="rounded-xl border border-white/10 bg-white/[0.04] p-3"
            >
              <p className="text-sm font-semibold">{item.userName}</p>
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  className={`${buttonClass} inline-flex items-center gap-1`}
                  disabled={busy}
                  onClick={() => act(item.invitationId, "accept")}
                >
                  <Check className="size-4" aria-hidden="true" /> Đồng ý
                </button>
                <button
                  type="button"
                  className={`${buttonClass} inline-flex items-center gap-1`}
                  disabled={busy}
                  onClick={() => act(item.invitationId, "reject")}
                >
                  <X className="size-4" aria-hidden="true" /> Từ chối
                </button>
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
              <button
                type="button"
                className={buttonClass}
                disabled={busy}
                onClick={() => act(item.invitationId, "cancel")}
              >
                Gỡ lời mời
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

export default FriendshipsPanel;
