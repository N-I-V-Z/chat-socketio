import { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  ArrowUpRight,
  Check,
  MessageCircle,
  MessagesSquare,
  Sparkles,
} from "lucide-react";
import Header from "../../shared/layout/Header";

const previewMessages = [
  "Cuối tuần này mình hẹn cà phê nhé?",
  "Mình vừa gửi bạn vài tấm ảnh hôm qua.",
  "Chốt lịch 9 giờ sáng thứ bảy nha.",
];

function AuthLayout({ eyebrow, title, description, children }) {
  const [previewStep, setPreviewStep] = useState(0);
  const shouldReduceMotion = useReducedMotion();

  useEffect(() => {
    if (shouldReduceMotion) return undefined;
    const timer = window.setInterval(
      () => setPreviewStep((step) => (step + 1) % previewMessages.length),
      2400,
    );
    return () => window.clearInterval(timer);
  }, [shouldReduceMotion]);

  return (
    <div className="relative isolate min-h-dvh overflow-hidden bg-canvas">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 overflow-hidden"
      >
        <span className="ambient-orb -left-40 -top-32 size-[32rem] bg-cyan-500/60" />
        <span className="ambient-orb -right-36 top-16 size-[30rem] bg-indigo-500/55 [animation-delay:-7s]" />
        <span className="ambient-orb bottom-[-18rem] left-1/3 size-[28rem] bg-blue-500/40 [animation-delay:-13s]" />
      </div>
      <a
        href="#auth-content"
        className="fixed left-3 top-3 z-50 -translate-y-20 rounded-lg border border-white/10 bg-surface px-4 py-3 text-sm font-semibold text-ink shadow-panel transition-transform focus:translate-y-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
      >
        Bỏ qua điều hướng
      </a>
      <Header />
      <main
        id="auth-content"
        tabIndex="-1"
        className="mx-auto grid min-h-[calc(100dvh-4.5rem)] max-w-7xl grid-cols-1 items-center gap-8 px-5 py-10 sm:px-8 lg:grid-cols-[minmax(0,0.82fr)_minmax(0,1.18fr)] lg:gap-14 lg:px-10 lg:py-8"
      >
        <section className="order-1 mx-auto w-full max-w-md py-4 lg:mx-0 lg:py-10">
          <motion.div
            className="mb-9"
            initial={shouldReduceMotion ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, ease: [0.2, 0.8, 0.2, 1] }}
          >
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-cyan-300">
              {eyebrow}
            </p>
            <h1 className="mt-4 text-4xl font-bold tracking-[-0.06em] text-ink text-balance sm:text-5xl">
              {title}
            </h1>
            <p className="mt-4 max-w-md text-base leading-7 text-muted text-pretty">
              {description}
            </p>
          </motion.div>
          {children}
        </section>

        <aside
          aria-label="Xem trước cuộc trò chuyện"
          className="relative order-2 hidden min-h-[38rem] w-full overflow-hidden rounded-[2rem] p-6 shadow-panel lg:flex lg:flex-col sm:p-8 xl:p-10 glass-panel"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-20 -top-24 size-80 rounded-full bg-indigo-500/10 blur-3xl"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-28 -left-16 size-80 rounded-full bg-cyan-400/10 blur-3xl"
          />
          <div className="relative flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <span className="grid size-12 place-items-center rounded-2xl border border-white/10 bg-white/[0.06] text-cyan-200">
                <MessagesSquare
                  aria-hidden="true"
                  className="size-6"
                  strokeWidth={1.7}
                />
              </span>
              <div>
                <p className="text-sm font-bold text-ink">Chat</p>
                <p className="mt-0.5 text-xs text-muted">Không gian kết nối</p>
              </div>
            </div>
            <span className="inline-flex items-center gap-2 rounded-full border border-emerald-300/15 bg-emerald-300/[0.06] px-3 py-1.5 text-xs font-medium text-emerald-200">
              <span aria-hidden="true" className="relative flex size-2">
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-300/60 motion-reduce:animate-none" />
                <span className="relative inline-flex size-2 rounded-full bg-emerald-300" />
              </span>
              Đang hoạt động
            </span>
          </div>

          <div className="relative mx-auto flex w-full max-w-lg flex-1 items-center py-9">
            <motion.div
              className="absolute -left-1 top-[18%] hidden rounded-2xl border border-white/10 bg-white/[0.035] p-4 text-white/40 sm:block"
              animate={
                shouldReduceMotion
                  ? undefined
                  : { y: [0, -7, 0], rotate: [0, 2, 0] }
              }
              transition={{ duration: 6, repeat: Infinity, ease: "easeInOut" }}
            >
              <MessageCircle aria-hidden="true" className="size-5" />
            </motion.div>
            <motion.div
              className="absolute -right-2 bottom-[18%] hidden rounded-2xl border border-white/10 bg-white/[0.035] p-4 text-white/40 sm:block"
              animate={
                shouldReduceMotion
                  ? undefined
                  : { y: [0, 8, 0], rotate: [0, -2, 0] }
              }
              transition={{
                duration: 7,
                repeat: Infinity,
                ease: "easeInOut",
                delay: 0.5,
              }}
            >
              <Sparkles aria-hidden="true" className="size-5" />
            </motion.div>

            <div className="glass-panel relative mx-auto w-full max-w-[25rem] overflow-hidden rounded-[1.65rem] p-4 sm:p-5">
              <div className="flex items-center gap-3 border-b border-white/[0.08] pb-4">
                <span className="relative grid size-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-cyan-300/25 to-indigo-400/20 text-sm font-bold text-cyan-100">
                  MA
                  <span className="absolute -bottom-0.5 -right-0.5 size-3 rounded-full border-2 border-[#111928] bg-emerald-300" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-ink">
                    Minh Anh
                  </p>
                  <p className="mt-0.5 text-xs text-emerald-200">
                    Đang trực tuyến
                  </p>
                </div>
                <span className="font-mono text-[10px] tracking-wide text-muted">
                  09:41
                </span>
              </div>

              <div className="flex min-h-64 flex-col justify-end gap-3 py-5">
                <div className="flex items-end gap-2">
                  <span className="grid size-7 shrink-0 place-items-center rounded-xl bg-white/[0.07] text-[9px] font-bold text-white/70">
                    MA
                  </span>
                  <p className="max-w-[84%] rounded-2xl rounded-bl-md border border-white/[0.07] bg-white/[0.055] px-3.5 py-2.5 text-sm leading-6 text-white/80">
                    Hôm qua vui thật đấy ✨
                  </p>
                </div>
                <div className="flex justify-end">
                  <p className="max-w-[86%] rounded-2xl rounded-br-md bg-gradient-to-br from-cyan-500/90 via-blue-500/90 to-indigo-500/90 px-3.5 py-2.5 text-sm leading-6 text-white shadow-[0_12px_30px_-20px_rgba(59,130,246,0.9)]">
                    Lần sau mình đi tiếp nhé.
                  </p>
                </div>
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={previewStep}
                    className="flex items-end gap-2"
                    initial={
                      shouldReduceMotion
                        ? { opacity: 1 }
                        : { opacity: 0, y: 12, scale: 0.96 }
                    }
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={
                      shouldReduceMotion ? undefined : { opacity: 0, y: -4 }
                    }
                    transition={{
                      duration: shouldReduceMotion ? 0 : 0.36,
                      ease: [0.2, 0.8, 0.2, 1],
                    }}
                  >
                    <span className="grid size-7 shrink-0 place-items-center rounded-xl bg-white/[0.07] text-[9px] font-bold text-white/70">
                      MA
                    </span>
                    {previewStep === 0 ? (
                      <div
                        className="flex items-center gap-1.5 rounded-2xl rounded-bl-md border border-white/[0.07] bg-white/[0.055] px-4 py-3"
                        aria-label="Minh Anh đang nhập tin nhắn"
                      >
                        {[0, 1, 2].map((dot) => (
                          <motion.span
                            key={dot}
                            className="size-1.5 rounded-full bg-cyan-200/80"
                            animate={
                              shouldReduceMotion
                                ? undefined
                                : { y: [0, -3, 0], opacity: [0.5, 1, 0.5] }
                            }
                            transition={{
                              duration: 0.8,
                              repeat: Infinity,
                              delay: dot * 0.12,
                            }}
                          />
                        ))}
                      </div>
                    ) : (
                      <div className="relative">
                        <p className="max-w-[84%] rounded-2xl rounded-bl-md border border-white/[0.07] bg-white/[0.055] px-3.5 py-2.5 text-sm leading-6 text-white/80">
                          {previewMessages[previewStep]}
                        </p>
                        {previewStep === 2 && (
                          <motion.span
                            className="absolute -bottom-2 -right-2 grid size-7 place-items-center rounded-full border border-white/10 bg-surface text-sm shadow-lg"
                            initial={
                              shouldReduceMotion
                                ? false
                                : { opacity: 0, scale: 0.5 }
                            }
                            animate={{ opacity: 1, scale: 1 }}
                            transition={{
                              type: "spring",
                              stiffness: 420,
                              damping: 16,
                            }}
                            aria-label="Đã thả reaction yêu thích"
                          >
                            💙
                          </motion.span>
                        )}
                      </div>
                    )}
                  </motion.div>
                </AnimatePresence>
              </div>

              <div className="flex items-center gap-3 rounded-2xl border border-white/[0.08] bg-black/10 px-4 py-3">
                <span className="flex-1 text-sm text-white/35">
                  Tin nhắn của bạn...
                </span>
                <span className="grid size-8 place-items-center rounded-xl bg-gradient-to-br from-cyan-400 to-blue-500 text-white">
                  <ArrowUpRight aria-hidden="true" className="size-4" />
                </span>
              </div>
            </div>
          </div>

          <div className="relative mt-auto flex items-center justify-between gap-5 border-t border-white/[0.08] pt-5">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.15em] text-cyan-200/80">
                Một nơi để gần nhau hơn
              </p>
              <h2 className="mt-2 text-2xl font-bold leading-tight tracking-[-0.045em] text-white xl:text-3xl">
                Những cuộc trò chuyện đáng giữ lại.
              </h2>
            </div>
            <span
              aria-hidden="true"
              className="hidden size-11 shrink-0 place-items-center rounded-full border border-white/10 bg-white/[0.04] text-emerald-200 sm:grid"
            >
              <Check className="size-5" />
            </span>
          </div>
        </aside>
      </main>
    </div>
  );
}

export default AuthLayout;
