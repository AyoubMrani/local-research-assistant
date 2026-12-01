"""Convert any audio/video file to 16 kHz mono float32 WAV with ffmpeg."""
import subprocess
from pathlib import Path

import numpy as np
import soundfile as sf

from core.config import SAMPLE_RATE, ffmpeg_exe


def to_wav(src: Path, dst: Path) -> Path:
    dst.parent.mkdir(parents=True, exist_ok=True)
    cmd = [
        ffmpeg_exe(), "-y", "-hide_banner", "-loglevel", "error",
        "-i", str(src),
        "-vn", "-ac", "1", "-ar", str(SAMPLE_RATE),
        "-af", "loudnorm=I=-20:TP=-2:LRA=11",  # even out volume between recordings
        "-c:a", "pcm_s16le",
        str(dst),
    ]
    flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    subprocess.run(cmd, check=True, creationflags=flags)
    return dst


def load_wav(path: Path) -> np.ndarray:
    audio, sr = sf.read(str(path), dtype="float32")
    if sr != SAMPLE_RATE:
        raise ValueError(f"Expected {SAMPLE_RATE} Hz, got {sr}")
    if audio.ndim > 1:
        audio = audio.mean(axis=1)
    return audio
