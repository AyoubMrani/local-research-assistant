import { useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import { Background } from "./components/Background";
import { Sidebar } from "./components/Sidebar";
import { TitleBar } from "./components/TitleBar";
import { Home } from "./features/home/Home";
import { NewProjectModal } from "./features/home/NewProjectModal";
import { ProjectView } from "./features/project/ProjectView";
import { SettingsModal } from "./features/settings/Settings";
import { SetupScreen } from "./features/setup/SetupScreen";
import { ProgressBar } from "./components/ui";
import { Toaster } from "./components/Toaster";
import { api } from "./lib/api";
import { isDesktop } from "./lib/env";
import { engineState, retryEngine } from "./lib/desktop";
import { useLiveEvents } from "./lib/events";
import { ACCENTS, useNav, useSettings } from "./lib/store";

/** Push appearance settings onto <html> as data-attributes + CSS variables. */
function useApplyAppearance() {
  const s = useSettings();
  useEffect(() => {
    const root = document.documentElement;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const theme = s.theme === "auto" ? (mq.matches ? "dark" : "light") : s.theme;
      root.dataset.theme = theme;
      root.dataset.tauri = String(isDesktop);
      root.dataset.mica = String(isDesktop && s.windowGlass);
      root.dataset.reduceTransparency = String(s.reduceTransparency);
      root.dataset.reduceMotion = String(s.reduceMotion);
      root.style.setProperty("--accent", ACCENTS[s.accent]);
      root.style.setProperty("--glass-intensity", String(s.glass));
      // Panel transparency slider: 0 = fully opaque, 0.5 = normal glass, 1 = very see-through.
      const t = Math.min(1, Math.max(0, s.transparency));
      root.style.setProperty("--glass-solid", String(Math.max(0, 1 - 2 * t)));
      root.style.setProperty("--glass-opacity", String(t <= 0.5 ? 1 : 1 - 1.4 * (t - 0.5)));
      root.style.setProperty("--bg-vivid", String(s.vivid));
      root.style.setProperty("--font-scale", String(s.fontScale));
      if (isDesktop) {
        // Make the native Mica material match the app theme.
        import("@tauri-apps/api/window").then(({ getCurrentWindow }) =>
          getCurrentWindow().setTheme(s.theme === "auto" ? null : theme).catch(() => {}),
        );
      }
    };
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [s.theme, s.accent, s.glass, s.transparency, s.vivid, s.fontScale, s.reduceTransparency, s.reduceMotion, s.windowGlass]);
}

export default function App() {
  useApplyAppearance();
  // The engine can take ~20–40 s to start (loading AI libraries): show a splash until it answers.
  const { data: ping, isSuccess: engineUp } = useQuery({
    queryKey: ["engine-ping"],
    queryFn: api.status,
    retry: true,
    retryDelay: 1000,
    staleTime: Infinity,
  });
  // First launch: models not downloaded yet -> setup screen (polls until everything is installed).
  const { data: setup } = useQuery({
    queryKey: ["setup-ready"],
    queryFn: api.status,
    enabled: engineUp && ping?.setup_ready === false,
    refetchInterval: 3000,
  });
  const needsSetup = engineUp && ping?.setup_ready === false && !setup?.setup_ready;

  return (
    <div className="relative flex h-screen w-screen flex-col overflow-hidden">
      <Background />
      <TitleBar />
      <AnimatePresence mode="wait">
        {needsSetup ? (
          <motion.div key="setup" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="flex min-h-0 flex-1">
            <SetupScreen />
          </motion.div>
        ) : engineUp ? (
          <motion.div key="app" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex min-h-0 flex-1">
            <Workspace />
          </motion.div>
        ) : (
          <motion.div key="splash" exit={{ opacity: 0 }} className="flex min-h-0 flex-1">
            <Splash />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function Workspace() {
  useLiveEvents();
  const projectId = useNav((s) => s.projectId);
  const [newOpen, setNewOpen] = useState(false);
  return (
    <>
      <Sidebar onNewProject={() => setNewOpen(true)} />
      <main className="relative z-10 min-w-0 flex-1">
        <BusyBar />
        <AnimatePresence mode="wait">
          <motion.div
            key={projectId ?? "home"}
            initial={{ opacity: 0, scale: 0.99 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.99 }}
            transition={{ duration: 0.2 }}
            className="h-full"
          >
            {projectId ? <ProjectView projectId={projectId} /> : <Home onNewProject={() => setNewOpen(true)} />}
          </motion.div>
        </AnimatePresence>
      </main>
      <NewProjectModal open={newOpen} onClose={() => setNewOpen(false)} />
      <SettingsModal />
      <Toaster />
    </>
  );
}

const PHASES: Record<string, string> = {
  checking: "Starting your local research engine…",
  "installing-runtime": "Installing the AI runtime — first launch only, this can take several minutes…",
  starting: "Starting your local research engine…",
  running: "Connecting…",
};

/** Shown until the engine answers. In the desktop app it also reports first-launch installation and errors. */
function Splash() {
  const { data: es } = useQuery({ queryKey: ["engine-state"], queryFn: engineState, refetchInterval: 700, enabled: isDesktop });
  const failed = es?.phase === "failed";
  return (
    <div className="relative z-10 flex flex-1 flex-col items-center justify-center gap-5 px-8 pb-16">
      <motion.div
        animate={failed ? { scale: 1 } : { scale: [1, 1.06, 1] }}
        transition={{ duration: 2.4, repeat: Infinity, ease: "easeInOut" }}
        className="grid size-20 place-items-center rounded-[24px] bg-accent text-white shadow-[0_16px_50px_-10px_var(--accent),inset_0_1px_0_rgb(255_255_255/0.35)]"
      >
        <Sparkles size={36} />
      </motion.div>
      <div className="max-w-[640px] text-center">
        <h1 className="text-[1.6rem] font-bold tracking-[-0.025em]">Research Assistant</h1>
        {failed ? (
          <div className="glass mt-4 rounded-[18px] p-4 text-left">
            <p className="font-semibold text-[#ff453a]">The local engine could not start.</p>
            <pre className="scroll-y mt-2 max-h-[180px] whitespace-pre-wrap text-[0.78rem] text-muted">{es?.detail}</pre>
            {es?.home && <p className="mt-2 text-[0.76rem] text-faint">Logs: {es.home}\logs</p>}
            <button onClick={() => retryEngine()} className="press mt-3 h-9 rounded-[11px] bg-accent px-4 text-[0.88rem] font-medium text-white">
              Try again
            </button>
          </div>
        ) : (
          <>
            <p className="shimmer mt-1 font-medium">{PHASES[es?.phase ?? ""] ?? PHASES.checking}</p>
            {es?.phase === "installing-runtime" && (
              <div className="mx-auto mt-4 w-[440px] max-w-full">
                <ProgressBar />
                {es.detail && <p className="mt-2 truncate text-[0.78rem] tabular-nums text-faint">{es.detail}</p>}
                <p className="mt-1 text-[0.74rem] text-faint">About 5 GB of AI libraries — usually 5–20 minutes, only on the first launch.</p>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/** Thin bar at the top of the window whenever the engine is working on something (imports, summaries…). */
function BusyBar() {
  const busy = useNav((s) => s.status?.busy);
  return (
    <AnimatePresence>
      {busy && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          title="Working on your files…"
          className="pointer-events-none absolute inset-x-6 top-0 z-30 h-[3px] overflow-hidden rounded-full"
        >
          <div className="indeterminate absolute inset-y-0 w-1/3 rounded-full bg-accent shadow-[0_0_10px_var(--accent)]" />
        </motion.div>
      )}
    </AnimatePresence>
  );
}
