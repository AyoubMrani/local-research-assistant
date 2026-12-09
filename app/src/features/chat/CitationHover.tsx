import clsx from "clsx";
import { AnimatePresence, motion } from "motion/react";
import { ArrowUpRight, FileText, Globe, Mic, NotebookText, ShieldAlert } from "lucide-react";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Citation } from "../../lib/api";
import { fmtTime } from "../../lib/format";

const webDomain = (url?: string) => {
  try {
    return url ? new URL(url).hostname.replace(/^www\./, "") : "";
  } catch {
    return "";
  }
};

export const citeLabel = (c: Citation) =>
  c.kind === "web"
    ? webDomain(c.url)
    : c.summary ? "Summary" : c.kind === "interview" && c.start >= 0 ? fmtTime(c.start) : c.page > 0 ? `p. ${c.page}` : "";

/** Numbered citation marker. Hover = preview of the exact passage used; click = open it in the source. */
export function CitePill({ n, c, weak, onOpen }: { n: number; c?: Citation; weak?: boolean; onOpen: (c: Citation) => void }): ReactNode {
  const ref = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const show = () => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setOpen(true), 120);
  };
  const hide = () => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setOpen(false), 400);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);

  if (!c) return <sup className="text-faint">[{n}]</sup>;
  return (
    <>
      <button
        ref={ref}
        onClick={() => onOpen(c)}
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocus={show}
        onBlur={hide}
        aria-label={`Source ${n}: ${c.title} ${citeLabel(c)}`}
        className={clsx(
          "press mx-[2px] inline-grid h-[1.15rem] min-w-[1.15rem] translate-y-[-0.35em] place-items-center rounded-full px-1 align-baseline text-[0.66rem] font-bold leading-none",
          weak
            ? "bg-[#ff9f0a]/18 text-[#ff9f0a] outline-1 outline-dashed outline-[#ff9f0a]/70"
            : "bg-[color-mix(in_oklab,var(--accent)_18%,transparent)] text-accent hover:bg-accent hover:text-white",
        )}
      >
        {n}
      </button>
      <HoverCard anchor={ref.current} open={open} onEnter={show} onLeave={hide}>
        <CitationCard n={n} c={c} weak={weak} onOpen={() => { setOpen(false); onOpen(c); }} />
      </HoverCard>
    </>
  );
}

function HoverCard({ anchor, open, onEnter, onLeave, children }: {
  anchor: HTMLElement | null; open: boolean; onEnter: () => void; onLeave: () => void; children: ReactNode;
}) {
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number; above: boolean } | null>(null);
  useLayoutEffect(() => {
    if (!open || !anchor) return;
    const r = anchor.getBoundingClientRect();
    const W = 420;
    const left = Math.min(Math.max(12, r.left + r.width / 2 - W / 2), window.innerWidth - W - 12);
    const above = r.top > window.innerHeight * 0.55;
    // Position with top OR bottom (no CSS transform): the positioned box is where the mouse is
    // hit-tested, so there's no dead zone. The padding toward the number is a hover "bridge"
    // that keeps the card open while the cursor travels from the number onto the text to scroll it.
    setPos(above
      ? { left, bottom: window.innerHeight - r.top, above }
      : { left, top: r.bottom, above });
  }, [open, anchor]);

  return createPortal(
    <AnimatePresence>
      {open && pos && (
        <motion.div
          initial={{ opacity: 0, y: pos.above ? 6 : -6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.13 }}
          onMouseEnter={onEnter}
          onMouseLeave={onLeave}
          style={{
            left: pos.left,
            top: pos.top,
            bottom: pos.bottom,
            width: 420,
            paddingTop: pos.above ? 0 : 10,
            paddingBottom: pos.above ? 10 : 0,
          }}
          className="fixed z-[70]"
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

/** Interview chunks look like "[00:01:13] Speaker 4 (sad): text" — render them as readable lines. */
function PassageText({ c }: { c: Citation }) {
  if (c.kind === "interview" && !c.summary) {
    const lines = c.text.split("\n").filter(Boolean);
    return (
      <div className="flex flex-col gap-1.5">
        {lines.map((l, i) => {
          const m = l.match(/^\[(\d\d:\d\d:\d\d)\]\s*([^:(]+?)(?:\s*\(([^)]*)\))?:\s*(.*)$/);
          if (!m) return <p key={i}>{l}</p>;
          return (
            <p key={i}>
              <span className="mr-1.5 text-[0.72rem] tabular-nums text-faint">{m[1].replace(/^00:/, "")}</span>
              <span className="font-semibold">{m[2]}</span>
              {m[3] && <span className="ml-1 text-[0.74rem] italic text-faint">({m[3]})</span>}
              <span className="text-[color-mix(in_oklab,var(--fg)_85%,transparent)]">: {m[4]}</span>
            </p>
          );
        })}
      </div>
    );
  }
  return <p className="whitespace-pre-line">{c.text}</p>;
}

function CitationCard({ n, c, weak, onOpen }: { n: number; c: Citation; weak?: boolean; onOpen: () => void }) {
  const where = citeLabel(c);
  return (
    <div className="glass glass-strong overflow-hidden rounded-[18px] shadow-[0_24px_60px_-20px_rgb(0_0_0/0.55)]">
      <div className="flex items-center gap-2.5 border-b border-hairline px-4 py-2.5">
        <span className="grid size-6 shrink-0 place-items-center rounded-full bg-accent text-[0.72rem] font-bold text-white">{n}</span>
        <span className={clsx("shrink-0", c.kind === "interview" ? "text-[#ff375f]" : c.kind === "web" ? "text-[#30d158]" : "text-[#0a84ff]")}>
          {c.summary ? <NotebookText size={15} /> : c.kind === "web" ? <Globe size={15} /> : c.kind === "interview" ? <Mic size={15} /> : <FileText size={15} />}
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[0.86rem] font-semibold">{c.title}</div>
          {c.speaker && !c.summary && <div className="truncate text-[0.74rem] text-faint">{c.speaker}</div>}
        </div>
        {where && <span className="shrink-0 rounded-full bg-[var(--hover)] px-2 py-0.5 text-[0.74rem] font-medium tabular-nums text-muted">{where}</span>}
      </div>
      {weak && (
        <div className="flex items-start gap-2 bg-[#ff9f0a]/10 px-4 py-2 text-[0.78rem] text-[#ff9f0a]">
          <ShieldAlert size={14} className="mt-0.5 shrink-0" />
          This passage only weakly supports the sentence that cites it — worth checking.
        </div>
      )}
      <div className="scroll-y max-h-[240px] px-4 py-3 text-[0.84rem] leading-relaxed">
        <PassageText c={c} />
      </div>
      <button
        onClick={onOpen}
        className="flex w-full items-center justify-between border-t border-hairline px-4 py-2.5 text-[0.82rem] font-medium text-accent hover:bg-[var(--hover)]"
      >
        {c.summary ? "Open the summary" : c.kind === "web" ? "Open the page" : c.kind === "interview" ? `Play from ${where}` : `Open at ${where || "the passage"}`}
        <ArrowUpRight size={15} />
      </button>
    </div>
  );
}
