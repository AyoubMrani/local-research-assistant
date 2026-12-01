"""Embedding + reranker models (CPU, so the GPU stays free for the LLM). Loaded lazily, once."""
from functools import lru_cache

from core.config import MODEL_PATHS


@lru_cache(maxsize=1)
def embedder():
    from sentence_transformers import SentenceTransformer
    return SentenceTransformer(str(MODEL_PATHS["embed"]), device="cpu")


@lru_cache(maxsize=1)
def reranker():
    from sentence_transformers import CrossEncoder
    return CrossEncoder(str(MODEL_PATHS["rerank"]), device="cpu", max_length=512)


def embed_docs(texts: list[str]) -> list[list[float]]:
    return embedder().encode(texts, batch_size=16, normalize_embeddings=True,
                             show_progress_bar=len(texts) > 64).tolist()


def embed_query(q: str) -> list[float]:
    # Qwen3-Embedding uses an instruction prompt for queries only.
    return embedder().encode([q], prompt_name="query", normalize_embeddings=True)[0].tolist()


def rerank(query: str, texts: list[str]) -> list[float]:
    if not texts:
        return []
    return reranker().predict([(query, t) for t in texts], batch_size=8).tolist()
