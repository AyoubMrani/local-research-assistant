"""Retrieval evaluation: does the search put the right passage in front of the assistant?

For each question, a regex "needle" must appear in one of the top-k passages after reranking
(what the LLM actually sees). Reports hit rate and MRR (how high the first correct passage ranks).
Runs without the LLM, in ~1 minute. Use it before/after any change to chunking, embeddings or search.

Usage (engine models must be downloaded; the engine does not need to be running):
  uv run --project backend python tests/eval_retrieval.py [project_id]
"""
import re
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

import core.config  # noqa: E402,F401  (offline mode)
from rag.answer import retrieve  # noqa: E402
from rag.store import hybrid_search  # noqa: E402

# Questions about the sample project (tests/samples): one interview + two reports. FR and EN on purpose.
CASES = [
    ("What share of students experienced sexual harassment during the 2010-11 school year?", r"48 percent"),
    ("What is the role of the designated safeguarding lead after a report?", r"designated safeguarding lead"),
    ("Who said consent is mandatory in all relationships?", r"mandatory in all relationships"),
    ("What did students suggest to make reporting harassment easier?", r"anonymous"),
    ("How should schools deal with sexting between pupils?", r"sexting|youth produced sexual imagery"),
    ("Which two kinds of respect are mentioned in the interview?", r"two types of respect"),
    ("Were girls or boys more affected by harassment?", r"girls were more likely"),
    ("What should happen if the victim and the alleged perpetrator share classes?", r"classes"),
    ("What does the advice say about dismissing harassment as banter?", r"banter"),
    ("What legal duties do schools have under equality law?", r"legal duty|Equality Act"),
    ("Quel conseil est donné sur l'instinct quand quelque chose ne semble pas normal ?", r"go with your gut"),
    ("Que dit l'enquête sur le harcèlement par voie électronique ?", r"electronic|online|text|social media"),
    ("Qui est le coordinateur Title IX et pourquoi les élèves devraient-ils le connaître ?", r"Title IX"),
    ("Quelles sont les obligations légales des écoles britanniques ?", r"legal duty|Equality Act"),
]


def rank_of(passages: list[dict], needle: str) -> int | None:
    rx = re.compile(needle, re.IGNORECASE)
    for i, p in enumerate(passages, start=1):
        if rx.search(p["text"]):
            return i
    return None


def main(project_id: str, k: int = 8) -> None:
    t0 = time.time()
    rows, hits_raw, hits, rr = [], 0, 0, 0.0
    for q, needle in CASES:
        raw = hybrid_search(project_id, q, k=40)          # before reranking
        top = retrieve(project_id, q, top_k=k)            # what the LLM sees
        r_raw, r = rank_of(raw, needle), rank_of(top, needle)
        hits_raw += r_raw is not None
        hits += r is not None
        rr += 1 / r if r else 0
        rows.append((q, r_raw, r))
    n = len(CASES)
    for q, r_raw, r in rows:
        mark = "ok " if r else "MISS"
        print(f"  {mark} top{k}: {str(r or '-'):>2}  (in 40 before rerank: {str(r_raw or '-'):>2})  {q[:80]}")
    print(f"\nHit rate @{k}: {hits}/{n} = {hits / n:.0%}   |   recall@40 before rerank: {hits_raw}/{n}"
          f"   |   MRR@{k}: {rr / n:.2f}   ({time.time() - t0:.0f}s)")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "4d25c25fddf1")
