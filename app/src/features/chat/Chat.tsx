import { useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { AnimatePresence, motion } from "motion/react";
import { ArrowDown, ArrowUp, BookText, Brain, ChevronDown, Gauge, Check, ExternalLink, FileText, Globe, Mic, NotebookPen, PanelLeftOpen, Search, ShieldAlert, ShieldCheck, Sparkles, Square, SquarePen } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api, type Checks, type Citation, type Conversation, type Message, streamChat } from "../../lib/api";
import { useNav, useSettings } from "../../lib/store";
import { openExternal } from "../../lib/desktop";
import { Glass, ProgressBar, fractionFrom, spring } from "../../components/ui";
import { Markdown } from "../../components/Markdown";
import { CitePill, citeLabel } from "./CitationHover";
import { ConversationList } from "./ConversationList";

const SUGGESTIONS = [
  "Summarise the main themes across all sources",
  "What emotions come up in the interviews, and when?",
  "Compare what the articles recommend",
  "Find quotes about consent",
];

type Pending = {
  cid: string;
  question: string;
  status: string;
  answer: string;
  sources: Citation[];
  checks?: Checks;
  query?: string;
  memoryUsed?: string[];
  reasoning?: string;
};

export function Chat({ projectId }: { projectId: string }) {
  const qc = useQueryClient();
  const { conversationId: cid, openConversation } = useNav();
  const convCollapsed = useSettings((s) => s.conversationsCollapsed);
  const setSettings = useSettings((s) => s.set);
  const { data: convs, isSuccess: convsLoaded } = useQuery({
    queryKey: ["conversations", projectId],
    queryFn: () => api.conversations(projectId),
  });
  const { data: messages = [] } = useQuery({
    queryKey: ["messages", cid],
    queryFn: () => api.messages(cid!),
    enabled: !!cid,
  });
  const [input, setInput] = useState("");
  const [think, setThink] = useState(false);
  const [assist, setAssist] = useState(false);
  const [web, setWeb] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const [error, setError] = useState("");
  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);

  // Open the most recent conversation when none (or a deleted one) is selected.
  useEffect(() => {
    if (!convsLoaded || !convs) return;
    if (cid && convs.some((c) => c.id === cid)) return;
    if (cid && pending?.cid === cid) return; // just created; list not refreshed yet
    openConversation(convs[0]?.id ?? null);
  }, [convsLoaded, convs, cid, openConversation, pending?.cid]);

  // Follow the answer while it streams ONLY if the user is at the bottom; scrolling up stops it,
  // and a "Jump to latest" button brings it back.
  const scrollRef = useRef<HTMLDivElement>(null);
  const [atBottom, setAtBottom] = useState(true);
  const atBottomRef = useRef(true);
  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
    atBottomRef.current = near;
    setAtBottom(near);
  };
  const toBottom = (smooth = false) => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: smooth ? "smooth" : "auto" });
  };
  useEffect(() => {
    if (atBottomRef.current) toBottom();
  }, [messages.length, pending?.answer, pending?.status, pending?.reasoning]);
  useEffect(() => {
    atBottomRef.current = true;
    setAtBottom(true);
    requestAnimationFrame(() => toBottom());
  }, [cid]);

  const addToList = (c: Conversation) =>
    qc.setQueryData<Conversation[]>(["conversations", projectId], (old) => [c, ...(old ?? [])]);

  const newChat = async () => {
    const current = convs?.find((c) => c.id === cid);
    if (current && current.messages === 0) return taRef.current?.focus(); // already on an empty chat
    const c = await api.createConversation(projectId);
    addToList(c);
    openConversation(c.id);
    setTimeout(() => taRef.current?.focus(), 50);
  };

  const send = async (q: string) => {
    const question = q.trim();
    if (!question || pending) return;
    setInput("");
    setError("");
    if (taRef.current) taRef.current.style.height = "auto";
    let id = cid;
    if (!id) {
      const c = await api.createConversation(projectId);
      addToList(c);
      id = c.id;
      openConversation(id);
    }
    const ac = new AbortController();
    abortRef.current = ac;
    let p: Pending = { cid: id, question, status: "Thinking…", answer: "", sources: [], reasoning: "" };
    setPending(p);
    atBottomRef.current = true; // sending a question always follows the new answer
    setAtBottom(true);
    try {
      await streamChat(
        id,
        { question, think, assist, web },
        {
          status: (status) => setPending((p = { ...p, status })),
          sources: (sources) => setPending((p = { ...p, sources, status: "Writing…" })),
          token: (t) => setPending((p = { ...p, answer: p.answer + t })),
          reasoning: (t) => setPending((p = { ...p, reasoning: (p.reasoning ?? "") + t })),
          query: (query) => setPending((p = { ...p, query })),
          memoryUsed: (memoryUsed) => setPending((p = { ...p, memoryUsed })),
          checks: ({ content, ...checks }) => setPending((p = { ...p, answer: content, checks, status: "" })),
          title: (title) =>
            qc.setQueryData<Conversation[]>(["conversations", projectId], (old) =>
              old?.map((c) => (c.id === id ? { ...c, title } : c)),
            ),
        },
        ac.signal,
      );
    } catch (e) {
      if ((e as Error).name !== "AbortError") setError((e as Error).message);
    } finally {
      await qc.invalidateQueries({ queryKey: ["messages", id] });
      qc.invalidateQueries({ queryKey: ["conversations", projectId] });
      setPending(null);
      abortRef.current = null;
    }
  };

  const shown = pending && pending.cid === cid ? pending : null;
  const empty = messages.length === 0 && !shown;

  return (
    <div className="flex h-full gap-4">
      <AnimatePresence initial={false}>
        {!convCollapsed && (
          <motion.div
            initial={{ width: 0, opacity: 0 }}
            animate={{ width: 264, opacity: 1 }}
            exit={{ width: 0, opacity: 0 }}
            transition={spring}
            className="flex shrink-0 overflow-hidden"
          >
            <ConversationList projectId={projectId} convs={convs ?? []} activeId={cid} busyId={pending?.cid} onNew={newChat} />
          </motion.div>
        )}
      </AnimatePresence>
      {convCollapsed && (
        <div className="flex flex-col gap-1.5">
          <button
            onClick={() => setSettings({ conversationsCollapsed: false })}
            className="glass press grid size-10 place-items-center rounded-[13px] text-muted hover:text-fg"
            title="Show conversations"
          >
            <PanelLeftOpen size={17} />
          </button>
          <button onClick={newChat} className="glass press grid size-10 place-items-center rounded-[13px] text-accent" title="New chat">
            <SquarePen size={16} />
          </button>
        </div>
      )}
    <div className="relative flex min-w-0 flex-1 flex-col">
      <GpuNotice />
      <div
        ref={scrollRef}
        onScroll={onScroll}
        className="scroll-y flex-1"
        style={{ maskImage: "linear-gradient(to bottom, black calc(100% - 170px), transparent calc(100% - 50px))" }}
      >
        <div className="mx-auto flex max-w-[820px] flex-col gap-6 px-4 pt-2 pb-40">
          {empty && <Welcome onPick={send} />}
          {messages.map((m) => (m.role === "user" ? <UserBubble key={m.id} text={m.content} /> : <Answer key={m.id} m={m} />))}
          {shown && (
            <>
              <UserBubble text={shown.question} />
              <Answer
                m={{ id: "pending", role: "assistant", content: shown.answer, sources: shown.sources, checks: shown.checks, created_at: 0 }}
                status={shown.answer && shown.status !== "Checking citations…" ? undefined : shown.status}
                query={shown.query}
                memoryUsed={shown.memoryUsed}
                reasoning={shown.reasoning}
                streaming={!shown.checks}
              />
            </>
          )}
          {error && <p className="text-sm text-[#ff453a]">{error}</p>}
          <div ref={endRef} />
        </div>
      </div>

      <AnimatePresence>
        {!atBottom && (
          <motion.button
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            onClick={() => {
              atBottomRef.current = true;
              setAtBottom(true);
              toBottom(true);
            }}
            className="glass glass-strong press absolute bottom-28 left-1/2 z-10 flex -translate-x-1/2 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[0.82rem] font-medium"
          >
            <ArrowDown size={14} /> {pending ? "Follow the answer" : "Jump to latest"}
          </motion.button>
        )}
      </AnimatePresence>

      {/* floating composer */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 px-4 pb-2">
        <Glass strong className="pointer-events-auto mx-auto max-w-[820px] rounded-[24px] p-2">
          <form
            className="flex items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              send(input);
            }}
          >
            <textarea
              ref={taRef}
              value={input}
              onChange={(e) => {
                setInput(e.target.value);
                e.target.style.height = "auto";
                e.target.style.height = Math.min(e.target.scrollHeight, 180) + "px";
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  send(input);
                }
              }}
              rows={1}
              placeholder="Ask about your interviews and articles…"
              className="max-h-[180px] min-h-[44px] flex-1 resize-none bg-transparent px-3 py-2.5 text-[0.98rem] outline-none placeholder:text-faint"
            />
            <button
              type="button"
              onClick={() => setAssist(!assist)}
              title={
                assist
                  ? "General knowledge is ON: the assistant can also answer from its own knowledge (e.g. write code, explain a concept), and still cites your sources when relevant."
                  : "Sources only: the assistant answers strictly from this project's sources. Turn on to also allow general knowledge."
              }
              className={clsx(
                "press flex h-10 items-center gap-1.5 rounded-full px-3 text-[0.82rem] font-medium",
                assist ? "bg-[color-mix(in_oklab,var(--accent)_18%,transparent)] text-accent" : "text-muted hover:bg-[var(--hover)]",
              )}
            >
              {assist ? <Sparkles size={16} /> : <BookText size={16} />} {assist ? "General" : "Sources"}
            </button>
            <button
              type="button"
              onClick={() => setWeb(!web)}
              title={
                web
                  ? "Web search is ON: the assistant searches online (research databases, plus the general web if you add a key) and answers from sources you can open. Your search query leaves this computer."
                  : "Search online for documents and papers on your topic, and answer from them (with links). Off by default — turning it on sends your query to the internet."
              }
              className={clsx(
                "press flex h-10 items-center gap-1.5 rounded-full px-3 text-[0.82rem] font-medium",
                web ? "bg-[color-mix(in_oklab,var(--accent)_18%,transparent)] text-accent" : "text-muted hover:bg-[var(--hover)]",
              )}
            >
              <Globe size={16} /> Web
            </button>
            <button
              type="button"
              onClick={() => setThink(!think)}
              title="Deep reasoning: slower, more careful answers"
              className={clsx(
                "press flex h-10 items-center gap-1.5 rounded-full px-3 text-[0.82rem] font-medium",
                think ? "bg-[color-mix(in_oklab,var(--accent)_18%,transparent)] text-accent" : "text-muted hover:bg-[var(--hover)]",
              )}
            >
              <Brain size={16} /> Deep
            </button>
            {pending ? (
              <button type="button" onClick={() => abortRef.current?.abort()} className="press grid size-10 place-items-center rounded-full bg-fg text-[var(--bg)]" aria-label="Stop">
                <Square size={14} fill="currentColor" />
              </button>
            ) : (
              <button type="submit" disabled={!input.trim()} className="press grid size-10 place-items-center rounded-full bg-accent text-white shadow-[0_6px_18px_-6px_var(--accent)] disabled:opacity-30" aria-label="Send">
                <ArrowUp size={19} />
              </button>
            )}
          </form>
        </Glass>
        <p className="pointer-events-auto mx-auto max-w-[820px] px-3 pt-1.5 text-[0.72rem] text-faint">
          {web
            ? "Web search is on — your query goes to the internet and answers come from online documents and pages (open them from the citations). The model still runs on this computer."
            : assist
            ? "General knowledge is on — the assistant may answer beyond your sources. It still cites them when relevant. Runs fully on this computer."
            : "Answers come only from this project's sources and run fully on this computer."}
        </p>
      </div>
    </div>
    </div>
  );
}

function Welcome({ onPick }: { onPick: (q: string) => void }) {
  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={spring} className="flex flex-col items-center pt-[10vh] text-center">
      <div className="mb-4 grid size-14 place-items-center rounded-[18px] bg-accent text-white shadow-[0_10px_30px_-8px_var(--accent),inset_0_1px_0_rgb(255_255_255/0.35)]">
        <Sparkles size={26} />
      </div>
      <h2 className="text-[1.6rem] font-bold tracking-[-0.025em]">What would you like to know?</h2>
      <p className="mt-1 max-w-md text-muted">I answer from your interviews and articles, and cite every source so you can check it.</p>
      <div className="mt-7 grid w-full max-w-[640px] grid-cols-2 gap-2.5">
        {SUGGESTIONS.map((s) => (
          <button key={s} onClick={() => onPick(s)} className="glass press rounded-[16px] px-4 py-3 text-left text-[0.88rem] text-muted hover:text-fg">
            {s}
          </button>
        ))}
      </div>
    </motion.div>
  );
}

function UserBubble({ text }: { text: string }) {
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={spring} className="flex justify-end">
      <div className="glass glass-tint max-w-[80%] rounded-[20px] rounded-br-[6px] px-4 py-2.5 whitespace-pre-wrap">{text}</div>
    </motion.div>
  );
}

/** Turn "[3]" / "[1][4]" / "[2, 5]" in the answer into clickable citation pills. */
function withCitationLinks(md: string): string {
  return md.replace(/\[(\d+(?:\s*,\s*\d+)*)\]/g, (_, nums: string) =>
    nums.split(",").map((n) => `[${n.trim()}](#cite-${n.trim()})`).join(""),
  );
}

function Answer({
  m,
  status,
  streaming,
  query: liveQuery,
  memoryUsed: liveMemory,
  reasoning,
}: {
  m: Message;
  status?: string;
  streaming?: boolean;
  query?: string;
  memoryUsed?: string[];
  reasoning?: string;
}) {
  const openSource = useNav((s) => s.openSource);
  const [showSources, setShowSources] = useState(false);
  const byN = new Map(m.sources.map((s) => [s.n, s]));
  const checks = m.checks && "total" in m.checks ? (m.checks as Checks) : undefined;
  const weak = new Set(checks?.weak ?? []);
  // Live values while streaming; saved values (from the message) after a reload.
  const query = liveQuery ?? checks?.query ?? undefined;
  const memoryUsed = liveMemory ?? checks?.memory_used;
  // Open the exact place a citation points to: the cited moment range in an interview (highlighted),
  // the cited page of a document (with the passage shown), or the source's summary.
  const open = (c: Citation) => {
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

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={spring} className="flex gap-3">
      <div className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-[10px] bg-accent text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.35)]">
        <Sparkles size={15} />
      </div>
      <div className="min-w-0 flex-1">
        {(query || (memoryUsed && memoryUsed.length > 0)) && (
          <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
            {query && (
              <span className="flex items-center gap-1 rounded-full bg-[var(--hover)] px-2.5 py-0.5 text-[0.74rem] text-muted" title="Your follow-up was turned into this search">
                <Search size={11} /> Searched: “{query}”
              </span>
            )}
            {memoryUsed && memoryUsed.length > 0 && (
              <span
                className="flex items-center gap-1 rounded-full bg-[color-mix(in_oklab,var(--accent)_12%,transparent)] px-2.5 py-0.5 text-[0.74rem] text-accent"
                title={memoryUsed.map((x) => "• " + x).join("\n")}
              >
                <Brain size={11} /> Used {memoryUsed.length} memor{memoryUsed.length > 1 ? "ies" : "y"}
              </span>
            )}
          </div>
        )}
        {reasoning && <Reasoning text={reasoning} done={!!m.content} />}
        {status && (
          <div className="py-1">
            <div className="shimmer text-[0.95rem] font-medium">{status}</div>
            {/* long steps (e.g. "Summarizing … part 2 of 6") get a real progress bar */}
            {fractionFrom(status) != null && <ProgressBar value={fractionFrom(status)} className="mt-1.5 max-w-[360px]" />}
          </div>
        )}
        {m.content && (
          <div className="prose-chat">
            <Markdown
              text={withCitationLinks(m.content) + (streaming ? " ▍" : "")}
              components={{
                a: ({ href, children }) => {
                  const n = href?.startsWith("#cite-") ? Number(href.slice(6)) : NaN;
                  const c = byN.get(n);
                  if (!Number.isNaN(n)) return <CitePill n={n} c={c} weak={weak.has(n)} onOpen={open} />;
                  return <a href={href} target="_blank" rel="noreferrer" className="text-accent underline">{children}</a>;
                },
              }}
            />
          </div>
        )}
        {!streaming && (() => {
          const docs = m.sources.filter((s) => s.kind === "web" && s.url);
          if (!docs.length) return null;
          return (
            <div className="mt-3">
              <div className="mb-1.5 flex items-center gap-1.5 text-[0.78rem] font-semibold text-faint">
                <Globe size={13} /> {docs.length === 1 ? "Document found online" : `${docs.length} documents found online`}
              </div>
              <div className="grid gap-1.5">
                {docs.map((c) => (
                  <button
                    key={c.n}
                    onClick={() => openExternal(c.url!)}
                    title={`Open ${c.url}`}
                    className="glass press group flex items-center gap-3 rounded-[12px] px-3 py-2.5 text-left"
                  >
                    <span className="grid size-6 shrink-0 place-items-center rounded-full bg-[#30d158]/18 text-[#30d158]"><Globe size={13} /></span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[0.88rem] font-medium">{c.title}</div>
                      <div className="truncate text-[0.74rem] text-faint">{citeLabel(c)}</div>
                    </div>
                    <span className="flex shrink-0 items-center gap-1 rounded-full bg-accent px-2.5 py-1 text-[0.76rem] font-semibold text-white opacity-90 group-hover:opacity-100">
                      Open <ExternalLink size={13} />
                    </span>
                  </button>
                ))}
              </div>
            </div>
          );
        })()}
        {m.content && !streaming && m.id !== "pending" && <SaveAsNote m={m} />}
        {m.sources.length > 0 && !streaming && (
          <div className="mt-2">
            <div className="flex items-center gap-3">
              <button onClick={() => setShowSources(!showSources)} className="flex items-center gap-1 text-[0.8rem] font-medium text-faint hover:text-fg">
                <ChevronDown size={14} className={clsx("transition-transform", showSources && "rotate-180")} />
                {m.sources.length} sources
              </button>
              {checks && checks.total > 0 && <CheckBadge checks={checks} />}
            </div>
            <AnimatePresence>
              {showSources && (
                <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
                  <div className="mt-2 grid gap-1.5">
                    {m.sources.map((c) => (
                      <button key={c.n} onClick={() => open(c)} className="glass press flex items-start gap-2.5 rounded-[12px] px-3 py-2 text-left">
                        <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-[color-mix(in_oklab,var(--accent)_18%,transparent)] text-[0.68rem] font-bold text-accent">{c.n}</span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-[0.82rem] font-medium">
                            {c.kind === "web" ? <Globe size={12} /> : c.kind === "interview" ? <Mic size={12} /> : <FileText size={12} />}
                            <span className="truncate">{c.title}</span>
                            <span className="shrink-0 text-faint">{citeLabel(c)}</span>
                          </div>
                          <p className="line-clamp-2 text-[0.78rem] text-muted">{c.text.replace(/^\[\d\d:\d\d:\d\d\]\s*/, "")}</p>
                        </div>
                      </button>
                    ))}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )}
      </div>
    </motion.div>
  );
}


/** Save an assistant answer as a project note, keeping its citations. */
function SaveAsNote({ m }: { m: Message }) {
  const qc = useQueryClient();
  const projectId = useNav((s) => s.projectId);
  const [state, setState] = useState<"idle" | "saving" | "done">("idle");
  if (!projectId) return null;
  const save = async () => {
    setState("saving");
    try {
      const firstLine = m.content.replace(/[#*>`]/g, "").split("\n").find((l) => l.trim());
      await api.createNote(projectId, {
        title: (firstLine || "Saved from chat").slice(0, 80),
        body: m.content,
        origin: "assistant",
        color: "#40c8e0",
        sources: m.sources,
      });
      qc.invalidateQueries({ queryKey: ["notes", projectId] });
      setState("done");
      setTimeout(() => setState("idle"), 1600);
    } catch {
      setState("idle");
    }
  };
  return (
    <button
      onClick={save}
      disabled={state !== "idle"}
      className="press mt-1.5 flex items-center gap-1.5 rounded-[9px] px-2 py-1 text-[0.78rem] font-medium text-faint hover:bg-[var(--hover)] hover:text-fg"
      title="Save this answer as a note (keeps its citations)"
    >
      {state === "done" ? <Check size={13} /> : <NotebookPen size={13} />}
      {state === "done" ? "Saved to Notes" : state === "saving" ? "Saving…" : "Save as note"}
    </button>
  );
}

function CheckBadge({ checks }: { checks: Checks }) {
  const allOk = checks.weak.length === 0;
  const lines = checks.checks.filter((c) => !c.ok).map((c) => `• [${c.n}] ${c.claim}`);
  return (
    <span
      className={clsx(
        "flex items-center gap-1 rounded-full px-2 py-0.5 text-[0.74rem] font-medium",
        allOk ? "bg-[#30d158]/12 text-[#30d158]" : "bg-[#ff9f0a]/14 text-[#ff9f0a]",
      )}
      title={
        allOk
          ? "Every cited sentence was checked against its source passage."
          : `These sentences are only weakly supported by the source they cite — check them:\n${lines.join("\n")}`
      }
    >
      {allOk ? <ShieldCheck size={12} /> : <ShieldAlert size={12} />}
      {allOk
        ? `${checks.verified}/${checks.total} citations checked`
        : `${checks.total - checks.verified} weak citation${checks.total - checks.verified > 1 ? "s" : ""}`}
    </span>
  );
}

/** Deep mode: the model's reasoning, shown live while it thinks, folded once the answer starts. */
function Reasoning({ text, done }: { text: string; done: boolean }) {
  const [open, setOpen] = useState(false);
  const show = open || !done;
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!done && ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, [text, done]);
  return (
    <div className="mb-2 rounded-[14px] border border-hairline bg-[var(--hover)]">
      <button onClick={() => setOpen(!open)} className="flex w-full items-center gap-2 px-3 py-2 text-left text-[0.8rem] font-medium text-muted">
        <Brain size={14} className={clsx("text-accent", !done && "animate-pulse")} />
        {done ? "Reasoning" : <span className="shimmer">Thinking it through…</span>}
        <span className="text-faint">· {Math.round(text.split(/\s+/).length)} words</span>
        <ChevronDown size={14} className={clsx("ml-auto transition-transform", show && "rotate-180")} />
      </button>
      {show && (
        <div ref={ref} className="scroll-y max-h-[180px] px-3 pb-2.5 text-[0.8rem] leading-relaxed whitespace-pre-wrap text-faint">
          {text}
        </div>
      )}
    </div>
  );
}

/** Shown when other programs (games…) occupy the graphics card, which slows the model down. */
function GpuNotice() {
  const status = useNav((s) => s.status);
  const [hidden, setHidden] = useState(false);
  const [restarting, setRestarting] = useState(false);
  if (!status?.gpu_warning || hidden) return null;
  return (
    <div className="mx-auto mb-2 flex w-full max-w-[820px] items-start gap-3 rounded-[16px] border border-[#ff9f0a]/30 bg-[#ff9f0a]/10 px-4 py-2.5 text-[0.82rem]">
      <Gauge size={16} className="mt-0.5 shrink-0 text-[#ff9f0a]" />
      <p className="flex-1 text-[color-mix(in_oklab,var(--fg)_85%,transparent)]">{status.gpu_warning}</p>
      <button
        disabled={restarting}
        onClick={async () => {
          setRestarting(true);
          try {
            await api.restartModel();
          } finally {
            setRestarting(false);
          }
        }}
        className="press shrink-0 rounded-[9px] bg-[#ff9f0a]/20 px-2.5 py-1 font-medium text-[#ff9f0a] hover:bg-[#ff9f0a]/30"
      >
        {restarting ? "Restarting…" : "Restart model"}
      </button>
      <button onClick={() => setHidden(true)} className="text-faint hover:text-fg" aria-label="Hide">
        ×
      </button>
    </div>
  );
}
