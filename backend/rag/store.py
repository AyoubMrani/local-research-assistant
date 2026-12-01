"""LanceDB store: one table per project, vector + full-text search, merged with RRF."""
import uuid
from pathlib import Path

import lancedb

from core.config import DATA

from .models import embed_docs, embed_query

# Each chunk row:
#  id, source_id, source_type ("interview"|"article"), source_title, text,
#  speaker, emotion, start, end, page, vector


def db(path: Path | None = None):
    path = path or (DATA / "index")
    path.mkdir(parents=True, exist_ok=True)
    return lancedb.connect(str(path))


def table_name(project_id: str) -> str:
    return f"project_{project_id}"


def add_chunks(project_id: str, rows: list[dict]) -> int:
    if not rows:
        return 0
    vectors = embed_docs([r["text"] for r in rows])
    for r, v in zip(rows, vectors):
        r.setdefault("id", uuid.uuid4().hex)
        for k, default in (("speaker", ""), ("emotion", ""), ("start", -1.0), ("end", -1.0), ("page", -1)):
            if r.get(k) is None:
                r[k] = default
        r["vector"] = v
    con = db()
    name = table_name(project_id)
    if name in con.table_names():
        tbl = con.open_table(name)
        tbl.add(rows)
    else:
        tbl = con.create_table(name, data=rows)
    tbl.create_fts_index("text", replace=True)
    return len(rows)


def delete_source(project_id: str, source_id: str) -> None:
    con = db()
    if table_name(project_id) in con.table_names():
        con.open_table(table_name(project_id)).delete(f"source_id = '{source_id}'")


def hybrid_search(project_id: str, query: str, k: int = 40, where: str | None = None) -> list[dict]:
    con = db()
    if table_name(project_id) not in con.table_names():
        return []
    tbl = con.open_table(table_name(project_id))

    vq = tbl.search(embed_query(query)).limit(k)
    if where:
        vq = vq.where(where, prefilter=True)
    vec_hits = vq.to_list()

    try:
        fq = tbl.search(query, query_type="fts").limit(k)
        if where:
            fq = fq.where(where, prefilter=True)
        fts_hits = fq.to_list()
    except Exception:
        fts_hits = []

    # Reciprocal Rank Fusion
    scores: dict[str, float] = {}
    rows: dict[str, dict] = {}
    for hits in (vec_hits, fts_hits):
        for rank, h in enumerate(hits):
            scores[h["id"]] = scores.get(h["id"], 0.0) + 1.0 / (60 + rank)
            rows[h["id"]] = h
    ranked = sorted(scores, key=scores.get, reverse=True)[:k]
    out = []
    for i in ranked:
        r = {key: val for key, val in rows[i].items() if key not in ("vector", "_distance", "_score")}
        out.append(r)
    return out
