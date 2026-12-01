import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Brain, FolderOpen, MessageCircle, Tags } from "lucide-react";
import { api } from "../../lib/api";
import { projectColor, useNav } from "../../lib/store";
import { Segmented, spring } from "../../components/ui";
import { Chat } from "../chat/Chat";
import { CodingView } from "../coding/CodingView";
import { Library } from "../library/Library";
import { MemoryView } from "../memory/MemoryView";
import { ProjectEditor } from "./ProjectEditor";
import { SourceViewer } from "../viewer/SourceViewer";

export function ProjectView({ projectId }: { projectId: string }) {
  const { tab, setTab, open, closeSource } = useNav();
  const { data: project } = useQuery({ queryKey: ["project", projectId], queryFn: () => api.project(projectId) });
  const color = projectColor(project?.color);
  const [editor, setEditor] = useState<DOMRect | null>(null);

  return (
    <div className="flex h-full flex-col">
      {/* header */}
      <header className="flex items-center gap-4 px-8 pt-6 pb-4 [[data-tauri=true]_&]:pt-1">
        <button
          onClick={(e) => setEditor(editor ? null : e.currentTarget.getBoundingClientRect())}
          className="press group grid size-7 place-items-center rounded-full hover:bg-[var(--hover)]"
          title="Change the project's name and color"
        >
          <span className="size-3 rounded-full transition-transform group-hover:scale-125" style={{ background: color, boxShadow: `0 0 12px ${color}` }} />
        </button>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[1.55rem] font-bold tracking-[-0.025em]">{project?.name ?? " "}</h1>
          {project?.description && <p className="truncate text-[0.86rem] text-muted">{project.description}</p>}
        </div>
        {editor && project && <ProjectEditor project={project} anchor={editor} onClose={() => setEditor(null)} />}
        <Segmented
          layoutId="project-tab"
          value={tab}
          onChange={setTab}
          options={[
            { value: "library", label: <><FolderOpen size={15} /> Library</> },
            { value: "chat", label: <><MessageCircle size={15} /> Assistant</> },
            { value: "coding", label: <><Tags size={15} /> Themes</> },
            { value: "memory", label: <><Brain size={15} /> Memory</> },
          ]}
        />
      </header>

      {/* body */}
      <div className="relative flex min-h-0 flex-1 gap-4 px-6 pb-6">
        <div className="min-w-0 flex-1">
          <AnimatePresence mode="wait">
            <motion.div
              key={tab + (tab === "library" && open ? "-viewer" : "")}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18 }}
              className="h-full"
            >
              {tab === "library" ? (
                open ? <SourceViewer key={open.id} at={open} onClose={closeSource} projectId={projectId} /> : <Library projectId={projectId} />
              ) : tab === "chat" ? (
                <Chat projectId={projectId} />
              ) : tab === "coding" ? (
                <CodingView projectId={projectId} />
              ) : (
                <MemoryView projectId={projectId} />
              )}
            </motion.div>
          </AnimatePresence>
        </div>

        {/* side panel for citations opened from the chat */}
        <AnimatePresence>
          {tab === "chat" && open && (
            <motion.div
              initial={{ opacity: 0, x: 40, width: 0 }}
              animate={{ opacity: 1, x: 0, width: "min(560px, 46%)" }}
              exit={{ opacity: 0, x: 40, width: 0 }}
              transition={spring}
              className="min-w-0 shrink-0"
            >
              <SourceViewer key={open.id} at={open} onClose={closeSource} projectId={projectId} compact />
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
