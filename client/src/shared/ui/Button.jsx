import { motion, useReducedMotion } from "framer-motion";
import { cn } from "./cn";

const variants = {
  primary: "button-primary focus-visible:ring-cyan-400",
  secondary:
    "border border-white/10 bg-white/[0.04] text-ink hover:bg-white/[0.08] focus-visible:ring-cyan-400",
  quiet:
    "text-muted hover:bg-white/[0.06] hover:text-ink focus-visible:ring-cyan-400",
  danger:
    "border border-danger/25 bg-danger/10 text-danger hover:bg-danger/15 focus-visible:ring-danger",
};

function Button({
  variant = "primary",
  className = "",
  type = "button",
  ...props
}) {
  const shouldReduceMotion = useReducedMotion();

  return (
    <motion.button
      type={type}
      data-variant={variant}
      className={cn(
        "group inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-transparent px-4 py-2",
        "text-sm font-semibold tracking-[-0.01em] transition-[background-color,color,border-color,box-shadow] duration-200 ease-premium",
        "disabled:pointer-events-none disabled:opacity-50",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas",
        variants[variant] || variants.primary,
        className,
      )}
      whileHover={shouldReduceMotion ? undefined : { y: -1 }}
      whileTap={shouldReduceMotion ? undefined : { scale: 0.98 }}
      transition={{ type: "spring", stiffness: 440, damping: 28 }}
      {...props}
    />
  );
}

export default Button;
