import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { AnimatePresence, motion } from "motion/react";
import { ChevronDown, NotebookPen, Plus, Sparkles, StickyNote, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { api, type Citation, type Note } from "../../lib/api";
import { PROJECT_PALETTE, useNav } from "../../lib/store";
import { openExternal } from "../../lib/desktop";
import { Markdown } from "../../components/Markdown";
import { Modal, Toggle, spring } from "../../components/ui";
import { CitePill } from "../chat/CitationHover";

/** Open the source a note citation points to (same behaviour as a chat citation). */
function useOpenCitation() {
  const openSource = useNav((s) => s.openSource);
  return (c: Citation) => {
    if (c.kind === "web" && c.url) {
      void openExternal(c.url);
      return;
    }
    openSource(
      c.source_id,
      c.summary
        ? { view: "summary" }
        : c.kind === "interview"
          ? { t: c.start, end: c.end, quote: c.text }
          : { page: c.page, quote: c.text },
    );
  };
}

export function useNotes(projectId: string) {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ["notes", projectId], queryFn: () => api.notes(projectId) });
  const patch = (id: string, b: Partial<Note>) =>
    qc.setQueryData<Note[]>(["notes", projectId], (old) => old?.map((n) => (n.id === id ? { ...n, ...b } : n)));

  const update = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Partial<Note> }) => api.updateNote(id, body),
    onMutate: ({ id, body }) => patch(id, body),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.deleteNote(id),
    onMutate: (id) => qc.setQueryData<Note[]>(["notes", projectId], (old) => old?.filter((n) => n.id !== id)),
  });
  const create = useMutation({
    mutationFn: () => api.createNote(projectId, { title: "Untitled note", color: PROJECT_PALETTE[Math.floor(Math.random() * 8)] }),
    onSuccess: (n) => qc.setQueryData<Note[]>(["notes", projectId], (old) => [n, ...(old ?? [])]),
  });
  return { notes: list.data ?? [], isLoading: list.isLoading, update, remove, create };
}

/** One note: a collapsed card that expands into an inline editor. */
function NoteItem({
  note,
  projectId,
  open,
  onToggle,
}: {
  note: Note;
  projectId: string;
  open: boolean;
  onToggle: () => void;
}) {
  const { update, remove } = useNotes(projectId);
  const openCite = useOpenCitation();
  const [title, setTitle] = useState(note.title);
  const [body, setBody] = useState(note.body);
  const [editingBody, setEditingBody] = useState(note.origin !== "assistant");
  const [confirmDel, setConfirmDel] = useState(false);
  useEffect(() => setTitle(note.title), [note.title]);
  useEffect(() => setBody(note.body), [note.body]);

  const byN = new Map((note.sources ?? []).map((s) => [s.n, s]));
  const saveTitle = () => title.trim() !== note.title && update.mutate({ id: note.id, body: { title: title.trim() || "Untitled note" } });
  const saveBody = () => body !== note.body && update.mutate({ id: note.id, body: { body } });

  return (
    <motion.div layout className="glass overflow-hidden rounded-[16px]" style={{ borderLeft: `3px solid ${note.color}` }}>
      <button onClick={onToggle} className="flex w-full items-start gap-2.5 px-3 py-2.5 text-left">
        <span className="mt-1 size-2.5 shrink-0 rounded-full" style={{ background: note.color }} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="truncate text-[0.9rem] font-medium">{note.title}</span>
            {note.origin === "assistant" && <Sparkles size={12} className="shrink-0 text-accent" />}
          </span>
          {!open && note.body && <span className="mt-0.5 line-clamp-1 text-[0.78rem] text-faint">{noteSnippet(note.body)}</span>}
        </span>
        {note.include_in_chat && (
          <span className="mt-0.5 shrink-0 rounded-full bg-[color-mix(in_oklab,var(--accent)_16%,transparent)] px-1.5 py-0.5 text-[0.64rem] font-semibold text-accent" title="Given to the assistant">
            chat
          </span>
        )}
        <ChevronDown size={15} className={clsx("mt-0.5 shrink-0 text-faint transition-transform", open && "rotate-180")} />
      </button>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
            <div className="border-t border-hairline px-3 py-3">
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                onBlur={saveTitle}
                placeholder="Note name"
                className="input h-9 w-full font-medium"
              />

              <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                {PROJECT_PALETTE.slice(0, 12).map((c) => (
                  <button
                    key={c}
                    onClick={() => update.mutate({ id: note.id, body: { color: c } })}
                    className="press size-5 rounded-full shadow-[inset_0_1px_0_rgb(255_255_255/0.35)]"
                    style={{ background: c, boxShadow: note.color.toLowerCase() === c ? `0 0 0 2px var(--bg), 0 0 0 3.5px ${c}` : undefined }}
                    title={c}
                  />
                ))}
              </div>

              {note.origin === "assistant" && !editingBody ? (
                <div className="prose-chat mt-3 text-[0.9rem]">
                  <Markdown
                    text={withCitationLinks(body)}
                    components={{
                      a: ({ href, children }) => {
                        const n = href?.startsWith("#cite-") ? Number(href.slice(6)) : NaN;
                        if (!Number.isNaN(n)) return <CitePill n={n} c={byN.get(n)} onOpen={openCite} />;
                        return <a href={href} className="text-accent underline">{children}</a>;
                      },
                    }}
                  />
                  <button onClick={() => setEditingBody(true)} className="press mt-1 text-[0.78rem] font-medium text-faint hover:text-fg">
                    Edit text
                  </button>
                </div>
              ) : (
                <textarea
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  onBlur={saveBody}
                  rows={6}
                  placeholder="Write your note… (Markdown supported)"
                  className="input mt-3 w-full resize-y py-2 text-[0.9rem] leading-relaxed"
                />
              )}

              <label className="mt-3 flex cursor-pointer items-center justify-between gap-3 rounded-[12px] bg-[var(--hover)] px-3 py-2">
                <span className="text-[0.84rem]">
                  Include in assistant answers
                  <span className="block text-[0.74rem] text-faint">The assistant reads this note on every question in this project</span>
                </span>
                <Toggle checked={note.include_in_chat} onChange={(v) => update.mutate({ id: note.id, body: { include_in_chat: v } })} />
              </label>

              <div className="mt-2.5 flex items-center justify-between">
                <span className="text-[0.72rem] text-faint">{note.origin === "assistant" ? "Written by the assistant" : "Your note"}</span>
                {confirmDel ? (
                  <span className="flex items-center gap-1.5 text-[0.78rem]">
                    <span className="text-muted">Delete?</span>
                    <button onClick={() => remove.mutate(note.id)} className="press rounded-[8px] bg-[#ff453a] px-2 py-0.5 font-medium text-white">Yes</button>
                    <button onClick={() => setConfirmDel(false)} className="press rounded-[8px] px-2 py-0.5 hover:bg-[var(--hover)]">No</button>
                  </span>
                ) : (
                  <button onClick={() => setConfirmDel(true)} className="press flex items-center gap-1 text-[0.78rem] text-faint hover:text-[#ff453a]">
                    <Trash2 size={13} /> Delete
                  </button>
                )}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

/** A one-line plain-text preview: drop citation markers and Markdown punctuation. */
function noteSnippet(body: string): string {
  return body.replace(/\[\d+(?:\s*,\s*\d+)*\]/g, "").replace(/[#*>`_[\]]/g, "").replace(/\s+/g, " ").trim();
}

/** "[3]" / "[1][4]" → links the Markdown renderer turns into citation pills. */
function withCitationLinks(md: string): string {
  return md.replace(/\[(\d+(?:\s*,\s*\d+)*)\]/g, (_, nums: string) =>
    nums.split(",").map((n) => `[${n.trim()}](#cite-${n.trim()})`).join(""),
  );
}

function NotesList({ projectId, notes, openId, setOpenId }: { projectId: string; notes: Note[]; openId: string | null; setOpenId: (id: string | null) => void }) {
  return (
    <div className="flex flex-col gap-2">
      {notes.map((n) => (
        <NoteItem key={n.id} note={n} projectId={projectId} open={openId === n.id} onToggle={() => setOpenId(openId === n.id ? null : n.id)} />
      ))}
    </div>
  );
}

/** Dialog: let the assistant write a note about a topic, with citations. */
function GenerateNoteDialog({ projectId, open, onClose }: { projectId: string; open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const [topic, setTopic] = useState("");
  const [include, setInclude] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (open) { setTopic(""); setError(""); setInclude(false); }
  }, [open]);
  const run = async () => {
    if (!topic.trim()) return;
    setBusy(true);
    setError("");
    try {
      const n = await api.generateNote(projectId, { topic: topic.trim(), include_in_chat: include });
      qc.setQueryData<Note[]>(["notes", projectId], (old) => [n, ...(old ?? [])]);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open={open} onClose={onClose} title="Generate a note with the assistant" width={440}>
      <div onClick={(e) => e.stopPropagation()}>
        <p className="text-[0.86rem] text-muted">
          The assistant reads your sources and writes a short, titled note about the topic, with numbered citations you can click to open the exact moment or page.
        </p>
        <input
          autoFocus
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && !busy && run()}
          placeholder="e.g. How participants describe trust"
          className="input mt-3 h-11 w-full"
        />
        <label className="mt-3 flex cursor-pointer items-center justify-between gap-3 rounded-[12px] bg-[var(--hover)] px-3 py-2">
          <span className="text-[0.84rem]">Include this note in assistant answers</span>
          <Toggle checked={include} onChange={setInclude} />
        </label>
        {error && <p className="mt-2 text-[0.82rem] text-[#ff453a]">{error}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <button onClick={onClose} className="press h-9 rounded-[11px] px-4 text-[0.88rem] font-medium hover:bg-[var(--hover)]">Cancel</button>
          <button onClick={run} disabled={!topic.trim() || busy} className="press flex h-9 items-center gap-2 rounded-[11px] bg-accent px-4 text-[0.88rem] font-medium text-white disabled:opacity-40">
            <Sparkles size={15} /> {busy ? "Writing…" : "Generate"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

function Toolbar({ projectId, onGenerate, onCreated }: { projectId: string; onGenerate: () => void; onCreated?: (id: string) => void }) {
  const { create } = useNotes(projectId);
  return (
    <div className="flex shrink-0 gap-2">
      <button
        onClick={async () => {
          const n = await create.mutateAsync();
          onCreated?.(n.id);
        }}
        className="press flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[11px] bg-accent px-3.5 text-[0.86rem] font-medium text-white shadow-[0_6px_18px_-8px_var(--accent)]"
      >
        <Plus size={16} /> New note
      </button>
      <button onClick={onGenerate} className="press flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[11px] border border-hairline px-3.5 text-[0.86rem] font-medium text-muted hover:bg-[var(--hover)] hover:text-fg">
        <Sparkles size={15} /> Generate with AI
      </button>
    </div>
  );
}

/** The Notes tab: all of a project's notes. */
export function NotesView({ projectId }: { projectId: string }) {
  const { notes, isLoading } = useNotes(projectId);
  const [gen, setGen] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  return (
    <div className="scroll-y h-full">
      <div className="mx-auto max-w-[760px] px-2 pb-10">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-[240px] flex-1">
            <h2 className="text-[1.15rem] font-bold tracking-tight">Notes</h2>
            <p className="text-[0.82rem] text-faint">Jot your own notes, or let the assistant write cited ones. Switch any note on to feed it to the assistant.</p>
          </div>
          <Toolbar projectId={projectId} onGenerate={() => setGen(true)} onCreated={setOpenId} />
        </div>
        {!isLoading && notes.length === 0 ? (
          <div className="glass mt-6 flex flex-col items-center rounded-[var(--radius-xl)] px-6 py-12 text-center">
            <div className="mb-3 grid size-12 place-items-center rounded-[16px] bg-[var(--hover)] text-faint"><StickyNote size={24} /></div>
            <h3 className="font-semibold">No notes yet</h3>
            <p className="mt-1 max-w-sm text-[0.86rem] text-muted">Keep ideas, quotes and to-dos next to your data. Each note can have a name, a color, and a switch to include it in the assistant's answers.</p>
          </div>
        ) : (
          <NotesList projectId={projectId} notes={notes} openId={openId} setOpenId={setOpenId} />
        )}
      </div>
      <GenerateNoteDialog projectId={projectId} open={gen} onClose={() => setGen(false)} />
    </div>
  );
}

/** The right-side dock: a tab on the screen edge that slides out the project's notes,
 *  available from any tab (Library, Assistant, Themes…). */
export function NoteDock({ projectId }: { projectId: string }) {
  const [open, setOpen] = useState(false);
  const { notes } = useNotes(projectId);
  const [gen, setGen] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  return (
    <>
      {/* portal + inline position: the .glass class sets position:relative, which would cancel `fixed` */}
      {!open &&
        createPortal(
          <button
            onClick={() => setOpen(true)}
            title="Notes"
            style={{ position: "fixed", right: 0, top: "50%", transform: "translateY(-50%)", writingMode: "vertical-rl" }}
            className="glass press z-40 flex items-center gap-1.5 rounded-l-[14px] rounded-r-none px-2.5 py-3 text-accent"
          >
            <NotebookPen size={16} className="rotate-90" />
            <span className="text-[0.78rem] font-semibold tracking-wide">Notes{notes.length ? ` · ${notes.length}` : ""}</span>
          </button>,
          document.body,
        )}
      {createPortal(
        <AnimatePresence>
          {open && (
            <>
              <motion.div className="fixed inset-0 z-40 bg-black/20" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setOpen(false)} />
              <motion.aside
                initial={{ x: "100%" }}
                animate={{ x: 0 }}
                exit={{ x: "100%" }}
                transition={spring}
                style={{ position: "fixed", right: 0, top: 0 }}
                className="glass glass-strong z-50 flex h-full w-[min(390px,92vw)] flex-col rounded-l-[22px]"
              >
                <div className="flex items-center justify-between gap-2 px-4 pt-5 pb-3">
                  <h2 className="flex items-center gap-2 text-[1.05rem] font-bold"><NotebookPen size={18} className="text-accent" /> Notes</h2>
                  <button onClick={() => setOpen(false)} className="press grid size-8 place-items-center rounded-[9px] text-faint hover:bg-[var(--hover)] hover:text-fg"><X size={17} /></button>
                </div>
                <div className="px-4 pb-3">
                  <Toolbar projectId={projectId} onGenerate={() => setGen(true)} onCreated={setOpenId} />
                </div>
                <div className="scroll-y flex-1 px-4 pb-4">
                  {notes.length === 0 ? (
                    <div className="mt-10 flex flex-col items-center text-center text-muted">
                      <StickyNote size={26} className="mb-2 text-faint" />
                      <p className="text-[0.86rem]">No notes yet. Create one, or ask the assistant to generate a cited note.</p>
                    </div>
                  ) : (
                    <NotesList projectId={projectId} notes={notes} openId={openId} setOpenId={setOpenId} />
                  )}
                </div>
              </motion.aside>
            </>
          )}
        </AnimatePresence>,
        document.body,
      )}
      <GenerateNoteDialog projectId={projectId} open={gen} onClose={() => setGen(false)} />
    </>
  );
}
