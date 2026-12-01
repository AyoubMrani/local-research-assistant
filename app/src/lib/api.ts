import { API_BASE } from "./env";

export type Project = {
  id: string;
  name: string;
  description: string;
  color: string;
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
  status: "queued" | "processing" | "ready" | "error";
  stage: string;
  progress: number;
  error: string;
  duration: number | null;
  pages: number | null;
  languages: string;
  speakers_json: string;
  num_speakers: number | null;
  chunks: number;
  created_at: number;
};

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

export type Transcript = {
  source: Source;
  names: Record<string, string>;
  duration: number;
  languages: string[];
  speakers: string[];
  turns: Turn[];
};

export type Citation = {
  n: number;
  source_id: string;
  kind: "interview" | "article";
  title: string;
  start: number;
  page: number;
  speaker: string;
  text: string;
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

export type Status = { llm: "stopped" | "starting" | "ready"; warm: boolean; busy: boolean; vram_mb: number };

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
  projects: () => req<Project[]>("/api/projects"),
  project: (id: string) => req<Project>(`/api/projects/${id}`),
  createProject: (b: { name: string; description: string; color: string }) =>
    req<Project>("/api/projects", json("POST", b)),
  updateProject: (id: string, b: Partial<Project>) => req<Project>(`/api/projects/${id}`, json("PATCH", b)),
  deleteProject: (id: string) => req(`/api/projects/${id}`, { method: "DELETE" }),

  sources: (pid: string) => req<Source[]>(`/api/projects/${pid}/sources`),
  upload: (pid: string, files: File[], numSpeakers?: number) => {
    const fd = new FormData();
    files.forEach((f) => fd.append("files", f));
    if (numSpeakers) fd.append("num_speakers", String(numSpeakers));
    return req<Source[]>(`/api/projects/${pid}/sources`, { method: "POST", body: fd });
  },
  deleteSource: (id: string) => req(`/api/sources/${id}`, { method: "DELETE" }),
  retrySource: (id: string) => req(`/api/sources/${id}/retry`, { method: "POST" }),
  source: (id: string) => req<Source>(`/api/sources/${id}`),
  transcript: (id: string) => req<Transcript>(`/api/sources/${id}/transcript`),
  renameSpeakers: (id: string, names: Record<string, string>) =>
    req(`/api/sources/${id}/speakers`, json("PATCH", names)),
  mediaUrl: (id: string) => `${API_BASE}/api/sources/${id}/media`,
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
  body: { question: string; think: boolean },
  on: {
    status?: (text: string) => void;
    sources?: (s: Citation[]) => void;
    token?: (t: string) => void;
    title?: (t: string) => void;
    query?: (q: string) => void;
    memoryUsed?: (items: string[]) => void;
    checks?: (c: Checks & { content: string }) => void;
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
      else if (event === "checks") on.checks?.(d);
      else if (event === "done") on.done?.();
    }
  }
}
