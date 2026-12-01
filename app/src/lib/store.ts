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
  sidebarCollapsed: boolean;
  conversationsCollapsed: boolean;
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
  tab: "library" | "chat" | "coding" | "memory";
  open: OpenSource | null;        // source viewer
  conversationId: string | null;  // selected chat in the Assistant tab
  settingsOpen: boolean;
  status: Status | null;
  goHome: () => void;
  openProject: (id: string, tab?: Nav["tab"]) => void;
  setTab: (t: Nav["tab"]) => void;
  openSource: (id: string, at?: OpenAt) => void;
  closeSource: () => void;
  openConversation: (id: string | null) => void;
  setSettingsOpen: (v: boolean) => void;
  setStatus: (s: Status) => void;
};

/** URL hash <-> navigation, e.g. #/p/<projectId>/chat or #/p/<id>/library/<sourceId> */
function readHash(): Pick<Nav, "projectId" | "tab" | "open" | "conversationId"> {
  const [, p, id, tab, extra] = window.location.hash.replace(/^#/, "").split("/");
  if (p !== "p" || !id) return { projectId: null, tab: "library", open: null, conversationId: null };
  const chat = tab === "chat";
  return {
    projectId: id,
    tab: chat ? "chat" : tab === "memory" ? "memory" : tab === "coding" ? "coding" : "library",
    open: tab === "library" && extra ? { id: extra, key: Date.now() } : null,
    conversationId: chat && extra ? extra : null,
  };
}

export const useNav = create<Nav>()((set) => ({
  ...readHash(),
  settingsOpen: false,
  status: null,
  goHome: () => set({ projectId: null, open: null, conversationId: null }),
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
  if (s.projectId === prev.projectId && s.tab === prev.tab && s.open?.id === prev.open?.id &&
      s.conversationId === prev.conversationId) return;
  const extra = s.tab === "chat" ? s.conversationId : s.open?.id;
  const hash = s.projectId ? `#/p/${s.projectId}/${s.tab}${extra ? `/${extra}` : ""}` : "#/";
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
};

export const useToasts = create<{ toasts: Toast[]; push: (t: Omit<Toast, "id">) => void; dismiss: (id: number) => void }>()(
  (set, get) => ({
    toasts: [],
    push: (t) => {
      const id = Date.now() + Math.random();
      set({ toasts: [...get().toasts, { ...t, id }].slice(-4) });
      setTimeout(() => get().dismiss(id), 6000);
    },
    dismiss: (id) => set({ toasts: get().toasts.filter((x) => x.id !== id) }),
  }),
);
