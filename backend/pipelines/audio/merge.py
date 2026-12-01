"""Assign each word to a speaker and group words into speaker turns."""
import re
from dataclasses import dataclass, field

from .asr import Word
from .diarize import SpeakerSegment


@dataclass
class Turn:
    start: float
    end: float
    speaker: str
    text: str
    language: str | None = None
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
        t.text = fix_caps(t.text.strip())
    turns = [t for t in turns if t.text]
    return smooth_fragments(turns, max_pause)


def fix_caps(text: str) -> str:
    """Whisper turbo sometimes emits long stretches in ALL CAPS; convert those to sentence case."""
    def fix_sentence(s: str) -> str:
        letters = [c for c in s if c.isalpha()]
        if len(letters) < 12 or sum(c.isupper() for c in letters) / len(letters) < 0.7:
            return s
        low = s.lower()
        i = next((k for k, c in enumerate(low) if c.isalpha()), 0)
        low = low[:i] + low[i:i + 1].upper() + low[i + 1:]
        return re.sub(r"\bi\b", "I", low)

    # Work sentence by sentence so mixed turns (normal text + a caps stretch) are fixed too.
    parts = re.split(r"(?<=[.!?])(\s+)", text)
    text = "".join(fix_sentence(p) for p in parts)
    # Remaining runs of 3+ ALL-CAPS words (single acronyms like "CBS" are kept).
    text = CAPS_RUN.sub(lambda m: m.group(0).lower(), text)
    # Re-capitalise sentence starts and the pronoun "I".
    text = re.sub(r"(^|[.!?]\s+)([a-z])", lambda m: m.group(1) + m.group(2).upper(), text)
    return re.sub(r"\bi\b", "I", text)


CAPS_RUN = re.compile(r"\b(?:[A-Z][A-Z'’\-]*[,;:]?\s+){2,}[A-Z][A-Z'’\-]*\b(?![a-z])")


def smooth_fragments(turns: list[Turn], max_pause: float, max_words: int = 3) -> list[Turn]:
    """A 1–3 word 'turn' sandwiched inside another speaker's speech is usually a diarization
    boundary error ("you", "in middle school.") — give it to the neighbouring speaker."""
    changed = True
    while changed:
        changed = False
        out: list[Turn] = []
        for i, t in enumerate(turns):
            short = len(t.text.split()) <= max_words and (t.end - t.start) < 1.5
            prev = out[-1] if out else None
            nxt = turns[i + 1] if i + 1 < len(turns) else None
            # Fragment continues the previous turn's sentence (no sentence end before it).
            if short and prev and prev.speaker != t.speaker and t.start - prev.end <= max_pause \
                    and not prev.text.rstrip().endswith((".", "?", "!")):
                prev.text += " " + t.text
                prev.end = t.end
                changed = True
                continue
            # Fragment starts the next turn's sentence.
            if short and nxt and nxt.speaker != t.speaker and nxt.start - t.end <= max_pause \
                    and not t.text.rstrip().endswith((".", "?", "!")):
                nxt.text = t.text + " " + nxt.text
                nxt.start = t.start
                changed = True
                continue
            # Merge consecutive turns of the same speaker created by the moves above.
            if prev and prev.speaker == t.speaker and t.start - prev.end <= max_pause:
                prev.text += " " + t.text
                prev.end = t.end
                changed = True
                continue
            out.append(t)
        turns = out
    return turns


def add_languages(turns: list[Turn], default: str) -> None:
    """Label each turn's language from its text (offline fastText model). Short turns inherit."""
    from fast_langdetect import detect

    prev = default
    for t in turns:
        lang = prev
        if len(t.text.split()) >= 4:
            try:
                r = detect(t.text.replace("\n", " "), model="lite", k=1)[0]
                if r["score"] >= 0.6:
                    lang = r["lang"]
            except Exception:
                pass
        t.language = prev = lang


def rename_speakers_by_order(turns: list[Turn]) -> None:
    """SPEAKER_03 -> 'Speaker 1' in order of first appearance."""
    mapping: dict[str, str] = {}
    for t in turns:
        if t.speaker not in mapping:
            mapping[t.speaker] = f"Speaker {len(mapping) + 1}"
        t.speaker = mapping[t.speaker]
