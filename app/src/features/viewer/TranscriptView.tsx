import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { Pause, Play, Rewind, FastForward, Pencil, Check, LocateFixed } from "lucide-react";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import WaveSurfer from "wavesurfer.js";
import { api, type Turn } from "../../lib/api";
import { DELIVERY_ICON, EMOTIONS, fmtTime, langName, speakerColor } from "../../lib/format";
import { Chip, IconButton } from "../../components/ui";

export function TranscriptView({ sourceId, seekTo, seekKey, compact }: { sourceId: string; seekTo?: number; seekKey?: number; compact?: boolean }) {
  const { data: tr } = useQuery({ queryKey: ["transcript", sourceId], queryFn: () => api.transcript(sourceId) });
  const waveRef = useRef<HTMLDivElement>(null);
  const wsRef = useRef<WaveSurfer | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [follow, setFollow] = useState(true);
  const [ready, setReady] = useState(false);

  const loaded = !!tr;

  // waveform + player (the container only exists once the transcript has loaded)
  useEffect(() => {
    if (!loaded || !waveRef.current) return;
    const css = getComputedStyle(document.documentElement);
    const accent = css.getPropertyValue("--accent").trim() || "#8b5cf6";
    const faint = css.getPropertyValue("--fg-faint").trim();
    const ws = WaveSurfer.create({
      container: waveRef.current,
      url: api.mediaUrl(sourceId),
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
  }, [sourceId, compact, loaded]);

  // jump to a citation's timestamp
  useEffect(() => {
    if (seekTo == null || seekTo < 0 || !ready || !wsRef.current) return;
    wsRef.current.setTime(seekTo);
    setTime(seekTo);
    setFollow(true);
  }, [seekTo, seekKey, ready]);

  const turns = tr?.turns ?? [];
  const active = useMemo(() => {
    let lo = 0, hi = turns.length - 1, ans = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (turns[mid].start <= time + 0.05) { ans = mid; lo = mid + 1; } else hi = mid - 1;
    }
    return ans;
  }, [turns, time]);

  // keep the active line in view
  useEffect(() => {
    if (!follow || active < 0) return;
    const el = listRef.current?.querySelector<HTMLElement>(`[data-i="${active}"]`);
    el?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [active, follow]);

  const seek = (t: number) => {
    wsRef.current?.setTime(t);
    wsRef.current?.play();
    setFollow(true);
  };

  if (!tr) return <div className="p-6 text-muted">Loading transcript…</div>;

  return (
    <div className="flex h-full flex-col">
      {/* player */}
      <div className="border-b border-hairline px-5 pt-3 pb-3">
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
          {!follow && (
            <button onClick={() => setFollow(true)} className="press flex items-center gap-1.5 rounded-full px-3 py-1 text-[0.8rem] text-accent hover:bg-[var(--hover)]">
              <LocateFixed size={14} /> Follow audio
            </button>
          )}
          {tr.languages.length > 0 && (
            <div className="flex gap-1">
              {tr.languages.map((l) => <Chip key={l}>{langName(l)}</Chip>)}
            </div>
          )}
        </div>
        <Speakers sourceId={sourceId} speakers={tr.speakers} names={tr.names} />
      </div>

      {/* turns */}
      <div ref={listRef} className="scroll-y flex-1 px-3 py-3" onWheel={() => setFollow(false)}>
        {turns.map((t, i) => (
          <TurnRow
            key={i}
            i={i}
            t={t}
            active={i === active}
            name={tr.names[t.speaker] ?? t.speaker}
            color={speakerColor(t.speaker, tr.speakers)}
            showLang={tr.languages.length > 1}
            onSeek={seek}
          />
        ))}
      </div>
    </div>
  );
}

const TurnRow = memo(function TurnRow({
  i, t, active, name, color, showLang, onSeek,
}: { i: number; t: Turn; active: boolean; name: string; color: string; showLang: boolean; onSeek: (t: number) => void }) {
  const emo = t.emotion ? EMOTIONS[t.emotion] : null;
  return (
    <div
      data-i={i}
      onClick={() => onSeek(t.start)}
      className={clsx(
        "group relative cursor-pointer rounded-[14px] px-4 py-2.5 transition-colors duration-300",
        active ? "bg-[color-mix(in_oklab,var(--accent)_13%,transparent)]" : "hover:bg-[var(--hover)]",
      )}
    >
      {active && <span className="absolute top-3 bottom-3 left-0 w-[3px] rounded-full bg-accent" />}
      <div className="mb-0.5 flex items-center gap-2">
        <span className="size-2 rounded-full" style={{ background: color, boxShadow: `0 0 6px ${color}` }} />
        <span className="text-[0.86rem] font-semibold" style={{ color }}>{name}</span>
        <span className="text-[0.76rem] tabular-nums text-faint">{fmtTime(t.start)}</span>
        {showLang && t.language && <span className="text-[0.68rem] font-semibold uppercase tracking-wide text-faint">{t.language}</span>}
        <div className="ml-auto flex flex-wrap justify-end gap-1">
          {emo && (
            <Chip color={emo.color}>
              {emo.emoji} {t.emotion}
            </Chip>
          )}
          {t.delivery.map((d) => (
            <Chip key={d}>{DELIVERY_ICON[d] ?? ""} {d}</Chip>
          ))}
        </div>
      </div>
      <p className={clsx("leading-relaxed", active ? "text-fg" : "text-[color-mix(in_oklab,var(--fg)_86%,transparent)]")}>
        {t.text}
        {t.events.map((e) => (
          <span key={e} className="ml-1.5 text-[0.86em] italic text-faint">[{e}]</span>
        ))}
      </p>
    </div>
  );
});

function Speakers({ sourceId, speakers, names }: { sourceId: string; speakers: string[]; names: Record<string, string> }) {
  const qc = useQueryClient();
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const save = useMutation({
    mutationFn: (next: Record<string, string>) => api.renameSpeakers(sourceId, next),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["transcript", sourceId] }),
  });

  const commit = (spk: string) => {
    const next = { ...names, [spk]: draft.trim() };
    if (!draft.trim()) delete next[spk];
    save.mutate(next);
    setEditing(null);
  };

  return (
    <div className="mt-3 flex flex-wrap gap-1.5">
      {speakers.map((s) => {
        const color = speakerColor(s, speakers);
        return editing === s ? (
          <form key={s} onSubmit={(e) => { e.preventDefault(); commit(s); }} className="flex items-center gap-1 rounded-full py-0.5 pr-1 pl-3" style={{ background: `color-mix(in oklab, ${color} 15%, transparent)` }}>
            <input
              autoFocus
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={() => commit(s)}
              placeholder={s}
              className="w-32 bg-transparent text-[0.82rem] outline-none"
            />
            <button type="submit" className="grid size-6 place-items-center rounded-full" style={{ color }}><Check size={14} /></button>
          </form>
        ) : (
          <button
            key={s}
            onClick={() => { setEditing(s); setDraft(names[s] ?? ""); }}
            className="press group flex items-center gap-1.5 rounded-full px-3 py-1 text-[0.82rem] font-medium"
            style={{ color, background: `color-mix(in oklab, ${color} 13%, transparent)` }}
            title="Rename speaker"
          >
            <span className="size-1.5 rounded-full" style={{ background: color }} />
            {names[s] ?? s}
            <Pencil size={11} className="opacity-0 transition-opacity group-hover:opacity-70" />
          </button>
        );
      })}
    </div>
  );
}
