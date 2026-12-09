"""Research Assistant API.  Run:  uv run --project backend uvicorn app.main:app --app-dir backend --port 47821"""
import core.config  # noqa: F401  (must be first: forces offline mode for HF libraries)
import asyncio
import json
import threading
import time
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse
from pydantic import BaseModel
from sqlmodel import select

from core.gpu import setup_cuda_dlls

from . import coding, events, exports, jobs, setup, storage
from .db import Code, Conversation, Excerpt, Memory, Message, Note, Project, Source, init_db, session

setup_cuda_dlls()

STATE = {"llm": "stopped", "warm": False}


def _warmup() -> None:
    """Load chat-time models in the background so the first question is fast."""
    import os
    from . import setup
    if not setup.ready() or os.environ.get("PHD_NO_WARMUP"):
        return   # first run (the setup screen downloads the models first), or a test engine
    try:
        from rag.models import query_embedder, reranker
        query_embedder()
        reranker()
        STATE["warm"] = True
        if not jobs.busy():
            _ensure_llm()
    except Exception as e:
        print("warmup failed:", e)


def _ensure_llm() -> None:
    from llm import server
    if server.is_up():
        STATE["llm"] = "ready"
        return
    STATE["llm"] = "starting"
    events.publish("status", status())
    server.start()
    STATE["llm"] = "ready"
    events.publish("status", status())


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    events.bind_loop(asyncio.get_running_loop())
    jobs.start_worker()
    threading.Thread(target=_warmup, daemon=True).start()
    yield
    from llm import server
    server.stop()


app = FastAPI(title="Research Assistant", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])
app.include_router(setup.router)
app.include_router(coding.router)
app.include_router(exports.router)


# ------------------------------------------------------------------ status / events
def status() -> dict:
    from core.gpu import info, vram_used_mb
    from llm import server
    up = server.is_up()
    if up:
        STATE["llm"] = "ready"
    elif STATE["llm"] == "ready":
        STATE["llm"] = "stopped"
    from . import setup
    gpu = info()
    return {"llm": STATE["llm"], "warm": STATE["warm"], "busy": jobs.busy(),
            "vram_mb": vram_used_mb(), "setup_ready": setup.ready(),
            "gpu_warning": server.GPU_NOTE.get("warning") if up else None,
            "gpu_name": gpu["name"], "gpu_cuda": gpu["cuda"], "gpu_total_mb": gpu["total_mb"]}


@app.post("/api/llm/unload")
def unload_llm():
    """Free the graphics card (e.g. to play a game or edit video). The model reloads by itself when
    it's needed again: a chat question, a summary, theme suggestions or speaker analysis."""
    from core.gpu import free_vram
    from llm import server
    from rag import models
    with jobs.gpu_lock:
        server.stop()
        models.reranker.cache_clear()   # the reranker also sits on the GPU (~1 GB)
        free_vram()
        STATE["llm"] = "stopped"
    events.publish("status", status())
    return status()


@app.post("/api/llm/load")
def load_llm():
    with jobs.gpu_lock:
        _ensure_llm()
    return status()


@app.post("/api/llm/restart")
def restart_llm():
    """Reload the model (e.g. after closing a game that was using the graphics card)."""
    from llm import server
    with jobs.gpu_lock:
        server.stop()
        STATE["llm"] = "stopped"
        _ensure_llm()
    return status()


@app.get("/api/status")
def get_status():
    return status()


@app.post("/api/shutdown")
def shutdown():
    """Called by the desktop shell on exit: stop the LLM server, then exit the process."""
    import os
    from llm import server
    server.stop()
    threading.Timer(0.3, lambda: os._exit(0)).start()
    return {"ok": True}


@app.get("/api/events")
async def stream_events(request: Request):
    q = events.subscribe()

    async def gen():
        try:
            yield f"event: status\ndata: {json.dumps(status())}\n\n"
            while not await request.is_disconnected():
                try:
                    yield await asyncio.wait_for(q.get(), timeout=15)
                except asyncio.TimeoutError:
                    yield ": ping\n\n"
        finally:
            events.unsubscribe(q)

    return StreamingResponse(gen(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


# ------------------------------------------------------------------ projects
class ProjectIn(BaseModel):
    name: str
    description: str = ""
    color: str = "violet"


def _project_summary(p: Project) -> dict:
    with session() as s:
        srcs = s.exec(select(Source).where(Source.project_id == p.id)).all()
    return {**p.model_dump(),
            "interviews": sum(1 for x in srcs if x.kind == "interview"),
            "articles": sum(1 for x in srcs if x.kind == "article"),
            "hours": round(sum(x.duration or 0 for x in srcs) / 3600, 2)}


@app.get("/api/projects")
def list_projects():
    with session() as s:
        ps = s.exec(select(Project).order_by(Project.updated_at.desc())).all()
    return [_project_summary(p) for p in ps]


@app.post("/api/projects")
def create_project(body: ProjectIn):
    p = Project(**body.model_dump())
    with session() as s:
        s.add(p)
        s.commit()
    return _project_summary(p)


@app.get("/api/projects/{pid}")
def get_project(pid: str):
    with session() as s:
        p = s.get(Project, pid)
    if not p:
        raise HTTPException(404)
    return _project_summary(p)


@app.patch("/api/projects/{pid}")
def update_project(pid: str, body: dict):
    with session() as s:
        p = s.get(Project, pid)
        if not p:
            raise HTTPException(404)
        if "name" in body and not str(body["name"]).strip():
            raise HTTPException(400, "The project needs a name.")
        for k in ("name", "description", "color"):
            if k in body:
                setattr(p, k, body[k].strip() if k == "name" else body[k])
        if "archived" in body:
            p.archived = bool(body["archived"])
            p.archived_at = time.time() if p.archived else 0.0
        else:
            p.updated_at = time.time()   # archiving alone doesn't count as "edited"
        s.add(p)
        s.commit()
    return _project_summary(p)


@app.delete("/api/projects/{pid}")
def delete_project(pid: str):
    from rag.store import db, table_name
    with session() as s:
        running = s.exec(select(Source).where(Source.project_id == pid)).all()
        if any(x.status in ("queued", "processing") or x.summary_status in ("queued", "running") for x in running):
            raise HTTPException(409, "Files of this project are still being processed. Wait for them to finish, then delete it.")
        for x in s.exec(select(Source).where(Source.project_id == pid)):
            s.delete(x)
        for m in s.exec(select(Message).where(Message.project_id == pid)):
            s.delete(m)
        for c in s.exec(select(Conversation).where(Conversation.project_id == pid)):
            s.delete(c)
        for x in s.exec(select(Excerpt).where(Excerpt.project_id == pid)):
            s.delete(x)
        for x in s.exec(select(Code).where(Code.project_id == pid)):
            s.delete(x)
        for x in s.exec(select(Memory).where(Memory.project_id == pid)):
            s.delete(x)
        p = s.get(Project, pid)
        if p:
            s.delete(p)
        s.commit()
    storage.delete_project_files(pid)
    con = db()
    if table_name(pid) in con.table_names():
        con.drop_table(table_name(pid))
    return {"ok": True}


# ------------------------------------------------------------------ sources
@app.get("/api/projects/{pid}/sources")
def list_sources(pid: str):
    with session() as s:
        return s.exec(select(Source).where(Source.project_id == pid)
                      .order_by(Source.created_at.desc())).all()


@app.post("/api/projects/{pid}/sources")
async def upload_sources(pid: str, files: list[UploadFile] = File(...),
                         num_speakers: int | None = Form(None),
                         auto_transcribe: bool = Form(True),
                         auto_summarize: bool = Form(False)):
    with session() as s:
        if not s.get(Project, pid):
            raise HTTPException(404)
    created = []
    for f in files:
        kind = storage.kind_for(f.filename or "")
        if not kind:
            continue
        # Recordings can be stored without transcribing (transcribe later from the Library or the chat).
        store_only = kind == "interview" and not auto_transcribe
        src = Source(project_id=pid, kind=kind, title=Path(f.filename).stem, filename=f.filename,
                     num_speakers=num_speakers if kind == "interview" else None,
                     status="stored" if store_only else "queued", want_summary=auto_summarize,
                     summary_status="queued" if auto_summarize else "")
        dst = storage.original_path(pid, src.id, f.filename)
        with dst.open("wb") as out:
            while chunk := await f.read(1024 * 1024):
                out.write(chunk)
        with session() as s:
            s.add(src)
            s.commit()
        if not store_only:
            jobs.enqueue(src.id)
        events.publish("source", src.model_dump())
        created.append(src)
    if not created:
        raise HTTPException(400, "No supported files (audio/video or PDF/DOCX/TXT/MD)")
    return created


def _get_source(sid: str) -> Source:
    with session() as s:
        src = s.get(Source, sid)
    if not src:
        raise HTTPException(404)
    return src


@app.get("/api/sources/{sid}")
def get_source(sid: str):
    return _get_source(sid)


@app.delete("/api/sources/{sid}")
def delete_source(sid: str):
    from rag.store import delete_source as del_chunks
    src = _get_source(sid)
    with session() as s:
        s.delete(s.get(Source, sid))
        for x in s.exec(select(Excerpt).where(Excerpt.source_id == sid)):
            s.delete(x)
        s.commit()
    storage.delete_source_files(src.project_id, sid)
    del_chunks(src.project_id, sid)
    events.publish("source_deleted", {"id": sid, "project_id": src.project_id})
    return {"ok": True}


@app.post("/api/sources/{sid}/retry")
def retry_source(sid: str):
    src = _get_source(sid)
    with session() as s:
        db_src = s.get(Source, sid)
        db_src.status, db_src.error, db_src.progress = "queued", "", 0.0
        s.add(db_src)
        s.commit()
    jobs.enqueue(src.id)
    return {"ok": True}


@app.post("/api/sources/{sid}/transcribe")
def transcribe_source(sid: str):
    src = _get_source(sid)
    if src.kind != "interview":
        raise HTTPException(400, "Only recordings can be transcribed")
    if src.status in ("queued", "processing"):
        return {"ok": True}
    _start_transcription(sid)
    return {"ok": True}


@app.post("/api/projects/{pid}/summarize-all")
def summarize_all(pid: str):
    """Queue a summary for every source in the project that doesn't have one yet (oldest first)."""
    to_run: list[tuple[str, str]] = []
    with session() as s:
        srcs = s.exec(select(Source).where(Source.project_id == pid)
                      .order_by(Source.created_at)).all()
        for src in srcs:
            if src.summary_status in ("queued", "running", "ready"):
                continue
            if src.status not in ("ready", "stored"):
                continue
            src.want_summary = True
            src.summary_status = "queued"
            s.add(src)
            to_run.append((src.id, src.status))
        s.commit()
    for sid, status in to_run:
        events.publish("source", _get_source(sid).model_dump())
        if status == "ready":
            jobs.enqueue(sid, "summarize")
        elif status == "stored":
            _start_transcription(sid)   # summary follows automatically (want_summary)
    return {"queued": len(to_run)}


@app.post("/api/sources/{sid}/summarize")
def summarize_source(sid: str, body: dict | None = None):
    """Queue a whole-source summary. If the source isn't processed yet, it's summarized right after."""
    src = _get_source(sid)
    redo = bool((body or {}).get("redo"))
    if src.summary_status in ("queued", "running") or (src.summary_status == "ready" and not redo):
        return {"ok": True}
    with session() as s:
        db_src = s.get(Source, sid)
        db_src.want_summary = True
        db_src.summary_status = "queued"
        s.add(db_src)
        s.commit()
        s.refresh(db_src)
    events.publish("source", db_src.model_dump())
    if db_src.status == "ready":
        jobs.enqueue(sid, "summarize")
    elif db_src.status == "stored":
        _start_transcription(sid)          # summary follows automatically (want_summary)
    return {"ok": True}


@app.get("/api/sources/{sid}/transcript")
def get_transcript(sid: str):
    src = _get_source(sid)
    tr = storage.read_transcript(src.project_id, sid)
    if not tr:
        raise HTTPException(404, "Transcript not ready")
    return {"source": src, "names": json.loads(src.speakers_json or "{}"),
            "duration": tr["duration"], "languages": tr.get("languages", [tr.get("language")]),
            "speakers": tr["speakers"], "turns": tr["turns"], "speaker_info": tr.get("speaker_info") or {}}


@app.post("/api/sources/{sid}/analyze-speakers")
def analyze_speakers(sid: str):
    """Recognize voices and narrator / interviewer / participant roles (e.g. for older transcripts)."""
    src = _get_source(sid)
    if src.kind != "interview" or src.status != "ready":
        raise HTTPException(400, "Only transcribed interviews can be analyzed")
    jobs.enqueue(sid, "speakers")
    return {"ok": True}


@app.patch("/api/sources/{sid}/speaker-info")
def update_speaker_info(sid: str, body: dict[str, dict]):
    """User corrections: {"Speaker 1": {"role": "narrator", "voice": "female"}}."""
    src = _get_source(sid)
    tr = storage.read_transcript(src.project_id, sid)
    if not tr:
        raise HTTPException(404, "Transcript not ready")
    info = tr.setdefault("speaker_info", {})
    for label, change in body.items():
        if label not in tr["speakers"]:
            continue
        cur = info.setdefault(label, {})
        if change.get("role") in ("narrator", "interviewer", "participant"):
            cur.update(role=change["role"], role_edited=True, role_confidence=1.0, role_reason="Set by you")
        if change.get("voice") in ("female", "male", "uncertain"):
            cur.update(voice=change["voice"], voice_edited=True, voice_confidence=1.0)
    storage.transcript_path(src.project_id, sid).write_text(json.dumps(tr, ensure_ascii=False, indent=1), encoding="utf-8")
    jobs.enqueue(sid, "reindex")     # the assistant sees roles in the transcript text
    return {"ok": True, "speaker_info": info}


@app.patch("/api/sources/{sid}/speakers")
def rename_speakers(sid: str, names: dict[str, str]):
    src = _get_source(sid)
    clean = {k: v.strip() for k, v in names.items() if v and v.strip() and v.strip() != k}
    with session() as s:
        db_src = s.get(Source, sid)
        db_src.speakers_json = json.dumps(clean)
        s.add(db_src)
        s.commit()
    jobs.enqueue(sid, "reindex")
    events.publish("source", db_src.model_dump())
    return {"ok": True, "names": clean}


@app.get("/api/sources/{sid}/media")
def get_media(sid: str):
    src = _get_source(sid)
    p = storage.source_dir(src.project_id, sid) / "audio.wav"
    if not p.exists():
        raise HTTPException(404)
    return FileResponse(p, media_type="audio/wav")


VIDEO_EXT = {".mp4", ".mkv", ".mov", ".avi", ".webm", ".m4v", ".wmv", ".flv", ".mpg", ".mpeg"}
PLAYABLE_VIDEO = {".mp4", ".webm", ".m4v"}       # what the app window (Chromium) plays directly


@app.get("/api/sources/{sid}/peaks")
def get_peaks(sid: str, n: int = 4000):
    """Waveform overview computed once from the audio, so the player can drive a <video> element."""
    import numpy as np
    from pipelines.audio.ingest import load_wav

    src = _get_source(sid)
    d = storage.source_dir(src.project_id, sid)
    cache = d / f"peaks-{n}.json"
    if cache.exists():
        return json.loads(cache.read_text())
    audio = load_wav(d / "audio.wav")
    n = max(100, min(n, 20000))
    frames = audio[: len(audio) // n * n].reshape(n, -1) if len(audio) >= n else audio.reshape(1, -1)
    peaks = np.abs(frames).max(axis=1)
    peaks = (peaks / (peaks.max() or 1)).round(3).tolist()
    out = {"peaks": peaks, "duration": round(len(audio) / 16000, 3)}
    cache.write_text(json.dumps(out))
    return out


@app.get("/api/sources/{sid}/video")
def get_video(sid: str):
    """The original video. Formats the window can't play (MKV, AVI, WMV, some MOV) are converted once to a
    small H.264 MP4 (or VP9 WebM if this ffmpeg has no H.264 encoder) and cached."""
    import subprocess

    from core.config import ffmpeg_exe

    src = _get_source(sid)
    orig = storage.original_path(src.project_id, sid, src.filename)
    ext = orig.suffix.lower()
    if ext not in VIDEO_EXT:
        raise HTTPException(404, "Not a video")
    if ext in PLAYABLE_VIDEO:
        return FileResponse(orig, media_type="video/webm" if ext == ".webm" else "video/mp4")
    d = storage.source_dir(src.project_id, sid)
    for name, media in (("video.mp4", "video/mp4"), ("video.webm", "video/webm")):
        if (d / name).exists():
            return FileResponse(d / name, media_type=media)
    flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    base = [ffmpeg_exe(), "-y", "-hide_banner", "-loglevel", "error", "-i", str(orig), "-vf", "scale=-2:'min(720,ih)'"]
    attempts = [
        (base + ["-c:v", "libx264", "-preset", "veryfast", "-crf", "26", "-c:a", "aac", "-b:a", "128k",
                 "-movflags", "+faststart", str(d / "video.mp4")], d / "video.mp4", "video/mp4"),
        (base + ["-c:v", "libvpx-vp9", "-deadline", "realtime", "-cpu-used", "8", "-b:v", "1.5M",
                 "-c:a", "libopus", str(d / "video.webm")], d / "video.webm", "video/webm"),
    ]
    for cmd, out, media in attempts:
        r = subprocess.run(cmd, capture_output=True, creationflags=flags)
        if r.returncode == 0 and out.exists():
            return FileResponse(out, media_type=media)
        out.unlink(missing_ok=True)
    raise HTTPException(500, "Could not convert this video for playback")


@app.get("/api/sources/{sid}/file")
def get_file(sid: str):
    src = _get_source(sid)
    p = storage.original_path(src.project_id, sid, src.filename)
    media = "application/pdf" if p.suffix == ".pdf" else None
    return FileResponse(p, media_type=media, filename=None if media else src.filename,
                        content_disposition_type="inline")


# ------------------------------------------------------------------ conversations
class ChatIn(BaseModel):
    question: str
    think: bool = False
    assist: bool = False           # allow general knowledge, not only the project's sources
    web: bool = False              # search the internet and answer from web pages
    source_ids: list[str] | None = None


def _conv_payload(c: Conversation) -> dict:
    with session() as s:
        n = len(s.exec(select(Message.id).where(Message.conversation_id == c.id)).all())
    return {**c.model_dump(), "messages": n}


def _get_conv(cid: str) -> Conversation:
    with session() as s:
        c = s.get(Conversation, cid)
    if not c:
        raise HTTPException(404, "Conversation not found")
    return c


@app.get("/api/projects/{pid}/conversations")
def list_conversations(pid: str):
    with session() as s:
        cs = s.exec(select(Conversation).where(Conversation.project_id == pid)
                    .order_by(Conversation.updated_at.desc())).all()
    return [_conv_payload(c) for c in cs]


@app.post("/api/projects/{pid}/conversations")
def create_conversation(pid: str, body: dict | None = None):
    c = Conversation(project_id=pid, title=((body or {}).get("title") or "New chat")[:120])
    with session() as s:
        s.add(c)
        s.commit()
    return _conv_payload(c)


@app.patch("/api/conversations/{cid}")
def rename_conversation(cid: str, body: dict):
    with session() as s:
        c = s.get(Conversation, cid)
        if not c:
            raise HTTPException(404)
        title = (body.get("title") or "").strip()
        if title:
            c.title = title[:120]
        s.add(c)
        s.commit()
    return _conv_payload(c)


@app.delete("/api/conversations/{cid}")
def delete_conversation(cid: str):
    with session() as s:
        for m in s.exec(select(Message).where(Message.conversation_id == cid)):
            s.delete(m)
        c = s.get(Conversation, cid)
        if c:
            s.delete(c)
        s.commit()
    return {"ok": True}


@app.get("/api/conversations/{cid}/messages")
def list_messages(cid: str):
    with session() as s:
        ms = s.exec(select(Message).where(Message.conversation_id == cid)
                    .order_by(Message.created_at)).all()
    return [{**m.model_dump(), "sources": json.loads(m.sources_json),
             "checks": json.loads(m.checks_json or "{}")} for m in ms]


def _source_payload(i: int, c: dict) -> dict:
    return {"n": i, "source_id": c["source_id"], "kind": c["source_type"], "title": c["source_title"],
            "start": c.get("start", -1), "end": c.get("end", -1), "page": c.get("page", -1),
            "speaker": c.get("speaker", ""), "summary": bool(c.get("is_summary")),
            "url": c.get("url", ""), "text": c["text"][:3000]}


QUOTES = "\"'«»“”"


def _make_title(question: str) -> str:
    """Short conversation title from the first question (same language)."""
    from llm.client import chat as llm_chat
    try:
        t = llm_chat([
            {"role": "system", "content": "Write a short title (3 to 6 words) for a conversation that starts "
                                          "with the user's question. Use the question's language. "
                                          "Reply with the title only — no quotes, no punctuation at the end."},
            {"role": "user", "content": question[:500]},
        ], max_tokens=24, temperature=0.3)
        t = t.strip().strip(QUOTES).splitlines()[0].strip().rstrip(".")
        if 2 <= len(t) <= 80:
            return t
    except Exception as e:
        print("title generation failed:", e)
    return question[:60] + ("…" if len(question) > 60 else "")


@app.post("/api/conversations/{cid}/chat")
def chat(cid: str, body: ChatIn):
    from llm.client import chat_stream_with_reasoning
    from rag import memory
    from rag.answer import build_messages, retrieve
    from rag import tools
    from rag.rewrite import standalone_query, web_query  # noqa: F401 (web_query used below)
    from rag import rewrite
    from rag.verify import verify

    conv = _get_conv(cid)
    pid = conv.project_id
    with session() as s:
        history = s.exec(select(Message).where(Message.conversation_id == cid)
                         .order_by(Message.created_at.desc()).limit(6)).all()
        s.add(Message(project_id=pid, conversation_id=cid, role="user", content=body.question))
        s.commit()
    hist = [{"role": m.role, "content": m.content} for m in reversed(history)]
    first_message = not history

    def sse(event: str, data) -> str:
        return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"

    def gen():
        # Chronological order: finish importing this project's new files before answering, so the
        # answer includes them and chat doesn't compete with ingestion for the graphics card.
        waited = 0.0
        while jobs.pending_ingest(pid) and waited < 1800:
            yield sse("status", {"text": "Finishing uploads before answering…"})
            time.sleep(2.0)
            waited += 2.0
        if jobs.busy():
            yield sse("status", {"text": "Waiting for the current task to finish…"})
        with jobs.gpu_lock:
            if STATE["llm"] != "ready":
                yield sse("status", {"text": "Starting the local model…"})
            _ensure_llm()
            search_q = body.question
            if hist:
                yield sse("status", {"text": "Understanding your follow-up…"})
                search_q = standalone_query(body.question, hist)
                if search_q != body.question:
                    yield sse("query", {"query": search_q})
            remembered = memory.relevant(pid, search_q)
            with session() as s:
                project_sources = [x.model_dump() for x in
                                   s.exec(select(Source).where(Source.project_id == pid)).all()]
                note_rows = s.exec(select(Note).where(Note.project_id == pid,
                                                      Note.include_in_chat == True)).all()  # noqa: E712
            notes_ctx = [f"{n.title}: {n.body}"[:1500] for n in note_rows]
            by_id = {x["id"]: x for x in project_sources}
            # The Web toggle bypasses the local tool router and answers from internet pages.
            plan = {"action": "search"} if body.web else tools.route(body.question, hist, project_sources)

            if plan["action"] == "transcribe":
                # Start transcriptions; they run after this answer (the job queue waits for the GPU).
                started, already = [], []
                for sid in plan["source_ids"]:
                    src = by_id[sid]
                    if src["kind"] == "interview" and src["status"] in ("stored", "error"):
                        _start_transcription(sid)
                        started.append(src["title"])
                    else:
                        already.append(src["title"])
                answer = tools.transcribe_message(started, already, tools.lang_of(body.question))
                for tok in answer.split(" "):
                    yield sse("token", {"t": tok + " "})
                found, sources, checks = [], [], {"checks": [], "weak": [], "verified": 0, "total": 0}
                yield sse("sources", [])
            else:
                if plan["action"] == "summarize":
                    # Whole-source summaries become the "sources" the assistant answers from.
                    found = []
                    for sid in plan["source_ids"]:
                        src_row = _get_source(sid)
                        if src_row.status != "ready":
                            continue
                        summary = src_row.summary if src_row.summary_status == "ready" and src_row.summary else None
                        if not summary:
                            yield sse("status", {"text": f"Reading all of “{src_row.title}” to summarize it…"})
                            result: dict = {}
                            for i, n in _run_with_progress(lambda cb: jobs.run_summary(src_row, cb), result):
                                yield sse("status", {"text": f"Summarizing “{src_row.title}”: part {min(i + 1, n)} of {n}…"})
                            summary = result["value"]
                        found.append({"source_id": sid, "source_type": src_row.kind,
                                      "source_title": f"{src_row.title} — summary", "text": summary,
                                      "start": 0.0 if src_row.kind == "interview" else -1.0, "end": -1.0,
                                      "page": -1, "speaker": "", "is_summary": True})
                    if not found:
                        plan["action"] = "search"
                if plan["action"] == "search" and body.web:
                    # Web mode also uses the project's own sources, so the assistant knows what the
                    # user's project actually is before searching — and builds the web query from it.
                    where = None
                    if body.source_ids:
                        ids = ",".join(f"'{x}'" for x in body.source_ids if x.isalnum())
                        where = f"source_id IN ({ids})"
                    yield sse("status", {"text": "Reading your library…"})
                    local_found = retrieve(pid, search_q, where=where, top_k=4)
                    ctx = "\n".join(c.get("text", "") for c in local_found[:3])
                    web_q = rewrite.web_query(body.question, ctx, hist)
                    if web_q != search_q:
                        yield sse("query", {"query": web_q})
                    yield sse("status", {"text": f"Searching the web for “{web_q}”…"})
                    from rag import web as webmod
                    try:
                        web_found = webmod.web_sources(web_q, k=5)
                    except Exception as e:
                        yield sse("status", {"text": str(e)})
                        web_found = []
                    if web_found:
                        yield sse("status", {"text": f"Reading {len(web_found)} web page{'s' if len(web_found) > 1 else ''}…"})
                    found = local_found + web_found
                elif plan["action"] == "search":
                    yield sse("status", {"text": "Searching your sources…"})
                    where = None
                    if body.source_ids:
                        ids = ",".join(f"'{x}'" for x in body.source_ids if x.isalnum())
                        where = f"source_id IN ({ids})"
                    found = retrieve(pid, search_q, where=where)
                sources = [_source_payload(i, c) for i, c in enumerate(found, start=1)]
                yield sse("sources", sources)
                if body.web and not found:
                    # No web results at all (often a keyless rate-limit): tell the user clearly.
                    answer = ("I couldn't find anything online for that search. Try rephrasing it. "
                              "Keyless search looks through open research databases; to also search the "
                              "general web, add a free web-search API key in **Settings → Web search**.")
                    for tok in answer.split(" "):
                        yield sse("token", {"t": tok + " "})
                    checks = {"checks": [], "weak": [], "verified": 0, "total": 0}
                else:
                    if remembered:
                        yield sse("memory_used", {"items": remembered})
                    answer = ""
                    if body.think:
                        yield sse("status", {"text": "Thinking carefully…"})
                    if notes_ctx:
                        yield sse("notes_used", {"count": len(notes_ctx)})
                    for kind, tok in chat_stream_with_reasoning(
                            build_messages(body.question, found, memory=remembered, history=hist,
                                           notes=notes_ctx, assist=body.assist, web=body.web), think=body.think):
                        if kind == "reasoning":
                            yield sse("reasoning", {"t": tok})
                        else:
                            answer += tok
                            yield sse("token", {"t": tok})
                    yield sse("status", {"text": "Checking citations…"})
                    answer, checks = verify(answer, found)
            yield sse("checks", {**checks, "content": answer})
            title = _make_title(body.question) if first_message and conv.title in ("New chat", "") else None
        with session() as s:
            m = Message(project_id=pid, conversation_id=cid, role="assistant", content=answer,
                        sources_json=json.dumps(sources, ensure_ascii=False),
                        checks_json=json.dumps({
                            **checks,
                            "query": search_q if search_q != body.question else None,
                            "memory_used": remembered,
                        }, ensure_ascii=False))
            s.add(m)
            c = s.get(Conversation, cid)
            if c:
                c.updated_at = time.time()
                if title:
                    c.title = title
                s.add(c)
            s.commit()
        if title:
            yield sse("title", {"title": title})
        yield sse("done", {"id": m.id})
        # Learn from this exchange in the background (doesn't delay the answer).
        threading.Thread(target=_learn, args=(pid, cid, body.question, answer), daemon=True).start()

    return StreamingResponse(gen(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


def _run_with_progress(fn, result: dict):
    """Run fn(progress_callback) in a thread; yield (i, n) progress tuples; store the return value."""
    import queue as _queue

    q: _queue.Queue = _queue.Queue()

    def target():
        try:
            result["value"] = fn(lambda i, n: q.put((i, n)))
        except Exception as e:
            result["error"] = e
        finally:
            q.put(None)

    threading.Thread(target=target, daemon=True).start()
    while (item := q.get()) is not None:
        yield item
    if "error" in result:
        raise result["error"]


def _start_transcription(sid: str) -> None:
    with session() as s:
        src = s.get(Source, sid)
        src.status, src.error, src.progress, src.stage = "queued", "", 0.0, ""
        s.add(src)
        s.commit()
        s.refresh(src)
    events.publish("source", src.model_dump())
    jobs.enqueue(sid)


def _learn(pid: str, cid: str, question: str, answer: str) -> None:
    from rag import memory
    try:
        with jobs.gpu_lock:
            new = memory.extract(pid, cid, question, answer)
        if new:
            events.publish("memory", {"project_id": pid, "items": [_mem_payload(m) for m in new]})
    except Exception as e:
        print("memory extraction failed:", e)


# ------------------------------------------------------------------ memory
def _mem_payload(m) -> dict:
    d = m.model_dump()
    d.pop("vector_json", None)
    return d


class MemoryIn(BaseModel):
    text: str
    kind: str = "fact"
    pinned: bool = False


@app.get("/api/projects/{pid}/memories")
def list_memories(pid: str):
    from rag import memory
    return [_mem_payload(m) for m in memory.list_memories(pid)]


@app.post("/api/projects/{pid}/memories")
def add_memory(pid: str, body: MemoryIn):
    from rag import memory
    m = memory.add(pid, body.text, body.kind, body.pinned, origin="user")
    if not m:
        raise HTTPException(409, "Already remembered")
    return _mem_payload(m)


@app.patch("/api/memories/{mid}")
def update_memory(mid: str, body: dict):
    from rag import memory
    m = memory.update(mid, text=body.get("text"), kind=body.get("kind"), pinned=body.get("pinned"))
    if not m:
        raise HTTPException(404)
    return _mem_payload(m)


@app.delete("/api/memories/{mid}")
def delete_memory(mid: str):
    from rag import memory
    memory.delete(mid)
    return {"ok": True}


# ------------------------------------------------------------------ notes
def _note_payload(n: Note) -> dict:
    d = n.model_dump()
    d["sources"] = json.loads(n.sources_json or "[]")
    d.pop("sources_json", None)
    return d


class NoteIn(BaseModel):
    title: str = "Untitled note"
    body: str = ""
    color: str = "#8b5cf6"
    include_in_chat: bool = False
    origin: str = "user"
    sources: list[dict] | None = None   # kept when saving a chat answer as a note


@app.get("/api/projects/{pid}/notes")
def list_notes(pid: str):
    with session() as s:
        ns = s.exec(select(Note).where(Note.project_id == pid)
                    .order_by(Note.updated_at.desc())).all()
    return [_note_payload(n) for n in ns]


@app.post("/api/projects/{pid}/notes")
def create_note(pid: str, body: NoteIn):
    n = Note(project_id=pid, title=body.title.strip()[:120] or "Untitled note",
             body=body.body, color=body.color, include_in_chat=body.include_in_chat,
             origin="assistant" if body.origin == "assistant" else "user",
             sources_json=json.dumps(body.sources or [], ensure_ascii=False))
    with session() as s:
        s.add(n)
        s.commit()
        s.refresh(n)
    return _note_payload(n)


@app.patch("/api/notes/{nid}")
def update_note(nid: str, body: dict):
    with session() as s:
        n = s.get(Note, nid)
        if not n:
            raise HTTPException(404)
        for k in ("title", "body", "color", "include_in_chat"):
            if k in body:
                setattr(n, k, body[k].strip()[:120] if k == "title" and isinstance(body[k], str) else body[k])
        if not n.title:
            n.title = "Untitled note"
        n.updated_at = time.time()
        s.add(n)
        s.commit()
        s.refresh(n)
    return _note_payload(n)


@app.delete("/api/notes/{nid}")
def delete_note(nid: str):
    with session() as s:
        n = s.get(Note, nid)
        if n:
            s.delete(n)
            s.commit()
    return {"ok": True}


class NoteGenIn(BaseModel):
    topic: str
    source_ids: list[str] | None = None
    include_in_chat: bool = False


@app.post("/api/projects/{pid}/notes/generate")
def generate_note(pid: str, body: NoteGenIn):
    """Let the assistant write a titled, cited note about a topic, saved to the project."""
    from rag import make_note
    if not body.topic.strip():
        raise HTTPException(400, "Give the note a topic.")
    with jobs.gpu_lock:
        _ensure_llm()
        where = None
        if body.source_ids:
            ids = ",".join(f"'{x}'" for x in body.source_ids if x.isalnum())
            if ids:
                where = f"source_id IN ({ids})"
        try:
            out = make_note.generate(pid, body.topic.strip(), where=where)
        except Exception as e:
            raise HTTPException(500, f"Could not generate the note: {e}")
    n = Note(project_id=pid, title=out["title"], body=out["body"], origin="assistant",
             color="#40c8e0", include_in_chat=body.include_in_chat,
             sources_json=json.dumps(out["sources"], ensure_ascii=False))
    with session() as s:
        s.add(n)
        s.commit()
        s.refresh(n)
    return _note_payload(n)


# ------------------------------------------------------------------ web search settings
class WebKeyIn(BaseModel):
    provider: str   # "tavily" | "brave"
    key: str


@app.get("/api/websearch")
def websearch_status():
    from rag import web
    return web.status()


@app.put("/api/websearch")
def websearch_set(body: WebKeyIn):
    from rag import web
    if body.provider not in ("tavily", "brave"):
        raise HTTPException(400, "Unknown provider.")
    if not body.key.strip():
        raise HTTPException(400, "The API key is empty.")
    web.save_cfg(body.provider, body.key.strip())
    return web.status()


@app.delete("/api/websearch")
def websearch_clear():
    from rag import web
    web.clear_cfg()
    return web.status()
