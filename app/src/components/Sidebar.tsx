import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { motion } from "motion/react";
import { Archive, Home, Loader2, PanelLeftClose, PanelLeftOpen, Plus, Power, Settings2, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { projectColor, useNav, useSettings } from "../lib/store";
import { spring } from "./ui";
import { UpdateButton } from "./UpdateButton";
import { ProjectMenu } from "../features/project/ProjectActions";

export function Sidebar({ onNewProject }: { onNewProject: () => void }) {
  const { data: all = [] } = useQuery({ queryKey: ["projects"], queryFn: api.projects });
  const { projectId, homeView, openProject, goHome, setSettingsOpen, status } = useNav();
  const projects = all.filter((p) => !p.archived);
  const archived = all.filter((p) => p.archived);
  const current = all.find((p) => p.id === projectId);
  const collapsed = useSettings((s) => s.sidebarCollapsed);
  const setSettings = useSettings((s) => s.set);
  const toggle = () => setSettings({ sidebarCollapsed: !collapsed });

  // Ctrl/Cmd + B toggles the sidebar (like VS Code / Notion).
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") {
        e.preventDefault();
        setSettings({ sidebarCollapsed: !useSettings.getState().sidebarCollapsed });
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [setSettings]);

  const dot =
    status?.llm === "ready" && status?.gpu_warning
      ? "bg-[#ff9f0a] shadow-[0_0_8px_#ff9f0a]"
      : status?.llm === "ready"
      ? "bg-[#30d158] shadow-[0_0_8px_#30d158]"
      : status?.llm === "starting"
        ? "bg-[#ff9f0a] animate-pulse"
        : "bg-[var(--fg-faint)]";
  const statusText =
    status?.llm === "ready" && status?.gpu_warning ? "Model slowed (GPU busy)" : status?.llm === "ready" ? "Model ready" : status?.llm === "stopped" && !status?.busy ? "Model unloaded" : status?.llm === "starting" ? "Starting model…" : status?.busy ? "Processing files" : "Model idle";

  return (
    <motion.aside
      animate={{ width: collapsed ? 68 : 248 }}
      transition={spring}
      className="glass relative z-10 m-3 mr-0 flex shrink-0 flex-col overflow-hidden rounded-[var(--radius-xl)] [[data-tauri=true]_&]:mt-0"
    >
      {/* brand + collapse */}
      <div className={clsx("flex items-center gap-2.5 pt-5 pb-4", collapsed ? "flex-col px-0" : "px-5")}>
        <div className="grid size-9 shrink-0 place-items-center rounded-[11px] bg-accent text-white shadow-[0_6px_18px_-4px_var(--accent),inset_0_1px_0_rgb(255_255_255/0.35)]">
          <Sparkles size={18} />
        </div>
        {!collapsed && (
          <div className="min-w-0 flex-1 leading-tight">
            <div className="text-[0.9rem] leading-tight font-semibold tracking-[-0.01em] whitespace-nowrap">Research Assistant</div>
            <div className="text-[0.72rem] text-faint">Local · Private</div>
          </div>
        )}
        <button
          onClick={toggle}
          className="press grid size-8 place-items-center rounded-[9px] text-faint hover:bg-[var(--hover)] hover:text-fg"
          title={collapsed ? "Expand sidebar (Ctrl+B)" : "Collapse sidebar (Ctrl+B)"}
        >
          {collapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
        </button>
      </div>

      <nav className="px-3">
        <NavItem collapsed={collapsed} active={!projectId && homeView === "active"} onClick={() => goHome()} icon={<Home size={17} />} label="All projects" />
        {(archived.length > 0 || homeView === "archived") && (
          <NavItem
            collapsed={collapsed}
            active={(!projectId && homeView === "archived") || !!current?.archived}
            onClick={() => goHome("archived")}
            icon={<Archive size={17} />}
            label={`Archived (${archived.length})`}
          />
        )}
      </nav>

      {collapsed ? (
        <div className="mx-4 my-3 border-t border-hairline" />
      ) : (
        <div className="mt-5 flex items-center justify-between px-5 pb-1.5">
          <span className="text-[0.72rem] font-semibold uppercase tracking-wider text-faint">Projects</span>
          <button onClick={onNewProject} className="press text-faint hover:text-accent" title="New project">
            <Plus size={16} />
          </button>
        </div>
      )}
      <div className="scroll-y flex-1 px-3 pb-3">
        {projects.map((p) => {
          const color = projectColor(p.color);
          return (
            <NavItem
              key={p.id}
              collapsed={collapsed}
              active={projectId === p.id}
              onClick={() => openProject(p.id)}
              icon={
                collapsed ? (
                  <span className="grid size-7 place-items-center rounded-[9px] text-[0.78rem] font-bold text-white" style={{ background: color }}>
                    {p.name.trim()[0]?.toUpperCase()}
                  </span>
                ) : (
                  <span className="size-2.5 rounded-full" style={{ background: color }} />
                )
              }
              label={p.name}
              trailing={!collapsed && <ProjectMenu project={p} className="size-6" size={15} />}
            />
          );
        })}
        {collapsed && <NavItem collapsed onClick={onNewProject} icon={<Plus size={17} />} label="New project" />}
        {!collapsed && projects.length === 0 && <p className="px-3 py-2 text-[0.82rem] text-faint">No projects yet</p>}
      </div>

      {/* status + settings */}
      <div className="border-t border-hairline p-3">
        {collapsed ? (
          <div className="flex flex-col items-center gap-1.5 pb-2" title={statusText}>
            <span className={clsx("size-2 rounded-full", dot)} />
            <ModelToggle compact />
          </div>
        ) : (
          <div className="flex items-center gap-2 px-2 pb-2 text-[0.78rem] text-muted">
            <span className={clsx("size-2 shrink-0 rounded-full", dot)} />
            <span className="min-w-0 flex-1 truncate">{statusText}</span>
            {status?.llm === "ready" && status.vram_mb > 0 && (
              <span className="text-faint tabular-nums" title="Graphics memory in use">{(status.vram_mb / 1024).toFixed(1)} GB</span>
            )}
            <ModelToggle />
          </div>
        )}
        <div className={clsx("pb-1", collapsed ? "flex justify-center" : "px-1")}>
          <UpdateButton collapsed={collapsed} />
        </div>
        <NavItem collapsed={collapsed} onClick={() => setSettingsOpen(true)} icon={<Settings2 size={17} />} label="Settings" />
      </div>
    </motion.aside>
  );
}

function NavItem({
  active,
  onClick,
  icon,
  label,
  collapsed,
  trailing,
}: {
  trailing?: React.ReactNode;
  active?: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
  collapsed?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      title={collapsed ? label : undefined}
      className={clsx(
        "press group/nav relative flex w-full items-center rounded-[12px] py-2 text-left text-[0.9rem]",
        collapsed ? "justify-center px-0" : "gap-3 px-3",
        active ? "font-medium text-fg" : "text-muted hover:bg-[var(--hover)] hover:text-fg",
      )}
    >
      {active && (
        <motion.span
          layoutId="nav-active"
          transition={spring}
          className="absolute inset-0 -z-0 rounded-[12px] bg-[color-mix(in_oklab,var(--accent)_16%,transparent)] shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--accent)_25%,transparent)]"
        />
      )}
      <span className="relative grid min-h-5 min-w-5 place-items-center">{icon}</span>
      {!collapsed && <span className="relative min-w-0 flex-1 truncate">{label}</span>}
      {trailing && (
        <span className="relative -my-1 -mr-1.5 opacity-0 transition-opacity group-hover/nav:opacity-100 [&:has([aria-expanded])]:opacity-100">
          {trailing}
        </span>
      )}
    </button>
  );
}

/** Unload the language model to free the graphics card, or load it ahead of time.
 *  (It also loads by itself when a chat, summary, theme suggestion or speaker analysis needs it.) */
function ModelToggle({ compact }: { compact?: boolean }) {
  const status = useNav((s) => s.status);
  const setStatus = useNav((s) => s.setStatus);
  const [busy, setBusy] = useState<"load" | "unload" | null>(null);
  const loaded = status?.llm === "ready";
  const starting = status?.llm === "starting" || busy === "load";
  const run = async () => {
    const action = loaded ? "unload" : "load";
    setBusy(action);
    try {
      setStatus(await (action === "unload" ? api.unloadModel() : api.loadModel()));
    } finally {
      setBusy(null);
    }
  };
  const label = starting ? "Loading the model…" : busy === "unload" ? "Unloading…" : loaded ? "Unload the model (free the graphics card)" : "Load the model now";
  return (
    <button
      onClick={run}
      disabled={!!busy || starting}
      title={label}
      className={clsx(
        "press flex shrink-0 items-center gap-1 rounded-[8px] font-medium disabled:opacity-60",
        compact ? "grid size-7 place-items-center" : "px-1.5 py-0.5 text-[0.72rem]",
        loaded ? "text-muted hover:bg-[var(--hover)] hover:text-[#ff9f0a]" : "text-accent hover:bg-[var(--hover)]",
      )}
    >
      {busy || starting ? <Loader2 size={13} className="animate-spin" /> : <Power size={13} />}
      {!compact && (starting ? "Loading" : busy === "unload" ? "…" : loaded ? "Unload" : "Load")}
    </button>
  );
}
