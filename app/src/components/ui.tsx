import * as RSlider from "@radix-ui/react-slider";
import clsx from "clsx";
import { AnimatePresence, motion } from "motion/react";
import { X } from "lucide-react";
import { type ButtonHTMLAttributes, type HTMLAttributes, type ReactNode, useEffect } from "react";

export const spring = { type: "spring", stiffness: 380, damping: 32 } as const;

/* ------------------------------------------------------------------ Glass */
export function Glass({
  className,
  strong,
  tint,
  ...p
}: HTMLAttributes<HTMLDivElement> & { strong?: boolean; tint?: boolean }) {
  return <div className={clsx("glass", strong && "glass-strong", tint && "glass-tint", className)} {...p} />;
}

/* ------------------------------------------------------------------ Buttons */
type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "glass" | "ghost" | "danger";
  size?: "sm" | "md" | "lg";
  icon?: ReactNode;
};

export function Button({ variant = "glass", size = "md", icon, className, children, ...p }: BtnProps) {
  return (
    <button
      className={clsx(
        "press inline-flex items-center justify-center gap-2 font-medium select-none disabled:opacity-40 disabled:pointer-events-none",
        size === "sm" && "h-8 px-3 text-[0.85rem] rounded-[10px]",
        size === "md" && "h-10 px-4 text-[0.92rem] rounded-[12px]",
        size === "lg" && "h-12 px-6 text-base rounded-[14px]",
        variant === "primary" &&
          "text-white bg-accent shadow-[0_6px_20px_-6px_var(--accent),inset_0_1px_0_rgb(255_255_255/0.3)] hover:brightness-110",
        variant === "glass" && "glass hover:bg-[var(--hover)]",
        variant === "ghost" && "hover:bg-[var(--hover)] text-muted hover:text-fg",
        variant === "danger" && "text-[#ff453a] hover:bg-[#ff453a]/10",
        className,
      )}
      {...p}
    >
      {icon}
      {children}
    </button>
  );
}

export function IconButton({
  className,
  label,
  active,
  ...p
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; active?: boolean }) {
  return (
    <button
      aria-label={label}
      title={label}
      className={clsx(
        "press grid place-items-center size-9 rounded-[11px] text-muted hover:text-fg hover:bg-[var(--hover)]",
        active && "!text-accent bg-[color-mix(in_oklab,var(--accent)_14%,transparent)]",
        className,
      )}
      {...p}
    />
  );
}

/* ------------------------------------------------------------------ Slider (Apple-style) */
export function Slider({
  value,
  onChange,
  min = 0,
  max = 1,
  step = 0.01,
  leftLabel,
  rightLabel,
}: {
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  leftLabel?: ReactNode;
  rightLabel?: ReactNode;
}) {
  return (
    <div className="flex items-center gap-3">
      {leftLabel && <span className="text-faint text-sm shrink-0">{leftLabel}</span>}
      <RSlider.Root
        className="group relative flex h-7 flex-1 touch-none select-none items-center"
        value={[value]}
        min={min}
        max={max}
        step={step}
        onValueChange={(v) => onChange(v[0])}
      >
        <RSlider.Track className="relative h-[6px] grow overflow-hidden rounded-full bg-[var(--hairline)] shadow-[inset_0_1px_2px_rgb(0_0_0/0.15)]">
          <RSlider.Range className="absolute h-full rounded-full bg-accent" />
        </RSlider.Track>
        <RSlider.Thumb
          className="block size-[22px] rounded-full bg-white shadow-[0_2px_8px_rgb(0_0_0/0.3),0_0_0_0.5px_rgb(0_0_0/0.08)] outline-none transition-transform duration-200 [transition-timing-function:var(--spring)] group-active:scale-[1.18] focus-visible:ring-4 focus-visible:ring-[color-mix(in_oklab,var(--accent)_35%,transparent)]"
          aria-label="value"
        />
      </RSlider.Root>
      {rightLabel && <span className="text-faint text-sm shrink-0">{rightLabel}</span>}
    </div>
  );
}

/* ------------------------------------------------------------------ Segmented control */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  layoutId,
  size = "md",
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: ReactNode }[];
  layoutId: string;
  size?: "sm" | "md";
}) {
  return (
    <div className="relative inline-flex rounded-[12px] bg-[var(--hairline)] p-[3px]">
      {options.map((o) => (
        <button
          key={o.value}
          onClick={() => onChange(o.value)}
          className={clsx(
            "relative z-10 flex items-center gap-1.5 rounded-[9px] font-medium transition-colors",
            size === "md" ? "h-8 px-4 text-[0.88rem]" : "h-7 px-3 text-[0.8rem]",
            value === o.value ? "text-fg" : "text-muted hover:text-fg",
          )}
        >
          {value === o.value && (
            <motion.span
              layoutId={layoutId}
              transition={spring}
              className="absolute inset-0 -z-10 rounded-[9px] bg-[var(--glass-bg-strong)] shadow-[0_2px_8px_rgb(0_0_0/0.15),inset_0_1px_0_var(--glass-inner)]"
            />
          )}
          {o.label}
        </button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ Toggle (iOS switch) */
export function Toggle({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={clsx(
        "relative h-[30px] w-[50px] shrink-0 rounded-full transition-colors duration-300",
        checked ? "bg-[#30d158]" : "bg-[var(--hairline)]",
      )}
    >
      <motion.span
        transition={spring}
        animate={{ x: checked ? 22 : 2 }}
        className="absolute top-[2px] left-0 block size-[26px] rounded-full bg-white shadow-[0_3px_8px_rgb(0_0_0/0.25)]"
      />
    </button>
  );
}

/* ------------------------------------------------------------------ Progress ring */
export function ProgressRing({ value, size = 34, stroke = 3.5 }: { value: number; size?: number; stroke?: number }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} className="-rotate-90 shrink-0">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--hairline)" strokeWidth={stroke} />
      <motion.circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke="var(--accent)"
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeDasharray={c}
        animate={{ strokeDashoffset: c * (1 - Math.max(0.02, Math.min(1, value))) }}
        transition={{ duration: 0.5, ease: "easeOut" }}
      />
    </svg>
  );
}

/* ------------------------------------------------------------------ Chip */
export function Chip({ color, children, className }: { color?: string; children: ReactNode; className?: string }) {
  return (
    <span
      className={clsx(
        "inline-flex items-center gap-1 rounded-full px-2 py-[1px] text-[0.74rem] font-medium whitespace-nowrap",
        className,
      )}
      style={
        color
          ? { color, background: `color-mix(in oklab, ${color} 15%, transparent)`, boxShadow: `inset 0 0 0 1px color-mix(in oklab, ${color} 25%, transparent)` }
          : { color: "var(--fg-muted)", background: "var(--hover)" }
      }
    >
      {children}
    </span>
  );
}

/* ------------------------------------------------------------------ Modal */
export function Modal({
  open,
  onClose,
  title,
  children,
  width = 520,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  width?: number;
}) {
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-50 grid place-items-center p-4"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          <div className="absolute inset-0 bg-black/30 backdrop-blur-[3px]" onClick={onClose} />
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={spring}
            style={{ width: `min(${width}px, 100%)` }}
            className="glass glass-strong relative rounded-[var(--radius-xl)] max-h-[88vh] flex flex-col"
          >
            <div className="flex items-center justify-between px-6 pt-5 pb-3">
              <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
              <IconButton label="Close" onClick={onClose}>
                <X size={18} />
              </IconButton>
            </div>
            <div className="scroll-y px-6 pb-6">{children}</div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/* ------------------------------------------------------------------ Empty state */
export function Empty({ icon, title, text, action }: { icon: ReactNode; title: string; text: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center text-center gap-3 py-16 px-6">
      <div className="grid place-items-center size-16 rounded-[20px] glass text-accent">{icon}</div>
      <h3 className="text-lg font-semibold tracking-tight">{title}</h3>
      <p className="text-muted max-w-sm text-[0.92rem]">{text}</p>
      {action}
    </div>
  );
}

/* ------------------------------------------------------------------ Progress bar */
/** value 0…1 shows a percentage; omit it for an animated "working…" bar of unknown length. */
export function ProgressBar({ value, className, label }: { value?: number | null; className?: string; label?: string }) {
  const known = value != null && !Number.isNaN(value);
  return (
    <div className={clsx("flex items-center gap-2", className)}>
      <div className="relative h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--hairline)]">
        {known ? (
          <motion.div
            className="absolute inset-y-0 left-0 rounded-full bg-accent"
            initial={false}
            animate={{ width: `${Math.max(2, Math.min(100, value! * 100))}%` }}
            transition={{ duration: 0.4, ease: "easeOut" }}
          />
        ) : (
          <div className="indeterminate absolute inset-y-0 w-1/3 rounded-full bg-accent" />
        )}
      </div>
      {(label || known) && (
        <span className="shrink-0 text-[0.72rem] tabular-nums text-faint">{label ?? `${Math.round(value! * 100)}%`}</span>
      )}
    </div>
  );
}

/** "Summarizing 3/8" or "part 3 of 8" -> 0.375 */
export function fractionFrom(text: string | undefined | null): number | undefined {
  const m = text?.match(/(\d+)\s*(?:\/|of|sur)\s*(\d+)/i);
  if (!m) return undefined;
  const a = Number(m[1]), b = Number(m[2]);
  return b > 0 ? Math.min(a / b, 1) : undefined;
}
