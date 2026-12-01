"""Central paths and settings."""
import os
from pathlib import Path

# Everything runs locally: never let Hugging Face / transformers reach the internet at runtime.
# (Models are fetched once by scripts/download_models.py.)
os.environ.setdefault("HF_HUB_OFFLINE", "1")
os.environ.setdefault("TRANSFORMERS_OFFLINE", "1")
os.environ.setdefault("HF_HUB_DISABLE_TELEMETRY", "1")
os.environ.setdefault("DO_NOT_TRACK", "1")

ROOT = Path(__file__).resolve().parents[2]
# Where models, binaries and user data live. The installed app sets PHD_HOME to
# %LOCALAPPDATA%\Research Assistant; in development everything stays in the repository.
HOME = Path(os.environ["PHD_HOME"]) if os.environ.get("PHD_HOME") else ROOT
PACKAGED = bool(os.environ.get("PHD_HOME"))
MODELS = HOME / "models"
BIN = HOME / "bin"
DATA = HOME / "data"
DOCLING_MODELS = MODELS / "docling"


def ffmpeg_exe() -> str:
    bundled = BIN / "ffmpeg" / "ffmpeg.exe"
    return str(bundled) if bundled.exists() else "ffmpeg"

MODEL_PATHS = {
    "whisper": MODELS / "whisper",
    "pyannote": MODELS / "pyannote",
    "emotion": MODELS / "emotion",
    "sensevoice": MODELS / "sensevoice",
    "embed": MODELS / "embed",
    "rerank": MODELS / "rerank",
    "gender": MODELS / "gender",
    "llm_dir": MODELS / "llm",
}

LLAMA_SERVER = BIN / "llama" / "llama-server.exe"
LLM_HOST = "127.0.0.1"
LLM_PORT = 8080
LLM_CONTEXT = 12288

SAMPLE_RATE = 16_000

API_PORT = 47821


def llm_model_file() -> Path:
    files = sorted(MODEL_PATHS["llm_dir"].glob("*.gguf"))
    if not files:
        raise FileNotFoundError("No GGUF in models/llm — run scripts/download_models.py llm")
    return files[0]
