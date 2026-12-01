import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { AnimatePresence, motion } from "motion/react";
import { ArrowLeft, ChevronDown, FileText, Mic, NotebookText, Quote, Sparkles, X } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import type { OpenSource } from "../../lib/store";
import { Glass, IconButton, Segmented } from "../../components/ui";
import { ExportMenu } from "../library/Library";
import { SummaryView } from "./SummaryView";
import { type SeekTarget, TranscriptView } from "./TranscriptView";

export function SourceViewer({ at, onClose, compact, projectId }: { at: OpenSource; onClose: () => void; compact?: boolean; projectId: string }) {
  const { data: src } = useQuery({ queryKey: ["source", at.id], queryFn: () => api.source(at.id), refetchInterval: (q) => {
    const s = q.state.data;
    return s && (s.summary_status === "queued" || s.summary_status === "running") ? 2000 : false;
  } });
  const [view, setView] = useState<"main" | "summary">(at.view ?? "main");
  const [target, setTarget] = useState<SeekTarget | undefined>(at.t != null ? { t: at.t, end: at.end, key: at.key } : undefined);
  const [page, setPage] = useState<number | undefined>(at.page);
  const [quoteOpen, setQuoteOpen] = useState(true);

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
          <SummaryView
            src={src}
            onTime={(t) => {
              setView("main");
              setTarget({ t, key: Date.now() });
            }}
            onPage={(p) => {
              setView("main");
              setPage(p);
            }}
          />
        )}
        {src && view === "main" && isInterview && (
          <TranscriptView sourceId={at.id} projectId={projectId} target={target} compact={compact} />
        )}
        {src && view === "main" && !isInterview && (
          <iframe key={`${at.id}-${page}`} title={src.title} src={api.fileUrl(at.id, page)} className="h-full w-full border-0 bg-white" />
        )}
      </div>
    </Glass>
  );
}
