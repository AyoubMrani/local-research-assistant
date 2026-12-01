import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type { Status } from "./api";

export const ACCENTS = {
  violet: "#8b5cf6",
  blue: "#0a84ff",
  pink: "#ff375f",
  orange: "#ff9f0a",
  green: "#30d158",
  teal: "#40c8e0",
  graphite: "#8e8e93",
} as const;
export type Accent = keyof typeof ACCENTS;

export type Settings = {
  theme: "light" | "dark" | "auto";
  accent: Accent;
  glass: number;      // 0 … 1.5
  vivid: number;      // 0 … 1
  fontScale: number;  // 0.9 … 1.2
  reduceTransparency: boolean;
  reduceMotion: boolean;
  windowGlass: boolean; // desktop only: see-through Windows 11 Mica window
};

const DEFAULTS: Settings = {
  theme: "dark",
  accent: "violet",
  glass: 1,
  vivid: 0.6,
  fontScale: 1,
  reduceTransparency: false,
  reduceMotion: false,
  windowGlass: true,
};

// localStorage can throw (private mode, blocked storage): fall back to memory.
const safeStorage = createJSONStorage(() => {
  try {
    const k = "__t";
    localStorage.setItem(k, "1");
    localStorage.removeItem(k);
    return localStorage;
  } catch {
    const mem = new Map<string, string>();
    return {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => void mem.set(k, v),
      removeItem: (k: string) => void mem.delete(k),
    };
  }
});

export const useSettings = create<Settings & { set: (p: Partial<Settings>) => void; reset: () => void }>()(
  persist(
    (set) => ({ ...DEFAULTS, set: (p) => set(p), reset: () => set(DEFAULTS) }),
    { name: "phd-settings", storage: safeStorage },
  ),
);

export type OpenSource = { id: string; t?: number; page?: number; key: number };

type Nav = {
  projectId: string | null;
  tab: "library" | "chat";
  open: OpenSource | null;        // source viewer
  settingsOpen: boolean;
  status: Status | null;
  goHome: () => void;
  openProject: (id: string, tab?: Nav["tab"]) => void;
  setTab: (t: Nav["tab"]) => void;
  openSource: (id: string, at?: { t?: number; page?: number }) => void;
  closeSource: () => void;
  setSettingsOpen: (v: boolean) => void;
  setStatus: (s: Status) => void;
};

/** URL hash <-> navigation, e.g. #/p/<projectId>/chat or #/p/<id>/library/<sourceId> */
function readHash(): Pick<Nav, "projectId" | "tab" | "open"> {
  const [, p, id, tab, src] = window.location.hash.replace(/^#/, "").split("/");
  if (p !== "p" || !id) return { projectId: null, tab: "library", open: null };
  return {
    projectId: id,
    tab: tab === "chat" ? "chat" : "library",
    open: src ? { id: src, key: Date.now() } : null,
  };
}

export const useNav = create<Nav>()((set) => ({
  ...readHash(),
  settingsOpen: false,
  status: null,
  goHome: () => set({ projectId: null, open: null }),
  openProject: (id, tab = "library") => set({ projectId: id, tab, open: null }),
  setTab: (tab) => set({ tab, open: null }),
  openSource: (id, at) => set({ open: { id, ...at, key: Date.now() } }),
  closeSource: () => set({ open: null }),
  setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
  setStatus: (status) => set({ status }),
}));

useNav.subscribe((s, prev) => {
  // Only sync when navigation changed (status updates must not rewrite the URL).
  if (s.projectId === prev.projectId && s.tab === prev.tab && s.open?.id === prev.open?.id) return;
  const hash = s.projectId ? `#/p/${s.projectId}/${s.tab}${s.open ? `/${s.open.id}` : ""}` : "#/";
  if (window.location.hash !== hash) history.replaceState(null, "", hash);
});
window.addEventListener("hashchange", () => useNav.setState(readHash()));
