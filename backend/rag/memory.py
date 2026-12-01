"""Long-term project memory: facts the assistant learns from conversations (or the user adds).

- Learned automatically after each answer (small LLM call, JSON output).
- Retrieved for every question: pinned memories always, plus the most relevant others.
- Stored in SQLite with their embedding (a project has at most a few hundred, so numpy is plenty).
"""
import json
import re
import time

import numpy as np
from sqlmodel import select

from app.db import Memory, session

MAX_RELEVANT = 6
MIN_SIMILARITY = 0.35
DUPLICATE_SIMILARITY = 0.88


def _embed(texts: list[str]) -> np.ndarray:
    from rag.models import query_embedder
    return query_embedder().encode(texts, normalize_embeddings=True)


def _embed_query(q: str) -> np.ndarray:
    from rag.models import query_embedder
    return query_embedder().encode([q], prompt_name="query", normalize_embeddings=True)[0]


def list_memories(project_id: str) -> list[Memory]:
    with session() as s:
        return list(s.exec(select(Memory).where(Memory.project_id == project_id)
                           .order_by(Memory.pinned.desc(), Memory.updated_at.desc())).all())


def _is_duplicate(vec: np.ndarray, existing: list[Memory]) -> Memory | None:
    for m in existing:
        v = json.loads(m.vector_json or "[]")
        if v and float(np.dot(vec, np.asarray(v))) >= DUPLICATE_SIMILARITY:
            return m
    return None


def add(project_id: str, text: str, kind: str = "fact", pinned: bool = False,
        origin: str = "user", conversation_id: str = "") -> Memory | None:
    text = text.strip()
    if not text:
        return None
    vec = _embed([text])[0]
    existing = list_memories(project_id)
    dup = _is_duplicate(vec, existing)
    if dup:
        if origin == "user" and dup.text != text:   # user rewording wins
            return update(dup.id, text=text)
        return None
    m = Memory(project_id=project_id, text=text[:500], kind=kind if kind in ("fact", "preference", "decision") else "fact",
               pinned=pinned, origin=origin, conversation_id=conversation_id,
               vector_json=json.dumps([round(float(x), 5) for x in vec]))
    with session() as s:
        s.add(m)
        s.commit()
    return m


def update(memory_id: str, **fields) -> Memory | None:
    with session() as s:
        m = s.get(Memory, memory_id)
        if not m:
            return None
        if "text" in fields and fields["text"] and fields["text"].strip() != m.text:
            m.text = fields["text"].strip()[:500]
            m.vector_json = json.dumps([round(float(x), 5) for x in _embed([m.text])[0]])
        for k in ("kind", "pinned"):
            if k in fields and fields[k] is not None:
                setattr(m, k, fields[k])
        m.updated_at = time.time()
        s.add(m)
        s.commit()
        s.refresh(m)
    return m


def delete(memory_id: str) -> None:
    with session() as s:
        m = s.get(Memory, memory_id)
        if m:
            s.delete(m)
            s.commit()


def relevant(project_id: str, query: str) -> list[str]:
    """Pinned memories + the most relevant others, as plain sentences for the prompt."""
    mems = list_memories(project_id)
    if not mems:
        return []
    pinned = [m for m in mems if m.pinned]
    others = [m for m in mems if not m.pinned and m.vector_json != "[]"]
    picked = []
    if others:
        q = _embed_query(query)
        scored = sorted(((float(np.dot(q, np.asarray(json.loads(m.vector_json)))), m) for m in others),
                        key=lambda x: x[0], reverse=True)
        picked = [m for sc, m in scored[:MAX_RELEVANT] if sc >= MIN_SIMILARITY]
    # Preferences always apply (e.g. "answer in French"), even if not similar to the question.
    prefs = [m for m in others if m.kind == "preference" and m not in picked]
    return [m.text for m in pinned + picked + prefs]


EXTRACT_PROMPT = """You maintain the long-term memory of a researcher's project assistant.
From the latest exchange, keep ONLY durable information that the USER stated about themselves or their research
and that will still be true and useful weeks from now. Usually there is nothing to keep: return an empty list.

KEEP (examples):
- "The research question is how Moroccan schools respond to peer sexual harassment."   (research aim)
- "Speaker 2 in the interview 'Talking To Kids' is a school counsellor."                 (identity the user gave)
- "Always answer in French."                                                            (explicit preference)
- "The user decided to use thematic analysis following Braun & Clarke."                 (decision)

NEVER KEEP:
- anything the assistant found in the sources (statistics, dates, findings) — it can be searched again;
- what the user is doing right now ("the user is reading…", "the user asked about…");
- guesses about the user's intentions or style that they did not state;
- facts already present in the existing memory.

At most 2 items. Each item: one short self-contained sentence, written in the same language the user wrote in.
Return JSON: {"memories": [{"text": "...", "kind": "fact" | "preference" | "decision"}]}"""


# Transient "what the user is doing now" statements slip through sometimes; drop them.
TRANSIENT = re.compile(
    r"\b(is|are)\s+(currently\s+|now\s+)?(analy[sz]ing|reading|consulting|asking|looking|reviewing|"
    r"exploring|examining|interested in|working on)\b|\b(en train de|consulte|analyse actuellement)\b",
    re.IGNORECASE)


def extract(project_id: str, conversation_id: str, question: str, answer: str) -> list[Memory]:
    from llm.client import chat_json

    existing = list_memories(project_id)
    known = "\n".join(f"- {m.text}" for m in existing[:60]) or "(empty)"
    data = chat_json([
        {"role": "system", "content": EXTRACT_PROMPT},
        # Only the user's words can create memories; the reply is context only (truncated).
        {"role": "user", "content": f"Existing memory:\n{known}\n\nUSER MESSAGE:\n{question[:2000]}\n\n"
                                    f"(Assistant reply, for context only:\n{answer[:1200]})"},
    ])
    out = []
    for item in (data.get("memories") or [])[:2]:
        if (isinstance(item, dict) and isinstance(item.get("text"), str) and len(item["text"]) > 8
                and not TRANSIENT.search(item["text"])):
            m = add(project_id, item["text"], item.get("kind", "fact"), origin="auto",
                    conversation_id=conversation_id)
            if m:
                out.append(m)
    return out
