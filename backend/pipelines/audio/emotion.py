"""Per-turn emotion (emotion2vec+), delivery (loudness/pitch/rate) and audio events (SenseVoice)."""
import re

import numpy as np

from core.config import MODEL_PATHS, SAMPLE_RATE
from core.gpu import device, free_vram

from .merge import Turn

EMOTION_MIN_SCORE = 0.60
MAX_CLIP_S = 20.0
FILLERS = re.compile(r"\b(uh+|um+|euh+|hmm+|erm+|ehm+)\b|\.\.\.", re.IGNORECASE)

SENSEVOICE_EVENTS = {
    "Laughter": "laughter", "Applause": "applause", "Cry": "crying",
    "Cough": "cough", "Sneeze": "sneeze", "BGM": "music", "Breath": "sigh",
}


def _clip(audio: np.ndarray, t: Turn) -> np.ndarray:
    a, b = int(t.start * SAMPLE_RATE), int(t.end * SAMPLE_RATE)
    seg = audio[a:b]
    max_n = int(MAX_CLIP_S * SAMPLE_RATE)
    if len(seg) > max_n:  # keep the middle of very long turns
        off = (len(seg) - max_n) // 2
        seg = seg[off:off + max_n]
    return seg


# ---------------------------------------------------------------- emotion2vec+
def add_emotions(audio: np.ndarray, turns: list[Turn]) -> None:
    from funasr import AutoModel

    model = AutoModel(model=str(MODEL_PATHS["emotion"]), device=device(),
                      disable_update=True, disable_pbar=True, log_level="ERROR")
    for t in turns:
        clip = _clip(audio, t)
        if len(clip) < SAMPLE_RATE * 0.6:   # too short to judge
            continue
        res = model.generate(clip, granularity="utterance", extract_embedding=False)[0]
        scores = list(res["scores"])
        i = int(np.argmax(scores))
        label = res["labels"][i].split("/")[-1].strip().lower()   # "生气/angry" -> "angry"
        if label not in ("neutral", "other", "<unk>", "unk") and scores[i] >= EMOTION_MIN_SCORE:
            t.emotion, t.emotion_score = label, float(scores[i])
    del model
    free_vram()


# ---------------------------------------------------------------- delivery (prosody)
def add_delivery(audio: np.ndarray, turns: list[Turn]) -> None:
    import librosa

    feats = []
    for t in turns:
        clip = _clip(audio, t)
        if len(clip) < SAMPLE_RATE * 0.4:
            feats.append(None)
            continue
        rms = librosa.feature.rms(y=clip)[0]
        loud = float(np.percentile(20 * np.log10(rms + 1e-8), 90))
        f0 = librosa.yin(clip, fmin=70, fmax=500, sr=SAMPLE_RATE)
        voiced = f0[(f0 > 70) & (f0 < 500)]
        pitch = float(np.median(voiced)) if len(voiced) else 0.0
        rate = len(t.text.split()) / max(t.end - t.start, 0.1)
        feats.append((loud, pitch, rate))

    # Compare each turn to that speaker's own baseline.
    by_spk: dict[str, list[tuple]] = {}
    for t, f in zip(turns, feats):
        if f:
            by_spk.setdefault(t.speaker, []).append(f)
    base = {s: tuple(np.median([f[k] for f in fs]) for k in range(3)) for s, fs in by_spk.items()}

    for t, f in zip(turns, feats):
        if not f or t.speaker not in base:
            continue
        loud, pitch, rate = f
        b_loud, b_pitch, b_rate = base[t.speaker]
        if loud > b_loud + 6 and (b_pitch == 0 or pitch > b_pitch * 1.15):
            t.delivery.append("shouting")
        elif loud > b_loud + 4:
            t.delivery.append("loud")
        elif loud < b_loud - 9:
            t.delivery.append("whispering")
        if len(t.text.split()) >= 6:
            if rate > b_rate * 1.4:
                t.delivery.append("fast")
            elif rate < b_rate * 0.6:
                t.delivery.append("slow")
        if len(FILLERS.findall(t.text)) >= 2:
            t.delivery.append("hesitant")


# ---------------------------------------------------------------- SenseVoice events
def add_events(audio: np.ndarray, turns: list[Turn]) -> None:
    from funasr import AutoModel

    model = AutoModel(model=str(MODEL_PATHS["sensevoice"]), device=device(),
                      disable_update=True, disable_pbar=True, log_level="ERROR")
    for t in turns:
        clip = _clip(audio, t)
        if len(clip) < SAMPLE_RATE * 0.5:
            continue
        res = model.generate(input=clip, language="auto", use_itn=False)[0]
        tags = re.findall(r"<\|([^|]+)\|>", res.get("text", ""))
        for tag in tags:
            ev = SENSEVOICE_EVENTS.get(tag)
            if ev and ev not in t.events:
                t.events.append(ev)
    del model
    free_vram()
