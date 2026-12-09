import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { AnimatePresence, motion } from "motion/react";
import {
  AlertTriangle,
  AudioLines,
  FileDown,
  FileText,
  Loader2,
  Mic,
  NotebookText,
  RotateCw,
  Sparkles,
  Trash2,
  UploadCloud,
  Users,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api, type Source } from "../../lib/api";
import { runExport } from "../../lib/exporting";
import { fmtDuration, langName } from "../../lib/format";
import { useNav } from "../../lib/store";
import { Button, Chip, Empty, Glass, ProgressBar, Toggle, fractionFrom, spring } from "../../components/ui";

const ACCEPT = ".mp3,.wav,.m4a,.aac,.flac,.ogg,.oga,.opus,.mp4,.mkv,.mov,.avi,.webm,.m4v,.pdf,.docx,.md,.txt,.html,.pptx";

export function Library({ projectId }: { projectId: string }) {
  const qc = useQueryClient();
  const { data: sources = [], isLoading } = useQuery({ queryKey: ["sources", projectId], queryFn: () => api.sources(projectId) });
  const [dragging, setDragging] = useState(false);
  const [speakers, setSpeakers] = useState<number | undefined>();
  const [transcribe, setTranscribe] = useState(true);
  const [summarize, setSummarize] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const upload = useMutation({
    mutationFn: (files: File[]) => api.upload(projectId, files, { numSpeakers: speakers, transcribe, summarize }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["sources", projectId] }),
  });

  const summarizeAll = useMutation({
    mutationFn: () => api.summarizeAll(projectId),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["sources", projectId] }),
  });

  const onFiles = (list: FileList | null, filterByType = false) => {
    let files = Array.from(list ?? []);
    if (filterByType) {
      const exts = ACCEPT.split(",");
      files = files.filter((f) => exts.some((x) => f.name.toLowerCase().endsWith(x)));
    }
    if (files.length) upload.mutate(files);
  };

  const interviews = sources.filter((s) => s.kind === "interview");
  const articles = sources.filter((s) => s.kind === "article");

  return (
    <div
      className="relative h-full"
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        onFiles(e.dataTransfer.files, true);
      }}
    >
      <Glass className="flex h-full flex-col rounded-[var(--radius-xl)]">
        {/* toolbar: what happens to new files */}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-hairline px-5 py-3">
          <div className="text-[0.86rem] text-muted">
            {interviews.length} interview{interviews.length !== 1 && "s"} · {articles.length} article{articles.length !== 1 && "s"}
          </div>
          <div className="flex-1" />
          <Option label="Transcribe recordings" hint="Turn new audio/video into text with speakers and emotions right away. Off: store them and transcribe later.">
            <Toggle checked={transcribe} onChange={setTranscribe} />
          </Option>
          <Option label="Summarize" hint="Write a summary of each new file once it's ready (reads the whole file).">
            <Toggle checked={summarize} onChange={setSummarize} />
          </Option>
          <label className="flex items-center gap-2 text-[0.82rem] text-muted" title="Number of speakers in new interviews (Auto detects it)">
            <Users size={15} />
            <select
              value={speakers ?? ""}
              onChange={(e) => setSpeakers(e.target.value ? Number(e.target.value) : undefined)}
              className="h-8 rounded-[9px] border border-hairline bg-transparent px-2 text-[0.82rem] text-fg outline-none"
            >
              <option value="">Auto</option>
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <option key={n} value={n}>{n} speakers</option>
              ))}
            </select>
          </label>
          {sources.some((s) => (s.status === "ready" || s.status === "stored") && !["queued", "running", "ready"].includes(s.summary_status || "")) && (
            <Button
              variant="ghost"
              size="sm"
              icon={summarizeAll.isPending ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />}
              onClick={() => summarizeAll.mutate()}
              disabled={summarizeAll.isPending}
              title="Summarize every file in this library that doesn't have a summary yet (runs one after another)."
            >
              Summarize all
            </Button>
          )}
          <Button variant="primary" size="sm" icon={<UploadCloud size={16} />} onClick={() => inputRef.current?.click()}>
            Add files
          </Button>
          <input ref={inputRef} type="file" multiple accept={ACCEPT} hidden onChange={(e) => onFiles(e.target.files)} />
        </div>

        {upload.error && <p className="px-5 pt-3 text-sm text-[#ff453a]">{(upload.error as Error).message}</p>}

        <div className="scroll-y flex-1 p-3">
          {!isLoading && sources.length === 0 ? (
            <Empty
              icon={<UploadCloud size={28} />}
              title="Drop your interviews and articles here"
              text="Audio or video (MP3, WAV, M4A, MP4…) becomes a transcript with speakers and emotions. PDFs and documents are read section by section."
              action={<Button variant="primary" onClick={() => inputRef.current?.click()}>Choose files</Button>}
            />
          ) : (
            <>
              <Group title="Interviews" items={interviews} />
              <Group title="Articles" items={articles} />
            </>
          )}
        </div>
      </Glass>

      <AnimatePresence>
        {dragging && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="pointer-events-none absolute inset-0 z-20 grid place-items-center rounded-[var(--radius-xl)] border-2 border-dashed border-accent bg-[color-mix(in_oklab,var(--accent)_12%,transparent)] backdrop-blur-sm"
          >
            <div className="flex flex-col items-center gap-2 text-accent">
              <UploadCloud size={40} />
              <span className="text-lg font-semibold">Drop to add to this project</span>
              <span className="text-sm opacity-80">
                {transcribe ? "Recordings will be transcribed" : "Recordings will be stored (transcribe later)"}
                {summarize ? " and summarized" : ""}
              </span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function Option({ label, hint, children }: { label: string; hint: string; children: React.ReactNode }) {
  return (
    <label className="flex items-center gap-2 text-[0.82rem] text-muted" title={hint}>
      {label}
      <span className="origin-right scale-[0.8]">{children}</span>
    </label>
  );
}

function Group({ title, items }: { title: string; items: Source[] }) {
  if (!items.length) return null;
  return (
    <div className="mb-3">
      <h3 className="px-3 pt-2 pb-1.5 text-[0.72rem] font-semibold uppercase tracking-wider text-faint">{title}</h3>
      <motion.ul layout className="flex flex-col gap-1">
        <AnimatePresence initial={false}>
          {items.map((s) => (
            <SourceRow key={s.id} s={s} />
          ))}
        </AnimatePresence>
      </motion.ul>
    </div>
  );
}

function SourceRow({ s }: { s: Source }) {
  const openSource = useNav((n) => n.openSource);
  const del = useMutation({ mutationFn: () => api.deleteSource(s.id) });
  const retry = useMutation({ mutationFn: () => api.retrySource(s.id) });
  const transcribe = useMutation({ mutationFn: () => api.transcribe(s.id) });
  const summarize = useMutation({ mutationFn: () => api.summarize(s.id) });
  const ready = s.status === "ready";
  const stored = s.status === "stored";
  const working = s.status === "processing" || s.status === "queued";
  const summarizing = s.summary_status === "queued" || s.summary_status === "running";
  const langs = s.languages ? s.languages.split(",").filter(Boolean) : [];
  const names = Object.keys(JSON.parse(s.speakers_json || "{}")).length;
  const stop = (e: React.MouseEvent) => e.stopPropagation();

  return (
    <motion.li
      layout
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, x: -20 }}
      transition={spring}
      onClick={() => ready && openSource(s.id)}
      className={clsx("group flex items-center gap-3.5 rounded-[14px] px-3 py-2.5", ready && "cursor-pointer hover:bg-[var(--hover)]")}
    >
      <div
        className={clsx(
          "grid size-10 shrink-0 place-items-center rounded-[12px]",
          s.kind === "interview" ? "bg-[#ff375f]/14 text-[#ff375f]" : "bg-[#0a84ff]/14 text-[#0a84ff]",
          stored && "opacity-60",
        )}
      >
        {s.kind === "interview" ? <Mic size={18} /> : <FileText size={18} />}
      </div>

      <div className="min-w-0 flex-1">
        <div className="truncate font-medium">{s.title}</div>
        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[0.8rem] text-muted">
          {s.status === "processing" && <span className="shimmer font-medium">{s.stage || "Processing"}…</span>}
          {s.status === "queued" && <span>Waiting in queue…</span>}
          {stored && <span>Stored — not transcribed yet</span>}
          {s.status === "error" && (
            <span className="flex items-center gap-1 truncate text-[#ff453a]" title={s.error}>
              <AlertTriangle size={13} /> {s.error || "Failed"}
            </span>
          )}
          {ready && (
            <>
              {s.kind === "interview" ? <span>{fmtDuration(s.duration)}</span> : s.pages ? <span>{s.pages} pages</span> : null}
              {langs.map((l) => (
                <Chip key={l}>{langName(l)}</Chip>
              ))}
              {names > 0 && <Chip>{names} named speaker{names > 1 && "s"}</Chip>}
            </>
          )}
          {summarizing && (
            <span className="flex items-center gap-1 text-accent">
              <Loader2 size={12} className="animate-spin" />
              {s.summary_status === "running" && s.stage ? s.stage : working || stored ? "Summary after processing" : "Summary queued"}
            </span>
          )}
          {s.summary_status === "error" && <span className="text-[#ff9f0a]">Summary failed</span>}
        </div>
        {/* one progress bar per operation: transcription/reading, summary, speaker analysis */}
        {working && <ProgressBar value={s.status === "queued" ? null : s.progress} label={s.status === "queued" ? "queued" : undefined} className="mt-1.5 max-w-[460px]" />}
        {summarizing && s.summary_status === "running" && (
          <ProgressBar value={fractionFrom(s.stage)} className="mt-1.5 max-w-[460px]" />
        )}
        {ready && !summarizing && !!s.stage && (
          <div className="mt-1.5 max-w-[460px]">
            <ProgressBar value={s.progress < 1 ? s.progress : null} />
            <span className="text-[0.74rem] text-accent">{s.stage}…</span>
          </div>
        )}
      </div>

      {/* actions */}
      <div className="flex items-center gap-1" onClick={stop}>
        {stored && (
          <Button size="sm" variant="primary" icon={<AudioLines size={14} />} onClick={() => transcribe.mutate()} disabled={transcribe.isPending}>
            Transcribe
          </Button>
        )}
        {ready && s.summary_status === "ready" && (
          <Button size="sm" variant="ghost" icon={<NotebookText size={14} />} onClick={() => openSource(s.id, { view: "summary" })}>
            Summary
          </Button>
        )}
        {(ready || stored) && !summarizing && s.summary_status !== "ready" && (
          <Button size="sm" variant="ghost" icon={<Sparkles size={14} />} onClick={() => summarize.mutate()} disabled={summarize.isPending}>
            Summarize
          </Button>
        )}
        {ready && <ExportMenu s={s} />}
        {s.status === "error" && (
          <button onClick={() => retry.mutate()} className="press rounded-lg p-2 text-muted hover:text-fg" title="Retry">
            <RotateCw size={16} />
          </button>
        )}
      </div>

      <button
        onClick={(e) => {
          e.stopPropagation();
          if (confirm(`Delete "${s.title}" from this project?`)) del.mutate();
        }}
        className="press rounded-lg p-2 text-faint opacity-0 transition-opacity hover:text-[#ff453a] group-hover:opacity-100"
        title="Delete"
      >
        <Trash2 size={16} />
      </button>
    </motion.li>
  );
}

export function ExportMenu({ s }: { s: Source }) {
  const [rect, setRect] = useState<DOMRect | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!rect) return;
    const close = (e: MouseEvent) => {
      if (!menu.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setRect(null);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setRect(null);
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", esc);
    window.addEventListener("resize", () => setRect(null), { once: true });
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", esc);
    };
  }, [rect]);

  const items: { label: string; hint: string; run: () => void; show: boolean }[] = [
    { label: "Transcript", hint: "Word (.docx)", run: () => runExport(() => api.exportSource(s.id, "docx")), show: s.kind === "interview" },
    { label: "Subtitles", hint: "SRT", run: () => runExport(() => api.exportSource(s.id, "srt")), show: s.kind === "interview" },
    { label: "Summary", hint: "Word (.docx)", run: () => runExport(() => api.exportSource(s.id, "summary")), show: !!s.summary },
  ];
  const visible = items.filter((i) => i.show);
  if (!visible.length) return null;
  const W = 230;

  return (
    <>
      <button
        ref={btn}
        onClick={(e) => {
          e.stopPropagation();
          setRect(rect ? null : e.currentTarget.getBoundingClientRect());
        }}
        className={clsx("press rounded-lg p-2 text-muted hover:bg-[var(--hover)] hover:text-fg", rect && "bg-[var(--hover)] text-fg")}
        title="Export"
      >
        <FileDown size={16} />
      </button>
      {createPortal(
        <AnimatePresence>
          {rect && (
            <motion.div
              ref={menu}
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.14, ease: "easeOut" }}
              style={{ position: "fixed", top: rect.bottom + 6, left: Math.max(8, Math.min(rect.right - W, window.innerWidth - W - 8)), width: W }}
              className="glass glass-strong z-[70] rounded-[14px] p-1.5 shadow-[0_18px_50px_-18px_rgb(0_0_0/0.6)]"
            >
              <div className="px-2.5 pt-1 pb-1.5 text-[0.7rem] font-semibold uppercase tracking-wider text-faint">Export</div>
              {visible.map((i) => (
                <button
                  key={i.label}
                  onClick={(e) => {
                    e.stopPropagation();
                    setRect(null);
                    i.run();
                  }}
                  className="flex w-full items-center justify-between rounded-[10px] px-2.5 py-2 text-left text-[0.86rem] hover:bg-[var(--hover)]"
                >
                  {i.label}
                  <span className="text-[0.76rem] text-faint">{i.hint}</span>
                </button>
              ))}
            </motion.div>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </>
  );
}
