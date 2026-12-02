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

/** Extra colors offered for projects (a project color can also be any custom hex). */
export const PROJECT_PALETTE = [
  "#8b5cf6", "#6366f1", "#0a84ff", "#40c8e0", "#14b8a6", "#30d158", "#84cc16", "#ffd60a",
  "#ff9f0a", "#f97316", "#ff375f", "#ec4899", "#a855f7", "#ac8e68", "#64748b", "#8e8e93",
];

/** A project's color: a named accent ("violet") or any hex ("#14b8a6"). */
export function projectColor(c: string | undefined | null): string {
  if (!c) return ACCENTS.violet;
  if (c in ACCENTS) return ACCENTS[c as Accent];
  return /^#[0-9a-f]{3,8}$/i.test(c) ? c : ACCENTS.violet;
}

export type Settings = {
  theme: "light" | "dark" | "auto";
  accent: Accent;
  glass: number;      // 0 … 1.5
  transparency: number; // 0 fully opaque · 0.5 normal glass · 1 very see-through
  vivid: number;      // 0 … 1
  fontScale: number;  // 0.9 … 1.2
  reduceTransparency: boolean;
  reduceMotion: boolean;
  windowGlass: boolean; // desktop only: see-through Windows 11 Mica window
  sidebarCollapsed: boolean;
  conversationsCollapsed: boolean;
};

const DEFAULTS: Settings = {
  theme: "dark",
  accent: "violet",
  glass: 1,
  transparency: 0.5,
  vivid: 0.6,
  fontScale: 1,
  reduceTransparency: false,
  reduceMotion: false,
  windowGlass: true,
  sidebarCollapsed: false,
  conversationsCollapsed: false,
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

/** What to show when opening a source: a moment (t…end) in an interview, a page of a document,
 *  the exact passage that was cited, and which view (transcript / summary). */
export type OpenAt = { t?: number; end?: number; page?: number; quote?: string; view?: "main" | "summary" };
export type OpenSource = OpenAt & { id: string; key: number };

type Nav = {
  projectId: string | null;
  homeView: "active" | "archived"; // home page: current projects or the archive
  tab: "library" | "chat" | "coding" | "memory" | "notes";
  open: OpenSource | null;        // source viewer
  conversationId: string | null;  // selected chat in the Assistant tab
  settingsOpen: boolean;
  status: Status | null;
  goHome: (view?: Nav["homeView"]) => void;
  openProject: (id: string, tab?: Nav["tab"]) => void;
  setTab: (t: Nav["tab"]) => void;
  openSource: (id: string, at?: OpenAt) => void;
  closeSource: () => void;
  openConversation: (id: string | null) => void;
  setSettingsOpen: (v: boolean) => void;
  setStatus: (s: Status) => void;
};

/** URL hash <-> navigation, e.g. #/p/<projectId>/chat or #/p/<id>/library/<sourceId> */
function readHash(): Pick<Nav, "projectId" | "homeView" | "tab" | "open" | "conversationId"> {
  const [, p, id, tab, extra] = window.location.hash.replace(/^#/, "").split("/");
  if (p !== "p" || !id)
    return { projectId: null, homeView: p === "archived" ? "archived" : "active", tab: "library", open: null, conversationId: null };
  const chat = tab === "chat";
  return {
    projectId: id,
    homeView: "active",
    tab: chat ? "chat" : tab === "memory" ? "memory" : tab === "coding" ? "coding" : tab === "notes" ? "notes" : "library",
    open: tab === "library" && extra ? { id: extra, key: Date.now() } : null,
    conversationId: chat && extra ? extra : null,
  };
}

export const useNav = create<Nav>()((set) => ({
  ...readHash(),
  settingsOpen: false,
  status: null,
  goHome: (homeView = "active") => set({ projectId: null, homeView, open: null, conversationId: null }),
  openProject: (id, tab = "library") => set({ projectId: id, tab, open: null, conversationId: null }),
  setTab: (tab) => set({ tab, open: null }),
  openSource: (id, at) => set({ open: { id, ...at, key: Date.now() } }),
  closeSource: () => set({ open: null }),
  openConversation: (conversationId) => set({ conversationId, open: null }),
  setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
  setStatus: (status) => set({ status }),
}));

useNav.subscribe((s, prev) => {
  // Only sync when navigation changed (status updates must not rewrite the URL).
  if (s.projectId === prev.projectId && s.homeView === prev.homeView && s.tab === prev.tab &&
      s.open?.id === prev.open?.id && s.conversationId === prev.conversationId) return;
  const extra = s.tab === "chat" ? s.conversationId : s.open?.id;
  const hash = s.projectId ? `#/p/${s.projectId}/${s.tab}${extra ? `/${extra}` : ""}` : s.homeView === "archived" ? "#/archived" : "#/";
  if (window.location.hash !== hash) history.replaceState(null, "", hash);
});
window.addEventListener("hashchange", () => useNav.setState(readHash()));

/* ------------------------------------------------------------------ toasts */
export type Toast = {
  id: number;
  title: string;
  text?: string;
  icon?: "memory" | "info" | "file" | "error";
  action?: { label: string; run: () => void };
  busy?: boolean;      // shows an animated progress bar and stays until dismissed by code
};

export const useToasts = create<{ toasts: Toast[]; push: (t: Omit<Toast, "id">) => number; dismiss: (id: number) => void }>()(
  (set, get) => ({
    toasts: [],
    push: (t) => {
      const id = Date.now() + Math.random();
      set({ toasts: [...get().toasts, { ...t, id }].slice(-4) });
      if (!t.busy) setTimeout(() => get().dismiss(id), 6000);
      return id;
    },
    dismiss: (id) => set({ toasts: get().toasts.filter((x) => x.id !== id) }),
  }),
);
