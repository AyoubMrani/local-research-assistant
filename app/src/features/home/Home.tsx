import { useQuery } from "@tanstack/react-query";
import { motion } from "motion/react";
import { Archive, ArchiveRestore, ArrowLeft, ChevronRight, FileText, FolderPlus, Mic, Plus } from "lucide-react";
import { api } from "../../lib/api";
import { timeAgo } from "../../lib/format";
import { projectColor, useNav } from "../../lib/store";
import { Empty, Glass, spring } from "../../components/ui";
import { ProjectMenu, useProjectActions } from "../project/ProjectActions";

export function Home({ onNewProject }: { onNewProject: () => void }) {
  const { data: all, isLoading } = useQuery({ queryKey: ["projects"], queryFn: api.projects });
  const openProject = useNav((s) => s.openProject);
  const view = useNav((s) => s.homeView);
  const goHome = useNav((s) => s.goHome);
  const { setArchived } = useProjectActions();
  const archivedCount = all?.filter((p) => p.archived).length ?? 0;
  if (view === "archived") return <ArchivedProjects />;
  const projects = all?.filter((p) => !p.archived);

  return (
    <div className="scroll-y h-full px-10 py-10 [[data-tauri=true]_&]:pt-4">
      <motion.header initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={spring} className="mb-9">
        <p className="mb-1 text-[0.82rem] font-semibold uppercase tracking-[0.14em] text-accent">Research workspace</p>
        <h1 className="text-[2.4rem] font-bold leading-tight tracking-[-0.03em]">Your research, kept local.</h1>
        <p className="mt-2 max-w-xl text-muted">
          Interviews, articles and an assistant that cites its sources — everything stays on this computer.
        </p>
      </motion.header>

      {!isLoading && projects?.length === 0 && archivedCount === 0 ? (
        <Glass className="rounded-[var(--radius-xl)]">
          <Empty
            icon={<FolderPlus size={28} />}
            title="Create your first project"
            text="A project groups the interviews and articles of one study. Drop files in, then ask questions about them."
            action={
              <button onClick={onNewProject} className="press mt-2 h-10 rounded-[12px] bg-accent px-5 font-medium text-white">
                New project
              </button>
            }
          />
        </Glass>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(270px,1fr))] gap-5">
          {projects?.map((p, i) => {
            const color = projectColor(p.color);
            return (
              <motion.button
                key={p.id}
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ ...spring, delay: i * 0.04 }}
                whileHover={{ y: -4 }}
                whileTap={{ scale: 0.98 }}
                onClick={() => openProject(p.id)}
                className="glass group relative flex min-h-[188px] flex-col rounded-[var(--radius-xl)] p-5 text-left"
              >
                <span className="absolute top-3.5 right-3.5 flex gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 [&:has([aria-expanded])]:opacity-100">
                  <span
                    role="button"
                    tabIndex={0}
                    title="Archive"
                    onClick={(e) => {
                      e.stopPropagation();
                      setArchived(p, true);
                    }}
                    className="press grid size-8 cursor-pointer place-items-center rounded-[9px] text-faint hover:bg-[var(--hover)] hover:text-fg"
                  >
                    <Archive size={16} />
                  </span>
                  <ProjectMenu project={p} className="size-8" />
                </span>
                <div
                  className="mb-4 size-11 rounded-[14px] shadow-[inset_0_1px_0_rgb(255_255_255/0.4)]"
                  style={{ background: `linear-gradient(135deg, ${color}, color-mix(in oklab, ${color} 45%, #ffffff))`, boxShadow: `0 8px 24px -8px ${color}` }}
                />
                <h3 className="text-[1.08rem] font-semibold tracking-tight">{p.name}</h3>
                {p.description && <p className="mt-1 line-clamp-2 text-[0.86rem] text-muted">{p.description}</p>}
                <div className="mt-auto flex items-center gap-4 pt-4 text-[0.8rem] text-faint">
                  <span className="flex items-center gap-1.5"><Mic size={14} /> {p.interviews}</span>
                  <span className="flex items-center gap-1.5"><FileText size={14} /> {p.articles}</span>
                  <span className="ml-auto">{timeAgo(p.updated_at)}</span>
                </div>
              </motion.button>
            );
          })}
          <motion.button
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ ...spring, delay: (projects?.length ?? 0) * 0.04 }}
            whileHover={{ y: -4 }}
            whileTap={{ scale: 0.98 }}
            onClick={onNewProject}
            className="flex min-h-[188px] flex-col items-center justify-center gap-3 rounded-[var(--radius-xl)] border-2 border-dashed border-[var(--hairline)] text-muted transition-colors hover:border-accent hover:text-accent"
          >
            <Plus size={26} />
            <span className="font-medium">New project</span>
          </motion.button>
        </div>
      )}
      {archivedCount > 0 && (
        <button
          onClick={() => goHome("archived")}
          className="press mt-8 flex items-center gap-2 rounded-[12px] px-3 py-2 text-[0.88rem] text-muted hover:bg-[var(--hover)] hover:text-fg"
        >
          <Archive size={16} /> Archived projects <span className="tabular-nums text-faint">({archivedCount})</span>
          <ChevronRight size={15} className="text-faint" />
        </button>
      )}
    </div>
  );
}

/** The archive: projects put aside. Restoring brings them back exactly as they were. */
function ArchivedProjects() {
  const { data: all } = useQuery({ queryKey: ["projects"], queryFn: api.projects });
  const { openProject, goHome } = useNav();
  const { setArchived } = useProjectActions();
  const projects = (all ?? []).filter((p) => p.archived).sort((a, b) => b.archived_at - a.archived_at);

  return (
    <div className="scroll-y h-full px-10 py-10 [[data-tauri=true]_&]:pt-4">
      <motion.header initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={spring} className="mb-8">
        <button onClick={() => goHome()} className="press mb-3 flex items-center gap-1.5 text-[0.86rem] text-muted hover:text-fg">
          <ArrowLeft size={15} /> All projects
        </button>
        <h1 className="flex items-center gap-3 text-[2.1rem] font-bold leading-tight tracking-[-0.03em]">
          <Archive size={28} className="text-faint" /> Archived projects
        </h1>
        <p className="mt-2 max-w-xl text-muted">
          Put aside, not deleted: every file, transcript, conversation and theme is kept. Restore a project to bring it back
          to the sidebar.
        </p>
      </motion.header>

      {projects.length === 0 ? (
        <Glass className="rounded-[var(--radius-xl)]">
          <Empty
            icon={<Archive size={28} />}
            title="No archived projects"
            text="Use the ⋯ menu of a project, or the archive button on its card, to put it aside here."
          />
        </Glass>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(270px,1fr))] gap-5">
          {projects.map((p, i) => {
            const color = projectColor(p.color);
            return (
              <motion.div
                key={p.id}
                layout
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ ...spring, delay: i * 0.04 }}
                className="glass group relative flex min-h-[176px] flex-col rounded-[var(--radius-xl)] p-5"
              >
                <span className="absolute top-3.5 right-3.5">
                  <ProjectMenu project={p} className="size-8" />
                </span>
                <button onClick={() => openProject(p.id)} className="text-left" title="Open (read and search without restoring)">
                  <div
                    className="mb-4 size-11 rounded-[14px] opacity-60 grayscale-[35%]"
                    style={{ background: `linear-gradient(135deg, ${color}, color-mix(in oklab, ${color} 45%, #ffffff))` }}
                  />
                  <h3 className="text-[1.08rem] font-semibold tracking-tight text-muted group-hover:text-fg">{p.name}</h3>
                  {p.description && <p className="mt-1 line-clamp-2 text-[0.86rem] text-faint">{p.description}</p>}
                </button>
                <div className="mt-auto flex items-center gap-4 pt-4 text-[0.8rem] text-faint">
                  <span className="flex items-center gap-1.5"><Mic size={14} /> {p.interviews}</span>
                  <span className="flex items-center gap-1.5"><FileText size={14} /> {p.articles}</span>
                  <span>archived {timeAgo(p.archived_at)}</span>
                  <button
                    onClick={() => setArchived(p, false)}
                    className="press ml-auto flex items-center gap-1.5 rounded-[9px] px-2 py-1 font-medium text-accent hover:bg-[var(--hover)]"
                  >
                    <ArchiveRestore size={14} /> Restore
                  </button>
                </div>
              </motion.div>
            );
          })}
        </div>
      )}
    </div>
  );
}
