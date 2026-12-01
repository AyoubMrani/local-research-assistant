"""Phase 0 prototype: index interviews (transcribe.py JSON) + articles, then chat in the terminal.

Usage (from repo root):
  uv run --project backend python prototypes/rag_chat.py index data/prototypes/interview1.json docs/paper.pdf
  uv run --project backend python prototypes/rag_chat.py chat [--think]
"""
import argparse
import json
import sys
import time
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from rich.console import Console  # noqa: E402

from llm import server  # noqa: E402
from pipelines.audio.run import turn_to_llm_text  # noqa: E402
from rag.answer import ask, cite_label  # noqa: E402
from rag.store import add_chunks  # noqa: E402

PROJECT = "prototype"
con = Console()


def interview_rows(path: Path) -> list[dict]:
    data = json.loads(path.read_text(encoding="utf-8"))
    sid, title = uuid.uuid4().hex, path.stem
    rows, buf = [], []

    def flush():
        if buf:
            rows.append({
                "source_id": sid, "source_type": "interview", "source_title": title,
                "text": "\n".join(turn_to_llm_text(t) for t in buf),
                "speaker": ", ".join(sorted({t["speaker"] for t in buf})),
                "emotion": ", ".join(sorted({t["emotion"] for t in buf if t["emotion"]})),
                "start": float(buf[0]["start"]), "end": float(buf[-1]["end"]), "page": -1,
            })
            buf.clear()

    # Group consecutive turns into ~120-word chunks (precise timestamps), never splitting a turn.
    # The last turn of a chunk is repeated at the start of the next one for context.
    words = 0
    for t in data["turns"]:
        n = len(t["text"].split())
        if words + n > 120 and buf:
            last = buf[-1]
            flush()
            buf.append(last)
            words = len(last["text"].split())
        buf.append(t)
        words += n
    flush()
    return rows


def article_rows(path: Path) -> list[dict]:
    from pipelines.docs.parse import parse

    doc = parse(path)
    sid = uuid.uuid4().hex
    return [{"source_id": sid, "source_type": "article", "source_title": doc.title[:80],
             "text": c.text, "speaker": "", "emotion": "", "start": -1.0, "end": -1.0,
             "page": c.page or -1} for c in doc.chunks]


def cmd_index(files: list[Path]):
    for f in files:
        t0 = time.perf_counter()
        rows = interview_rows(f) if f.suffix == ".json" else article_rows(f)
        n = add_chunks(PROJECT, rows)
        con.print(f"[green]✓[/] {f.name}: {n} chunks in {time.perf_counter()-t0:.1f}s")


def cmd_chat(think: bool):
    con.print("[dim]Starting local LLM…[/]")
    server.start()
    con.print("[bold]Ask about your project (empty line to quit).[/]")
    try:
        while True:
            q = con.input("\n[bold cyan]You ›[/] ").strip()
            if not q:
                break
            t0 = time.perf_counter()
            sources, stream = ask(PROJECT, q, think=think)
            con.print(f"[dim]retrieved {len(sources)} sources in {time.perf_counter()-t0:.1f}s[/]")
            con.print("[bold magenta]Assistant ›[/] ", end="")
            first = None
            for tok in stream:
                first = first or time.perf_counter()
                con.print(tok, end="", markup=False, highlight=False)
            con.print()
            if first:
                con.print(f"[dim]first token after {first-t0:.1f}s[/]")
            for i, s in enumerate(sources, start=1):
                con.print(f"  [dim][{i}] {cite_label(s)}[/]")
    finally:
        server.stop()


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("index")
    p.add_argument("files", nargs="+", type=Path)
    c = sub.add_parser("chat")
    c.add_argument("--think", action="store_true")
    a = ap.parse_args()
    cmd_index(a.files) if a.cmd == "index" else cmd_chat(a.think)


if __name__ == "__main__":
    main()
