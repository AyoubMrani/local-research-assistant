"""Background job queue. One worker thread = one GPU job at a time.

GPU policy (8 GB): audio jobs stop the LLM first; it restarts on the next chat.
`gpu_lock` is shared with chat so they never run heavy work at the same time.
"""
import json
import queue
import threading
import time
import traceback

from core.gpu import setup_cuda_dlls

from . import events, storage
from .db import Project, Source, session

# A plain Lock (not RLock): the chat stream may resume on a different worker thread than the
# one that acquired it, and only Lock can be released from another thread.
gpu_lock = threading.Lock()
_q: "queue.Queue[tuple[str, str]]" = queue.Queue()
_current: dict = {"source_id": None}


def enqueue(source_id: str, action: str = "process") -> None:
    _q.put((action, source_id))


def busy() -> bool:
    return _current["source_id"] is not None or not _q.empty()


def pending_ingest(project_id: str) -> bool:
    """True while this project still has files being imported/transcribed (not yet indexed)."""
    from sqlmodel import select
    with session() as s:
        rows = s.exec(select(Source).where(Source.project_id == project_id,
                                           Source.status.in_(["queued", "processing"]))).all()
    return len(rows) > 0


def _update(src: Source, **fields) -> None:
    with session() as s:
        db = s.get(Source, src.id)
        if not db:
            return
        for k, v in fields.items():
            setattr(db, k, v)
        s.add(db)
        s.commit()
        s.refresh(db)
    for k, v in fields.items():
        setattr(src, k, v)
    events.publish("source", db.model_dump())


def _touch_project(project_id: str) -> None:
    with session() as s:
        p = s.get(Project, project_id)
        if p:
            p.updated_at = time.time()
            s.add(p)
            s.commit()


# ------------------------------------------------------------------ processors
def _process_interview(src: Source) -> None:
    from llm import server
    from pipelines.audio.run import process
    from rag.indexing import interview_rows
    from rag.store import add_chunks, delete_source

    server.stop()   # free VRAM for Whisper / pyannote / emotion models
    last = {"t": 0.0}

    def on_progress(stage: str, frac: float):
        now = time.time()
        if now - last["t"] > 0.4 or frac >= 1.0:   # throttle DB writes / events
            last["t"] = now
            _update(src, stage=stage, progress=round(frac * 0.92, 3))

    orig = storage.original_path(src.project_id, src.id, src.filename)
    result = process(orig, storage.source_dir(src.project_id, src.id),
                     num_speakers=src.num_speakers, log=lambda m: None, on_progress=on_progress)
    storage.transcript_path(src.project_id, src.id).write_text(
        json.dumps(result, ensure_ascii=False, indent=1), encoding="utf-8")

    _update(src, stage="Identifying narrator and speakers", progress=0.93, duration=result["duration"],
            languages=",".join(result["languages"]))
    _add_roles(src, result)
    _update(src, stage="Indexing", progress=0.96)
    delete_source(src.project_id, src.id)
    n = add_chunks(src.project_id, interview_rows(src.id, src.title, result["turns"], display_names(src, result)))
    _update(src, chunks=n)


def display_names(src: Source, transcript: dict) -> dict[str, str]:
    """Label -> how the assistant sees the speaker, e.g. "Carolyn Gusoff (CBS 2 News) [narrator]"."""
    names = json.loads(src.speakers_json or "{}")
    info = transcript.get("speaker_info") or {}
    out = {}
    for label in transcript.get("speakers", []):
        name = names.get(label, label)
        role = (info.get(label) or {}).get("role")
        out[label] = f"{name} [{role}]" if role in ("narrator", "interviewer") else name
    return out


def _add_roles(src: Source, transcript: dict) -> None:
    """Narrator / interviewer / participant (+ names stated in the recording). Needs the language model."""
    from llm import server
    from pipelines.audio.speakers import detect_roles

    try:
        if not server.is_up():
            server.start()
        roles = detect_roles(transcript["turns"], transcript["duration"])
    except Exception as e:  # roles are a bonus: never fail the import because of them
        print("role detection failed:", e)
        return
    info = transcript.setdefault("speaker_info", {})
    for label, r in roles.items():
        cur = info.setdefault(label, {})
        if not cur.get("role_edited"):
            cur.update(r)
    storage.transcript_path(src.project_id, src.id).write_text(
        json.dumps(transcript, ensure_ascii=False, indent=1), encoding="utf-8")
    # Fill in names the recording states explicitly, but never overwrite a name the user chose.
    names = json.loads(src.speakers_json or "{}")
    changed = False
    for label, r in roles.items():
        if r.get("suggested_name") and label not in names:
            names[label] = r["suggested_name"]
            changed = True
    if changed:
        _update(src, speakers_json=json.dumps(names, ensure_ascii=False))


def _analyze_speakers(src: Source) -> None:
    """For interviews transcribed before speaker analysis existed (or to redo it)."""
    from llm import server
    from pipelines.audio.ingest import load_wav
    from pipelines.audio.speakers import classify_voices

    tr = storage.read_transcript(src.project_id, src.id)
    if not tr:
        return
    _update(src, stage="Recognizing voices", progress=0.2)
    server.stop()   # the voice model needs the GPU for a moment
    voices = classify_voices(load_wav(storage.source_dir(src.project_id, src.id) / "audio.wav"), tr["turns"])
    info = tr.setdefault("speaker_info", {})
    for label, v in voices.items():
        cur = info.setdefault(label, {})
        if not cur.get("voice_edited"):
            cur.update(v)
    storage.transcript_path(src.project_id, src.id).write_text(json.dumps(tr, ensure_ascii=False, indent=1), encoding="utf-8")
    _update(src, stage="Identifying narrator and speakers", progress=0.6)
    _add_roles(src, tr)
    _reindex_interview(src)
    _update(src, stage="", progress=1.0)


def _process_article(src: Source) -> None:
    from pipelines.docs.parse import parse
    from rag.indexing import article_rows
    from rag.store import add_chunks, delete_source

    _update(src, stage="Reading document", progress=0.1)
    orig = storage.original_path(src.project_id, src.id, src.filename)
    doc = parse(orig)
    (storage.source_dir(src.project_id, src.id) / "parsed.md").write_text(doc.markdown, encoding="utf-8")
    pages = max((c.page or 0 for c in doc.chunks), default=0) or None
    # The stored file is "original.pdf", so parse() falls back to "original" when it finds no title.
    title = doc.title if doc.title and doc.title != orig.stem else src.title
    _update(src, stage="Indexing", progress=0.7, pages=pages, title=title[:200])
    delete_source(src.project_id, src.id)
    n = add_chunks(src.project_id, article_rows(src.id, src.title, doc.chunks))
    _update(src, chunks=n)


def _reindex_interview(src: Source) -> None:
    """After renaming speakers: rebuild this interview's chunks with the new names."""
    from rag.indexing import interview_rows
    from rag.store import add_chunks, delete_source

    tr = storage.read_transcript(src.project_id, src.id)
    if not tr:
        return
    with session() as s:
        fresh = s.get(Source, src.id) or src     # names may have just changed
    delete_source(src.project_id, src.id)
    add_chunks(src.project_id, interview_rows(src.id, src.title, tr["turns"], display_names(fresh, tr)))


# ------------------------------------------------------------------ worker loop
def _worker() -> None:
    setup_cuda_dlls()
    while True:
        action, sid = _q.get()
        with session() as s:
            src = s.get(Source, sid)
        if not src:
            continue
        _current["source_id"] = sid
        try:
            if action == "summarize":
                with gpu_lock:
                    run_summary(src)
                continue
            with gpu_lock:
                if action == "reindex":
                    _reindex_interview(src)
                elif action == "speakers":
                    _analyze_speakers(src)
                    events.publish("source", src.model_dump())
                else:
                    _update(src, status="processing", stage="Starting", progress=0.0, error="")
                    if src.kind == "interview":
                        _process_interview(src)
                    else:
                        _process_article(src)
                    _update(src, status="ready", stage="", progress=1.0)
                    _touch_project(src.project_id)
            if action == "process" and src.want_summary:
                enqueue(src.id, "summarize")
        except Exception as e:  # keep the worker alive
            traceback.print_exc()
            if action == "summarize":
                _update(src, summary_status="error", error=f"Summary failed: {e}"[:500])
            else:
                _update(src, status="error", error=f"{type(e).__name__}: {e}"[:500])
        finally:
            _current["source_id"] = None
            if _q.empty():
                from rag.models import unload_bulk_embedder
                unload_bulk_embedder()


def run_summary(src: Source, on_progress=None) -> str:
    """Summarize a whole source (caller must hold gpu_lock). Saves and returns the Markdown summary."""
    from llm import server
    from rag import memory
    from rag.summarize import summarize

    if src.status != "ready":
        raise ValueError("The source must be processed before it can be summarized")
    if not server.is_up():
        _update(src, summary_status="running", stage="Starting the language model")
        server.start()

    def progress(i: int, n: int):
        _update(src, summary_status="running", stage=f"Summarizing {min(i + 1, n)}/{n}" if i < n else "Finishing")
        if on_progress:
            on_progress(i, n)

    prefs = [m.text for m in memory.list_memories(src.project_id) if m.kind == "preference" or m.pinned]
    text = summarize(src.project_id, src.id, src.title, src.kind, prefs, progress)
    _update(src, summary=text, summary_status="ready", stage="")
    return text


def start_worker() -> None:
    threading.Thread(target=_worker, name="job-worker", daemon=True).start()
    # Resume anything interrupted by a restart.
    with session() as s:
        from sqlmodel import select
        for src in s.exec(select(Source).where(Source.status.in_(["queued", "processing"]))):
            enqueue(src.id)
        for src in s.exec(select(Source).where(Source.summary_status.in_(["queued", "running"]),
                                               Source.status == "ready")):
            enqueue(src.id, "summarize")
