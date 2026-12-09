import clsx from "clsx";
import { Check, Download, Loader2, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { checkUpdate, installUpdate, type UpdateInfo } from "../lib/desktop";
import { isDesktop } from "../lib/env";
import { useNav } from "../lib/store";

type Phase = "idle" | "checking" | "uptodate" | "available" | "deferred" | "installing" | "error";
const HOUR = 60 * 60 * 1000;

/** Bottom-left "updates" control: checks GitHub on launch + hourly, and installs in place.
 *  The install waits for any running task (import/summary) to finish first. */
export function UpdateButton({ collapsed }: { collapsed?: boolean }) {
  const busy = useNav((s) => s.status?.busy) ?? false;
  const [info, setInfo] = useState<UpdateInfo | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [err, setErr] = useState("");
  const pendingInstall = useRef(false);

  const runCheck = useCallback(async (manual: boolean) => {
    if (!isDesktop) return;
    setErr("");
    if (manual) setPhase("checking");
    try {
      const u = await checkUpdate();
      if (!u) return;
      setInfo(u);
      if (u.error) {
        setErr(u.error);
        setPhase(manual ? "error" : "idle");
      } else if (u.available) {
        setPhase("available");
      } else {
        setPhase(manual ? "uptodate" : "idle");
        if (manual) setTimeout(() => setPhase((p) => (p === "uptodate" ? "idle" : p)), 2500);
      }
    } catch (e) {
      setErr(String(e));
      setPhase(manual ? "error" : "idle");
    }
  }, []);

  // Check once on launch (non-blocking), then every hour.
  useEffect(() => {
    void runCheck(false);
    const t = window.setInterval(() => void runCheck(false), HOUR);
    return () => window.clearInterval(t);
  }, [runCheck]);

  const startInstall = useCallback(async () => {
    if (!info?.url) return;
    setPhase("installing");
    try {
      await installUpdate(info.url); // the app exits as part of this
    } catch (e) {
      setErr(String(e));
      setPhase("error");
      pendingInstall.current = false;
    }
  }, [info]);

  const onUpdate = () => {
    if (phase === "installing") return;
    if (busy) {
      pendingInstall.current = true;
      setPhase("deferred");
    } else {
      void startInstall();
    }
  };

  // Once the running task finishes, start the deferred install.
  useEffect(() => {
    if (pendingInstall.current && !busy && phase === "deferred") {
      pendingInstall.current = false;
      void startInstall();
    }
  }, [busy, phase, startInstall]);

  if (!isDesktop || !info) return null;

  const canCheck = phase === "idle" || phase === "uptodate" || phase === "error";
  const onClick = phase === "available" || phase === "deferred" ? onUpdate : () => void runCheck(true);

  // ---- collapsed: a single icon with a dot when an update is waiting
  if (collapsed) {
    const icon =
      phase === "checking" || phase === "installing" || phase === "deferred" ? (
        <Loader2 size={15} className="animate-spin" />
      ) : phase === "available" ? (
        <Download size={15} />
      ) : (
        <RefreshCw size={14} />
      );
    return (
      <button
        onClick={onClick}
        title={phase === "available" ? `Update to v${info.latest}` : `Research Assistant v${info.current}`}
        className={clsx(
          "press relative grid size-7 place-items-center rounded-[8px]",
          phase === "available" ? "text-accent" : "text-faint hover:bg-[var(--hover)] hover:text-fg",
        )}
      >
        {icon}
        {phase === "available" && <span className="absolute -right-0 -top-0 size-2 rounded-full bg-accent shadow-[0_0_6px_var(--accent)]" />}
      </button>
    );
  }

  // ---- expanded
  if (phase === "available") {
    return (
      <button
        onClick={onUpdate}
        title={info.notes ? info.notes.slice(0, 400) : `Update to v${info.latest}`}
        className="press mb-1 flex w-full items-center gap-2 rounded-[10px] bg-[color-mix(in_oklab,var(--accent)_16%,transparent)] px-3 py-1.5 text-[0.82rem] font-medium text-accent shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--accent)_25%,transparent)] hover:bg-[color-mix(in_oklab,var(--accent)_24%,transparent)]"
      >
        <Download size={15} className="shrink-0" />
        <span className="min-w-0 flex-1 truncate text-left">Update to v{info.latest}</span>
      </button>
    );
  }

  const label =
    phase === "checking" ? "Checking for updates…"
      : phase === "installing" ? "Downloading update…"
      : phase === "deferred" ? "Updates after current task…"
      : phase === "uptodate" ? "You're up to date"
      : phase === "error" ? "Update check failed"
      : `v${info.current}`;
  const working = phase === "checking" || phase === "installing" || phase === "deferred";

  return (
    <button
      onClick={onClick}
      disabled={working}
      title={phase === "error" && err ? err : canCheck ? "Check for updates" : label}
      className="press mb-1 flex w-full items-center gap-2 rounded-[10px] px-3 py-1.5 text-[0.78rem] text-muted hover:bg-[var(--hover)] hover:text-fg disabled:opacity-80"
    >
      {working ? (
        <Loader2 size={13} className="shrink-0 animate-spin" />
      ) : phase === "uptodate" ? (
        <Check size={13} className="shrink-0 text-[#30d158]" />
      ) : (
        <RefreshCw size={13} className="shrink-0" />
      )}
      <span className="min-w-0 flex-1 truncate text-left">{label}</span>
    </button>
  );
}
