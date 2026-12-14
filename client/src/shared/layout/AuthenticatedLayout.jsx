import { useState } from "react";
import { Link, NavLink, Outlet, useNavigate } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import { useQueryClient } from "@tanstack/react-query";
import { motion, useReducedMotion } from "framer-motion";
import {
  LogOut,
  MessageCircle,
  MessagesSquare,
  Settings2,
  ShieldCheck,
} from "lucide-react";
import api, { clearAccessToken } from "../api/client";
import { logout } from "../../features/auth/store/actions/authAction";
import Button from "../ui/Button";
import Dialog from "../ui/Dialog";
import { useToast } from "../ui/ToastProvider";
import { cn } from "../ui/cn";
import Avatar from "../ui/Avatar";
import NotificationBell from "../notifications/NotificationBell";
import {
  pushEndpointForLogout,
  unsubscribeAfterLogout,
} from "../notifications/pushClient";

function AuthenticatedLayout() {
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const queryClient = useQueryClient();
  const toast = useToast();
  const user = useSelector((state) => state.auth.user);
  const shouldReduceMotion = useReducedMotion();
  const [logoutDialogOpen, setLogoutDialogOpen] = useState(false);
  const destinations = [
    { to: "/chat", label: "Tin nhắn", Icon: MessagesSquare },
    { to: "/settings", label: "Cài đặt", Icon: Settings2 },
  ];

  if (user?.role === "admin") {
    destinations.push({
      to: "/admin",
      label: "Quản trị",
      Icon: ShieldCheck,
    });
  }

  const handleLogout = async () => {
    try {
      const pushEndpoint = await pushEndpointForLogout();
      await api.post("/api/v1/auth/logout", { pushEndpoint });
      await unsubscribeAfterLogout();
    } catch (error) {
      console.error("Could not revoke the refresh token", error);
      toast("Đăng xuất không thành công. Vui lòng thử lại.", "error");
      return;
    }

    clearAccessToken();
    queryClient.clear();
    dispatch(logout());
    navigate("/", { replace: true });
  };

  const desktopLinkClass = ({ isActive }) =>
    cn(
      "relative grid size-11 place-items-center rounded-xl text-white/65 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300",
      isActive && "text-cyan-100",
    );
  const mobileLinkClass = ({ isActive }) =>
    cn(
      "flex min-h-14 flex-col items-center justify-center gap-1 px-5 text-xs font-semibold text-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent",
      isActive ? "text-accent" : "hover:text-ink",
    );

  return (
    <div className="app-ambient relative isolate grid h-dvh min-h-dvh grid-rows-[3.5rem_minmax(0,1fr)] overflow-hidden bg-canvas text-ink lg:grid-cols-[5.25rem_minmax(0,1fr)] lg:grid-rows-1">
      <a
        href="#main-content"
        className="fixed left-3 top-3 z-50 -translate-y-20 rounded-lg bg-surface px-4 py-3 text-sm font-semibold text-ink shadow-panel transition-transform focus:translate-y-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        Bỏ qua điều hướng
      </a>

      <header className="flex items-center justify-between border-b border-white/[0.08] bg-surface/80 px-4 backdrop-blur-md lg:hidden">
        <Link
          to="/chat"
          aria-label="Chat, trang tin nhắn"
          className="flex min-h-11 items-center gap-2 rounded-lg text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
        >
          <span className="grid size-9 place-items-center rounded-xl border border-white/10 bg-white/[0.07] text-cyan-200">
            <MessageCircle
              aria-hidden="true"
              className="size-5"
              strokeWidth={1.8}
            />
          </span>
          <span className="font-bold">Chat</span>
        </Link>
        <div className="flex items-center gap-2">
          <NotificationBell userId={user?.userId} />
          <Avatar
            user={user}
            className="size-8 rounded-xl border border-white/10 bg-white/[0.06] text-xs font-bold text-cyan-100"
          />
          <Button
            variant="quiet"
            aria-label="Đăng xuất"
            title="Đăng xuất"
            onClick={() => setLogoutDialogOpen(true)}
            className="size-10 min-h-10 rounded-lg px-2"
          >
            <LogOut aria-hidden="true" className="size-5" strokeWidth={1.8} />
          </Button>
        </div>
      </header>

      <aside className="m-2 hidden h-[calc(100dvh-1rem)] min-h-0 flex-col items-center rounded-[1.5rem] border border-white/10 bg-surface/70 py-5 shadow-panel backdrop-blur-md lg:flex">
        <Link
          to="/chat"
          aria-label="Chat, trang tin nhắn"
          title="Chat"
          className="grid size-11 shrink-0 place-items-center rounded-xl border border-white/10 bg-gradient-to-br from-cyan-300 to-blue-500 text-slate-950 shadow-[0_8px_24px_-12px_rgba(6,182,212,0.9)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
        >
          <MessageCircle
            aria-hidden="true"
            className="size-6"
            strokeWidth={1.8}
          />
        </Link>

        <nav
          aria-label="Điều hướng ứng dụng"
          className="mt-8 flex flex-col items-center gap-2"
        >
          {destinations.map(({ to, label, Icon }) => (
            <NavLink
              key={to}
              to={to}
              aria-label={label}
              title={label}
              className={desktopLinkClass}
            >
              {({ isActive }) => (
                <>
                  {isActive && (
                    <motion.span
                      layoutId="activeNavIndicator"
                      className="absolute inset-0 rounded-xl bg-cyan-300/10 ring-1 ring-cyan-300/20"
                      transition={
                        shouldReduceMotion
                          ? { duration: 0 }
                          : { type: "spring", stiffness: 440, damping: 34 }
                      }
                    />
                  )}
                  <motion.span
                    className="relative z-10 grid size-full place-items-center"
                    whileHover={
                      shouldReduceMotion
                        ? undefined
                        : { scale: 1.12, rotate: -3 }
                    }
                    transition={{ type: "spring", stiffness: 420, damping: 18 }}
                  >
                    <Icon
                      aria-hidden="true"
                      className="size-5"
                      strokeWidth={1.8}
                    />
                  </motion.span>
                </>
              )}
            </NavLink>
          ))}
        </nav>

        <div className="mt-auto flex flex-col items-center gap-3">
          <NotificationBell userId={user?.userId} />
          <span
            aria-label={`Đã đăng nhập với tên ${user?.userName || "người dùng"}`}
            title={user?.userName || "Tài khoản"}
          >
            <Avatar
              user={user}
              className="size-10 rounded-2xl border border-white/10 bg-white/[0.06] text-sm font-bold text-cyan-100"
            />
          </span>
          <Button
            variant="quiet"
            aria-label="Đăng xuất"
            title="Đăng xuất"
            onClick={() => setLogoutDialogOpen(true)}
            className="size-11 min-h-11 rounded-xl px-2 text-white/65 hover:bg-white/10 hover:text-white focus-visible:ring-white"
          >
            <LogOut aria-hidden="true" className="size-5" strokeWidth={1.8} />
          </Button>
        </div>
      </aside>

      <div
        id="main-content"
        tabIndex="-1"
        className="min-h-0 min-w-0 overflow-hidden pb-[calc(4rem+env(safe-area-inset-bottom))] outline-none lg:pb-0"
      >
        <Outlet />
      </div>

      <nav
        aria-label="Điều hướng ứng dụng"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-surface/85 pb-[env(safe-area-inset-bottom)] shadow-[0_-16px_44px_-32px_rgba(0,0,0,0.9)] backdrop-blur-md lg:hidden"
      >
        <div
          className={cn(
            "mx-auto grid max-w-sm",
            destinations.length === 3 ? "grid-cols-3" : "grid-cols-2",
          )}
        >
          {destinations.map(({ to, label, Icon }) => (
            <NavLink key={to} to={to} className={mobileLinkClass}>
              <Icon aria-hidden="true" className="size-5" strokeWidth={1.8} />
              <span>{label}</span>
            </NavLink>
          ))}
        </div>
      </nav>

      <Dialog
        open={logoutDialogOpen}
        onOpenChange={setLogoutDialogOpen}
        title="Đăng xuất khỏi tài khoản?"
        description="Phiên đăng nhập hiện tại sẽ được đóng an toàn."
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setLogoutDialogOpen(false)}
            >
              Ở lại
            </Button>
            <Button
              variant="secondary"
              className="text-danger"
              onClick={handleLogout}
            >
              Đăng xuất
            </Button>
          </>
        }
      >
        <p className="text-sm leading-6 text-muted">
          Bạn sẽ cần đăng nhập lại để tiếp tục trò chuyện.
        </p>
      </Dialog>
    </div>
  );
}

export default AuthenticatedLayout;
