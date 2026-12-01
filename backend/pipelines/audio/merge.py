"""Assign each word to a speaker and group words into speaker turns."""
from dataclasses import dataclass, field

from .asr import Word
from .diarize import SpeakerSegment


@dataclass
class Turn:
    start: float
    end: float
    speaker: str
    text: str
    emotion: str | None = None
    emotion_score: float = 0.0
    delivery: list[str] = field(default_factory=list)   # e.g. shouting, whispering, fast
    events: list[str] = field(default_factory=list)     # e.g. laughter, applause


def _speaker_for(word: Word, segments: list[SpeakerSegment], last: str | None) -> str:
    best, best_overlap = None, 0.0
    for s in segments:
        if s.end < word.start:
            continue
        if s.start > word.end:
            break
        overlap = min(s.end, word.end) - max(s.start, word.start)
        if overlap > best_overlap:
            best, best_overlap = s.speaker, overlap
    if best:
        return best
    # Word fell in a gap: use nearest segment, else keep previous speaker.
    mid = (word.start + word.end) / 2
    nearest = min(segments, key=lambda s: min(abs(s.start - mid), abs(s.end - mid)), default=None)
    return nearest.speaker if nearest else (last or "SPEAKER_00")


def build_turns(words: list[Word], segments: list[SpeakerSegment],
                max_pause: float = 1.5, max_len: float = 45.0) -> list[Turn]:
    segments = sorted(segments, key=lambda s: s.start)
    turns: list[Turn] = []
    last_spk = None
    for w in words:
        spk = _speaker_for(w, segments, last_spk)
        cur = turns[-1] if turns else None
        if (cur and cur.speaker == spk and w.start - cur.end <= max_pause
                and w.end - cur.start <= max_len):
            cur.text += w.text
            cur.end = w.end
        else:
            turns.append(Turn(w.start, w.end, spk, w.text))
        last_spk = spk
    for t in turns:
        t.text = t.text.strip()
    return [t for t in turns if t.text]


def rename_speakers_by_order(turns: list[Turn]) -> None:
    """SPEAKER_03 -> 'Speaker 1' in order of first appearance."""
    mapping: dict[str, str] = {}
    for t in turns:
        if t.speaker not in mapping:
            mapping[t.speaker] = f"Speaker {len(mapping) + 1}"
        t.speaker = mapping[t.speaker]
