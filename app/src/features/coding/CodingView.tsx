import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { AnimatePresence, motion } from "motion/react";
import { ArrowUpRight, FileDown, Loader2, Plus, Quote, Sparkles, Table2, Tags, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, type Code, type Excerpt } from "../../lib/api";
import { runExport } from "../../lib/exporting";
import { fmtTime } from "../../lib/format";
import { useNav } from "../../lib/store";
import { Button, Empty, Glass, Modal, ProgressBar, spring } from "../../components/ui";
import { ROLE_META, VOICE_SYMBOL } from "../viewer/SpeakersPanel";

const PALETTE = ["#8b5cf6", "#0a84ff", "#ff375f", "#30d158", "#ff9f0a", "#40c8e0", "#bf5af2", "#ffd60a", "#ac8e68", "#64d2ff"];

type Filter = { codeId?: string; rowKey?: string } | null;

export function CodingView({ projectId }: { projectId: string }) {
  const qc = useQueryClient();
  const { data: codes = [] } = useQuery({ queryKey: ["codes", projectId], queryFn: () => api.codes(projectId) });
  const { data: excerpts = [] } = useQuery({ queryKey: ["excerpts", projectId, "all"], queryFn: () => api.excerpts(projectId) });
  const { data: matrix } = useQuery({ queryKey: ["matrix", projectId], queryFn: () => api.matrix(projectId) });
  const [filter, setFilter] = useState<Filter>(null);
  const [newName, setNewName] = useState("");
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [guide, setGuide] = useState<boolean>(true);
  const guideAuto = useRef(false);
  // open while nothing is coded yet; close automatically once the first passages are tagged
  useEffect(() => {
    if (!guideAuto.current && excerpts.length > 0) {
      guideAuto.current = true;
      setGuide(false);
    }
  }, [excerpts.length]);
  const refresh = () => ["codes", "excerpts", "matrix"].forEach((k) => qc.invalidateQueries({ queryKey: [k, projectId] }));

  const add = useMutation({
    mutationFn: (name: string) => api.createCode(projectId, { name }),
    onSuccess: () => {
      setNewName("");
      refresh();
    },
  });

  const rowOf = (e: Excerpt) => `${e.source_id}|${matrix?.rows.find((r) => r.source_id === e.source_id && r.kind !== "interview") ? "" : e.speaker}`;
  const shown = useMemo(
    () => excerpts.filter((e) => (!filter?.codeId || e.code_id === filter.codeId) && (!filter?.rowKey || rowOf(e) === filter.rowKey)),
    [excerpts, filter, matrix], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const maxCell = Math.max(1, ...Object.values(matrix?.cells ?? {}).flatMap((r) => Object.values(r)));

  return (
    <div className="flex h-full gap-4">
      {/* themes */}
      <Glass className="flex w-[290px] shrink-0 flex-col rounded-[var(--radius-xl)]">
        <div className="flex items-center justify-between px-4 pt-4 pb-2">
          <span className="flex items-center gap-1.5 text-[0.72rem] font-semibold uppercase tracking-wider text-faint"><Tags size={13} /> Themes</span>
          <button onClick={() => setSuggestOpen(true)} className="press flex items-center gap-1.5 rounded-[10px] px-2.5 py-1.5 text-[0.8rem] font-medium text-accent hover:bg-[var(--hover)]" title="Let the assistant propose themes from your sources">
            <Sparkles size={14} /> Suggest
          </button>
        </div>
        <form
          className="flex gap-1.5 px-3 pb-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (newName.trim()) add.mutate(newName.trim());
          }}
        >
          <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="New theme…" className="input h-9 flex-1 text-[0.86rem]" />
          <button type="submit" disabled={!newName.trim()} className="press grid size-9 place-items-center rounded-[11px] bg-accent text-white disabled:opacity-30"><Plus size={16} /></button>
        </form>
        <div className="scroll-y flex-1 px-2 pb-2">
          <button
            onClick={() => setFilter(null)}
            className={clsx("mb-0.5 flex w-full items-center gap-2.5 rounded-[11px] px-3 py-2 text-left text-[0.88rem]", !filter ? "bg-[var(--hover)] font-medium" : "text-muted hover:bg-[var(--hover)]")}
          >
            <span className="size-2.5 rounded-full bg-[var(--fg-faint)]" />
            <span className="flex-1">All excerpts</span>
            <span className="text-[0.74rem] text-faint">{excerpts.length}</span>
          </button>
          <AnimatePresence initial={false}>
            {codes.map((c) => (
              <ThemeRow key={c.id} c={c} active={filter?.codeId === c.id && !filter?.rowKey} onSelect={() => setFilter({ codeId: c.id })} onChanged={refresh} />
            ))}
          </AnimatePresence>
          {codes.length === 0 && <p className="px-3 py-2 text-[0.8rem] text-faint">No themes yet. Create one, or let the assistant suggest some.</p>}
        </div>
        <div className="flex gap-1.5 border-t border-hairline p-3">
          <Button size="sm" variant="glass" className="flex-1" icon={<FileDown size={14} />} onClick={() => runExport(() => api.exportCoding(projectId, "docx"))}>Word report</Button>
          <Button size="sm" variant="glass" className="flex-1" icon={<Table2 size={14} />} onClick={() => runExport(() => api.exportCoding(projectId, "csv"))}>Table CSV</Button>
        </div>
      </Glass>

      {/* matrix + excerpts */}
      <div className="flex min-w-0 flex-1 flex-col gap-4">
        <Glass className="shrink-0 rounded-[var(--radius-xl)]">
          <div className="flex items-center gap-2 px-5 pt-4 pb-2">
            <h3 className="font-semibold tracking-tight">Participants × themes</h3>
            <button
              onClick={() => setGuide(!guide)}
              className={clsx("press grid size-6 place-items-center rounded-full text-[0.8rem] font-bold", guide ? "bg-accent text-white" : "bg-[var(--hover)] text-muted hover:text-fg")}
              title="How does this work?"
            >
              ?
            </button>
            <span className="ml-auto text-[0.76rem] text-faint">Each number = how many passages you tagged · click it to read them</span>
          </div>
          <AnimatePresence initial={false}>
            {guide && (
              <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
                <CodingGuide hasThemes={codes.length > 0} hasExcerpts={excerpts.length > 0} onSuggest={() => setSuggestOpen(true)} />
              </motion.div>
            )}
          </AnimatePresence>
          {!matrix || matrix.rows.length === 0 || matrix.codes.length === 0 ? (
            !guide && (
              <p className="px-5 pb-5 text-[0.86rem] text-muted">
                The table fills in as you tag passages. Click <b>?</b> to see how.
              </p>
            )
          ) : (
            <div className="scroll-y max-h-[38vh] overflow-x-auto px-3 pb-3">
              <table className="w-full border-separate border-spacing-1 text-[0.84rem]">
                <thead>
                  <tr>
                    <th className="sticky left-0 min-w-[180px] px-2 py-1 text-left text-[0.72rem] font-semibold uppercase tracking-wider text-faint">Participant</th>
                    {matrix.codes.map((c) => (
                      <th key={c.id} className="min-w-[92px] px-1 py-1 text-[0.76rem] font-semibold" style={{ color: c.color }}>
                        <span className="line-clamp-2">{c.name}</span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {matrix.rows.map((r) => (
                    <tr key={r.key}>
                      <td className="sticky left-0 rounded-[10px] bg-[var(--hover)] px-3 py-1.5">
                        <div className="flex items-center gap-1.5 truncate font-medium">
                          <span className="truncate">{r.participant}</span>
                          {r.voice && r.voice !== "uncertain" && <span className="text-[0.86em] text-faint">{VOICE_SYMBOL[r.voice]}</span>}
                          {r.role && r.role !== "participant" && (
                            <span className="shrink-0 rounded-full bg-[var(--hover)] px-1.5 text-[0.62rem] font-semibold uppercase tracking-wide text-faint">
                              {ROLE_META[r.role].label}
                            </span>
                          )}
                        </div>
                        {r.kind === "interview" && <div className="truncate text-[0.72rem] text-faint">{r.source_title}</div>}
                      </td>
                      {matrix.codes.map((c) => {
                        const v = matrix.cells[r.key]?.[c.id] ?? 0;
                        const on = filter?.rowKey === r.key && filter?.codeId === c.id;
                        return (
                          <td key={c.id} className="p-0">
                            <button
                              disabled={!v}
                              onClick={() => setFilter(on ? null : { rowKey: r.key, codeId: c.id })}
                              className={clsx("grid h-10 w-full place-items-center rounded-[10px] font-semibold tabular-nums transition-transform", v && "hover:scale-[1.04]", on && "ring-2 ring-fg")}
                              style={{
                                background: v ? `color-mix(in oklab, ${c.color} ${18 + (62 * v) / maxCell}%, transparent)` : "var(--hover)",
                                color: v ? "var(--fg)" : "transparent",
                              }}
                            >
                              {v || "·"}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Glass>

        <Glass className="flex min-h-0 flex-1 flex-col rounded-[var(--radius-xl)]">
          <div className="flex items-center gap-2 px-5 pt-4 pb-2">
            <h3 className="font-semibold tracking-tight">Excerpts</h3>
            {filter && (
              <button onClick={() => setFilter(null)} className="flex items-center gap-1 rounded-full bg-[var(--hover)] px-2.5 py-0.5 text-[0.76rem] text-muted hover:text-fg">
                {[codes.find((c) => c.id === filter.codeId)?.name, matrix?.rows.find((r) => r.key === filter.rowKey)?.participant].filter(Boolean).join(" · ")}
                <X size={12} />
              </button>
            )}
            <span className="ml-auto text-[0.76rem] text-faint">{shown.length}</span>
          </div>
          <div className="scroll-y flex-1 px-4 pb-4">
            {shown.length === 0 ? (
              <Empty icon={<Quote size={24} />} title="No excerpts here yet" text="Select text in a transcript and choose a theme from the toolbar that appears." />
            ) : (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(340px,1fr))] gap-2.5">
                <AnimatePresence initial={false}>
                  {shown.map((e) => (
                    <ExcerptCard key={e.id} e={e} code={codes.find((c) => c.id === e.code_id)} projectId={projectId} onChanged={refresh} />
                  ))}
                </AnimatePresence>
              </div>
            )}
          </div>
        </Glass>
      </div>

      <SuggestModal open={suggestOpen} onClose={() => setSuggestOpen(false)} projectId={projectId} onAdded={refresh} />
    </div>
  );
}

function ThemeRow({ c, active, onSelect, onChanged }: { c: Code; active: boolean; onSelect: () => void; onChanged: () => void }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(c.name);
  const save = async () => {
    setEditing(false);
    if (name.trim() && name.trim() !== c.name) {
      await api.updateCode(c.id, { name: name.trim() });
      onChanged();
    }
  };
  const recolor = async (e: React.MouseEvent) => {
    e.stopPropagation();
    await api.updateCode(c.id, { color: PALETTE[(PALETTE.indexOf(c.color) + 1) % PALETTE.length] });
    onChanged();
  };
  return (
    <motion.div
      layout
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, x: -12 }}
      transition={spring}
      onClick={onSelect}
      onDoubleClick={() => setEditing(true)}
      className={clsx("group mb-0.5 flex cursor-pointer items-center gap-2.5 rounded-[11px] px-3 py-2", active ? "bg-[color-mix(in_oklab,var(--accent)_14%,transparent)]" : "hover:bg-[var(--hover)]")}
      title={c.description || "Double-click to rename"}
    >
      <button onClick={recolor} className="size-3 shrink-0 rounded-full ring-2 ring-transparent hover:ring-[var(--hairline)]" style={{ background: c.color }} title="Change color" />
      {editing ? (
        <input autoFocus value={name} onChange={(e) => setName(e.target.value)} onBlur={save} onKeyDown={(e) => e.key === "Enter" && save()} className="min-w-0 flex-1 rounded-md bg-[var(--hover)] px-1.5 text-[0.88rem] outline-none ring-1 ring-accent" />
      ) : (
        <span className={clsx("min-w-0 flex-1 truncate text-[0.88rem]", active && "font-medium")}>{c.name}</span>
      )}
      <span className="text-[0.74rem] text-faint group-hover:hidden">{c.count}</span>
      <button
        onClick={async (e) => {
          e.stopPropagation();
          if (!confirm(`Delete the theme "${c.name}" and its ${c.count} excerpt(s)?`)) return;
          await api.deleteCode(c.id);
          onChanged();
        }}
        className="hidden text-faint hover:text-[#ff453a] group-hover:block"
        title="Delete theme"
      >
        <Trash2 size={13} />
      </button>
    </motion.div>
  );
}

function ExcerptCard({ e, code, projectId, onChanged }: { e: Excerpt; code?: Code; projectId: string; onChanged: () => void }) {
  const { openProject, setTab, openSource } = useNav();
  const [note, setNote] = useState(e.note);
  const where = e.start >= 0 ? fmtTime(e.start) : e.page > 0 ? `p. ${e.page}` : "";
  const open = () => {
    openProject(projectId, "library");
    setTab("library");
    openSource(e.source_id, e.start >= 0 ? { t: e.start, end: e.end } : { page: e.page });
  };
  return (
    <motion.div layout initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.96 }} transition={spring}
      className="group flex flex-col gap-2 rounded-[16px] border border-hairline bg-[var(--hover)] p-3.5"
      style={{ borderLeft: `3px solid ${code?.color ?? "var(--accent)"}` }}
    >
      <p className="text-[0.9rem] leading-relaxed">“{e.text}”</p>
      <div className="flex items-center gap-2 text-[0.76rem] text-faint">
        {code && <span className="shrink-0 whitespace-nowrap font-semibold" style={{ color: code.color }}>{code.name}</span>}
        <span className="min-w-0 truncate">· {[e.speaker_name, where, e.source_title].filter(Boolean).join(" · ")}</span>
        <div className="ml-auto flex shrink-0 gap-0.5">
          <button onClick={open} className="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-accent hover:bg-[var(--hover)]" title="Open in the transcript">
            Open <ArrowUpRight size={12} />
          </button>
          <button
            onClick={async () => {
              await api.deleteExcerpt(e.id);
              onChanged();
            }}
            className="rounded-md p-1 opacity-0 hover:text-[#ff453a] group-hover:opacity-100"
            title="Remove"
          >
            <Trash2 size={13} />
          </button>
        </div>
      </div>
      <input
        value={note}
        onChange={(ev) => setNote(ev.target.value)}
        onBlur={() => note !== e.note && api.updateExcerpt(e.id, { note })}
        placeholder="Add a memo…"
        className="rounded-[9px] bg-transparent px-1 text-[0.8rem] text-muted outline-none placeholder:text-faint focus:bg-[var(--hover)]"
      />
    </motion.div>
  );
}

function SuggestModal({ open, onClose, projectId, onAdded }: { open: boolean; onClose: () => void; projectId: string; onAdded: () => void }) {
  const suggest = useMutation({ mutationFn: () => api.suggestCodes(projectId) });
  const [added, setAdded] = useState<Set<string>>(new Set());
  const addOne = async (t: { name: string; description: string }) => {
    await api.createCode(projectId, t);
    setAdded((s) => new Set(s).add(t.name));
    onAdded();
  };
  return (
    <Modal open={open} onClose={onClose} title="Suggested themes" width={580}>
      {!suggest.data && !suggest.isPending && (
        <div className="flex flex-col items-start gap-3">
          <p className="text-[0.9rem] text-muted">
            The assistant reads your sources (summaries when available) and proposes candidate themes for your codebook.
            You decide which to keep — nothing is coded automatically.
          </p>
          <Button variant="primary" icon={<Sparkles size={15} />} onClick={() => suggest.mutate()}>Suggest themes</Button>
          {suggest.error && <p className="text-sm text-[#ff453a]">{(suggest.error as Error).message}</p>}
        </div>
      )}
      {suggest.isPending && (
        <div className="flex flex-col gap-2 py-6 text-muted">
          <span className="flex items-center gap-2"><Loader2 size={16} className="animate-spin" /> Reading your sources and looking for recurring themes…</span>
          <ProgressBar />
        </div>
      )}
      {suggest.data && (
        <div className="flex flex-col gap-2">
          {suggest.data.themes.map((t) => (
            <div key={t.name} className="flex items-start gap-3 rounded-[14px] bg-[var(--hover)] p-3">
              <div className="min-w-0 flex-1">
                <div className="font-semibold">{t.name}</div>
                <div className="text-[0.84rem] text-muted">{t.description}</div>
              </div>
              <Button size="sm" variant={added.has(t.name) ? "ghost" : "primary"} disabled={added.has(t.name)} onClick={() => addOne(t)}>
                {added.has(t.name) ? "Added" : "Add"}
              </Button>
            </div>
          ))}
          <div className="mt-2 flex justify-between">
            <Button variant="ghost" size="sm" onClick={() => suggest.mutate()}>Suggest again</Button>
            <Button
              variant="glass"
              size="sm"
              onClick={async () => {
                for (const t of suggest.data!.themes) if (!added.has(t.name)) await addOne(t);
              }}
            >
              Add all
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}

/** Step-by-step explanation of qualitative coding in the app (shown until the first passages are tagged). */
function CodingGuide({ hasThemes, hasExcerpts, onSuggest }: { hasThemes: boolean; hasExcerpts: boolean; onSuggest: () => void }) {
  const { projectId, setTab } = useNav();
  const steps = [
    {
      done: hasThemes,
      title: "1 · Make your themes",
      text: (
        <>
          Themes (codes) are the ideas you look for, e.g. <i>"Trust in teachers"</i>. Type one in the list on the left, or
          let the assistant{" "}
          <button onClick={onSuggest} className="font-medium text-accent hover:underline">suggest themes</button> from your sources.
        </>
      ),
    },
    {
      done: hasExcerpts,
      title: "2 · Tag passages",
      text: (
        <>
          Open an interview in the{" "}
          <button onClick={() => projectId && setTab("library")} className="font-medium text-accent hover:underline">Library</button>,{" "}
          <b>select some text</b> with the mouse, and choose a theme in the little toolbar that appears. The passage gets highlighted in
          the theme's color.
        </>
      ),
    },
    {
      done: hasExcerpts,
      title: "3 · Read the table",
      text: (
        <>
          Each <b>row is a participant</b> (one speaker of one interview), each <b>column a theme</b>. A cell counts how many passages
          from that person you tagged with that theme — darker means more. <b>Click a cell</b> to read those passages below, and
          export everything to Word or Excel (CSV).
        </>
      ),
    },
  ];
  return (
    <div className="mx-4 mb-3 grid grid-cols-3 gap-2.5">
      {steps.map((s) => (
        <div key={s.title} className={clsx("rounded-[14px] border p-3 text-[0.82rem] leading-relaxed", s.done ? "border-[#30d158]/30 bg-[#30d158]/8" : "border-hairline bg-[var(--hover)]")}>
          <div className="mb-1 flex items-center gap-1.5 font-semibold">
            {s.done && <span className="text-[#30d158]">✓</span>}
            {s.title}
          </div>
          <div className="text-muted">{s.text}</div>
        </div>
      ))}
    </div>
  );
}
