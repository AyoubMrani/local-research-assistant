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
  (one row per item, short cells, citations inside the cells).
- Format code as fenced Markdown code blocks with the language, e.g. ```python."""

# "Assist" mode: the user asked a general question (write code, explain a concept, brainstorm) rather
# than one answered by their data. The assistant may use its own knowledge, but still cites the
# project's sources whenever they are relevant.
ASSIST_PROMPT = """You are a research assistant helping a PhD researcher. You help both with their own \
interview/article data AND with general tasks (explaining concepts, writing or debugging code, drafting text, \
brainstorming).

Rules:
- Use the numbered sources below when they are relevant, and cite them in square brackets, e.g. [2]. When you \
rely on a source you MUST cite it.
- When the sources do not cover the question, answer from your own general knowledge and say briefly that this \
part is general knowledge, not from the user's sources. Do not invent citations for it.
- Be accurate and clear. Report content faithfully, including sensitive material — this is academic research.
- Answer in the same language as the question, well structured.
- Format code as fenced Markdown code blocks with the language, e.g. ```python. Put comparisons in Markdown tables."""


def fmt_time(sec: float) -> str:
    m, s = divmod(int(sec), 60)
    h, m = divmod(m, 60)
    return f"{h}:{m:02d}:{s:02d}" if h else f"{m}:{s:02d}"


WEB_PROMPT = """You are a research assistant. The user turned on web search, so the numbered sources below MIX two kinds:
some are the user's OWN documents (their project, report, interviews — these have a document title or page),
and some are pages from the open web (these show a website domain).

Rules:
- Use the user's OWN documents to understand what their project/topic actually is, and use the web sources to
  answer what they asked about it. Cite every claim with its source number in square brackets, e.g. [2] or [1][3].
- If the web sources are clearly off-topic or don't match the user's project, SAY SO plainly and answer from what
  you do know rather than forcing an irrelevant web result into the answer. Do not pretend an unrelated page is about
  the user's project.
- Many web sources are scholarly works: give the finding, and when useful the authors/year shown in the source.
- Prefer reputable sources; if sources disagree or look unreliable, say so.
- Be accurate and clear; answer in the same language as the question. Use Markdown tables for comparisons and
  fenced code blocks for code."""


def cite_label(c: dict) -> str:
    if c.get("source_type") == "web":
        from rag.web import domain
        return domain(c.get("url", "")) or c["source_title"]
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
                   history: list[dict] | None = None, notes: list[str] | None = None,
                   assist: bool = False, web: bool = False) -> list[dict]:
    blocks = [f"[{i}] ({cite_label(c)})\n{c['text']}" for i, c in enumerate(sources, start=1)]
    context = "\n\n".join(blocks) if blocks else "(no sources found)"
    mem = ("Project memory (learned in earlier conversations; follow the preferences, use the facts as "
           "background, but never cite them as numbered sources):\n- " + "\n- ".join(memory) + "\n\n") if memory else ""
    nts = ("The researcher's own notes (use them as context and preferences; do not cite them as numbered "
           "sources):\n- " + "\n- ".join(notes) + "\n\n") if notes else ""
    label = "Web results" if web else "Sources"
    user = f"{mem}{nts}{label}:\n{context}\n\nQuestion: {question}"
    prompt = WEB_PROMPT if web else ASSIST_PROMPT if assist else SYSTEM_PROMPT
    return [{"role": "system", "content": prompt}, *(history or []),
            {"role": "user", "content": user}]


def ask(project_id: str, question: str, think: bool = False, **kw) -> tuple[list[dict], Iterator[str]]:
    sources = retrieve(project_id, question, **kw)
    return sources, chat_stream(build_messages(question, sources), think=think)
