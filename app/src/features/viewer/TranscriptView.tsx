import { useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { AnimatePresence, motion } from "motion/react";
import { FastForward, LocateFixed, Pause, Play, Plus, Quote, Rewind, Tag, Video, VideoOff, X } from "lucide-react";
import { memo, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import WaveSurfer from "wavesurfer.js";
import { api, type Code, type Excerpt, type Turn } from "../../lib/api";
import { DELIVERY_ICON, EMOTIONS, fmtTime, langName, speakerColor } from "../../lib/format";
import { Chip, IconButton } from "../../components/ui";
import { ROLE_META, type SpeakerFilter, SpeakersPanel } from "./SpeakersPanel";

export type SeekTarget = { t: number; end?: number; key: number };

export function TranscriptView({
  sourceId,
  projectId,
  target,
  compact,
  video,
}: {
  sourceId: string;
  projectId: string;
  target?: SeekTarget;
  compact?: boolean;
  video?: boolean;   // the original file is a video: show it, driven by the same player
}) {
  const { data: tr } = useQuery({ queryKey: ["transcript", sourceId], queryFn: () => api.transcript(sourceId) });
  const { data: codes = [] } = useQuery({ queryKey: ["codes", projectId], queryFn: () => api.codes(projectId) });
  const { data: excerpts = [] } = useQuery({ queryKey: ["excerpts", projectId, sourceId], queryFn: () => api.excerpts(projectId, sourceId) });
  const waveRef = useRef<HTMLDivElement>(null);
  const wsRef = useRef<WaveSurfer | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [follow, setFollow] = useState(!target);
  const [ready, setReady] = useState(false);
  const [selection, setSelection] = useState<Sel | null>(null);
  const [filter, setFilter] = useState<SpeakerFilter>("all");
  const loaded = !!tr;
  const videoRef = useRef<HTMLVideoElement>(null);
  const [showVideo, setShowVideo] = useState(true);
  const [videoError, setVideoError] = useState(false);
  // For videos the waveform comes from precomputed peaks and the <video> element does the playback,
  // so seeking (clicking a line, a citation, a summary timestamp) moves the picture too.
  const { data: peaks } = useQuery({ queryKey: ["peaks", sourceId], queryFn: () => api.peaks(sourceId), enabled: !!video, staleTime: Infinity });
  const useVideo = !!video && !videoError;

  // waveform + player (the container only exists once the transcript has loaded)
  useEffect(() => {
    if (!loaded || !waveRef.current) return;
    if (useVideo && (!peaks || !videoRef.current)) return;
    const css = getComputedStyle(document.documentElement);
    const accent = css.getPropertyValue("--accent").trim() || "#8b5cf6";
    const faint = css.getPropertyValue("--fg-faint").trim();
    const ws = WaveSurfer.create({
      container: waveRef.current,
      ...(useVideo
        ? { media: videoRef.current!, peaks: [peaks!.peaks], duration: peaks!.duration }
        : { url: api.mediaUrl(sourceId) }),
      height: compact ? 44 : 64,
      waveColor: faint,
      progressColor: accent,
      cursorColor: accent,
      cursorWidth: 2,
      barWidth: 2,
      barGap: 2,
      barRadius: 2,
      normalize: true,
    });
    wsRef.current = ws;
    const subs = [
      ws.on("ready", () => setReady(true)),
      ws.on("timeupdate", (t) => setTime(t)),
      ws.on("play", () => setPlaying(true)),
      ws.on("pause", () => setPlaying(false)),
    ];
    return () => {
      subs.forEach((u) => u());
      ws.destroy();
      wsRef.current = null;
    };
  }, [sourceId, compact, loaded, useVideo, peaks]);

  const turns = tr?.turns ?? [];

  // the turns a citation points to (highlighted until the user plays elsewhere)
  const cited = useMemo(() => {
    if (!target || target.t < 0) return new Set<number>();
    const end = target.end != null && target.end > target.t ? target.end : target.t;
    const s = new Set<number>();
    turns.forEach((t, i) => {
      if (t.start >= target.t - 0.6 && t.start <= end + 0.3) s.add(i);
    });
    if (!s.size) {
      const i = turns.findIndex((t) => t.end >= target.t);
      if (i >= 0) s.add(i);
    }
    return s;
  }, [target, turns]);

  // jump to a citation: move the playhead and scroll the cited lines into view (no autoplay)
  useEffect(() => {
    if (!target || target.t < 0 || !loaded) return;
    setFollow(false);
    if (ready && wsRef.current) {
      wsRef.current.setTime(target.t);
      setTime(target.t);
    }
    const first = Math.min(...[...cited]);
    requestAnimationFrame(() =>
      listRef.current?.querySelector<HTMLElement>(`[data-i="${first}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" }),
    );
  }, [target?.key, ready, loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  const active = useMemo(() => {
    let lo = 0, hi = turns.length - 1, ans = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (turns[mid].start <= time + 0.05) { ans = mid; lo = mid + 1; } else hi = mid - 1;
    }
    return ans;
  }, [turns, time]);

  useEffect(() => {
    if (!follow || active < 0) return;
    listRef.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [active, follow]);

  const seek = useCallback((t: number) => {
    wsRef.current?.setTime(t);
    wsRef.current?.play();
    setFollow(true);
  }, []);

  // ---- qualitative coding: text selection inside the transcript
  const onMouseUp = () => {
    const sel = window.getSelection();
    const text = sel?.toString().trim() ?? "";
    if (!sel || !text || sel.rangeCount === 0 || !listRef.current) return setSelection(null);
    const range = sel.getRangeAt(0);
    if (!listRef.current.contains(range.commonAncestorContainer)) return setSelection(null);
    const idxOf = (n: Node | null) => Number((n instanceof Element ? n : n?.parentElement)?.closest("[data-i]")?.getAttribute("data-i") ?? -1);
    const a = idxOf(range.startContainer), b = idxOf(range.endContainer);
    if (a < 0 || b < 0) return setSelection(null);
    const rect = range.getBoundingClientRect();
    setSelection({ text, first: Math.min(a, b), last: Math.max(a, b), x: rect.left + rect.width / 2, y: rect.top });
  };

  const excerptsByTurn = useMemo(() => {
    const m = new Map<number, Excerpt[]>();
    turns.forEach((t, i) => {
      // a real overlap (not just touching at the boundary between two turns)
      const list = excerpts.filter((e) => e.start >= 0 && Math.min(e.end, t.end) - Math.max(e.start, t.start) > 0.25);
      if (list.length) m.set(i, list);
    });
    return m;
  }, [turns, excerpts]);
  const codeById = useMemo(() => new Map(codes.map((c) => [c.id, c])), [codes]);

  if (!tr) return <div className="p-6 text-muted">Loading transcript…</div>;

  return (
    <div className="flex h-full flex-col">
      {/* player */}
      <div className="border-b border-hairline px-5 pt-3 pb-3">
        {useVideo && (
          <div className={clsx("mb-3 overflow-hidden rounded-[16px] bg-black transition-all", !showVideo && "h-0 opacity-0")}>
            {/* stays mounted when hidden: it is the player for this source */}
            <video
              ref={videoRef}
              src={api.videoUrl(sourceId)}
              preload="metadata"
              playsInline
              onError={() => setVideoError(true)}
              onClick={() => wsRef.current?.playPause()}
              className={clsx("mx-auto block w-full cursor-pointer object-contain", compact ? "max-h-[24vh]" : "max-h-[36vh]")}
            />
          </div>
        )}
        {video && videoError && (
          <p className="mb-2 text-[0.78rem] text-[#ff9f0a]">This video couldn't be played here — the audio still works.</p>
        )}
        <div ref={waveRef} className={clsx("transition-opacity", ready ? "opacity-100" : "opacity-40")} />
        <div className="mt-2 flex items-center gap-1">
          <IconButton label="Back 10 s" onClick={() => wsRef.current?.skip(-10)}><Rewind size={17} /></IconButton>
          <button
            onClick={() => wsRef.current?.playPause()}
            className="press grid size-10 place-items-center rounded-full bg-accent text-white shadow-[0_6px_18px_-6px_var(--accent)]"
            aria-label={playing ? "Pause" : "Play"}
          >
            {playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" className="ml-0.5" />}
          </button>
          <IconButton label="Forward 10 s" onClick={() => wsRef.current?.skip(10)}><FastForward size={17} /></IconButton>
          <span className="ml-2 text-[0.84rem] tabular-nums text-muted">
            {fmtTime(time)} <span className="text-faint">/ {fmtTime(tr.duration)}</span>
          </span>
          <div className="flex-1" />
          {useVideo && (
            <button
              onClick={() => setShowVideo(!showVideo)}
              className="press flex items-center gap-1.5 rounded-full px-3 py-1 text-[0.8rem] text-muted hover:bg-[var(--hover)] hover:text-fg"
              title={showVideo ? "Hide the picture (keep the sound)" : "Show the video"}
            >
              {showVideo ? <VideoOff size={14} /> : <Video size={14} />} {showVideo ? "Hide video" : "Show video"}
            </button>
          )}
          {!follow && (
            <button onClick={() => setFollow(true)} className="press flex items-center gap-1.5 rounded-full px-3 py-1 text-[0.8rem] text-accent hover:bg-[var(--hover)]">
              <LocateFixed size={14} /> Follow audio
            </button>
          )}
          {tr.languages.length > 0 && <div className="flex gap-1">{tr.languages.map((l) => <Chip key={l}>{langName(l)}</Chip>)}</div>}
        </div>
        <SpeakersPanel
          sourceId={sourceId}
          speakers={tr.speakers}
          names={tr.names}
          info={tr.speaker_info ?? {}}
          filter={filter}
          onFilter={setFilter}
        />
        {!compact && (
          <p className="mt-2 flex items-center gap-1.5 text-[0.74rem] text-faint">
            <Tag size={12} /> Select any text to tag it with a theme.
          </p>
        )}
      </div>

      {/* turns */}
      <div ref={listRef} className="scroll-y flex-1 px-3 py-3" onWheel={() => setFollow(false)} onMouseUp={onMouseUp}>
        {turns.map((t, i) => {
          const role = tr.speaker_info?.[t.speaker]?.role;
          const isNarrator = role === "narrator" || role === "interviewer";
          if ((filter === "participants" && isNarrator) || (filter === "narrator" && !isNarrator)) return null;
          return (
          <TurnRow
            key={i}
            role={isNarrator ? role : undefined}
            i={i}
            t={t}
            active={i === active}
            cited={cited.has(i)}
            firstCited={cited.has(i) && !cited.has(i - 1)}
            name={tr.names[t.speaker] ?? t.speaker}
            color={speakerColor(t.speaker, tr.speakers)}
            showLang={tr.languages.length > 1}
            excerpts={excerptsByTurn.get(i)}
            codeById={codeById}
            projectId={projectId}
            onSeek={seek}
          />
          );
        })}
      </div>

      <AnimatePresence>
        {selection && (
          <TagToolbar
            key={`${selection.x}-${selection.y}`}
            sel={selection}
            codes={codes}
            onClose={() => {
              setSelection(null);
              window.getSelection()?.removeAllRanges();
            }}
            onTag={async (codeId) => {
              const first = turns[selection.first], last = turns[selection.last];
              await api.createExcerpt(projectId, {
                source_id: sourceId,
                code_id: codeId,
                text: selection.text,
                speaker: first.speaker,
                start: first.start,
                end: last.end,
              });
              setSelection(null);
              window.getSelection()?.removeAllRanges();
            }}
            projectId={projectId}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

type Sel = { text: string; first: number; last: number; x: number; y: number };

/** Floating toolbar shown above a text selection: pick a theme or create one. */
function TagToolbar({ sel, codes, onTag, onClose, projectId }: {
  sel: Sel; codes: Code[]; onTag: (codeId: string) => Promise<void>; onClose: () => void; projectId: string;
}) {
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const left = Math.min(Math.max(12, sel.x - 160), window.innerWidth - 332);
  const top = Math.max(12, sel.y - 12);

  const tag = async (codeId: string) => {
    setBusy(true);
    try {
      await onTag(codeId);
      qc.invalidateQueries({ queryKey: ["excerpts", projectId] });
      qc.invalidateQueries({ queryKey: ["codes", projectId] });
      qc.invalidateQueries({ queryKey: ["matrix", projectId] });
    } finally {
      setBusy(false);
    }
  };

  // Rendered in <body>: inside a glass panel (backdrop-filter) "position: fixed" would be offset.
  return createPortal(
    <motion.div
      initial={{ opacity: 0, scale: 0.97 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.97 }}
      transition={{ duration: 0.12 }}
      onMouseUp={(e) => e.stopPropagation()}
      style={{ left, top }}
      className="fixed z-[65] w-[320px]"
    >
     <div onMouseDown={(e) => { if (!(e.target instanceof HTMLInputElement)) e.preventDefault(); /* keep the text selection */ }}
          style={{ transform: "translateY(-100%)" }} className="glass glass-strong rounded-[16px] p-2">
      <div className="flex items-center gap-2 px-2 pt-1 pb-2">
        <Quote size={13} className="shrink-0 text-faint" />
        <p className="line-clamp-2 flex-1 text-[0.78rem] italic text-muted">{sel.text}</p>
        <button onClick={onClose} className="text-faint hover:text-fg" aria-label="Cancel"><X size={14} /></button>
      </div>
      <div className="scroll-y flex max-h-[180px] flex-col">
        {codes.map((c) => (
          <button
            key={c.id}
            disabled={busy}
            onClick={() => tag(c.id)}
            className="flex items-center gap-2.5 rounded-[10px] px-2.5 py-1.5 text-left text-[0.86rem] hover:bg-[var(--hover)]"
          >
            <span className="size-2.5 shrink-0 rounded-full" style={{ background: c.color }} />
            <span className="flex-1 truncate">{c.name}</span>
            <span className="text-[0.72rem] text-faint">{c.count}</span>
          </button>
        ))}
      </div>
      <form
        className="mt-1 flex items-center gap-1.5 border-t border-hairline px-1 pt-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!name.trim()) return;
          setBusy(true);
          const c = await api.createCode(projectId, { name: name.trim() });
          await tag(c.id);
        }}
      >
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={codes.length ? "New theme…" : "Name your first theme…"}
          className="input h-8 flex-1 text-[0.84rem]"
        />
        <button type="submit" disabled={!name.trim() || busy} className="press grid size-8 place-items-center rounded-[10px] bg-accent text-white disabled:opacity-30">
          <Plus size={15} />
        </button>
      </form>
     </div>
    </motion.div>,
    document.body,
  );
}

/** Wrap the parts of a turn that were coded with a theme in a colored highlight. */
function highlight(text: string, list: Excerpt[] | undefined, codeById: Map<string, Code>): ReactNode {
  if (!list?.length) return text;
  const spans: { a: number; b: number; color: string; name: string }[] = [];
  for (const e of list) {
    const code = codeById.get(e.code_id);
    if (!code) continue;
    // an excerpt may span several turns: highlight the part of it that is in this turn
    const pieces = e.text.split(/\n+/).map((x) => x.trim()).filter((x) => x.length > 2);
    for (const p of pieces.length ? pieces : [e.text]) {
      const a = text.indexOf(p);
      if (a >= 0) spans.push({ a, b: a + p.length, color: code.color, name: code.name });
    }
  }
  if (!spans.length) return text;
  spans.sort((x, y) => x.a - y.a);
  const out: ReactNode[] = [];
  let pos = 0;
  spans.forEach((s, k) => {
    if (s.a < pos) return; // overlapping: keep the first
    if (s.a > pos) out.push(text.slice(pos, s.a));
    out.push(
      <mark
        key={k}
        title={`Theme: ${s.name}`}
        className="rounded-[3px] px-[1px] text-inherit"
        style={{ background: `color-mix(in oklab, ${s.color} 24%, transparent)`, boxShadow: `inset 0 -2px 0 ${s.color}` }}
      >
        {text.slice(s.a, s.b)}
      </mark>,
    );
    pos = s.b;
  });
  out.push(text.slice(pos));
  return out;
}

const TurnRow = memo(function TurnRow({
  i, t, active, cited, firstCited, name, color, showLang, excerpts, codeById, projectId, onSeek, role,
}: {
  role?: "narrator" | "interviewer";
  i: number; t: Turn; active: boolean; cited: boolean; firstCited: boolean; name: string; color: string; showLang: boolean;
  excerpts?: Excerpt[]; codeById: Map<string, Code>; projectId: string; onSeek: (t: number) => void;
}) {
  const qc = useQueryClient();
  const emo = t.emotion ? EMOTIONS[t.emotion] : null;
  const themes = [...new Map((excerpts ?? []).map((e) => [e.code_id, e])).values()];
  const removeTheme = async (codeId: string) => {
    const mine = (excerpts ?? []).filter((e) => e.code_id === codeId);
    if (!confirm(`Remove the theme "${codeById.get(codeId)?.name}" from this passage?`)) return;
    await Promise.all(mine.map((e) => api.deleteExcerpt(e.id)));
    qc.invalidateQueries({ queryKey: ["excerpts", projectId] });
    qc.invalidateQueries({ queryKey: ["codes", projectId] });
    qc.invalidateQueries({ queryKey: ["matrix", projectId] });
  };

  return (
    <div
      data-i={i}
      onClick={(e) => {
        if (window.getSelection()?.toString()) return; // selecting text for coding, not seeking
        if ((e.target as HTMLElement).closest("button")) return;
        onSeek(t.start);
      }}
      className={clsx(
        "group relative cursor-pointer rounded-[14px] px-4 py-2.5 transition-colors duration-300",
        cited
          ? "bg-[color-mix(in_oklab,#ffd60a_13%,transparent)] shadow-[inset_0_0_0_1px_color-mix(in_oklab,#ffd60a_40%,transparent)]"
          : active
            ? "bg-[color-mix(in_oklab,var(--accent)_13%,transparent)]"
            : "hover:bg-[var(--hover)]",
      )}
    >
      {active && <span className="absolute top-3 bottom-3 left-0 w-[3px] rounded-full bg-accent" />}
      {firstCited && (
        <span className="absolute -top-2 right-4 rounded-full bg-[#ffd60a] px-2 py-[1px] text-[0.66rem] font-bold uppercase tracking-wide text-black">
          Cited passage
        </span>
      )}
      <div className="mb-0.5 flex items-center gap-2">
        <span className="size-2 rounded-full" style={{ background: color, boxShadow: `0 0 6px ${color}` }} />
        <span className="text-[0.86rem] font-semibold" style={{ color }}>{name}</span>
        {role && (
          <span className="flex items-center gap-1 rounded-full bg-[var(--hover)] px-1.5 py-[1px] text-[0.64rem] font-semibold uppercase tracking-wide text-faint">
            {ROLE_META[role].icon} {ROLE_META[role].label}
          </span>
        )}
        <span className="text-[0.76rem] tabular-nums text-faint">{fmtTime(t.start)}</span>
        {showLang && t.language && <span className="text-[0.68rem] font-semibold uppercase tracking-wide text-faint">{t.language}</span>}
        <div className="ml-auto flex flex-wrap justify-end gap-1">
          {themes.map((e) => {
            const c = codeById.get(e.code_id);
            if (!c) return null;
            return (
              <button
                key={c.id}
                onClick={() => removeTheme(c.id)}
                title={`Theme: ${c.name} — click to remove from this passage`}
                className="group/tag flex items-center gap-1 rounded-full px-2 py-[1px] text-[0.72rem] font-medium"
                style={{ color: c.color, background: `color-mix(in oklab, ${c.color} 15%, transparent)` }}
              >
                <Tag size={10} /> {c.name}
                <X size={10} className="hidden group-hover/tag:inline" />
              </button>
            );
          })}
          {emo && <Chip color={emo.color}>{emo.emoji} {t.emotion}</Chip>}
          {t.delivery.map((d) => <Chip key={d}>{DELIVERY_ICON[d] ?? ""} {d}</Chip>)}
        </div>
      </div>
      <p className={clsx("leading-relaxed", active || cited ? "text-fg" : "text-[color-mix(in_oklab,var(--fg)_86%,transparent)]")}>
        {highlight(t.text, excerpts, codeById)}
        {t.events.map((e) => <span key={e} className="ml-1.5 text-[0.86em] italic text-faint">[{e}]</span>)}
      </p>
    </div>
  );
});
