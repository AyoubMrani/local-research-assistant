import { API_BASE } from "./env";

export type Project = {
  id: string;
  name: string;
  description: string;
  color: string;
  archived: boolean;
  archived_at: number;
  created_at: number;
  updated_at: number;
  interviews: number;
  articles: number;
  hours: number;
};

export type Source = {
  id: string;
  project_id: string;
  kind: "interview" | "article";
  title: string;
  filename: string;
  status: "stored" | "queued" | "processing" | "ready" | "error";
  stage: string;
  progress: number;
  error: string;
  duration: number | null;
  pages: number | null;
  languages: string;
  speakers_json: string;
  num_speakers: number | null;
  chunks: number;
  summary: string;
  summary_status: "" | "queued" | "running" | "ready" | "error";
  want_summary: boolean;
  created_at: number;
};

export type Code = { id: string; project_id: string; name: string; color: string; description: string; count: number };

export type Excerpt = {
  id: string;
  project_id: string;
  source_id: string;
  code_id: string;
  text: string;
  speaker: string;
  speaker_name?: string;
  source_title?: string;
  start: number;
  end: number;
  page: number;
  note: string;
  created_at: number;
};

export type Matrix = {
  codes: Omit<Code, "count">[];
  rows: { key: string; source_id: string; source_title: string; kind: string; speaker: string; participant: string; role?: Role | null; voice?: Voice | null }[];
  cells: Record<string, Record<string, number>>;
};

export type Exported = { path: string; name: string; folder: string };

export type Turn = {
  start: number;
  end: number;
  speaker: string;
  text: string;
  language: string | null;
  emotion: string | null;
  emotion_score: number;
  delivery: string[];
  events: string[];
};

export type Role = "narrator" | "interviewer" | "participant";
export type Voice = "female" | "male" | "uncertain";

export type SpeakerInfo = {
  voice?: Voice;
  voice_confidence?: number;
  pitch_hz?: number | null;
  voice_note?: string;
  voice_samples?: number;
  voice_edited?: boolean;
  role?: Role;
  role_confidence?: number;
  role_reason?: string;
  role_edited?: boolean;
  suggested_name?: string | null;
};

export type Transcript = {
  source: Source;
  names: Record<string, string>;
  duration: number;
  languages: string[];
  speakers: string[];
  turns: Turn[];
  speaker_info: Record<string, SpeakerInfo>;
};

export type Citation = {
  n: number;
  source_id: string;
  kind: "interview" | "article" | "web";
  title: string;
  start: number;
  end?: number;
  page: number;
  speaker: string;
  summary?: boolean;   // a whole-source summary (the assistant summarized the source)
  url?: string;        // web citations: the page to open
  text: string;
};

export type Note = {
  id: string;
  project_id: string;
  title: string;
  body: string;
  color: string;
  include_in_chat: boolean;
  origin: "user" | "assistant";
  sources: Citation[];
  created_at: number;
  updated_at: number;
};

export type Conversation = {
  id: string;
  project_id: string;
  title: string;
  created_at: number;
  updated_at: number;
  messages: number;
};

export type Checks = {
  checks: { n: number; claim: string; score: number; ok: boolean }[];
  weak: number[];
  verified: number;
  total: number;
  query?: string | null;       // rewritten search query (follow-ups)
  memory_used?: string[];      // memories given to the assistant
};

export type Message = {
  id: string;
  role: "user" | "assistant";
  content: string;
  sources: Citation[];
  checks?: Checks | Record<string, never>;
  created_at: number;
};

export type MemoryItem = {
  id: string;
  project_id: string;
  text: string;
  kind: "fact" | "preference" | "decision";
  pinned: boolean;
  origin: "auto" | "user";
  conversation_id: string;
  created_at: number;
  updated_at: number;
};

export type WebSearchStatus = { configured: boolean; provider: string };

export type Status = {
  llm: "stopped" | "starting" | "ready";
  warm: boolean;
  busy: boolean;
  vram_mb: number;
  setup_ready: boolean;
  gpu_warning?: string | null;
  gpu_name?: string;
  gpu_cuda?: boolean;
  gpu_total_mb?: number;
};

export type SetupComponent = {
  id: string;
  label: string;
  description: string;
  size_gb: number;
  installed: boolean;
  progress: { value: number; detail: string } | null;
  error: string | null;
};

export type SetupStatus = {
  ready: boolean;
  running: boolean;
  current: string | null;
  components: SetupComponent[];
  home: string;
  packaged: boolean;
  free_gb: number;
  missing_gb: number;
  gpu: { name: string; vram_gb: number; cuda: boolean };
};

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(API_BASE + path, init);
  if (!r.ok) {
    let detail = r.statusText;
    try {
      detail = (await r.json()).detail ?? detail;
    } catch { /* not json */ }
    throw new Error(detail);
  }
  return r.json() as Promise<T>;
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

export const api = {
  status: () => req<Status>("/api/status"),
  setupStatus: () => req<SetupStatus>("/api/setup/status"),
  setupStart: () => req("/api/setup/start", { method: "POST" }),
  setupImport: (path: string, includeData: boolean) =>
    req<{ imported: string[]; data: string; status: SetupStatus }>("/api/setup/import", json("POST", { path, include_data: includeData })),
  projects: () => req<Project[]>("/api/projects"),
  project: (id: string) => req<Project>(`/api/projects/${id}`),
  createProject: (b: { name: string; description: string; color: string }) =>
    req<Project>("/api/projects", json("POST", b)),
  updateProject: (id: string, b: Partial<Project>) => req<Project>(`/api/projects/${id}`, json("PATCH", b)),
  deleteProject: (id: string) => req(`/api/projects/${id}`, { method: "DELETE" }),

  notes: (pid: string) => req<Note[]>(`/api/projects/${pid}/notes`),
  createNote: (pid: string, b: Partial<Note>) => req<Note>(`/api/projects/${pid}/notes`, json("POST", b)),
  updateNote: (id: string, b: Partial<Note>) => req<Note>(`/api/notes/${id}`, json("PATCH", b)),
  deleteNote: (id: string) => req(`/api/notes/${id}`, { method: "DELETE" }),
  generateNote: (pid: string, b: { topic: string; source_ids?: string[]; include_in_chat?: boolean }) =>
    req<Note>(`/api/projects/${pid}/notes/generate`, json("POST", b)),

  webSearch: () => req<WebSearchStatus>("/api/websearch"),
  setWebSearchKey: (b: { provider: "tavily" | "brave"; key: string }) =>
    req<WebSearchStatus>("/api/websearch", json("PUT", b)),
  clearWebSearchKey: () => req<WebSearchStatus>("/api/websearch", { method: "DELETE" }),

  sources: (pid: string) => req<Source[]>(`/api/projects/${pid}/sources`),
  upload: (pid: string, files: File[], opts: { numSpeakers?: number; transcribe: boolean; summarize: boolean }) => {
    const fd = new FormData();
    files.forEach((f) => fd.append("files", f));
    if (opts.numSpeakers) fd.append("num_speakers", String(opts.numSpeakers));
    fd.append("auto_transcribe", String(opts.transcribe));
    fd.append("auto_summarize", String(opts.summarize));
    return req<Source[]>(`/api/projects/${pid}/sources`, { method: "POST", body: fd });
  },
  transcribe: (id: string) => req(`/api/sources/${id}/transcribe`, { method: "POST" }),
  summarize: (id: string, redo = false) => req(`/api/sources/${id}/summarize`, json("POST", { redo })),
  summarizeAll: (pid: string) => req<{ queued: number }>(`/api/projects/${pid}/summarize-all`, { method: "POST" }),

  codes: (pid: string) => req<Code[]>(`/api/projects/${pid}/codes`),
  createCode: (pid: string, b: { name: string; description?: string; color?: string }) =>
    req<Code>(`/api/projects/${pid}/codes`, json("POST", b)),
  updateCode: (id: string, b: Partial<Pick<Code, "name" | "color" | "description">>) => req<Code>(`/api/codes/${id}`, json("PATCH", b)),
  deleteCode: (id: string) => req(`/api/codes/${id}`, { method: "DELETE" }),
  suggestCodes: (pid: string) =>
    req<{ themes: { name: string; description: string }[] }>(`/api/projects/${pid}/codes/suggest`, { method: "POST" }),
  excerpts: (pid: string, sourceId?: string) =>
    req<Excerpt[]>(`/api/projects/${pid}/excerpts${sourceId ? `?source_id=${sourceId}` : ""}`),
  createExcerpt: (pid: string, b: Omit<Excerpt, "id" | "project_id" | "created_at" | "note" | "page"> & { page?: number }) =>
    req<Excerpt>(`/api/projects/${pid}/excerpts`, json("POST", b)),
  updateExcerpt: (id: string, b: { note?: string; code_id?: string }) => req<Excerpt>(`/api/excerpts/${id}`, json("PATCH", b)),
  deleteExcerpt: (id: string) => req(`/api/excerpts/${id}`, { method: "DELETE" }),
  matrix: (pid: string) => req<Matrix>(`/api/projects/${pid}/coding/matrix`),

  exportSource: (id: string, format: "docx" | "srt" | "summary") =>
    req<Exported>(`/api/sources/${id}/export?format=${format}`, { method: "POST" }),
  exportConversation: (cid: string) => req<Exported>(`/api/conversations/${cid}/export`, { method: "POST" }),
  exportCoding: (pid: string, format: "docx" | "csv") =>
    req<Exported>(`/api/projects/${pid}/coding/export?format=${format}`, { method: "POST" }),
  reveal: (path: string) => req(`/api/reveal`, json("POST", { path })),
  deleteSource: (id: string) => req(`/api/sources/${id}`, { method: "DELETE" }),
  retrySource: (id: string) => req(`/api/sources/${id}/retry`, { method: "POST" }),
  source: (id: string) => req<Source>(`/api/sources/${id}`),
  transcript: (id: string) => req<Transcript>(`/api/sources/${id}/transcript`),
  analyzeSpeakers: (id: string) => req(`/api/sources/${id}/analyze-speakers`, { method: "POST" }),
  updateSpeakerInfo: (id: string, changes: Record<string, { role?: Role; voice?: Voice }>) =>
    req(`/api/sources/${id}/speaker-info`, json("PATCH", changes)),
  renameSpeakers: (id: string, names: Record<string, string>) =>
    req(`/api/sources/${id}/speakers`, json("PATCH", names)),
  mediaUrl: (id: string) => `${API_BASE}/api/sources/${id}/media`,
  videoUrl: (id: string) => `${API_BASE}/api/sources/${id}/video`,
  peaks: (id: string) => req<{ peaks: number[]; duration: number }>(`/api/sources/${id}/peaks`),
  restartModel: () => req<Status>("/api/llm/restart", { method: "POST" }),
  unloadModel: () => req<Status>("/api/llm/unload", { method: "POST" }),
  loadModel: () => req<Status>("/api/llm/load", { method: "POST" }),
  fileUrl: (id: string, page?: number) => `${API_BASE}/api/sources/${id}/file${page && page > 0 ? `#page=${page}` : ""}`,

  conversations: (pid: string) => req<Conversation[]>(`/api/projects/${pid}/conversations`),
  createConversation: (pid: string) => req<Conversation>(`/api/projects/${pid}/conversations`, json("POST", {})),
  renameConversation: (cid: string, title: string) => req<Conversation>(`/api/conversations/${cid}`, json("PATCH", { title })),
  deleteConversation: (cid: string) => req(`/api/conversations/${cid}`, { method: "DELETE" }),
  messages: (cid: string) => req<Message[]>(`/api/conversations/${cid}/messages`),

  memories: (pid: string) => req<MemoryItem[]>(`/api/projects/${pid}/memories`),
  addMemory: (pid: string, b: { text: string; kind: MemoryItem["kind"]; pinned?: boolean }) =>
    req<MemoryItem>(`/api/projects/${pid}/memories`, json("POST", b)),
  updateMemory: (id: string, b: Partial<Pick<MemoryItem, "text" | "kind" | "pinned">>) =>
    req<MemoryItem>(`/api/memories/${id}`, json("PATCH", b)),
  deleteMemory: (id: string) => req(`/api/memories/${id}`, { method: "DELETE" }),
};

/** POST /chat and parse the Server-Sent-Events stream. */
export async function streamChat(
  cid: string,
  body: { question: string; think: boolean; assist?: boolean; web?: boolean },
  on: {
    status?: (text: string) => void;
    notesUsed?: (count: number) => void;
    sources?: (s: Citation[]) => void;
    token?: (t: string) => void;
    title?: (t: string) => void;
    query?: (q: string) => void;
    memoryUsed?: (items: string[]) => void;
    checks?: (c: Checks & { content: string }) => void;
    reasoning?: (t: string) => void;
    done?: () => void;
  },
  signal?: AbortSignal,
) {
  const r = await fetch(`${API_BASE}/api/conversations/${cid}/chat`, { ...json("POST", body), signal });
  if (!r.ok || !r.body) throw new Error(`Chat failed (${r.status})`);
  const reader = r.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let idx: number;
    while ((idx = buf.indexOf("\n\n")) >= 0) {
      const raw = buf.slice(0, idx);
      buf = buf.slice(idx + 2);
      let event = "message";
      let data = "";
      for (const line of raw.split("\n")) {
        if (line.startsWith("event: ")) event = line.slice(7);
        else if (line.startsWith("data: ")) data += line.slice(6);
      }
      if (!data) continue;
      const d = JSON.parse(data);
      if (event === "status") on.status?.(d.text);
      else if (event === "sources") on.sources?.(d);
      else if (event === "token") on.token?.(d.t);
      else if (event === "title") on.title?.(d.title);
      else if (event === "query") on.query?.(d.query);
      else if (event === "memory_used") on.memoryUsed?.(d.items);
      else if (event === "notes_used") on.notesUsed?.(d.count);
      else if (event === "checks") on.checks?.(d);
      else if (event === "reasoning") on.reasoning?.(d.t);
      else if (event === "done") on.done?.();
    }
  }
}
