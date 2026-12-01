"""Full audio pipeline: file -> speaker turns with language, emotion, delivery and events.

Models are loaded one at a time and freed after use so everything fits in 8 GB VRAM.
"""
import time
from dataclasses import asdict
from pathlib import Path

from core.gpu import vram_used_mb

from . import asr, diarize, emotion, ingest, merge, speakers

# (stage label, weight in overall progress)
STAGES = [
    ("Extracting audio", 0.04),
    ("Transcribing", 0.46),
    ("Detecting speakers", 0.25),
    ("Analysing emotions", 0.15),
    ("Analysing delivery", 0.02),
    ("Detecting audio events", 0.06),
    ("Recognizing voices", 0.02),
]


def process(src: Path, workdir: Path, language: str | None = None,
            num_speakers: int | None = None, log=print, on_progress=None) -> dict:
    """on_progress(stage_label, overall_fraction) is called as work advances."""
    timings: dict[str, float] = {}
    offsets, acc = {}, 0.0
    for name, w in STAGES:
        offsets[name] = (acc, w)
        acc += w

    def report(name: str, frac: float = 0.0):
        if on_progress:
            start, w = offsets[name]
            on_progress(name, min(start + w * frac, 1.0))

    def step(name, fn, *a, **kw):
        t0 = time.perf_counter()
        log(f"▸ {name}…")
        report(name, 0.0)
        out = fn(*a, **kw)
        timings[name] = round(time.perf_counter() - t0, 1)
        report(name, 1.0)
        log(f"  done in {timings[name]}s (VRAM in use: {vram_used_mb()} MB)")
        return out

    wav = step("Extracting audio", ingest.to_wav, src, workdir / "audio.wav")
    audio = ingest.load_wav(wav)
    duration = len(audio) / 16000

    words, lang = step("Transcribing", asr.transcribe, audio, language,
                       on_progress=lambda f: report("Transcribing", f))
    segments = step("Detecting speakers", diarize.diarize, audio, num_speakers=num_speakers)
    turns = merge.build_turns(words, segments)
    merge.rename_speakers_by_order(turns)
    merge.add_languages(turns, lang)
    step("Analysing emotions", emotion.add_emotions, audio, turns)
    step("Analysing delivery", emotion.add_delivery, audio, turns)
    step("Detecting audio events", emotion.add_events, audio, turns)
    turn_dicts = [asdict(t) for t in turns]
    voices = step("Recognizing voices", speakers.classify_voices, audio, turn_dicts)

    return {
        "source": str(src),
        "wav": str(wav),
        "language": lang,
        "languages": sorted({t.language for t in turns if t.language}),
        "duration": round(duration, 1),
        "speakers": sorted({t.speaker for t in turns}, key=lambda s: int(s.split()[-1])),
        "timings": timings,
        "turns": turn_dicts,
        "speaker_info": voices,     # roles are added afterwards (they need the language model)
    }


def fmt_ts(sec: float) -> str:
    m, s = divmod(int(sec), 60)
    h, m = divmod(m, 60)
    return f"{h:02d}:{m:02d}:{s:02d}"


def turn_to_llm_text(t: dict, names: dict[str, str] | None = None) -> str:
    """Plain-text form stored for the LLM / embeddings. `names` maps 'Speaker 1' -> 'Interviewer'."""
    spk = (names or {}).get(t["speaker"], t["speaker"])
    tags = ([t["emotion"]] if t.get("emotion") else []) + t.get("delivery", [])
    tag_str = f" ({', '.join(tags)})" if tags else ""
    ev = "".join(f" [{e}]" for e in t.get("events", []))
    return f"[{fmt_ts(t['start'])}] {spk}{tag_str}: {t['text']}{ev}"
