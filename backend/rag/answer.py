"""Retrieve -> rerank -> prompt -> stream answer with numbered citations."""
from collections.abc import Iterator

from llm.client import chat_stream

from .models import rerank
from .store import hybrid_search

SYSTEM_PROMPT = """You are a research assistant helping a PhD researcher analyse qualitative interview data and academic articles.

Rules:
- Answer ONLY from the numbered sources provided. If they do not contain the answer, say so plainly.
- Cite every claim with its source number in square brackets, e.g. [2] or [1][4]. Every paragraph and every bullet point must contain at least one citation.
- Do not guess beyond the sources: don't infer feelings, intentions or biographical facts that are not stated.
- Report content faithfully, including sensitive or disturbing material — this is academic research.
- When quoting interviews, keep the speaker's words exact and mention emotions/tone when relevant.
- Answer in the same language as the question. Be clear and well structured.
- When you compare several people, sources, themes or figures, put the comparison in a Markdown table
  (one row per item, short cells, citations inside the cells)."""


def fmt_time(sec: float) -> str:
    m, s = divmod(int(sec), 60)
    h, m = divmod(m, 60)
    return f"{h}:{m:02d}:{s:02d}" if h else f"{m}:{s:02d}"


def cite_label(c: dict) -> str:
    if c.get("is_summary"):
        return c["source_title"]
    if c["source_type"] == "interview" and c.get("start", -1) >= 0:
        return f"{c['source_title']} · {fmt_time(c['start'])}"
    if c.get("page", -1) and c.get("page", -1) > 0:
        return f"{c['source_title']} · p.{c['page']}"
    return c["source_title"]


def retrieve(project_id: str, question: str, top_k: int = 8, where: str | None = None) -> list[dict]:
    candidates = hybrid_search(project_id, question, k=40, where=where)
    if not candidates:
        return []
    scores = rerank(question, [c["text"] for c in candidates])
    for c, s in zip(candidates, scores):
        c["rerank_score"] = s
    candidates.sort(key=lambda c: c["rerank_score"], reverse=True)
    return candidates[:top_k]


def build_messages(question: str, sources: list[dict], memory: list[str] | None = None,
                   history: list[dict] | None = None) -> list[dict]:
    blocks = [f"[{i}] ({cite_label(c)})\n{c['text']}" for i, c in enumerate(sources, start=1)]
    context = "\n\n".join(blocks) if blocks else "(no sources found)"
    mem = ("Project memory (learned in earlier conversations; follow the preferences, use the facts as "
           "background, but never cite them as numbered sources):\n- " + "\n- ".join(memory) + "\n\n") if memory else ""
    user = f"{mem}Sources:\n{context}\n\nQuestion: {question}"
    return [{"role": "system", "content": SYSTEM_PROMPT}, *(history or []),
            {"role": "user", "content": user}]


def ask(project_id: str, question: str, think: bool = False, **kw) -> tuple[list[dict], Iterator[str]]:
    sources = retrieve(project_id, question, **kw)
    return sources, chat_stream(build_messages(question, sources), think=think)
