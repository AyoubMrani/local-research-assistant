import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { AnimatePresence, motion } from "motion/react";
import { ArrowLeft, ChevronDown, FileText, Maximize2, Mic, NotebookText, Quote, Sparkles, X } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import type { OpenSource } from "../../lib/store";
import { Glass, IconButton, Segmented } from "../../components/ui";
import { ExportMenu } from "../library/Library";
import { SummaryView } from "./SummaryView";
import { type SeekTarget, TranscriptView } from "./TranscriptView";

const VIDEO_EXT = /\.(mp4|mkv|mov|avi|webm|m4v|wmv|flv|mpe?g)$/i;

export function SourceViewer({ at, onClose, compact, projectId }: { at: OpenSource; onClose: () => void; compact?: boolean; projectId: string }) {
  const { data: src } = useQuery({ queryKey: ["source", at.id], queryFn: () => api.source(at.id), refetchInterval: (q) => {
    const s = q.state.data;
    return s && (s.summary_status === "queued" || s.summary_status === "running") ? 2000 : false;
  } });
  const [view, setView] = useState<"main" | "summary">(at.view ?? "main");
  const [target, setTarget] = useState<SeekTarget | undefined>(at.t != null ? { t: at.t, end: at.end, key: at.key } : undefined);
  const [page, setPage] = useState<number | undefined>(at.page);
  const [quoteOpen, setQuoteOpen] = useState(true);
  const [sidePage, setSidePage] = useState<number | null>(null);

  // a new citation clicked while the viewer is already open
  useEffect(() => {
    setView(at.view ?? "main");
    if (at.t != null) setTarget({ t: at.t, end: at.end, key: at.key });
    if (at.page != null) setPage(at.page);
    setQuoteOpen(true);
  }, [at.key]); // eslint-disable-line react-hooks/exhaustive-deps

  const isInterview = src?.kind === "interview";
  const quote = view === "main" && !isInterview && at.quote ? at.quote : undefined;

  return (
    <Glass className="flex h-full flex-col overflow-hidden rounded-[var(--radius-xl)]">
      <div className="flex items-center gap-2 border-b border-hairline px-3 py-2.5">
        <IconButton label={compact ? "Close" : "Back to library"} onClick={onClose}>
          {compact ? <X size={18} /> : <ArrowLeft size={18} />}
        </IconButton>
        <span className={clsx("shrink-0", isInterview ? "text-[#ff375f]" : "text-[#0a84ff]")}>
          {isInterview ? <Mic size={16} /> : <FileText size={16} />}
        </span>
        <div className="min-w-0 flex-1 truncate font-semibold tracking-tight">{src?.title ?? ""}</div>
        {src && (
          <>
            <Segmented
              layoutId={`viewer-tab-${compact ? "c" : "f"}`}
              size="sm"
              value={view}
              onChange={setView}
              options={[
                { value: "main", label: isInterview ? <><Mic size={13} /> Transcript</> : <><FileText size={13} /> Document</> },
                {
                  value: "summary",
                  label: <>{src.summary_status === "ready" ? <NotebookText size={13} /> : <Sparkles size={13} />} Summary</>,
                },
              ]}
            />
            <ExportMenu s={src} />
          </>
        )}
      </div>

      {/* for documents: the exact passage the assistant cited (a PDF page can't be highlighted directly) */}
      <AnimatePresence>
        {quote && (
          <motion.div initial={{ height: 0 }} animate={{ height: "auto" }} exit={{ height: 0 }} className="overflow-hidden border-b border-hairline bg-[color-mix(in_oklab,#ffd60a_9%,transparent)]">
            <button onClick={() => setQuoteOpen(!quoteOpen)} className="flex w-full items-center gap-2 px-4 py-2 text-left text-[0.8rem] font-semibold">
              <Quote size={13} className="text-[#e0b400]" />
              Cited passage{page && page > 0 ? ` · page ${page}` : ""}
              <ChevronDown size={14} className={clsx("ml-auto text-faint transition-transform", quoteOpen && "rotate-180")} />
            </button>
            {quoteOpen && <p className="scroll-y max-h-[150px] px-4 pb-3 text-[0.84rem] leading-relaxed whitespace-pre-line">{quote}</p>}
          </motion.div>
        )}
      </AnimatePresence>

      <div className="min-h-0 flex-1">
        {src && view === "summary" && (
          <div className="flex h-full">
            <div className="min-w-0 flex-1">
              <SummaryView
                src={src}
                activePage={isInterview ? undefined : sidePage ?? undefined}
                onTime={(t) => {
                  setView("main");
                  setTarget({ t, key: Date.now() });
                }}
                onPage={(p) => setSidePage(p)}
              />
            </div>
            {/* documents: a page number in the summary opens that page here, on the right of the summary */}
            <AnimatePresence initial={false}>
              {!isInterview && sidePage != null && (
                <motion.div
                  initial={{ width: 0, opacity: 0 }}
                  animate={{ width: "50%", opacity: 1 }}
                  exit={{ width: 0, opacity: 0 }}
                  transition={{ type: "spring", stiffness: 380, damping: 36 }}
                  className="flex min-w-0 shrink-0 flex-col overflow-hidden border-l border-hairline"
                >
                  <div className="flex items-center gap-2 border-b border-hairline px-3 py-2">
                    <FileText size={14} className="text-[#0a84ff]" />
                    <span className="flex-1 truncate text-[0.84rem] font-semibold">Page {sidePage}</span>
                    <button
                      onClick={() => {
                        setPage(sidePage);
                        setView("main");
                      }}
                      className="press flex items-center gap-1.5 rounded-[9px] px-2.5 py-1 text-[0.8rem] font-medium text-accent hover:bg-[var(--hover)]"
                      title="Open the whole document at this page"
                    >
                      <Maximize2 size={13} /> Open in Document
                    </button>
                    <IconButton label="Close page" onClick={() => setSidePage(null)}>
                      <X size={16} />
                    </IconButton>
                  </div>
                  <iframe key={`side-${sidePage}`} title={`Page ${sidePage}`} src={api.fileUrl(at.id, sidePage)} className="min-h-0 w-full flex-1 border-0 bg-white" />
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )}
        {src && view === "main" && isInterview && (
          <TranscriptView
            sourceId={at.id}
            projectId={projectId}
            target={target}
            compact={compact}
            video={VIDEO_EXT.test(src.filename)}
          />
        )}
        {src && view === "main" && !isInterview && (
          <iframe key={`${at.id}-${page}`} title={src.title} src={api.fileUrl(at.id, page)} className="h-full w-full border-0 bg-white" />
        )}
      </div>
    </Glass>
  );
}
