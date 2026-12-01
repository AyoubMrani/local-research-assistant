"""On-disk layout: data/projects/<project_id>/<source_id>/{original.ext, audio.wav, transcript.json, parsed.md}"""
import json
import shutil
from pathlib import Path

from core.config import DATA

AUDIO_EXT = {".mp3", ".wav", ".m4a", ".aac", ".flac", ".ogg", ".oga", ".opus", ".wma",
             ".mp4", ".mkv", ".mov", ".avi", ".webm", ".m4v"}
DOC_EXT = {".pdf", ".docx", ".md", ".txt", ".html", ".htm", ".pptx"}


def kind_for(filename: str) -> str | None:
    ext = Path(filename).suffix.lower()
    if ext in AUDIO_EXT:
        return "interview"
    if ext in DOC_EXT:
        return "article"
    return None


def project_dir(project_id: str) -> Path:
    return DATA / "projects" / project_id


def source_dir(project_id: str, source_id: str) -> Path:
    d = project_dir(project_id) / source_id
    d.mkdir(parents=True, exist_ok=True)
    return d


def original_path(project_id: str, source_id: str, filename: str) -> Path:
    return source_dir(project_id, source_id) / f"original{Path(filename).suffix.lower()}"


def transcript_path(project_id: str, source_id: str) -> Path:
    return source_dir(project_id, source_id) / "transcript.json"


def read_transcript(project_id: str, source_id: str) -> dict | None:
    p = transcript_path(project_id, source_id)
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else None


def delete_source_files(project_id: str, source_id: str) -> None:
    shutil.rmtree(project_dir(project_id) / source_id, ignore_errors=True)


def delete_project_files(project_id: str) -> None:
    shutil.rmtree(project_dir(project_id), ignore_errors=True)
