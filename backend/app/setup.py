"""First-run setup: what's installed, download what's missing, or import from an existing folder."""
import json
import os
import shutil
import subprocess
import sys
import threading
from pathlib import Path

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from core.config import BIN, DATA, DOCLING_MODELS, HOME, MODELS, PACKAGED

from . import events

router = APIRouter()

# id, label, what it is for, approximate size in GB
COMPONENTS = [
    ("llm", "Language model", "Qwen3.5 9B (Q4) — answers, summaries, memory", 5.6),
    ("whisper", "Speech recognition", "Whisper large-v3-turbo — transcription in ~99 languages", 1.6),
    ("pyannote", "Speaker detection", "pyannote community-1 — who speaks when (bundled)", 0.03),
    ("emotion", "Emotion recognition", "emotion2vec+ large — emotions in the voice", 1.9),
    ("sensevoice", "Audio events", "SenseVoice — laughter, applause, crying…", 0.9),
    ("embed", "Search embeddings", "Qwen3-Embedding 0.6B — finds relevant passages", 1.2),
    ("rerank", "Re-ranker", "bge-reranker-v2-m3 — ranks passages, checks citations", 2.2),
    ("gender", "Voice recognition", "wav2vec2-xlsr-53 — female/male-sounding voice per speaker", 1.3),
    ("docling", "Document reader", "Docling layout, table & OCR models — reads PDFs", 0.8),
    ("llama", "Model runtime", "llama.cpp — runs the language model on your GPU", 0.8),
    ("ffmpeg", "Media converter", "ffmpeg — reads audio and video files", 0.1),
]

_state: dict = {"running": False, "current": None, "progress": {}, "errors": {}}
_lock = threading.Lock()


def _hf_cache_has(prefix: str) -> bool:
    hub = Path(os.environ.get("HF_HOME", Path.home() / ".cache" / "huggingface")) / "hub"
    return hub.exists() and any(p.name.startswith(prefix) for p in hub.iterdir())


def installed(cid: str) -> bool:
    if cid == "llm":
        return any((MODELS / "llm").glob("*.gguf"))
    if cid == "llama":
        return (BIN / "llama" / "llama-server.exe").exists()
    if cid == "ffmpeg":
        return (BIN / "ffmpeg" / "ffmpeg.exe").exists() or (not PACKAGED and shutil.which("ffmpeg") is not None)
    if cid == "docling":
        return (DOCLING_MODELS / ".complete").exists() or (not PACKAGED and _hf_cache_has("models--docling-project--docling-layout"))
    d = MODELS / cid
    return d.exists() and ((d / ".complete").exists() or any(f.suffix in (".bin", ".safetensors", ".pt", ".yaml", ".onnx") for f in d.rglob("*")))


def ready() -> bool:
    return all(installed(c[0]) for c in COMPONENTS)


def _gpu() -> dict:
    try:
        flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        out = subprocess.run(["nvidia-smi", "--query-gpu=name,memory.total", "--format=csv,noheader,nounits"],
                             capture_output=True, text=True, timeout=10, creationflags=flags)
        if out.returncode == 0 and out.stdout.strip():
            name, mem = out.stdout.strip().splitlines()[0].split(", ")
            return {"name": name, "vram_gb": round(int(mem) / 1024, 1), "cuda": True}
    except Exception:  # noqa: BLE001
        pass
    return {"name": "No NVIDIA GPU found — the app will run on the CPU (slower)", "vram_gb": 0, "cuda": False}


def status() -> dict:
    HOME.mkdir(parents=True, exist_ok=True)
    free = shutil.disk_usage(HOME).free
    comps = []
    for cid, label, desc, size in COMPONENTS:
        comps.append({"id": cid, "label": label, "description": desc, "size_gb": size,
                      "installed": installed(cid), "progress": _state["progress"].get(cid),
                      "error": _state["errors"].get(cid)})
    missing = sum(c["size_gb"] for c in comps if not c["installed"])
    return {"ready": all(c["installed"] for c in comps), "running": _state["running"], "current": _state["current"],
            "components": comps, "home": str(HOME), "packaged": PACKAGED, "free_gb": round(free / 1e9, 1),
            "missing_gb": round(missing, 1), "gpu": _state.setdefault("gpu", _gpu())}


def _publish() -> None:
    events.publish("setup", status())


def _run_component(cid: str) -> None:
    """Run app.setup_worker in a child process and relay its progress lines."""
    flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    env = {**os.environ, "HF_HUB_OFFLINE": "0", "TRANSFORMERS_OFFLINE": "0", "PYTHONIOENCODING": "utf-8"}
    proc = subprocess.Popen([sys.executable, "-m", "app.setup_worker", cid], cwd=str(Path(__file__).resolve().parents[1]),
                            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf-8",
                            errors="replace", env=env, creationflags=flags)
    error = None
    for line in proc.stdout:  # type: ignore[union-attr]
        try:
            msg = json.loads(line)
        except json.JSONDecodeError:
            continue
        if "progress" in msg:
            _state["progress"][cid] = {"value": msg["progress"], "detail": msg.get("detail", "")}
            _publish()
        if "error" in msg:
            error = msg["error"]
    proc.wait()
    if proc.returncode != 0 and not error:
        error = f"Installer exited with code {proc.returncode}"
    if error:
        raise RuntimeError(error)


def _install_all() -> None:
    try:
        for cid, *_ in COMPONENTS:
            if installed(cid):
                continue
            _state["current"] = cid
            _state["errors"].pop(cid, None)
            _state["progress"][cid] = {"value": 0.0, "detail": "Starting…"}
            _publish()
            try:
                _run_component(cid)
                _state["progress"].pop(cid, None)
            except Exception as e:  # noqa: BLE001 — keep going with the other components
                _state["errors"][cid] = str(e)[:300]
            _publish()
    finally:
        _state["running"] = False
        _state["current"] = None
        _publish()
        if ready():
            _after_ready()


def _after_ready() -> None:
    """Setup just finished: warm up search models and start the language model."""
    from . import main
    threading.Thread(target=main._warmup, daemon=True).start()


@router.get("/api/setup/status")
def get_status():
    return status()


@router.post("/api/setup/start")
def start():
    with _lock:
        if _state["running"]:
            return {"ok": True}
        free = shutil.disk_usage(HOME).free / 1e9
        need = sum(c[3] for c in COMPONENTS if not installed(c[0]))
        if free < need + 2:
            raise HTTPException(400, f"Not enough disk space: {need:.1f} GB needed, {free:.1f} GB free")
        _state["running"] = True
    threading.Thread(target=_install_all, daemon=True).start()
    return {"ok": True}


# ------------------------------------------------------------------ import from an existing folder
class ImportIn(BaseModel):
    path: str
    include_data: bool = False


def _link_tree(src: Path, dst: Path) -> None:
    """Hard-link files when possible (instant, no extra disk space), else copy."""
    for f in src.rglob("*"):
        if not f.is_file() or ".cache" in f.parts:
            continue
        target = dst / f.relative_to(src)
        if target.exists():
            continue
        target.parent.mkdir(parents=True, exist_ok=True)
        try:
            os.link(f, target)
        except OSError:
            shutil.copy2(f, target)


@router.post("/api/setup/import")
def import_folder(body: ImportIn):
    src = Path(body.path.strip().strip('"'))
    if not (src / "models").is_dir() and src.name.lower() == "models":
        src = src.parent      # the user picked the "models" folder itself
    if not (src / "models").is_dir():
        raise HTTPException(400, f"No 'models' folder found in {src}")
    if src.resolve() == HOME.resolve():
        raise HTTPException(400, "That is already the app's folder")
    imported = []
    for cid, label, *_ in COMPONENTS:
        if installed(cid):
            continue
        if cid in ("llama", "ffmpeg"):
            s, d = src / "bin" / cid, BIN / cid
        elif cid == "docling":
            s, d = src / "models" / "docling", DOCLING_MODELS
        else:
            s, d = src / "models" / cid, MODELS / cid
        if s.is_dir() and any(s.iterdir()):
            _link_tree(s, d)
            if installed(cid) or cid != "docling":
                (d / ".complete").write_text("imported", encoding="utf-8")
                imported.append(label)
    # ffmpeg already installed on this PC (on PATH)? Use it instead of downloading.
    if not installed("ffmpeg"):
        found = shutil.which("ffmpeg")
        if found:
            (BIN / "ffmpeg").mkdir(parents=True, exist_ok=True)
            for exe in ("ffmpeg.exe", "ffprobe.exe"):
                p = Path(found).with_name(exe)
                if p.exists():
                    shutil.copy2(p, BIN / "ffmpeg" / exe)
            imported.append("Media converter (from this PC)")
    data_note = ""
    if body.include_data and (src / "data" / "app.db").exists():
        from .db import engine
        engine.dispose()   # release the (empty) database before replacing it
        DATA.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src / "data" / "app.db", DATA / "app.db")
        for sub in ("projects", "index"):
            if (src / "data" / sub).is_dir():
                shutil.copytree(src / "data" / sub, DATA / sub, dirs_exist_ok=True)
        data_note = "projects"
    _publish()
    if ready():
        _after_ready()
    return {"imported": imported, "data": data_note, "status": status()}
