import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { Background } from "./components/Background";
import { Sidebar } from "./components/Sidebar";
import { Home } from "./features/home/Home";
import { NewProjectModal } from "./features/home/NewProjectModal";
import { ProjectView } from "./features/project/ProjectView";
import { SettingsModal } from "./features/settings/Settings";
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
      root.dataset.reduceTransparency = String(s.reduceTransparency);
      root.dataset.reduceMotion = String(s.reduceMotion);
      root.style.setProperty("--accent", ACCENTS[s.accent]);
      root.style.setProperty("--glass-intensity", String(s.glass));
      root.style.setProperty("--bg-vivid", String(s.vivid));
      root.style.setProperty("--font-scale", String(s.fontScale));
    };
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [s.theme, s.accent, s.glass, s.vivid, s.fontScale, s.reduceTransparency, s.reduceMotion]);
}

export default function App() {
  useApplyAppearance();
  useLiveEvents();
  const projectId = useNav((s) => s.projectId);
  const [newOpen, setNewOpen] = useState(false);

  return (
    <div className="relative flex h-screen w-screen overflow-hidden">
      <Background />
      <Sidebar onNewProject={() => setNewOpen(true)} />
      <main className="relative z-10 min-w-0 flex-1">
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
    </div>
  );
}
