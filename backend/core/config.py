"""Central paths and settings."""
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
MODELS = ROOT / "models"
BIN = ROOT / "bin"
DATA = ROOT / "data"

MODEL_PATHS = {
    "whisper": MODELS / "whisper",
    "pyannote": MODELS / "pyannote",
    "emotion": MODELS / "emotion",
    "sensevoice": MODELS / "sensevoice",
    "embed": MODELS / "embed",
    "rerank": MODELS / "rerank",
    "llm_dir": MODELS / "llm",
}

LLAMA_SERVER = BIN / "llama" / "llama-server.exe"
LLM_HOST = "127.0.0.1"
LLM_PORT = 8080
LLM_CONTEXT = 12288

SAMPLE_RATE = 16_000


def llm_model_file() -> Path:
    files = sorted(MODEL_PATHS["llm_dir"].glob("*.gguf"))
    if not files:
        raise FileNotFoundError("No GGUF in models/llm — run scripts/download_models.py llm")
    return files[0]
