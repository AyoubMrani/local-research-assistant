import { AnimatePresence, motion } from "motion/react";
import { AlertTriangle, Brain, FileCheck2, Info, X } from "lucide-react";
import { useToasts } from "../lib/store";
import { ProgressBar, spring } from "./ui";

/** Glass notifications, bottom-right (e.g. "Remembered: …"). */
export function Toaster() {
  const { toasts, dismiss } = useToasts();
  return (
    <div className="pointer-events-none fixed right-5 bottom-5 z-[60] flex w-[360px] flex-col gap-2">
      <AnimatePresence initial={false}>
        {toasts.map((t) => (
          <motion.div
            key={t.id}
            layout
            initial={{ opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, x: 40 }}
            transition={spring}
            className="glass glass-strong pointer-events-auto flex items-start gap-3 rounded-[18px] p-3.5"
          >
            <div className="grid size-8 shrink-0 place-items-center rounded-[10px] bg-[color-mix(in_oklab,var(--accent)_18%,transparent)] text-accent">
              {t.icon === "memory" ? <Brain size={16} /> : t.icon === "file" ? <FileCheck2 size={16} /> : t.icon === "error" ? <AlertTriangle size={16} /> : <Info size={16} />}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[0.86rem] font-semibold">{t.title}</div>
              {t.text && <div className="mt-0.5 line-clamp-3 text-[0.82rem] text-muted">{t.text}</div>}
              {t.busy && <ProgressBar className="mt-2" />}
              {t.action && (
                <button
                  onClick={() => {
                    t.action!.run();
                    dismiss(t.id);
                  }}
                  className="press mt-2 rounded-[9px] bg-[color-mix(in_oklab,var(--accent)_16%,transparent)] px-2.5 py-1 text-[0.8rem] font-medium text-accent hover:bg-[color-mix(in_oklab,var(--accent)_26%,transparent)]"
                >
                  {t.action.label}
                </button>
              )}
            </div>
            <button onClick={() => dismiss(t.id)} className="text-faint hover:text-fg" aria-label="Dismiss">
              <X size={15} />
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
