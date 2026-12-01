"""Embedding + reranker models.

VRAM plan (8 GB, LLM uses ~5.5 GB):
- Bulk document embedding (imports): GPU fp16 (~1.2 GB), unloaded right after.
- Query embedding (chat): CPU — a single short query takes milliseconds.
- Reranker (chat): GPU fp16 if there is room, else CPU.
"""
from functools import lru_cache

from core.config import MODEL_PATHS
from core.gpu import device, free_vram

_bulk = None


def _load_embedder(dev: str):
    from sentence_transformers import SentenceTransformer
    kw = {"model_kwargs": {"dtype": "float16" if dev == "cuda" else "float32"}}
    return SentenceTransformer(str(MODEL_PATHS["embed"]), device=dev, **kw)


@lru_cache(maxsize=1)
def query_embedder():
    return _load_embedder("cpu")


def _gpu_free_mb() -> int:
    try:
        import torch
        if torch.cuda.is_available():
            return torch.cuda.mem_get_info()[0] // (1024 * 1024)
    except Exception:
        pass
    return 0


@lru_cache(maxsize=1)
def reranker():
    from sentence_transformers import CrossEncoder
    dev = "cuda" if device() == "cuda" and _gpu_free_mb() > 1800 else "cpu"
    kw = {"model_kwargs": {"dtype": "float16" if dev == "cuda" else "float32"}}
    return CrossEncoder(str(MODEL_PATHS["rerank"]), device=dev, max_length=512, **kw)


def embed_docs(texts: list[str], batch_size: int = 16) -> list[list[float]]:
    global _bulk
    if _bulk is None:
        _bulk = _load_embedder(device())
    # Sort by length so batches have similar sizes (much faster), then restore order.
    order = sorted(range(len(texts)), key=lambda i: len(texts[i]), reverse=True)
    vecs = _bulk.encode([texts[i] for i in order], batch_size=batch_size,
                        normalize_embeddings=True, show_progress_bar=len(texts) > 64)
    out: list = [None] * len(texts)
    for pos, i in enumerate(order):
        out[i] = vecs[pos].tolist()
    return out


def unload_bulk_embedder() -> None:
    global _bulk
    _bulk = None
    free_vram()


def embed_query(q: str) -> list[float]:
    # Qwen3-Embedding uses an instruction prompt for queries only.
    return query_embedder().encode([q], prompt_name="query", normalize_embeddings=True)[0].tolist()


def rerank(query: str, texts: list[str]) -> list[float]:
    if not texts:
        return []
    return reranker().predict([(query, t) for t in texts], batch_size=8).tolist()
