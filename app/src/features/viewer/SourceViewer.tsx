import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, X } from "lucide-react";
import { api } from "../../lib/api";
import type { OpenSource } from "../../lib/store";
import { Glass, IconButton } from "../../components/ui";
import { TranscriptView } from "./TranscriptView";

export function SourceViewer({ at, onClose, compact }: { at: OpenSource; onClose: () => void; compact?: boolean }) {
  const { data: src } = useQuery({ queryKey: ["source", at.id], queryFn: () => fetch(`/api/sources/${at.id}`).then((r) => r.json()) });

  return (
    <Glass className="flex h-full flex-col overflow-hidden rounded-[var(--radius-xl)]">
      <div className="flex items-center gap-2 border-b border-hairline px-3 py-2.5">
        <IconButton label={compact ? "Close" : "Back to library"} onClick={onClose}>
          {compact ? <X size={18} /> : <ArrowLeft size={18} />}
        </IconButton>
        <div className="min-w-0 flex-1 truncate font-semibold tracking-tight">{src?.title ?? ""}</div>
      </div>
      <div className="min-h-0 flex-1">
        {src?.kind === "interview" && <TranscriptView sourceId={at.id} seekTo={at.t} seekKey={at.key} compact={compact} />}
        {src?.kind === "article" && (
          <iframe key={at.key} title={src.title} src={api.fileUrl(at.id, at.page)} className="h-full w-full border-0 bg-white" />
        )}
      </div>
    </Glass>
  );
}
