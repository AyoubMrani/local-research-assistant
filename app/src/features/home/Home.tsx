import { useQuery } from "@tanstack/react-query";
import { motion } from "motion/react";
import { FileText, FolderPlus, Mic, Plus } from "lucide-react";
import { api } from "../../lib/api";
import { timeAgo } from "../../lib/format";
import { ACCENTS, type Accent, useNav } from "../../lib/store";
import { Empty, Glass, spring } from "../../components/ui";

export function Home({ onNewProject }: { onNewProject: () => void }) {
  const { data: projects, isLoading } = useQuery({ queryKey: ["projects"], queryFn: api.projects });
  const openProject = useNav((s) => s.openProject);

  return (
    <div className="scroll-y h-full px-10 py-10 [[data-tauri=true]_&]:pt-4">
      <motion.header initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={spring} className="mb-9">
        <p className="mb-1 text-[0.82rem] font-semibold uppercase tracking-[0.14em] text-accent">Research workspace</p>
        <h1 className="text-[2.4rem] font-bold leading-tight tracking-[-0.03em]">Your research, kept local.</h1>
        <p className="mt-2 max-w-xl text-muted">
          Interviews, articles and an assistant that cites its sources — everything stays on this computer.
        </p>
      </motion.header>

      {!isLoading && projects?.length === 0 ? (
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
            const color = ACCENTS[p.color as Accent] ?? "var(--accent)";
            return (
              <motion.button
                key={p.id}
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ ...spring, delay: i * 0.04 }}
                whileHover={{ y: -4 }}
                whileTap={{ scale: 0.98 }}
                onClick={() => openProject(p.id)}
                className="glass group flex min-h-[188px] flex-col rounded-[var(--radius-xl)] p-5 text-left"
              >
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
    </div>
  );
}
