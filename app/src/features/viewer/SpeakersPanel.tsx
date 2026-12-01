import { useMutation, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { AnimatePresence, motion } from "motion/react";
import { Loader2, Megaphone, MessageCircleQuestion, Sparkles, User, Wand2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api, type Role, type SpeakerInfo, type Voice } from "../../lib/api";
import { speakerColor } from "../../lib/format";
import { Segmented } from "../../components/ui";

export const ROLE_META: Record<Role, { label: string; icon: React.ReactNode }> = {
  narrator: { label: "Narrator", icon: <Megaphone size={11} /> },
  interviewer: { label: "Interviewer", icon: <MessageCircleQuestion size={11} /> },
  participant: { label: "Participant", icon: <User size={11} /> },
};
export const VOICE_SYMBOL: Record<Voice, string> = { female: "♀", male: "♂", uncertain: "?" };
const VOICE_LABEL: Record<Voice, string> = { female: "Female-sounding", male: "Male-sounding", uncertain: "Uncertain" };

export type SpeakerFilter = "all" | "participants" | "narrator";

/** Speaker chips (name, role, voice) + editor + "show only…" filter. */
export function SpeakersPanel({
  sourceId,
  speakers,
  names,
  info,
  filter,
  onFilter,
}: {
  sourceId: string;
  speakers: string[];
  names: Record<string, string>;
  info: Record<string, SpeakerInfo>;
  filter: SpeakerFilter;
  onFilter: (f: SpeakerFilter) => void;
}) {
  const [editing, setEditing] = useState<{ label: string; rect: DOMRect } | null>(null);
  const analyze = useMutation({ mutationFn: () => api.analyzeSpeakers(sourceId) });
  const analyzed = Object.values(info).some((i) => i.role || i.voice);
  const hasNarrator = Object.values(info).some((i) => i.role === "narrator" || i.role === "interviewer");

  return (
    <div className="mt-3">
      <div className="flex flex-wrap items-center gap-1.5">
        {speakers.map((s) => {
          const color = speakerColor(s, speakers);
          const si = info[s] ?? {};
          const role = si.role && si.role !== "participant" ? ROLE_META[si.role] : null;
          return (
            <button
              key={s}
              onClick={(e) => setEditing({ label: s, rect: e.currentTarget.getBoundingClientRect() })}
              className="press flex items-center gap-1.5 rounded-full py-1 pr-2.5 pl-3 text-[0.82rem] font-medium"
              style={{ color, background: `color-mix(in oklab, ${color} 13%, transparent)` }}
              title="Edit name, role and voice"
            >
              <span className="size-1.5 rounded-full" style={{ background: color }} />
              {names[s] ?? s}
              {si.voice && (
                <span className="text-[0.86em] opacity-80" title={VOICE_LABEL[si.voice]}>{VOICE_SYMBOL[si.voice]}</span>
              )}
              {role && (
                <span className="flex items-center gap-1 rounded-full bg-[var(--hover)] px-1.5 py-[1px] text-[0.68rem] font-semibold uppercase tracking-wide text-muted">
                  {role.icon} {role.label}
                </span>
              )}
            </button>
          );
        })}
        {!analyzed && (
          <button
            onClick={() => analyze.mutate()}
            disabled={analyze.isPending || analyze.isSuccess}
            className="press flex items-center gap-1.5 rounded-full px-3 py-1 text-[0.8rem] font-medium text-accent hover:bg-[var(--hover)]"
            title="Find the narrator / interviewer and recognize each voice"
          >
            {analyze.isPending || analyze.isSuccess ? <Loader2 size={13} className="animate-spin" /> : <Wand2 size={13} />}
            {analyze.isSuccess ? "Analyzing speakers…" : "Analyze speakers"}
          </button>
        )}
        {hasNarrator && (
          <div className="ml-auto">
            <Segmented
              layoutId={`spk-filter-${sourceId}`}
              size="sm"
              value={filter}
              onChange={onFilter}
              options={[
                { value: "all", label: "Everyone" },
                { value: "participants", label: "Participants" },
                { value: "narrator", label: "Narrator" },
              ]}
            />
          </div>
        )}
      </div>
      <AnimatePresence>
        {editing && (
          <SpeakerEditor
            key={editing.label}
            sourceId={sourceId}
            label={editing.label}
            rect={editing.rect}
            name={names[editing.label] ?? ""}
            names={names}
            si={info[editing.label] ?? {}}
            onClose={() => setEditing(null)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

function SpeakerEditor({ sourceId, label, rect, name, names, si, onClose }: {
  sourceId: string; label: string; rect: DOMRect; name: string; names: Record<string, string>; si: SpeakerInfo; onClose: () => void;
}) {
  const qc = useQueryClient();
  const ref = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState(name);
  const refresh = () => qc.invalidateQueries({ queryKey: ["transcript", sourceId] });

  useEffect(() => {
    const h = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && onClose();
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("mousedown", h);
    window.addEventListener("keydown", k);
    return () => {
      window.removeEventListener("mousedown", h);
      window.removeEventListener("keydown", k);
    };
  }, [onClose]);

  const saveName = async (value: string) => {
    const next = { ...names, [label]: value.trim() };
    if (!value.trim()) delete next[label];
    await api.renameSpeakers(sourceId, next);
    refresh();
  };
  const setInfo = async (change: { role?: Role; voice?: Voice }) => {
    await api.updateSpeakerInfo(sourceId, { [label]: change });
    refresh();
  };

  const left = Math.min(rect.left, window.innerWidth - 352);
  const top = rect.bottom + 8;

  return createPortal(
    <motion.div
      ref={ref}
      initial={{ opacity: 0, y: -4, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, scale: 0.98 }}
      transition={{ duration: 0.12 }}
      // inline position: the .glass class sets position: relative, which would override Tailwind's "fixed"
      style={{ position: "fixed", left, top: Math.min(top, window.innerHeight - 440) }}
      className="glass glass-strong z-[65] w-[340px] rounded-[18px] p-4"
    >
      <div className="mb-3 flex items-center justify-between">
        <span className="text-[0.74rem] font-semibold uppercase tracking-wider text-faint">{label}</span>
        <button onClick={onClose} className="text-faint hover:text-fg" aria-label="Close"><X size={15} /></button>
      </div>

      <label className="mb-1 block text-[0.78rem] font-medium text-muted">Name</label>
      <input
        ref={(el) => {
          if (el && !el.dataset.focused) {
            el.dataset.focused = "1";
            el.focus({ preventScroll: true });   // focusing must never scroll the app
          }
        }}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => draft !== name && saveName(draft)}
        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
        placeholder={label}
        className="input h-9 w-full text-[0.88rem]"
      />
      {si.suggested_name && si.suggested_name !== name && (
        <button
          onClick={() => { setDraft(si.suggested_name!); saveName(si.suggested_name!); }}
          className="mt-1.5 flex items-center gap-1 text-[0.78rem] text-accent hover:underline"
        >
          <Sparkles size={12} /> Named in the recording: {si.suggested_name}
        </button>
      )}

      <label className="mt-3 mb-1 block text-[0.78rem] font-medium text-muted">Role</label>
      <Segmented
        layoutId={`role-${label}`}
        size="sm"
        value={(si.role ?? "participant") as Role}
        onChange={(role) => setInfo({ role })}
        options={(Object.keys(ROLE_META) as Role[]).map((r) => ({ value: r, label: <>{ROLE_META[r].icon} {ROLE_META[r].label}</> }))}
      />
      {si.role_reason && (
        <p className="mt-1.5 text-[0.76rem] text-faint">
          {si.role_edited ? "Set by you." : `${Math.round((si.role_confidence ?? 0) * 100)}% sure — ${si.role_reason}`}
        </p>
      )}

      <label className="mt-3 mb-1 block text-[0.78rem] font-medium text-muted">Voice</label>
      <Segmented
        layoutId={`voice-${label}`}
        size="sm"
        value={(si.voice ?? "uncertain") as Voice}
        onChange={(voice) => setInfo({ voice })}
        options={(["female", "male", "uncertain"] as Voice[]).map((v) => ({ value: v, label: <>{VOICE_SYMBOL[v]} {VOICE_LABEL[v].replace("-sounding", "")}</> }))}
      />
      <p className={clsx("mt-1.5 text-[0.76rem] text-faint")}>
        {si.voice_edited
          ? "Set by you."
          : si.voice
            ? `${Math.round((si.voice_confidence ?? 0) * 100)}% sure from ${si.voice_samples ?? "several"} segment${si.voice_samples === 1 ? "" : "s"}${si.pitch_hz ? ` · median pitch ${si.pitch_hz} Hz` : ""}${si.voice_note ? ` · ${si.voice_note}` : ""}.`
            : "Not analyzed yet."}{" "}
        Describes how the voice sounds, not the person's gender identity.
      </p>
    </motion.div>,
    document.body,
  );
}
