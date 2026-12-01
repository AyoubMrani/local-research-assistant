import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { AnimatePresence, motion } from "motion/react";
import { AlertTriangle, FileText, Mic, RotateCw, Trash2, UploadCloud, Users } from "lucide-react";
import { useRef, useState } from "react";
import { api, type Source } from "../../lib/api";
import { fmtDuration, langName } from "../../lib/format";
import { useNav } from "../../lib/store";
import { Button, Chip, Empty, Glass, ProgressRing, spring } from "../../components/ui";

const ACCEPT = ".mp3,.wav,.m4a,.aac,.flac,.ogg,.oga,.opus,.mp4,.mkv,.mov,.avi,.webm,.m4v,.pdf,.docx,.md,.txt,.html,.pptx";

export function Library({ projectId }: { projectId: string }) {
  const qc = useQueryClient();
  const { data: sources = [], isLoading } = useQuery({ queryKey: ["sources", projectId], queryFn: () => api.sources(projectId) });
  const [dragging, setDragging] = useState(false);
  const [speakers, setSpeakers] = useState<number | undefined>();
  const inputRef = useRef<HTMLInputElement>(null);

  const upload = useMutation({
    mutationFn: (files: File[]) => api.upload(projectId, files, speakers),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["sources", projectId] }),
  });

  const onFiles = (list: FileList | null) => {
    const files = Array.from(list ?? []);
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
        onFiles(e.dataTransfer.files);
      }}
    >
      <Glass className="flex h-full flex-col rounded-[var(--radius-xl)]">
        {/* toolbar */}
        <div className="flex items-center gap-3 border-b border-hairline px-5 py-3.5">
          <div className="flex-1 text-[0.86rem] text-muted">
            {interviews.length} interview{interviews.length !== 1 && "s"} · {articles.length} article{articles.length !== 1 && "s"}
          </div>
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

      {/* drag overlay */}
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
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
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
  const ready = s.status === "ready";
  const langs = s.languages ? s.languages.split(",").filter(Boolean) : [];
  const names = Object.keys(JSON.parse(s.speakers_json || "{}")).length;

  return (
    <motion.li
      layout
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, x: -20 }}
      transition={spring}
      onClick={() => ready && openSource(s.id)}
      className={clsx(
        "group flex items-center gap-3.5 rounded-[14px] px-3 py-2.5",
        ready && "cursor-pointer hover:bg-[var(--hover)]",
      )}
    >
      <div
        className={clsx(
          "grid size-10 shrink-0 place-items-center rounded-[12px]",
          s.kind === "interview" ? "bg-[#ff375f]/14 text-[#ff375f]" : "bg-[#0a84ff]/14 text-[#0a84ff]",
        )}
      >
        {s.kind === "interview" ? <Mic size={18} /> : <FileText size={18} />}
      </div>

      <div className="min-w-0 flex-1">
        <div className="truncate font-medium">{s.title}</div>
        <div className="mt-0.5 flex items-center gap-2 text-[0.8rem] text-muted">
          {s.status === "processing" && <span className="shimmer font-medium">{s.stage || "Processing"}…</span>}
          {s.status === "queued" && <span>Waiting in queue…</span>}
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
        </div>
      </div>

      {(s.status === "processing" || s.status === "queued") && (
        <div className="flex items-center gap-2">
          <span className="text-[0.8rem] tabular-nums text-faint">{Math.round(s.progress * 100)}%</span>
          <ProgressRing value={s.progress} />
        </div>
      )}
      {s.status === "error" && (
        <button onClick={(e) => { e.stopPropagation(); retry.mutate(); }} className="press rounded-lg p-2 text-muted hover:text-fg" title="Retry">
          <RotateCw size={16} />
        </button>
      )}
      <button
        onClick={(e) => {
          e.stopPropagation();
          if (confirm(`Delete “${s.title}” from this project?`)) del.mutate();
        }}
        className="press rounded-lg p-2 text-faint opacity-0 transition-opacity hover:text-[#ff453a] group-hover:opacity-100"
        title="Delete"
      >
        <Trash2 size={16} />
      </button>
    </motion.li>
  );
}
