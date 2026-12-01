"""Turn processed sources into LanceDB chunk rows."""
from pipelines.audio.run import turn_to_llm_text


def interview_rows(source_id: str, title: str, turns: list[dict],
                   names: dict[str, str] | None = None, max_words: int = 120) -> list[dict]:
    """Group consecutive turns into ~120-word chunks (precise timestamps), never splitting a turn.
    The last turn of a chunk is repeated at the start of the next one for context."""
    names = names or {}
    rows, buf = [], []

    def flush():
        if buf:
            rows.append({
                "source_id": source_id, "source_type": "interview", "source_title": title,
                "text": "\n".join(turn_to_llm_text(t, names) for t in buf),
                "speaker": ", ".join(sorted({names.get(t["speaker"], t["speaker"]) for t in buf})),
                "emotion": ", ".join(sorted({t["emotion"] for t in buf if t.get("emotion")})),
                "start": float(buf[0]["start"]), "end": float(buf[-1]["end"]), "page": -1,
            })
            buf.clear()

    words = 0
    for t in turns:
        n = len(t["text"].split())
        if words + n > max_words and buf:
            last = buf[-1]
            flush()
            buf.append(last)
            words = len(last["text"].split())
        buf.append(t)
        words += n
    flush()
    return rows


def article_rows(source_id: str, title: str, chunks) -> list[dict]:
    return [{"source_id": source_id, "source_type": "article", "source_title": title[:120],
             "text": c.text, "speaker": "", "emotion": "", "start": -1.0, "end": -1.0,
             "page": c.page or -1} for c in chunks]
