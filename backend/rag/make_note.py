"""Generate a titled research note from a project's sources, with [n] citations the UI can resolve
to the exact moment/page — the same citation shape the chat uses."""
import json

from llm.client import chat_json

from .answer import cite_label, retrieve

NOTE_PROMPT = """You write a concise research note for a PhD researcher from the numbered sources below.

Return STRICT JSON: {"title": "...", "body": "..."}.
- "title": 3–7 words naming the note's topic (the question's language).
- "body": Markdown. Short paragraphs or bullets. Cite every claim with its source number in square
  brackets, e.g. [2] or [1][3]. Use ONLY the numbered sources; if they barely cover the topic, write a
  short note and say what is missing. Keep interview quotes exact.
Do not add anything outside the JSON."""


def _source_payload(i: int, c: dict) -> dict:
    return {"n": i, "source_id": c["source_id"], "kind": c["source_type"], "title": c["source_title"],
            "start": c.get("start", -1), "end": c.get("end", -1), "page": c.get("page", -1),
            "speaker": c.get("speaker", ""), "summary": bool(c.get("is_summary")),
            "text": c["text"][:3000]}


def generate(project_id: str, topic: str, where: str | None = None) -> dict:
    """-> {title, body, sources}. Raises if the model returns nothing usable."""
    found = retrieve(project_id, topic, top_k=8, where=where)
    blocks = [f"[{i}] ({cite_label(c)})\n{c['text']}" for i, c in enumerate(found, start=1)]
    context = "\n\n".join(blocks) if blocks else "(no sources found)"
    out = chat_json([
        {"role": "system", "content": NOTE_PROMPT},
        {"role": "user", "content": f"Topic: {topic}\n\nSources:\n{context}"},
    ], max_tokens=1200)
    title = (out.get("title") or topic)[:120].strip()
    body = (out.get("body") or "").strip()
    if not body:
        raise ValueError("The model returned an empty note.")
    sources = [_source_payload(i, c) for i, c in enumerate(found, start=1)]
    return {"title": title, "body": body, "sources": sources}
