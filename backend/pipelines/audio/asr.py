"""Speech-to-text with faster-whisper (large-v3-turbo), word-level timestamps."""
from dataclasses import dataclass

import numpy as np

from core.config import MODEL_PATHS
from core.gpu import free_vram, setup_cuda_dlls


@dataclass
class Word:
    start: float
    end: float
    text: str
    prob: float


def transcribe(audio: np.ndarray, language: str | None = None, on_progress=None) -> tuple[list[Word], str]:
    setup_cuda_dlls()
    from faster_whisper import WhisperModel

    try:
        model = WhisperModel(str(MODEL_PATHS["whisper"]), device="cuda", compute_type="int8_float16")
    except Exception as e:  # GPU unavailable / unsupported -> CPU fallback
        print(f"[asr] CUDA failed ({e}); falling back to CPU int8")
        model = WhisperModel(str(MODEL_PATHS["whisper"]), device="cpu", compute_type="int8")

    duration = len(audio) / 16000
    segments, info = model.transcribe(
        audio,
        language=language,
        # No language forced -> re-detect on every segment, so interviews that switch
        # languages (FR/EN/AR…) are transcribed correctly after each switch.
        multilingual=language is None,
        word_timestamps=True,
        vad_filter=True,
        vad_parameters={"min_silence_duration_ms": 500},
        beam_size=5,
        condition_on_previous_text=False,  # reduces repetition loops on long audio
    )
    words: list[Word] = []
    for seg in segments:
        for w in seg.words or []:
            words.append(Word(w.start, w.end, w.word, w.probability))
        if on_progress and duration:
            on_progress(min(seg.end / duration, 1.0))

    del model
    free_vram()
    return words, info.language
