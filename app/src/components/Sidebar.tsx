import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { motion } from "motion/react";
import { Home, Plus, Settings2, Sparkles } from "lucide-react";
import { api } from "../lib/api";
import { ACCENTS, type Accent, useNav } from "../lib/store";
import { spring } from "./ui";

export function Sidebar({ onNewProject }: { onNewProject: () => void }) {
  const { data: projects = [] } = useQuery({ queryKey: ["projects"], queryFn: api.projects });
  const { projectId, openProject, goHome, setSettingsOpen, status } = useNav();

  return (
    <aside className="glass relative z-10 m-3 mr-0 flex [[data-tauri=true]_&]:mt-0 w-[248px] shrink-0 flex-col rounded-[var(--radius-xl)]">
      {/* brand */}
      <div className="flex items-center gap-2.5 px-5 pt-5 pb-4">
        <div className="grid size-9 place-items-center rounded-[11px] bg-accent text-white shadow-[0_6px_18px_-4px_var(--accent),inset_0_1px_0_rgb(255_255_255/0.35)]">
          <Sparkles size={18} />
        </div>
        <div className="leading-tight">
          <div className="font-semibold tracking-tight">PhD Assistant</div>
          <div className="text-[0.72rem] text-faint">Local · Private</div>
        </div>
      </div>

      <nav className="px-3">
        <NavItem active={!projectId} onClick={goHome} icon={<Home size={17} />} label="All projects" />
      </nav>

      <div className="mt-5 flex items-center justify-between px-5 pb-1.5">
        <span className="text-[0.72rem] font-semibold uppercase tracking-wider text-faint">Projects</span>
        <button onClick={onNewProject} className="press text-faint hover:text-accent" title="New project">
          <Plus size={16} />
        </button>
      </div>
      <div className="scroll-y flex-1 px-3 pb-3">
        {projects.map((p) => (
          <NavItem
            key={p.id}
            active={projectId === p.id}
            onClick={() => openProject(p.id)}
            icon={
              <span
                className="size-2.5 rounded-full"
                style={{ background: ACCENTS[p.color as Accent] ?? "var(--accent)" }}
              />
            }
            label={p.name}
          />
        ))}
        {projects.length === 0 && <p className="px-3 py-2 text-[0.82rem] text-faint">No projects yet</p>}
      </div>

      {/* status + settings */}
      <div className="border-t border-hairline p-3">
        <div className="flex items-center gap-2 px-2 pb-2 text-[0.78rem] text-muted">
          <span
            className={clsx(
              "size-2 rounded-full",
              status?.llm === "ready" ? "bg-[#30d158] shadow-[0_0_8px_#30d158]" : status?.llm === "starting" ? "bg-[#ff9f0a] animate-pulse" : "bg-[var(--fg-faint)]",
            )}
          />
          <span className="flex-1">
            {status?.llm === "ready" ? "Model ready" : status?.llm === "starting" ? "Starting model…" : status?.busy ? "Processing files" : "Model idle"}
          </span>
          {status && status.vram_mb > 0 && <span className="text-faint tabular-nums">{(status.vram_mb / 1024).toFixed(1)} GB</span>}
        </div>
        <NavItem onClick={() => setSettingsOpen(true)} icon={<Settings2 size={17} />} label="Settings" />
      </div>
    </aside>
  );
}

function NavItem({ active, onClick, icon, label }: { active?: boolean; onClick: () => void; icon: React.ReactNode; label: string }) {
  return (
    <button
      onClick={onClick}
      className={clsx(
        "press relative flex w-full items-center gap-3 rounded-[12px] px-3 py-2 text-left text-[0.9rem]",
        active ? "text-fg font-medium" : "text-muted hover:text-fg hover:bg-[var(--hover)]",
      )}
    >
      {active && (
        <motion.span
          layoutId="nav-active"
          transition={spring}
          className="absolute inset-0 -z-0 rounded-[12px] bg-[color-mix(in_oklab,var(--accent)_16%,transparent)] shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--accent)_25%,transparent)]"
        />
      )}
      <span className="relative grid size-5 place-items-center">{icon}</span>
      <span className="relative truncate">{label}</span>
    </button>
  );
}
