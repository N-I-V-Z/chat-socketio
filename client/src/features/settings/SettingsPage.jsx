import { useCallback, useEffect, useRef, useState } from "react";
import { BellRing, Settings2 } from "lucide-react";
import {
  disablePushNotifications,
  enablePushNotifications,
  pushStatus,
} from "../../shared/notifications/pushClient";

function SettingsPage() {
  const requestIdRef = useRef(0);
  const [push, setPush] = useState({ status: "loading", subscription: null });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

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
    return () => {
      requestIdRef.current += 1;
    };
  }, [loadPushStatus]);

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
      </div>
    </main>
  );
}

export default SettingsPage;
