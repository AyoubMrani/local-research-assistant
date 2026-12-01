"""Whole-source summaries (map-reduce), so nothing in a long interview or report is skipped.

map:    the source is read in parts of ~7,000 characters; each part becomes short notes
reduce: the notes become one structured summary (with timestamps / page numbers for checking)
A source that fits in one part is summarized in a single call.
"""
from collections.abc import Callable

from llm.client import chat

PART_CHARS = 7000

INTERVIEW_SECTIONS = """## Overview
3–5 sentences: who is speaking, the context, and the main message.
## Key themes
4–8 bullets. Each bullet: the theme in bold, one sentence, and the timestamp where it appears, e.g. [00:12:34].
## Notable quotes
3–6 verbatim quotes, each as: > "quote" — Speaker, [hh:mm:ss]
## Emotional moments
Bullets for moments with strong emotion or tone (anger, laughter, hesitation…), with timestamps. Write "None noted" if there are none.
## Speakers
One bullet per speaker: what role they seem to have (only if it is clear from the text)."""

ARTICLE_SECTIONS = """## Overview
3–5 sentences: what the document is, who wrote it for whom, and its main conclusion.
## Main findings / arguments
4–8 bullets, each ending with its page, e.g. (p. 12).
## Method & data
How the evidence was produced (survey, interviews, review…), sample, dates — with pages. "Not described" if absent.
## Key figures
The most important numbers, with pages.
## Recommendations
What the authors recommend, with pages. "None" if absent."""


def _source_rows(project_id: str, source_id: str) -> list[dict]:
    from rag.store import db, table_name

    con = db()
    if table_name(project_id) not in con.table_names():
        return []
    tbl = con.open_table(table_name(project_id))
    rows = tbl.search().where(f"source_id = '{source_id}'").limit(100_000).to_list()
    rows.sort(key=lambda r: (r.get("page", -1), r.get("start", -1)))
    return rows


def _parts(rows: list[dict], kind: str) -> list[str]:
    parts, buf = [], ""
    for r in rows:
        text = r["text"] if kind == "interview" else f"(p. {r['page']}) {r['text']}" if r.get("page", -1) > 0 else r["text"]
        if len(buf) + len(text) > PART_CHARS and buf:
            parts.append(buf)
            buf = ""
        buf += text + "\n\n"
    if buf.strip():
        parts.append(buf)
    return parts


def _prefs_note(prefs: list[str]) -> str:
    return ("\nThe user's preferences (follow them, e.g. the language to write in):\n- " + "\n- ".join(prefs)) if prefs else ""


def summarize(project_id: str, source_id: str, title: str, kind: str,
              prefs: list[str] | None = None, on_progress: Callable[[int, int], None] | None = None) -> str:
    rows = _source_rows(project_id, source_id)
    if not rows:
        raise ValueError("This source has no indexed text yet (is it transcribed?)")
    parts = _parts(rows, kind)
    what = "interview transcript" if kind == "interview" else "document"
    sections = INTERVIEW_SECTIONS if kind == "interview" else ARTICLE_SECTIONS
    ref = "timestamps [hh:mm:ss]" if kind == "interview" else "page numbers (p. N)"
    prefs_note = _prefs_note(prefs or [])
    total = len(parts) + (1 if len(parts) > 1 else 0)

    if len(parts) == 1:
        if on_progress:
            on_progress(0, 1)
        out = chat([
            {"role": "system", "content": f"You summarize a {what} for a PhD researcher. Use only the text given. "
                                          f"Keep {ref} so every point can be checked.{prefs_note}\n\n"
                                          f"Write the summary in Markdown with exactly these sections:\n{sections}"},
            {"role": "user", "content": f"Title: {title}\n\n{parts[0]}"},
        ], max_tokens=1400, temperature=0.3)
        if on_progress:
            on_progress(1, 1)
        return out.strip()

    notes = []
    for i, part in enumerate(parts):
        if on_progress:
            on_progress(i, total)
        notes.append(chat([
            {"role": "system", "content": f"You take notes on part {i + 1} of {len(parts)} of a {what} titled "
                                          f"'{title}'. Write at most 200 words of dense bullet notes: main points, "
                                          f"who said/argued what, notable verbatim quotes, numbers. "
                                          f"ALWAYS keep the {ref}.{prefs_note}"},
            {"role": "user", "content": part},
        ], max_tokens=450, temperature=0.2).strip())

    if on_progress:
        on_progress(len(parts), total)
    joined = "\n\n".join(f"### Part {i + 1}\n{n}" for i, n in enumerate(notes))
    out = chat([
        {"role": "system", "content": f"You combine notes taken on consecutive parts of a {what} into one summary "
                                      f"for a PhD researcher. Use only the notes. Keep the {ref}.{prefs_note}\n\n"
                                      f"Write it in Markdown with exactly these sections:\n{sections}"},
        {"role": "user", "content": f"Title: {title}\n\n{joined}"},
    ], max_tokens=1600, temperature=0.3)
    if on_progress:
        on_progress(total, total)
    return out.strip()
