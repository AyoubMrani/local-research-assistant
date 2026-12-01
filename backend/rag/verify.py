"""Check that each citation in an answer really supports the sentence it is attached to.

1. Citations pointing to sources that don't exist ([9] when only 8 sources) are removed.
2. Each (sentence, cited source) pair is scored with the reranker (a cross-encoder trained to judge
   whether a passage answers / supports a text). The sentence is compared with small windows of
   2–3 sentences from the FULL source passage and the best window counts — a short claim gets
   diluted when compared with a long passage. Low scores are flagged as "weak" for the UI.

Calibration on real answers (FR + EN claims vs EN sources): supported claims 0.20–0.99,
unsupported 0.00–0.03 → threshold 0.08.
"""
import re

from .models import rerank

CITE = re.compile(r"\[(\d+(?:\s*,\s*\d+)*)\]")
WEAK_BELOW = 0.08


def _split_claims(answer: str) -> list[str]:
    parts = []
    for line in answer.splitlines():
        line = line.strip()
        if not line:
            continue
        # sentences ending with a citation group or punctuation
        parts += [p for p in re.split(r"(?<=[.!?\]])\s+(?=[A-ZÀ-ɏ؀-ۿ*\"«(])", line) if p.strip()]
    return parts


def _windows(passage: str, size: int = 3) -> list[str]:
    units = [u.strip() for u in re.split(r"(?<=[.!?])\s+|\n+|\s-\s", passage) if len(u.strip()) > 3]
    if len(units) <= size:
        return [" ".join(units) or passage]
    return [" ".join(units[i:i + size]) for i in range(len(units) - size + 1)]


def _clean(text: str) -> str:
    text = CITE.sub("", text)
    text = re.sub(r"[*_#>`]+", "", text)
    return re.sub(r"\s+", " ", text).strip(" -•:")


def verify(answer: str, sources: list[dict]) -> tuple[str, dict]:
    """Returns (answer with invalid citations removed, {"checks": [...], "weak": [n...], "verified": int, "total": int})."""
    n_sources = len(sources)

    def keep_valid(m: re.Match) -> str:
        nums = [x.strip() for x in m.group(1).split(",")]
        ok = [x for x in nums if x.isdigit() and 1 <= int(x) <= n_sources]
        return f"[{', '.join(ok)}]" if ok else ""

    cleaned = CITE.sub(keep_valid, answer)

    pairs, meta = [], []
    for claim in _split_claims(cleaned):
        nums = {int(x) for g in CITE.findall(claim) for x in g.split(",") if x.strip().isdigit()}
        text = _clean(claim)
        if not nums or len(text) < 12:
            continue
        for n in sorted(nums):
            pairs.append((text, sources[n - 1]["text"]))
            meta.append((n, text))

    checks = []
    windows: dict[int, list[str]] = {}
    for (n, claim), (_, passage) in zip(meta, pairs):
        wins = windows.setdefault(n, _windows(passage))
        score = max(rerank(claim, wins), default=0.0)
        checks.append({"n": n, "claim": claim[:200], "score": round(float(score), 3), "ok": score >= WEAK_BELOW})

    # A source is "weak" only if every sentence citing it scored low.
    by_n: dict[int, list[bool]] = {}
    for c in checks:
        by_n.setdefault(c["n"], []).append(c["ok"])
    weak = sorted(n for n, oks in by_n.items() if not any(oks))
    return cleaned, {
        "checks": checks,
        "weak": weak,
        "verified": sum(1 for c in checks if c["ok"]),
        "total": len(checks),
    }
