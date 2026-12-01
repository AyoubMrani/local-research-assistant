export function fmtTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}` : `${m}:${String(r).padStart(2, "0")}`;
}

export function fmtDuration(sec: number | null | undefined): string {
  if (!sec) return "";
  const m = Math.round(sec / 60);
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${Math.max(m, 1)} min`;
}

export function timeAgo(ts: number): string {
  const d = Date.now() / 1000 - ts;
  if (d < 60) return "just now";
  if (d < 3600) return `${Math.floor(d / 60)} min ago`;
  if (d < 86400) return `${Math.floor(d / 3600)} h ago`;
  if (d < 86400 * 7) return `${Math.floor(d / 86400)} d ago`;
  return new Date(ts * 1000).toLocaleDateString();
}

export const SPEAKER_COLORS = ["#0a84ff", "#ff375f", "#30d158", "#ff9f0a", "#bf5af2", "#40c8e0", "#ffd60a", "#ac8e68"];

export function speakerColor(label: string, all: string[]): string {
  const i = all.indexOf(label);
  return SPEAKER_COLORS[(i < 0 ? 0 : i) % SPEAKER_COLORS.length];
}

export const EMOTIONS: Record<string, { emoji: string; color: string }> = {
  angry: { emoji: "😠", color: "#ff453a" },
  happy: { emoji: "😊", color: "#ffd60a" },
  sad: { emoji: "😢", color: "#0a84ff" },
  fearful: { emoji: "😟", color: "#bf5af2" },
  surprised: { emoji: "😮", color: "#ff9f0a" },
  disgusted: { emoji: "🤢", color: "#30d158" },
};

export const DELIVERY_ICON: Record<string, string> = {
  shouting: "📢",
  loud: "🔊",
  whispering: "🤫",
  fast: "⏩",
  slow: "🐢",
  hesitant: "…",
};

const LANG_NAMES = new Intl.DisplayNames(["en"], { type: "language" });
export function langName(code: string): string {
  try {
    return LANG_NAMES.of(code) ?? code;
  } catch {
    return code;
  }
}
