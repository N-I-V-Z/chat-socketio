import { NavLink, Link } from "react-router-dom";
import { MessagesSquare } from "lucide-react";

function Header() {
  const navClassName = ({ isActive }) =>
    [
      "rounded-lg px-3 py-2 text-sm font-semibold transition duration-200",
      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400",
      isActive
        ? "bg-white/[0.08] text-cyan-200"
        : "text-muted hover:bg-white/[0.05] hover:text-ink",
    ].join(" ");

  return (
    <header className="border-b border-white/[0.08] bg-canvas/75 backdrop-blur-xl">
      <div className="mx-auto flex h-[4.5rem] max-w-7xl items-center justify-between gap-4 px-4 sm:px-8 lg:px-10">
        <Link
          to="/"
          className="flex items-center gap-3 rounded-xl text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
          aria-label="Chat, trang chủ"
        >
          <span className="grid size-10 place-items-center rounded-xl border border-white/10 bg-white/[0.06] text-cyan-200 shadow-[0_0_26px_-12px_rgba(6,182,212,0.8)]">
            <MessagesSquare
              aria-hidden="true"
              className="size-5"
              strokeWidth={1.8}
            />
          </span>
          <span className="text-lg font-bold tracking-tight">Chat</span>
        </Link>
        <nav
          aria-label="Điều hướng tài khoản"
          className="flex items-center gap-1"
        >
          <NavLink to="/" end className={navClassName}>
            Đăng nhập
          </NavLink>
          <NavLink to="/register" className={navClassName}>
            Đăng ký
          </NavLink>
        </nav>
      </div>
    </header>
  );
}

export default Header;
