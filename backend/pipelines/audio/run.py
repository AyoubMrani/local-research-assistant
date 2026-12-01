"""Full audio pipeline: file -> speaker turns with emotion, delivery and events.

Models are loaded one at a time and freed after use so everything fits in 8 GB VRAM.
"""
import time
from dataclasses import asdict
from pathlib import Path

from core.gpu import vram_used_mb

from . import asr, diarize, emotion, ingest, merge


def process(src: Path, workdir: Path, language: str | None = None,
            num_speakers: int | None = None, log=print) -> dict:
    timings: dict[str, float] = {}

    def step(name, fn, *a, **kw):
        t0 = time.perf_counter()
        log(f"▸ {name}…")
        out = fn(*a, **kw)
        timings[name] = round(time.perf_counter() - t0, 1)
        log(f"  done in {timings[name]}s (VRAM in use: {vram_used_mb()} MB)")
        return out

    wav = step("Extracting audio", ingest.to_wav, src, workdir / f"{src.stem}.wav")
    audio = ingest.load_wav(wav)
    duration = len(audio) / 16000

    words, lang = step("Transcribing", asr.transcribe, audio, language)
    segments = step("Detecting speakers", diarize.diarize, audio, num_speakers=num_speakers)
    turns = merge.build_turns(words, segments)
    merge.rename_speakers_by_order(turns)
    merge.add_languages(turns, lang)
    step("Analysing emotions", emotion.add_emotions, audio, turns)
    step("Analysing delivery", emotion.add_delivery, audio, turns)
    step("Detecting audio events", emotion.add_events, audio, turns)

    return {
        "source": str(src),
        "wav": str(wav),
        "language": lang,
        "languages": sorted({t.language for t in turns if t.language}),
        "duration": round(duration, 1),
        "speakers": sorted({t.speaker for t in turns}),
        "timings": timings,
        "turns": [asdict(t) for t in turns],
    }


def turn_to_llm_text(t: dict) -> str:
    """Plain-text form stored for the LLM / embeddings."""
    m, s = divmod(int(t["start"]), 60)
    h, m = divmod(m, 60)
    tags = ([t["emotion"]] if t.get("emotion") else []) + t.get("delivery", [])
    tag_str = f" ({', '.join(tags)})" if tags else ""
    ev = "".join(f" [{e}]" for e in t.get("events", []))
    return f"[{h:02d}:{m:02d}:{s:02d}] {t['speaker']}{tag_str}: {t['text']}{ev}"
