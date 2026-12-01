import { useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { AnimatePresence, motion } from "motion/react";
import { Archive, ArchiveRestore, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api, type Project } from "../../lib/api";
import { useNav, useToasts } from "../../lib/store";
import { Modal } from "../../components/ui";
import { ProjectEditor } from "./ProjectEditor";

/** Archive / restore / delete, shared by the home cards, the sidebar and the project header. */
export function useProjectActions() {
  const qc = useQueryClient();
  const push = useToasts((s) => s.push);

  const refresh = (id: string) => {
    qc.invalidateQueries({ queryKey: ["projects"] });
    qc.invalidateQueries({ queryKey: ["project", id] });
  };

  const setArchived = async (p: Project, archived: boolean, undo = true) => {
    // optimistic: the card moves between "Projects" and "Archived" at once
    qc.setQueryData<Project[]>(["projects"], (list) => list?.map((x) => (x.id === p.id ? { ...x, archived } : x)));
    qc.setQueryData<Project>(["project", p.id], (x) => (x ? { ...x, archived } : x));
    try {
      await api.updateProject(p.id, { archived });
      push({
        title: archived ? `“${p.name}” archived` : `“${p.name}” restored`,
        text: archived ? "Find it under Archived in the sidebar. Nothing was deleted." : undefined,
        icon: "info",
        action: undo ? { label: "Undo", run: () => setArchived(p, !archived, false) } : undefined,
      });
    } catch (e) {
      push({ title: "Couldn't update the project", text: String(e), icon: "error" });
    }
    refresh(p.id);
  };

  const remove = async (p: Project) => {
    await api.deleteProject(p.id); // throws with the server's message (e.g. files still processing)
    const nav = useNav.getState();
    if (nav.projectId === p.id) nav.goHome(p.archived ? "archived" : "active");
    qc.setQueryData<Project[]>(["projects"], (list) => list?.filter((x) => x.id !== p.id));
    qc.removeQueries({ queryKey: ["project", p.id] });
    qc.invalidateQueries({ queryKey: ["projects"] });
    push({ title: `“${p.name}” deleted`, icon: "info" });
  };

  return { setArchived, remove };
}

/** "⋯" button with Edit · Archive/Restore · Delete. */
export function ProjectMenu({ project, className, size = 16 }: { project: Project; className?: string; size?: number }) {
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [editor, setEditor] = useState<DOMRect | null>(null);
  const [confirm, setConfirm] = useState(false);
  const btn = useRef<HTMLSpanElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const { setArchived } = useProjectActions();

  useEffect(() => {
    if (!rect) return;
    const close = (e: MouseEvent) => {
      if (!menu.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setRect(null);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setRect(null);
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", esc);
    };
  }, [rect]);

  const W = 200;
  const items = [
    { icon: <Pencil size={15} />, label: "Edit name & color", run: () => setEditor(btn.current!.getBoundingClientRect()) },
    project.archived
      ? { icon: <ArchiveRestore size={15} />, label: "Restore from archive", run: () => setArchived(project, false) }
      : { icon: <Archive size={15} />, label: "Archive", run: () => setArchived(project, true) },
    { icon: <Trash2 size={15} />, label: "Delete…", run: () => setConfirm(true), danger: true },
  ];

  return (
    <>
      <span
        role="button"
        tabIndex={0}
        ref={btn}
        aria-expanded={rect || editor || confirm ? true : undefined}
        onClick={(e) => {
          e.stopPropagation();
          setRect(rect ? null : e.currentTarget.getBoundingClientRect());
        }}
        onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLElement).click()}
        className={clsx(
          "press grid cursor-pointer place-items-center rounded-[9px] text-faint hover:bg-[var(--hover)] hover:text-fg",
          rect && "bg-[var(--hover)] text-fg",
          className,
        )}
        title="Project options"
      >
        <MoreHorizontal size={size} />
      </span>
      {createPortal(
        <AnimatePresence>
          {rect && (
            <motion.div
              ref={menu}
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.14, ease: "easeOut" }}
              onClick={(e) => e.stopPropagation()}
              style={{
                position: "fixed",
                top: Math.min(rect.bottom + 6, window.innerHeight - 140),
                left: Math.max(8, Math.min(rect.right - W, window.innerWidth - W - 8)),
                width: W,
              }}
              className="glass glass-strong z-[70] rounded-[14px] p-1.5 shadow-[0_18px_50px_-18px_rgb(0_0_0/0.6)]"
            >
              {items.map((i) => (
                <button
                  key={i.label}
                  onClick={() => {
                    setRect(null);
                    i.run();
                  }}
                  className={clsx(
                    "press flex w-full items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-left text-[0.86rem]",
                    i.danger ? "text-[#ff453a] hover:bg-[#ff453a]/12" : "hover:bg-[var(--hover)]",
                  )}
                >
                  <span className={i.danger ? "" : "text-muted"}>{i.icon}</span>
                  {i.label}
                </button>
              ))}
            </motion.div>
          )}
        </AnimatePresence>,
        document.body,
      )}
      {/* React events bubble through portals: keep clicks in these popups from also opening the project card */}
      <span className="contents" onClick={(e) => e.stopPropagation()} onMouseDown={(e) => e.stopPropagation()}>
        {editor && <ProjectEditor project={project} anchor={editor} onClose={() => setEditor(null)} />}
        {/* portal: an animated card (CSS transform) would otherwise trap the "fixed" dialog inside it */}
        {createPortal(<DeleteProjectModal project={project} open={confirm} onClose={() => setConfirm(false)} />, document.body)}
      </span>
    </>
  );
}

/** Deleting is permanent, so the user types the project's name to confirm. */
export function DeleteProjectModal({ project, open, onClose }: { project: Project; open: boolean; onClose: () => void }) {
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { remove, setArchived } = useProjectActions();
  useEffect(() => {
    if (open) {
      setTyped("");
      setError("");
    }
  }, [open]);
  const ok = typed.trim().toLowerCase() === project.name.trim().toLowerCase();
  const parts = [
    project.interviews && `${project.interviews} interview${project.interviews > 1 ? "s" : ""}`,
    project.articles && `${project.articles} document${project.articles > 1 ? "s" : ""}`,
  ].filter(Boolean);

  const run = async () => {
    setBusy(true);
    setError("");
    try {
      await remove(project);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Delete this project?" width={460}>
      <div onClick={(e) => e.stopPropagation()}>
        <p className="text-[0.9rem] text-muted">
          <b className="text-fg">{project.name}</b> will be deleted permanently
          {parts.length ? <> with its {parts.join(" and ")}</> : null}, transcripts, summaries, conversations, themes and
          memory. Your original files elsewhere on the computer are not touched.
        </p>
        {!project.archived && (
          <p className="mt-3 rounded-[12px] bg-[var(--hover)] px-3 py-2 text-[0.84rem] text-muted">
            Only want it out of the way?{" "}
            <button
              className="font-medium text-accent hover:underline"
              onClick={() => {
                onClose();
                setArchived(project, true);
              }}
            >
              Archive it instead
            </button>{" "}
            — nothing is lost and you can restore it anytime.
          </p>
        )}
        <label className="mt-4 block text-[0.82rem] text-muted">
          Type <b className="text-fg">{project.name}</b> to confirm
          <input
            autoFocus
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && ok && !busy && run()}
            className="input mt-1.5 h-10 w-full"
            placeholder={project.name}
          />
        </label>
        {error && <p className="mt-2 text-[0.82rem] text-[#ff453a]">{error}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <button onClick={onClose} className="press h-9 rounded-[11px] px-4 text-[0.88rem] font-medium hover:bg-[var(--hover)]">
            Cancel
          </button>
          <button
            onClick={run}
            disabled={!ok || busy}
            className="press flex h-9 items-center gap-2 rounded-[11px] bg-[#ff453a] px-4 text-[0.88rem] font-medium text-white disabled:opacity-40"
          >
            <Trash2 size={15} /> {busy ? "Deleting…" : "Delete forever"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
