"""Phase 0 prototype: transcribe an interview with speakers, emotions and events.

Usage (from repo root):
  uv run --project backend python prototypes/transcribe.py path/to/interview.mp4 [--speakers 2] [--lang fr]
Writes data/prototypes/<name>.json and prints a styled transcript.
"""
import argparse
import json
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from rich.console import Console  # noqa: E402
from rich.text import Text  # noqa: E402

from pipelines.audio.run import process, turn_to_llm_text  # noqa: E402

EMOJI = {"angry": "😠", "happy": "😊", "sad": "😢", "fearful": "😟", "surprised": "😮",
         "disgusted": "🤢"}
COLORS = ["cyan", "magenta", "yellow", "green", "blue", "red"]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("file", type=Path)
    ap.add_argument("--speakers", type=int)
    ap.add_argument("--lang")
    args = ap.parse_args()

    con = Console()
    out_dir = ROOT / "data" / "prototypes"
    t0 = time.perf_counter()
    result = process(args.file, out_dir, language=args.lang, num_speakers=args.speakers,
                     log=lambda m: con.print(m, style="dim"))
    total = time.perf_counter() - t0

    out = out_dir / f"{args.file.stem}.json"
    out.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")

    color = {s: COLORS[i % len(COLORS)] for i, s in enumerate(result["speakers"])}
    con.rule(f"{args.file.name} · {result['duration']/60:.1f} min · {result['language']}")
    for t in result["turns"]:
        m, s = divmod(int(t["start"]), 60)
        head = Text(f"● {t['speaker']}", style=f"bold {color[t['speaker']]}")
        head.append(f"   {m:02d}:{s:02d}", style="dim")
        con.print(head)
        line = Text("  " + t["text"])
        chips = []
        if t["emotion"]:
            chips.append(f"{EMOJI.get(t['emotion'], '•')} {t['emotion']}")
        chips += t["delivery"]
        if chips:
            line.append("   " + " · ".join(chips), style="italic bright_black")
        con.print(line)
        for e in t["events"]:
            con.print(f"  [{e}]", style="italic dim")
    con.rule()
    con.print(f"Processed {result['duration']/60:.1f} min of audio in {total:.0f}s "
              f"({result['duration']/max(total,1):.1f}x real-time). Timings: {result['timings']}")
    con.print(f"Saved → {out}")
    con.print("\nLLM text sample:", style="bold")
    for t in result["turns"][:3]:
        con.print("  " + turn_to_llm_text(t), style="dim")


if __name__ == "__main__":
    main()
