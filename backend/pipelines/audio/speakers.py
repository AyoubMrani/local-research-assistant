"""Who is each speaker? Voice (female/male-sounding) and role (narrator / interviewer / participant).

Voice:  wav2vec2-xlsr-53 gender classifier on up to 12 of the speaker's longest turns (probabilities averaged),
        cross-checked with the median pitch. Disagreement or low confidence -> "uncertain".
        It describes how the voice sounds, not anyone's gender identity; the user can correct it.
Role:   simple measurements (speaking share, questions, spread over the recording, reporting phrases)
        + the local LLM reading samples of each speaker's lines in context. Returns role, confidence,
        a one-line reason, and a name if the recording states it (e.g. "Child expert Patty Kather says…").
"""
import re

import numpy as np

from core.config import MODEL_PATHS, SAMPLE_RATE
from core.gpu import device, free_vram

VOICE_MIN_CONF = 0.75
MAX_CLIPS = 12


# ------------------------------------------------------------------ voice
def classify_voices(audio: np.ndarray, turns: list[dict]) -> dict[str, dict]:
    import librosa
    import torch
    from transformers import AutoFeatureExtractor, AutoModelForAudioClassification

    dev = device()
    fe = AutoFeatureExtractor.from_pretrained(str(MODEL_PATHS["gender"]))
    model = AutoModelForAudioClassification.from_pretrained(
        str(MODEL_PATHS["gender"]), dtype=torch.float16 if dev == "cuda" else torch.float32).to(dev).eval()
    labels = {i: l.lower() for i, l in model.config.id2label.items()}
    fem = next(i for i, l in labels.items() if l.startswith("f"))

    out: dict[str, dict] = {}
    for spk in sorted({t["speaker"] for t in turns}):
        mine = sorted((t for t in turns if t["speaker"] == spk and t["end"] - t["start"] >= 1.0),
                      key=lambda t: t["end"] - t["start"], reverse=True)[:MAX_CLIPS]
        if not mine:
            out[spk] = {"voice": "uncertain", "voice_confidence": 0.0, "pitch_hz": None, "voice_note": "too little speech"}
            continue
        probs, weights, pitches = [], [], []
        for t in mine:
            clip = audio[int(t["start"] * SAMPLE_RATE): int(min(t["end"], t["start"] + 8) * SAMPLE_RATE)]
            x = fe(clip, sampling_rate=SAMPLE_RATE, return_tensors="pt").input_values.to(dev)
            if dev == "cuda":
                x = x.half()
            with torch.no_grad():
                p = torch.softmax(model(x).logits.float(), -1)[0, fem].item()
            probs.append(p)
            weights.append(len(clip))
            f0 = librosa.yin(clip, fmin=60, fmax=400, sr=SAMPLE_RATE)
            pitches.extend(f0[(f0 > 60) & (f0 < 400)].tolist())
        p_fem = float(np.average(probs, weights=weights))
        pitch = float(np.median(pitches)) if pitches else None
        voice = "female" if p_fem >= 0.5 else "male"
        conf = max(p_fem, 1 - p_fem)
        note = ""
        # pitch sanity check: a strong contradiction means we should not guess
        if pitch and ((voice == "female" and pitch < 120) or (voice == "male" and pitch > 210)):
            conf = min(conf, 0.6)
            note = f"pitch {pitch:.0f} Hz doesn't match"
        if pitch and pitch > 255:
            note = "very high-pitched voice (could be a child)"
        if conf < VOICE_MIN_CONF:
            voice = "uncertain"
        out[spk] = {"voice": voice, "voice_confidence": round(conf, 3), "pitch_hz": round(pitch) if pitch else None,
                    "voice_note": note, "voice_samples": len(mine)}
    del model
    free_vram()
    return out


# ------------------------------------------------------------------ role
REPORTING = re.compile(
    r"\b(says?|said|according to|reports?|reporting|news|joins us|tells us|we spoke|selon|affirme|explique|"
    r"rapporte|indique|يقول|قال|حسب)\b", re.IGNORECASE)
SIGNOFF = re.compile(r"\b(news|reporting|reports|for [A-Z][A-Za-z]+ News|BBC|CNN|CBS|NBC|ABC|France ?\d|Al ?Jazeera)\b[.!]?\s*$", re.IGNORECASE)
FIRST_PERSON = re.compile(r"\b(I|I'm|I've|me|my|mine|we|our|us|je|j'|moi|mon|ma|mes|nous|notre|أنا|نحن)\b", re.IGNORECASE)
# "Child expert Patty Kather says…" -> (description, name)
INTRO_NAME = re.compile(r"(?:\b([A-Za-z][a-z-]+(?: [a-z][a-z-]+){0,2}) )?([A-Z][a-z]+(?: [A-Z][a-z'-]+){1,2})(?:,[^,]{1,40},)? (?:says|said|explains|explained|tells|told|adds|added|notes|noted|recalls|believes|argues|warns|dit|explique|affirme|raconte)\b")
# "…In Roslyn, Long Island, Carolyn Gusoff, CBS 2 News." -> name of the speaker who says it
SIGNOFF_NAME = re.compile(r",\s*([A-Z][a-z]+(?: [A-Z][a-z'-]+){1,2}),\s*([A-Z][A-Za-z0-9 ]{1,25}(?:News|Radio|TV))[.!]?\s*$")
NOT_A_DESCRIPTION = {"the", "a", "an", "and", "but", "says", "that", "while", "as"}
QUESTION = re.compile(r"\?\s*$|^(what|why|how|when|where|who|do you|did you|can you|could you|tell me|"
                      r"qu['e]|pourquoi|comment|quand|où|est-ce|هل|لماذا|كيف|ماذا)\b", re.IGNORECASE)


def speaker_stats(turns: list[dict], duration: float) -> dict[str, dict]:
    total = sum(t["end"] - t["start"] for t in turns) or 1.0
    stats: dict[str, dict] = {}
    for spk in sorted({t["speaker"] for t in turns}):
        mine = [t for t in turns if t["speaker"] == spk]
        talk = sum(t["end"] - t["start"] for t in mine)
        deciles = {min(int(t["start"] / max(duration, 1) * 10), 9) for t in mine}
        stats[spk] = {
            "share": round(talk / total, 2),
            "turns": len(mine),
            "questions": sum(bool(QUESTION.search(t["text"].strip())) for t in mine),
            "reporting_phrases": sum(len(REPORTING.findall(t["text"])) for t in mine),
            "first_person": round(sum(len(FIRST_PERSON.findall(t["text"])) for t in mine)
                                  / max(sum(len(t["text"].split()) for t in mine), 1) * 100, 1),
            "spread": round(len(deciles) / 10, 1),
            "first": turns[0]["speaker"] == spk,
            "last": turns[-1]["speaker"] == spk,
        }
    return stats


ROLE_PROMPT = """You identify the ROLE of each speaker in a recording used for qualitative research.
Roles:
- "narrator": a voice-over, presenter, studio anchor or reporter. Narrators introduce people, link segments,
  read news, and describe in the THIRD PERSON what others think or do ("students say…", "experts say…",
  "Child expert Jane Doe says…"). They do not share their own experiences. A recording can have SEVERAL
  narrators (e.g. a studio anchor who opens or closes the piece, and a field reporter).
- "interviewer": asks questions to participants in an interview (mostly questions, short turns).
- "participant": speaks in the FIRST PERSON about their own experience, opinion or expertise
  (interviewee, expert being interviewed, person in a vox-pop). Most recordings have several.

Names: give a name ONLY when the recording states it explicitly:
- the line spoken just BEFORE a speaker's first turn introduces them ("Child expert Patty Kather says…" -> that
  next speaker is "Patty Kather, child expert");
- a speaker signs off with their own name ("…In Roslyn, Long Island, Carolyn Gusoff, CBS 2 News." -> that speaker is
  "Carolyn Gusoff (CBS 2 News)").
Otherwise "name": null. Never guess names.
Return JSON: {"speakers": [{"label": "Speaker 1", "role": "narrator|interviewer|participant",
"confidence": 0.0-1.0, "reason": "one short sentence", "name": "…" or null}]}"""


def _samples(turns: list[dict], spk: str, k: int = 5) -> list[str]:
    """A few of the speaker's turns, each with the line just before it (introductions happen there)."""
    idx = [i for i, t in enumerate(turns) if t["speaker"] == spk]
    longest = sorted(idx, key=lambda i: len(turns[i]["text"]), reverse=True)[:k]
    picked = sorted(set(idx[:2] + longest))[:k + 1]
    out = []
    for i in picked:
        prev = turns[i - 1] if i > 0 else None
        ctx = f'   (just before, {prev["speaker"]}: "{prev["text"][-160:]}")\n' if prev and prev["speaker"] != spk else ""
        out.append(f'{ctx}   [{int(turns[i]["start"]) // 60}:{int(turns[i]["start"]) % 60:02d}] "{turns[i]["text"][:400]}"')
    return out


def rule_based_names(turns: list[dict]) -> dict[str, str]:
    """Names stated explicitly in the recording (more reliable than asking a 9B model)."""
    names: dict[str, str] = {}
    for spk in {t["speaker"] for t in turns}:
        mine = [t for t in turns if t["speaker"] == spk]
        for t in mine:   # the speaker signs off with their own name
            m = SIGNOFF_NAME.search(t["text"].strip())
            if m:
                names[spk] = f"{m.group(1)} ({m.group(2).strip()})"
        if spk in names:
            continue
        first = next(i for i, t in enumerate(turns) if t["speaker"] == spk)
        if first == 0:
            continue
        last_sentence = re.split(r"(?<=[.!?])\s+", turns[first - 1]["text"].strip())[-1]
        m = INTRO_NAME.search(last_sentence)
        if m and not SIGNOFF.search(last_sentence):
            words = (m.group(1) or "").split()
            while words and words[0].lower() in NOT_A_DESCRIPTION:   # "The teacher" -> "teacher"
                words = words[1:]
            desc = " ".join(words)
            names[spk] = f"{m.group(2)}, {desc}" if desc else m.group(2)
    return names


def detect_roles(turns: list[dict], duration: float) -> dict[str, dict]:
    from llm.client import chat_json

    stats = speaker_stats(turns, duration)
    blocks = []
    for spk, st in stats.items():
        first = next(i for i, t in enumerate(turns) if t["speaker"] == spk)
        intro = ""
        if first > 0:
            prev = turns[first - 1]
            last_sentence = re.split(r"(?<=[.!?])\s+", prev["text"].strip())[-1]
            if not SIGNOFF.search(last_sentence):
                intro = f'\n   Line spoken just before {spk}\'s first turn (by {prev["speaker"]}): "{last_sentence[:220]}"'
        signoffs = [t["text"].strip()[-120:] for t in turns if t["speaker"] == spk and SIGNOFF.search(t["text"])]
        signoff = f'\n   Possible sign-off: "{signoffs[-1]}"' if signoffs else ""
        blocks.append(
            f"{spk}: speaks {st['share']:.0%} of the time, {st['turns']} turns, {st['questions']} questions, "
            f"{st['reporting_phrases']} reporting phrases, {st['first_person']}% first-person words (I/my/we), present across {st['spread']:.0%} of the recording"
            f"{', speaks first' if st['first'] else ''}{', speaks last' if st['last'] else ''}."
            f"{intro}{signoff}\nSample lines:\n"
            + "\n".join(_samples(turns, spk)))
    data = chat_json([
        {"role": "system", "content": ROLE_PROMPT},
        {"role": "user", "content": "\n\n".join(blocks)[:16000]},
    ], max_tokens=900)
    out: dict[str, dict] = {}
    for item in data.get("speakers") or []:
        label = item.get("label")
        if label not in stats:
            continue
        role = item.get("role") if item.get("role") in ("narrator", "interviewer", "participant") else "participant"
        name = item.get("name")
        out[label] = {
            "role": role,
            "role_confidence": round(float(item.get("confidence") or 0.5), 2),
            "role_reason": str(item.get("reason") or "")[:200],
            "suggested_name": name.strip()[:60] if isinstance(name, str) and name.strip() and name.lower() != "null" else None,
            "stats": stats[label],
        }
    # Names: the explicit-pattern rules are trusted; an LLM name is kept only if it really appears in the
    # speaker's own words or in the line introducing them, and a name never goes to two speakers.
    rules = rule_based_names(turns)
    for spk, item in out.items():
        name = item.get("suggested_name")
        if spk in rules:
            item["suggested_name"] = rules[spk]
            continue
        if not name:
            continue
        first = next(i for i, t in enumerate(turns) if t["speaker"] == spk)
        where = " ".join(t["text"] for t in turns if t["speaker"] == spk)
        if first > 0:
            where += " " + turns[first - 1]["text"][-300:]
        key = name.split(",")[0].split("(")[0].strip()
        if not key or key.lower() not in where.lower() or any(key.lower() in v.lower() for v in rules.values()):
            item["suggested_name"] = None
    seen: dict[str, str] = {}
    for spk, item in out.items():
        name = item.get("suggested_name")
        if name:
            if name.lower() in seen:
                item["suggested_name"] = None
            else:
                seen[name.lower()] = spk
    for spk in stats:   # anything the model skipped
        out.setdefault(spk, {"role": "participant", "role_confidence": 0.3, "role_reason": "not classified",
                             "suggested_name": None, "stats": stats[spk]})
    return out


ROLE_LABEL = {"narrator": "narrator", "interviewer": "interviewer", "participant": ""}
