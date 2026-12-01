"""Speaker diarization with pyannote community-1 (who spoke when)."""
from dataclasses import dataclass

import numpy as np

from core.config import MODEL_PATHS, SAMPLE_RATE
from core.gpu import device, free_vram


@dataclass
class SpeakerSegment:
    start: float
    end: float
    speaker: str


def diarize(audio: np.ndarray, num_speakers: int | None = None,
            min_speakers: int | None = None, max_speakers: int | None = None) -> list[SpeakerSegment]:
    import torch
    from pyannote.audio import Pipeline

    pipeline = Pipeline.from_pretrained(str(MODEL_PATHS["pyannote"]))
    pipeline.to(torch.device(device()))

    # Pass the waveform in memory: avoids pyannote's file decoder (needs shared ffmpeg on Windows).
    waveform = torch.from_numpy(audio).unsqueeze(0)
    kwargs = {k: v for k, v in dict(num_speakers=num_speakers, min_speakers=min_speakers,
                                     max_speakers=max_speakers).items() if v}
    output = pipeline({"waveform": waveform, "sample_rate": SAMPLE_RATE}, **kwargs)

    # pyannote 4 returns an object with .speaker_diarization; 3.x returns an Annotation directly.
    annotation = getattr(output, "exclusive_speaker_diarization", None) \
        or getattr(output, "speaker_diarization", output)

    segments = [SpeakerSegment(turn.start, turn.end, spk)
                for turn, _, spk in annotation.itertracks(yield_label=True)]

    del pipeline
    free_vram()
    return segments
