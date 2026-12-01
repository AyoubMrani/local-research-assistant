"""Qualitative coding: themes (codes), coded excerpts, the participants × themes matrix, AI theme suggestions."""
import json
import time

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from sqlmodel import select

from . import events, jobs, storage
from .db import Code, Excerpt, Source, session

router = APIRouter()

PALETTE = ["#8b5cf6", "#0a84ff", "#ff375f", "#30d158", "#ff9f0a", "#40c8e0", "#bf5af2", "#ffd60a", "#ac8e68", "#64d2ff"]


class CodeIn(BaseModel):
    name: str
    color: str | None = None
    description: str = ""


class ExcerptIn(BaseModel):
    source_id: str
    code_id: str
    text: str
    speaker: str = ""
    start: float = -1.0
    end: float = -1.0
    page: int = -1
    note: str = ""


def _codes(pid: str) -> list[Code]:
    with session() as s:
        return list(s.exec(select(Code).where(Code.project_id == pid).order_by(Code.created_at)).all())


def _excerpts(pid: str, source_id: str | None = None) -> list[Excerpt]:
    with session() as s:
        q = select(Excerpt).where(Excerpt.project_id == pid)
        if source_id:
            q = q.where(Excerpt.source_id == source_id)
        return list(s.exec(q.order_by(Excerpt.created_at)).all())


def _sources(pid: str) -> dict[str, Source]:
    with session() as s:
        return {x.id: x for x in s.exec(select(Source).where(Source.project_id == pid)).all()}


def speaker_name(src: Source | None, label: str) -> str:
    if not src or not label:
        return label
    return json.loads(src.speakers_json or "{}").get(label, label)


# ------------------------------------------------------------------ codes
@router.get("/api/projects/{pid}/codes")
def list_codes(pid: str):
    counts: dict[str, int] = {}
    for e in _excerpts(pid):
        counts[e.code_id] = counts.get(e.code_id, 0) + 1
    return [{**c.model_dump(), "count": counts.get(c.id, 0)} for c in _codes(pid)]


@router.post("/api/projects/{pid}/codes")
def create_code(pid: str, body: CodeIn):
    name = body.name.strip()[:80]
    if not name:
        raise HTTPException(400, "Name required")
    existing = _codes(pid)
    for c in existing:
        if c.name.lower() == name.lower():
            return {**c.model_dump(), "count": 0}
    c = Code(project_id=pid, name=name, description=body.description.strip()[:500],
             color=body.color or PALETTE[len(existing) % len(PALETTE)])
    with session() as s:
        s.add(c)
        s.commit()
    events.publish("coding", {"project_id": pid})
    return {**c.model_dump(), "count": 0}


@router.patch("/api/codes/{code_id}")
def update_code(code_id: str, body: dict):
    with session() as s:
        c = s.get(Code, code_id)
        if not c:
            raise HTTPException(404)
        for k in ("name", "color", "description"):
            if k in body and isinstance(body[k], str):
                setattr(c, k, body[k].strip()[:500])
        s.add(c)
        s.commit()
        s.refresh(c)
    events.publish("coding", {"project_id": c.project_id})
    return c


@router.delete("/api/codes/{code_id}")
def delete_code(code_id: str):
    with session() as s:
        c = s.get(Code, code_id)
        if not c:
            return {"ok": True}
        for e in s.exec(select(Excerpt).where(Excerpt.code_id == code_id)):
            s.delete(e)
        s.delete(c)
        s.commit()
    events.publish("coding", {"project_id": c.project_id})
    return {"ok": True}


# ------------------------------------------------------------------ excerpts
@router.get("/api/projects/{pid}/excerpts")
def list_excerpts(pid: str, source_id: str | None = None, code_id: str | None = None):
    srcs = _sources(pid)
    out = []
    for e in _excerpts(pid, source_id):
        if code_id and e.code_id != code_id:
            continue
        src = srcs.get(e.source_id)
        out.append({**e.model_dump(), "source_title": src.title if src else "",
                    "speaker_name": speaker_name(src, e.speaker)})
    return out


@router.post("/api/projects/{pid}/excerpts")
def create_excerpt(pid: str, body: ExcerptIn):
    if not body.text.strip():
        raise HTTPException(400, "Empty selection")
    e = Excerpt(project_id=pid, **{**body.model_dump(), "text": body.text.strip()[:4000]})
    with session() as s:
        if not s.get(Code, body.code_id):
            raise HTTPException(404, "Theme not found")
        s.add(e)
        s.commit()
    events.publish("coding", {"project_id": pid})
    return e


@router.patch("/api/excerpts/{eid}")
def update_excerpt(eid: str, body: dict):
    with session() as s:
        e = s.get(Excerpt, eid)
        if not e:
            raise HTTPException(404)
        if isinstance(body.get("note"), str):
            e.note = body["note"][:2000]
        if isinstance(body.get("code_id"), str):
            e.code_id = body["code_id"]
        s.add(e)
        s.commit()
        s.refresh(e)
    events.publish("coding", {"project_id": e.project_id})
    return e


@router.delete("/api/excerpts/{eid}")
def delete_excerpt(eid: str):
    with session() as s:
        e = s.get(Excerpt, eid)
        if e:
            s.delete(e)
            s.commit()
            events.publish("coding", {"project_id": e.project_id})
    return {"ok": True}


# ------------------------------------------------------------------ matrix
def matrix_data(pid: str) -> dict:
    """Rows = participants (interview × speaker; articles as a whole), columns = themes, cells = excerpt counts."""
    codes = _codes(pid)
    srcs = _sources(pid)
    rows: dict[str, dict] = {}
    cells: dict[str, dict[str, int]] = {}
    infos: dict[str, dict] = {}
    for e in _excerpts(pid):
        src = srcs.get(e.source_id)
        if not src:
            continue
        name = speaker_name(src, e.speaker) if src.kind == "interview" else ""
        key = f"{src.id}|{e.speaker if src.kind == 'interview' else ''}"
        if src.kind == "interview" and src.id not in infos:
            infos[src.id] = (storage.read_transcript(pid, src.id) or {}).get("speaker_info") or {}
        si = infos.get(src.id, {}).get(e.speaker, {}) if src.kind == "interview" else {}
        rows.setdefault(key, {"key": key, "source_id": src.id, "source_title": src.title,
                              "kind": src.kind, "speaker": e.speaker, "participant": name or src.title,
                              "role": si.get("role"), "voice": si.get("voice")})
        cells.setdefault(key, {})
        cells[key][e.code_id] = cells[key].get(e.code_id, 0) + 1
    ordered = sorted(rows.values(), key=lambda r: (r["source_title"].lower(), r["participant"].lower()))
    return {"codes": [c.model_dump() for c in codes], "rows": ordered, "cells": cells}


@router.get("/api/projects/{pid}/coding/matrix")
def matrix(pid: str):
    return matrix_data(pid)


# ------------------------------------------------------------------ AI suggestions
SUGGEST_PROMPT = """You help a PhD researcher with qualitative thematic analysis (Braun & Clarke style).
From the material below, propose 5 to 8 candidate THEMES (codes) that recur across the sources.
Each theme: a short name (2–5 words) and a one-sentence description of what to code under it.
Avoid themes already in the codebook. Write in the same language as the material unless preferences say otherwise.
Return JSON: {"themes": [{"name": "...", "description": "..."}]}"""


@router.post("/api/projects/{pid}/codes/suggest")
def suggest_codes(pid: str):
    from llm import server
    from llm.client import chat_json
    from rag import memory
    from rag.summarize import _source_rows

    srcs = [s for s in _sources(pid).values() if s.status == "ready"]
    if not srcs:
        raise HTTPException(400, "Add and process some sources first")
    # Prefer summaries (cover whole sources); otherwise sample passages from each source.
    material = []
    for s in sorted(srcs, key=lambda x: x.kind):  # interviews first
        if s.summary:
            material.append(f"### {s.title} ({s.kind}, summary)\n{s.summary[:2500]}")
        else:
            rows = _source_rows(pid, s.id)
            step = max(1, len(rows) // 4)
            sample = "\n".join(r["text"][:600] for r in rows[::step][:4])
            material.append(f"### {s.title} ({s.kind}, excerpts)\n{sample}")
    text = "\n\n".join(material)[:14000]
    known = ", ".join(c.name for c in _codes(pid)) or "(empty)"
    prefs = [m.text for m in memory.list_memories(pid) if m.kind == "preference" or m.pinned]
    with jobs.gpu_lock:
        if not server.is_up():
            server.start()
        data = chat_json([
            {"role": "system", "content": SUGGEST_PROMPT + ("\nPreferences: " + "; ".join(prefs) if prefs else "")},
            {"role": "user", "content": f"Current codebook: {known}\n\nMaterial:\n{text}"},
        ], max_tokens=700)
    out = []
    for t in (data.get("themes") or [])[:8]:
        if isinstance(t, dict) and isinstance(t.get("name"), str) and t["name"].strip():
            out.append({"name": t["name"].strip()[:80], "description": str(t.get("description", ""))[:300]})
    return {"themes": out, "generated_at": time.time()}


__all__ = ["router", "matrix_data", "speaker_name", "storage"]
