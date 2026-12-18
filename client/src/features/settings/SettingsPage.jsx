import { useCallback, useEffect, useRef, useState } from "react";
import {
  BellRing,
  Copy,
  Save,
  Settings2,
  ShieldBan,
  UserRound,
} from "lucide-react";
import {
  getFriendCode,
  updateFriendCode,
  listBlockedUsers,
  unblockUser,
} from "../chat/api";
import {
  disablePushNotifications,
  enablePushNotifications,
  pushStatus,
} from "../../shared/notifications/pushClient";

function SettingsPage() {
  const requestIdRef = useRef(0);
  const codeRequestIdRef = useRef(0);
  const blockedRequestIdRef = useRef(0);
  const [push, setPush] = useState({ status: "loading", subscription: null });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [friendCode, setFriendCode] = useState(null);
  const [codeDraft, setCodeDraft] = useState("");
  const [codeStatus, setCodeStatus] = useState("loading");
  const [codeBusy, setCodeBusy] = useState(false);
  const [codeError, setCodeError] = useState("");
  const [codeNotice, setCodeNotice] = useState("");
  const [blockedUsers, setBlockedUsers] = useState([]);
  const [blockedStatus, setBlockedStatus] = useState("loading");
  const [blockedBusyId, setBlockedBusyId] = useState(null);
  const [blockedError, setBlockedError] = useState("");

  const loadBlockedUsers = useCallback(async () => {
    const requestId = ++blockedRequestIdRef.current;
    setBlockedStatus("loading");
    try {
      const users = await listBlockedUsers();
      if (requestId !== blockedRequestIdRef.current) return;
      setBlockedUsers(users);
      setBlockedStatus("ready");
    } catch {
      if (requestId !== blockedRequestIdRef.current) return;
      setBlockedStatus("error");
    }
  }, []);

  const loadFriendCode = useCallback(async () => {
    const requestId = ++codeRequestIdRef.current;
    setCodeStatus("loading");
    try {
      const code = await getFriendCode();
      if (requestId !== codeRequestIdRef.current) return;
      setFriendCode(code);
      setCodeStatus("ready");
    } catch {
      if (requestId !== codeRequestIdRef.current) return;
      setCodeStatus("error");
    }
  }, []);

  const loadPushStatus = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    setPush({ status: "loading", subscription: null });
    setError("");
    try {
      const result = await pushStatus();
      if (requestId !== requestIdRef.current) return;
      setPush({
        status:
          result.available === false
            ? "unavailable"
            : result.enabled
              ? "enabled"
              : "disabled",
        subscription: result.subscription,
      });
    } catch (cause) {
      if (requestId !== requestIdRef.current) return;
      setPush({
        status: cause.message?.includes("không hỗ trợ")
          ? "unsupported"
          : "error",
        subscription: null,
      });
    }
  }, []);

  useEffect(() => {
    void loadPushStatus();
    void loadFriendCode();
    void loadBlockedUsers();
    return () => {
      requestIdRef.current += 1;
      codeRequestIdRef.current += 1;
      blockedRequestIdRef.current += 1;
    };
  }, [loadPushStatus, loadFriendCode, loadBlockedUsers]);

  const removeBlock = async (userId) => {
    setBlockedBusyId(userId);
    setBlockedError("");
    try {
      await unblockUser(userId);
      setBlockedUsers((users) =>
        users.filter((user) => Number(user.userId) !== Number(userId)),
      );
    } catch {
      setBlockedError("Không thể bỏ chặn người dùng. Vui lòng thử lại.");
    } finally {
      setBlockedBusyId(null);
    }
  };

  const saveFriendCode = async (event) => {
    event.preventDefault();
    setCodeBusy(true);
    setCodeError("");
    setCodeNotice("");
    try {
      const code = await updateFriendCode(codeDraft);
      setFriendCode(code);
      setCodeDraft("");
      setCodeNotice("Đã cập nhật mã bạn bè.");
    } catch (cause) {
      setCodeError(
        cause.response?.data?.error?.code === "FRIEND_CODE_TAKEN"
          ? "Mã này đã được sử dụng."
          : "Mã cần có 4–32 ký tự chữ, số hoặc dấu gạch ngang.",
      );
    } finally {
      setCodeBusy(false);
    }
  };

  const copyFriendCode = async () => {
    setCodeError("");
    setCodeNotice("");
    try {
      await navigator.clipboard.writeText(friendCode);
      setCodeNotice("Đã sao chép mã bạn bè.");
    } catch {
      setCodeError("Không thể sao chép mã bạn bè.");
    }
  };

  const togglePush = async () => {
    setBusy(true);
    setError("");
    try {
      if (push.status === "enabled") {
        await disablePushNotifications(push.subscription);
        setPush({ status: "disabled", subscription: null });
      } else {
        const subscription = await enablePushNotifications();
        setPush({ status: "enabled", subscription });
      }
    } catch (cause) {
      setError(cause.message || "Không thể thay đổi thông báo web.");
    } finally {
      setBusy(false);
    }
  };

  const statusText = {
    loading: "Đang kiểm tra trạng thái thông báo...",
    enabled: "Đang bật trên thiết bị này.",
    disabled: "Đang tắt trên thiết bị này.",
    unavailable: "Máy chủ chưa cấu hình thông báo web.",
    unsupported:
      "Trình duyệt hoặc kết nối hiện tại không hỗ trợ thông báo web.",
    error: "Không thể kiểm tra trạng thái thông báo web.",
  }[push.status];

  return (
    <main className="h-full overflow-y-auto px-5 py-7 sm:px-8 lg:px-12 lg:py-10">
      <div className="mx-auto max-w-3xl">
        <header className="mb-8 flex items-start gap-4">
          <span className="grid size-12 shrink-0 place-items-center rounded-2xl border border-cyan-300/20 bg-cyan-300/10 text-cyan-200">
            <Settings2 aria-hidden="true" className="size-6" />
          </span>
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-cyan-300">
              Tùy chỉnh trải nghiệm
            </p>
            <h1 className="mt-1 text-3xl font-bold tracking-[-0.04em]">
              Cài đặt
            </h1>
            <p className="mt-2 text-sm text-muted">
              Quản lý các tùy chọn cho tài khoản và thiết bị của bạn.
            </p>
          </div>
        </header>

        <section
          aria-labelledby="web-push-heading"
          className="rounded-2xl border border-white/10 bg-surface/80 p-5 shadow-panel sm:p-6"
        >
          <div className="flex items-start gap-4">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-white/[0.06] text-cyan-200">
              <BellRing aria-hidden="true" className="size-5" />
            </span>
            <div className="min-w-0 flex-1">
              <h2 id="web-push-heading" className="text-lg font-bold">
                Thông báo web
              </h2>
              <p className="mt-1 text-sm leading-6 text-muted">
                Nhận thông báo tổng số tin chưa đọc khi không mở tab trò chuyện.
                Tùy chọn này chỉ áp dụng cho thiết bị hiện tại.
              </p>
              <p role="status" className="mt-4 text-sm text-ink">
                {statusText}
              </p>
              {(push.status === "enabled" || push.status === "disabled") && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={togglePush}
                  className="mt-4 min-h-11 rounded-xl border border-cyan-300/30 bg-cyan-300/10 px-4 text-sm font-semibold text-cyan-100 transition-colors hover:bg-cyan-300/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 disabled:opacity-50"
                >
                  {push.status === "enabled"
                    ? "Tắt thông báo web"
                    : "Bật thông báo web"}
                </button>
              )}
              {push.status === "error" && (
                <button
                  type="button"
                  onClick={() => void loadPushStatus()}
                  className="mt-3 text-sm font-semibold text-cyan-200 underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
                >
                  Thử lại
                </button>
              )}
              {error && (
                <p role="alert" className="mt-3 text-sm text-danger">
                  {error}
                </p>
              )}
            </div>
          </div>
        </section>

        <section
          aria-labelledby="friend-code-heading"
          className="mt-5 rounded-2xl border border-white/10 bg-surface/80 p-5 shadow-panel sm:p-6"
        >
          <div className="flex items-start gap-4">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-white/[0.06] text-cyan-200">
              <UserRound aria-hidden="true" className="size-5" />
            </span>
            <div className="min-w-0 flex-1">
              <h2 id="friend-code-heading" className="text-lg font-bold">
                Mã bạn bè
              </h2>
              <p className="mt-1 text-sm leading-6 text-muted">
                Chia sẻ mã này để người khác tìm và gửi lời mời kết bạn.
              </p>
              {codeStatus === "loading" && (
                <p role="status" className="mt-4 text-sm text-muted">
                  Đang tải mã bạn bè...
                </p>
              )}
              {codeStatus === "error" && (
                <button
                  type="button"
                  onClick={() => void loadFriendCode()}
                  className="mt-4 text-sm font-semibold text-cyan-200 underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
                >
                  Không thể tải mã bạn bè. Thử lại
                </button>
              )}
              {codeStatus === "ready" && (
                <>
                  <div className="mt-4 flex items-center gap-2">
                    <code className="min-w-0 flex-1 break-all rounded-xl border border-white/10 bg-black/15 px-4 py-3 text-sm text-cyan-200">
                      {friendCode}
                    </code>
                    <button
                      type="button"
                      aria-label="Sao chép mã bạn bè"
                      onClick={() => void copyFriendCode()}
                      className="grid size-11 shrink-0 place-items-center rounded-xl border border-white/10 bg-white/[0.06] text-ink transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
                    >
                      <Copy aria-hidden="true" className="size-5" />
                    </button>
                  </div>
                  <form
                    onSubmit={saveFriendCode}
                    className="mt-4 flex items-center gap-2"
                  >
                    <input
                      aria-label="Mã bạn bè mới"
                      placeholder="Nhập mã bạn bè mới"
                      maxLength={32}
                      value={codeDraft}
                      onChange={(event) => setCodeDraft(event.target.value)}
                      className="min-h-11 min-w-0 flex-1 rounded-xl border border-white/10 bg-black/15 px-4 text-sm text-ink placeholder:text-muted focus:border-cyan-300/40 focus:outline-none"
                    />
                    <button
                      type="submit"
                      aria-label="Lưu mã mới"
                      title="Lưu mã mới"
                      disabled={codeBusy || !codeDraft.trim()}
                      className="group/action relative grid size-11 shrink-0 place-items-center rounded-xl border border-cyan-300/30 bg-cyan-300/10 text-cyan-100 transition-colors hover:bg-cyan-300/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 disabled:opacity-50"
                    >
                      <Save aria-hidden="true" className="size-5" />
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute bottom-full right-0 z-10 mb-2 whitespace-nowrap rounded-md border border-white/10 bg-surface px-2 py-1 text-xs font-medium text-ink opacity-0 shadow-float transition-opacity group-hover/action:opacity-100 group-focus-visible/action:opacity-100"
                      >
                        Lưu mã mới
                      </span>
                    </button>
                  </form>
                </>
              )}
              {codeError && (
                <p role="alert" className="mt-3 text-sm text-danger">
                  {codeError}
                </p>
              )}
              {codeNotice && (
                <p role="status" className="mt-3 text-sm text-cyan-200">
                  {codeNotice}
                </p>
              )}
            </div>
          </div>
        </section>
        <section
          aria-labelledby="blocked-users-heading"
          className="mt-5 rounded-2xl border border-white/10 bg-surface/80 p-5 shadow-panel sm:p-6"
        >
          <div className="flex items-start gap-4">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-white/[0.06] text-cyan-200">
              <ShieldBan aria-hidden="true" className="size-5" />
            </span>
            <div className="min-w-0 flex-1">
              <h2 id="blocked-users-heading" className="text-lg font-bold">
                Người đã chặn
              </h2>
              <p className="mt-1 text-sm leading-6 text-muted">
                Bỏ chặn không tự kết bạn lại. Tin nhắn cũ vẫn được giữ.
              </p>
              {blockedStatus === "loading" && (
                <p role="status" className="mt-4 text-sm text-muted">
                  Đang tải danh sách...
                </p>
              )}
              {blockedStatus === "error" && (
                <button
                  type="button"
                  onClick={() => void loadBlockedUsers()}
                  className="mt-4 text-sm font-semibold text-cyan-200 underline underline-offset-4"
                >
                  Không thể tải danh sách. Thử lại
                </button>
              )}
              {blockedStatus === "ready" && blockedUsers.length === 0 && (
                <p className="mt-4 text-sm text-muted">Bạn chưa chặn ai.</p>
              )}
              {blockedStatus === "ready" && blockedUsers.length > 0 && (
                <ul className="mt-4 space-y-2">
                  {blockedUsers.map((user) => (
                    <li
                      key={user.userId}
                      className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.04] p-3"
                    >
                      <span className="min-w-0 truncate text-sm font-semibold">
                        {user.userName}
                      </span>
                      <button
                        type="button"
                        aria-label={`Bỏ chặn ${user.userName}`}
                        title={`Bỏ chặn ${user.userName}`}
                        disabled={blockedBusyId !== null}
                        onClick={() => void removeBlock(user.userId)}
                        className="min-h-9 shrink-0 rounded-lg border border-cyan-300/20 bg-cyan-300/[0.06] px-3 text-xs font-semibold text-cyan-200 hover:bg-cyan-300/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 disabled:opacity-50"
                      >
                        Bỏ chặn
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {blockedError && (
                <p role="alert" className="mt-3 text-sm text-danger">
                  {blockedError}
                </p>
              )}
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}

export default SettingsPage;
