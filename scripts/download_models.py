"""Download every model the app needs into ./models.

Uses the Hugging Face token cached by `hf auth login` (never stored in the repo).
Run:  uv run --project backend python scripts/download_models.py [name ...]
"""
import sys
from pathlib import Path

from huggingface_hub import snapshot_download

ROOT = Path(__file__).resolve().parents[1]
MODELS = ROOT / "models"

# name -> (repo_id, allow_patterns or None for whole repo)
REGISTRY = {
    "llm": (
        "mradermacher/Huihui-Qwen3.5-9B-abliterated-i1-GGUF",
        ["*i1-Q4_K_M.gguf"],
    ),
    "whisper": ("deepdml/faster-whisper-large-v3-turbo-ct2", None),
    "pyannote": ("pyannote/speaker-diarization-community-1", None),
    "emotion": ("emotion2vec/emotion2vec_plus_large", None),
    "sensevoice": ("FunAudioLLM/SenseVoiceSmall", None),
    "embed": ("Qwen/Qwen3-Embedding-0.6B", None),
    "rerank": ("BAAI/bge-reranker-v2-m3", None),
    "gender": ("alefiury/wav2vec2-large-xlsr-53-gender-recognition-librispeech",
               ["*.json", "*.safetensors", "*.txt", "README.md"]),
}


def main(names: list[str]) -> None:
    targets = names or list(REGISTRY)
    for name in targets:
        repo, patterns = REGISTRY[name]
        print(f"\n=== {name}: {repo}", flush=True)
        path = snapshot_download(
            repo_id=repo,
            local_dir=MODELS / name,
            allow_patterns=patterns,
        )
        print(f"    -> {path}", flush=True)
    print("\nAll downloads finished.")


if __name__ == "__main__":
    main(sys.argv[1:])
