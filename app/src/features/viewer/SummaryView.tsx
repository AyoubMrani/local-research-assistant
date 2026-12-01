import { Loader2, RefreshCw, Sparkles } from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { api, type Source } from "../../lib/api";
import { Button, Empty, ProgressBar, fractionFrom } from "../../components/ui";

const TS = /\[(\d{1,2}:\d{2}(?::\d{2})?)\]/g;
const PAGE = /\(p\.\s?(\d+)\)/g;

function toSeconds(ts: string): number {
  return ts.split(":").map(Number).reduce((acc, v) => acc * 60 + v, 0);
}

/** Summary of a whole source. Timestamps jump to that moment; (p. N) opens that page. */
export function SummaryView({ src, onTime, onPage, activePage }: { src: Source; onTime: (t: number) => void; onPage: (p: number) => void; activePage?: number }) {
  const running = src.summary_status === "queued" || src.summary_status === "running";

  if (!src.summary) {
    return (
      <Empty
        icon={running ? <Loader2 size={26} className="animate-spin" /> : <Sparkles size={26} />}
        title={running ? "Writing the summary…" : "No summary yet"}
        text={
          running
            ? `${src.stage || "Reading the whole source"}. Long sources are read part by part so nothing is skipped.`
            : `The assistant reads the whole ${src.kind === "interview" ? "interview" : "document"} and writes an overview, key themes, quotes${src.kind === "interview" ? ", emotional moments" : ", figures and recommendations"} — with ${src.kind === "interview" ? "timestamps" : "page numbers"} you can click.`
        }
        action={
          running ? (
            <ProgressBar value={fractionFrom(src.stage)} className="w-[320px]" />
          ) : (
            <Button variant="primary" icon={<Sparkles size={15} />} onClick={() => api.summarize(src.id)}>Summarize</Button>
          )
        }
      />
    );
  }

  // Turn "[00:12:34]" and "(p. 12)" into links the markdown renderer can intercept.
  const md = src.summary
    .replace(TS, (_, ts: string) => `[⏱ ${ts}](#t=${toSeconds(ts)})`)
    .replace(PAGE, (_, p: string) => `[p. ${p}](#p=${p})`);

  return (
    <div className="scroll-y h-full px-7 py-5">
      <div className="mb-3 flex items-center justify-between">
        <span className="text-[0.74rem] text-faint">Written by the local assistant from the whole {src.kind}. Click a {src.kind === "interview" ? "timestamp" : "page"} to check it.</span>
        <Button size="sm" variant="ghost" icon={running ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />} disabled={running} onClick={() => api.summarize(src.id, true)}>
          {running ? src.stage || "Rewriting…" : "Rewrite"}
        </Button>
      </div>
      <div className="prose-chat max-w-[760px]">
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          components={{
            a: ({ href, children }) => {
              if (href?.startsWith("#t=")) {
                return (
                  <button onClick={() => onTime(Number(href.slice(3)))} className="mx-0.5 rounded-full bg-[color-mix(in_oklab,var(--accent)_15%,transparent)] px-1.5 text-[0.8em] font-semibold tabular-nums text-accent hover:bg-accent hover:text-white">
                    {children}
                  </button>
                );
              }
              if (href?.startsWith("#p=")) {
                const pg = Number(href.slice(3));
                return (
                  <button
                    onClick={() => onPage(pg)}
                    title="Show this page next to the summary"
                    className={`mx-0.5 rounded-full px-1.5 text-[0.8em] font-semibold ${pg === activePage ? "bg-[#0a84ff] text-white" : "bg-[color-mix(in_oklab,#0a84ff_15%,transparent)] text-[#0a84ff] hover:bg-[#0a84ff] hover:text-white"}`}
                  >
                    {children}
                  </button>
                );
              }
              return <a href={href} target="_blank" rel="noreferrer" className="text-accent underline">{children}</a>;
            },
            table: ({ children }) => (
              <div className="table-wrap">
                <table>{children}</table>
              </div>
            ),
          }}
        >
          {md}
        </ReactMarkdown>
      </div>
    </div>
  );
}
