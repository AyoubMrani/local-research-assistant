import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { Source, Status } from "./api";
import { API_BASE } from "./env";
import { useNav, useToasts } from "./store";

/** Subscribe to backend Server-Sent Events and keep the query cache live. */
export function useLiveEvents() {
  const qc = useQueryClient();
  const setStatus = useNav((s) => s.setStatus);

  useEffect(() => {
    const es = new EventSource(`${API_BASE}/api/events`);

    es.addEventListener("status", (e) => setStatus(JSON.parse((e as MessageEvent).data) as Status));

    es.addEventListener("source", (e) => {
      const src = JSON.parse((e as MessageEvent).data) as Source;
      qc.setQueryData(["source", src.id], src);
      qc.setQueryData<Source[]>(["sources", src.project_id], (old) => {
        if (!old) return old;
        const i = old.findIndex((x) => x.id === src.id);
        if (i < 0) return [src, ...old];
        const next = old.slice();
        next[i] = src;
        return next;
      });
      if (src.status === "ready" || src.status === "error") {
        qc.invalidateQueries({ queryKey: ["projects"] });
        qc.invalidateQueries({ queryKey: ["transcript", src.id] });
      }
    });

    es.addEventListener("coding", (e) => {
      const d = JSON.parse((e as MessageEvent).data) as { project_id: string };
      qc.invalidateQueries({ queryKey: ["codes", d.project_id] });
      qc.invalidateQueries({ queryKey: ["excerpts", d.project_id] });
      qc.invalidateQueries({ queryKey: ["matrix", d.project_id] });
    });

    es.addEventListener("memory", (e) => {
      const d = JSON.parse((e as MessageEvent).data) as { project_id: string; items: { text: string }[] };
      qc.invalidateQueries({ queryKey: ["memories", d.project_id] });
      for (const m of d.items) useToasts.getState().push({ icon: "memory", title: "Remembered", text: m.text });
    });

    es.addEventListener("source_deleted", (e) => {
      const d = JSON.parse((e as MessageEvent).data) as { id: string; project_id: string };
      qc.setQueryData<Source[]>(["sources", d.project_id], (old) => old?.filter((x) => x.id !== d.id));
      qc.invalidateQueries({ queryKey: ["projects"] });
    });

    // Poll status occasionally too (LLM up/down, VRAM).
    const t = setInterval(() => {
      fetch(`${API_BASE}/api/status`).then((r) => r.json()).then(setStatus).catch(() => {});
    }, 5000);

    return () => {
      es.close();
      clearInterval(t);
    };
  }, [qc, setStatus]);
}
