"""First-run installer for one component. Runs in its own process (the engine itself stays offline).

Usage:  python -m app.setup_worker <component>
Prints one JSON object per line: {"progress": 0.42, "detail": "..."} … then {"done": true} or {"error": "..."}.
"""
import fnmatch
import json
import os
import shutil
import subprocess
import sys
import threading
import time
import urllib.request
import zipfile
from pathlib import Path

os.environ["HF_HUB_OFFLINE"] = "0"          # this process is allowed online (downloads only)
os.environ["TRANSFORMERS_OFFLINE"] = "0"
# Plain HTTP downloads: with Hugging Face's Xet transfer the files only appear at the very end, so the
# progress bar would sit at 0% for minutes. Same speed, live progress.
os.environ["HF_HUB_DISABLE_XET"] = "1"

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from core.config import BIN, DOCLING_MODELS, MODELS  # noqa: E402

LLAMA_RELEASE = "b12870"   # the llama.cpp build this app was tested with
# Fast GitHub-hosted build first (LGPL: decoding is all the app needs); gyan.dev as a fallback.
FFMPEG_URLS = [
    "https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-lgpl.zip",
    "https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip",
]
UA = {"User-Agent": "Research-Assistant-setup/1.0"}

HF_MODELS = {
    "llm": ("mradermacher/Huihui-Qwen3.5-9B-abliterated-i1-GGUF", ["*i1-Q4_K_M.gguf"]),
    "whisper": ("deepdml/faster-whisper-large-v3-turbo-ct2", None),
    "emotion": ("emotion2vec/emotion2vec_plus_large", None),
    "sensevoice": ("FunAudioLLM/SenseVoiceSmall", None),
    "embed": ("Qwen/Qwen3-Embedding-0.6B", None),
    "rerank": ("BAAI/bge-reranker-v2-m3", None),
    "gender": ("alefiury/wav2vec2-large-xlsr-53-gender-recognition-librispeech",
               ["*.json", "*.safetensors", "README.md"]),
}


def emit(**kw) -> None:
    print(json.dumps(kw), flush=True)


def dir_size(p: Path) -> int:
    return sum(f.stat().st_size for f in p.rglob("*") if f.is_file()) if p.exists() else 0


def fmt_eta(sec: float) -> str:
    sec = int(sec)
    return f"{sec // 60} min {sec % 60:02d} s" if sec >= 60 else f"{sec} s"


def mark_done(p: Path) -> None:
    p.mkdir(parents=True, exist_ok=True)
    (p / ".complete").write_text(time.strftime("%Y-%m-%d %H:%M"), encoding="utf-8")


# ------------------------------------------------------------------ Hugging Face models
def hf_model(name: str) -> None:
    from huggingface_hub import HfApi, snapshot_download

    repo, patterns = HF_MODELS[name]
    dest = MODELS / name
    info = HfApi().model_info(repo, files_metadata=True)
    files = [s for s in info.siblings if not patterns or any(fnmatch.fnmatch(s.rfilename, p) for p in patterns)]
    total = sum((s.size or 0) for s in files) or 1
    result: dict = {}

    def run():
        try:
            snapshot_download(repo_id=repo, local_dir=dest, allow_patterns=patterns)
        except Exception as e:  # noqa: BLE001
            result["error"] = e

    t = threading.Thread(target=run, daemon=True)
    t.start()
    start, t0 = dir_size(dest), time.time()
    while t.is_alive():
        got = dir_size(dest)
        el = time.time() - t0
        speed = (got - start) / el if el > 2 else 0
        eta = (total - got) / speed if speed > 0 else 0
        emit(progress=min(got / total, 0.99),
             detail=f"{got / 1e9:.2f} / {total / 1e9:.2f} GB" + (f" · {speed / 1e6:.1f} MB/s · {fmt_eta(eta)} left" if speed > 0 else ""))
        t.join(1.0)
    if "error" in result:
        raise result["error"]
    shutil.rmtree(dest / ".cache", ignore_errors=True)
    mark_done(dest)


# ------------------------------------------------------------------ URL downloads (zip)
class TooSlow(Exception):
    pass


def download(url: str, dest: Path, label: str, part: tuple[int, int] = (0, 1),
             attempts: int = 6, min_speed: float = 0.0) -> Path:
    """Download with resume (HTTP Range) and retries, so a dropped or stalled connection
    continues where it stopped instead of starting over.
    min_speed (bytes/s): after 45 s below this average speed, raise TooSlow so the caller can try a mirror."""
    dest.parent.mkdir(parents=True, exist_ok=True)
    got = dest.stat().st_size if dest.exists() else 0
    total = 0
    last_error: Exception | None = None
    for attempt in range(attempts):
        headers = dict(UA)
        if got:
            headers["Range"] = f"bytes={got}-"
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=30) as r:
                if got and r.status != 206:      # server ignored the range: start over
                    got = 0
                length = int(r.headers.get("Content-Length") or 0)
                total = got + length if length else total
                t0, start_got, last = time.time(), got, 0.0
                with dest.open("ab" if got else "wb") as f:
                    while chunk := r.read(1 << 20):
                        f.write(chunk)
                        got += len(chunk)
                        now = time.time()
                        if now - last > 0.5:
                            last = now
                            frac = (got / total) if total else 0.0
                            speed = (got - start_got) / max(now - t0, 1e-6)
                            emit(progress=(part[0] + frac) / part[1] * 0.95,
                                 detail=f"{label}: {got / 1e6:.0f}{f' / {total / 1e6:.0f}' if total else ''} MB · {speed / 1e6:.1f} MB/s")
                            if min_speed and now - t0 > 45 and speed < min_speed:
                                raise TooSlow(f"{speed / 1e3:.0f} KB/s")
            if not total or got >= total:
                return dest
            last_error = RuntimeError("connection closed early")
        except TooSlow:
            raise
        except Exception as e:  # noqa: BLE001 — network hiccup: wait a little and resume
            emit(progress=(part[0] + (got / total if total else 0)) / part[1] * 0.95,
                 detail=f"{label}: connection interrupted, resuming… ({attempt + 1}/{attempts})")
            time.sleep(min(2 ** attempt, 20))
            last_error = e
    raise RuntimeError(f"Download failed after {attempts} attempts: {last_error}")


def has_nvidia() -> bool:
    try:
        flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        out = subprocess.run(["nvidia-smi", "-L"], capture_output=True, text=True, timeout=10, creationflags=flags)
        return out.returncode == 0 and "GPU" in out.stdout
    except Exception:  # noqa: BLE001
        return False


def llama() -> None:
    dest = BIN / "llama"
    tmp = BIN / "_download"
    base = f"https://github.com/ggml-org/llama.cpp/releases/download/{LLAMA_RELEASE}"
    if has_nvidia():
        zips = [f"llama-{LLAMA_RELEASE}-bin-win-cuda-13.5-x64.zip", "cudart-llama-bin-win-cuda-13.5-x64.zip"]
    else:
        zips = [f"llama-{LLAMA_RELEASE}-bin-win-cpu-x64.zip"]
    dest.mkdir(parents=True, exist_ok=True)
    for i, z in enumerate(zips):
        path = download(f"{base}/{z}", tmp / z, "llama.cpp", (i, len(zips)), attempts=10)
        with zipfile.ZipFile(path) as zf:
            zf.extractall(dest)
        path.unlink(missing_ok=True)
    shutil.rmtree(tmp, ignore_errors=True)
    if not (dest / "llama-server.exe").exists():
        raise RuntimeError("llama-server.exe not found in the downloaded archive")
    mark_done(dest)


def ffmpeg() -> None:
    dest = BIN / "ffmpeg"
    tmp = BIN / "_download" / "ffmpeg.zip"
    last_error: Exception | None = None
    for i, url in enumerate(FFMPEG_URLS):
        try:
            tmp.unlink(missing_ok=True)   # mirrors serve different files: never resume across them
            # A mirror slower than 300 KB/s is abandoned for the next one (except the last).
            download(url, tmp, "ffmpeg", min_speed=300_000 if i < len(FFMPEG_URLS) - 1 else 0)
            break
        except Exception as e:  # noqa: BLE001 — try the next mirror
            last_error = e
            emit(progress=0.0, detail=f"ffmpeg: mirror {i + 1} too slow or unavailable, trying another…")
    else:
        raise RuntimeError(f"Could not download ffmpeg: {last_error}")
    dest.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(tmp) as zf:
        for member in zf.namelist():
            if member.endswith(("/bin/ffmpeg.exe", "/bin/ffprobe.exe")):
                (dest / Path(member).name).write_bytes(zf.read(member))
    tmp.unlink(missing_ok=True)
    shutil.rmtree(BIN / "_download", ignore_errors=True)
    if not (dest / "ffmpeg.exe").exists():
        raise RuntimeError("ffmpeg.exe not found in the downloaded archive")
    mark_done(dest)


# ------------------------------------------------------------------ bundled / library-managed
def pyannote() -> None:
    """Speaker-diarization model: shipped with the app (CC-BY-4.0), just copied into place."""
    src = Path(__file__).resolve().parents[1] / "bundled_models" / "pyannote"
    if not src.exists():
        raise RuntimeError("Bundled pyannote model missing from the installation")
    dest = MODELS / "pyannote"
    shutil.copytree(src, dest, dirs_exist_ok=True)
    mark_done(dest)
    emit(progress=0.99, detail="copied")


def docling() -> None:
    from docling.utils.model_downloader import download_models

    result: dict = {}

    def run():
        try:
            download_models(output_dir=DOCLING_MODELS, with_layout=True, with_tableformer=True,
                            with_code_formula=False, with_picture_classifier=False, with_rapidocr=True)
        except Exception as e:  # noqa: BLE001
            result["error"] = e

    t = threading.Thread(target=run, daemon=True)
    t.start()
    while t.is_alive():
        got = dir_size(DOCLING_MODELS)
        emit(progress=min(got / 7.6e8, 0.99), detail=f"{got / 1e6:.0f} / ~760 MB")
        t.join(1.0)
    if "error" in result:
        raise result["error"]
    mark_done(DOCLING_MODELS)


def main(component: str) -> None:
    try:
        if component in HF_MODELS:
            hf_model(component)
        else:
            {"llama": llama, "ffmpeg": ffmpeg, "pyannote": pyannote, "docling": docling}[component]()
        emit(done=True)
    except Exception as e:  # noqa: BLE001
        emit(error=f"{type(e).__name__}: {e}"[:400])
        sys.exit(1)


if __name__ == "__main__":
    main(sys.argv[1])
