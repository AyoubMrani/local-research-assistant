<div align="center">

<img src="docs/icon.svg" width="96" alt="Research Assistant icon" />

# Research Assistant

**A private, fully local AI assistant for qualitative research.**
Turn interviews and documents into searchable, cited knowledge — on your own computer, offline.

[Download for Windows](../../releases/latest) · [Features](#features) · [License: MIT](LICENSE) · [How it works](#how-it-works) · [Build from source](#build-from-source)

</div>

---

Research Assistant is a desktop app for researchers who work with many interviews, recordings and articles.
Drop in audio, video and PDFs: recordings become transcripts with **speakers, emotions and timestamps**,
documents are read section by section, and an assistant answers your questions **citing the exact passage,
moment or page** it used. Nothing is uploaded anywhere — every model runs on your machine.

## Features

**Interviews (audio & video)**
- Transcription in ~99 languages, including recordings that switch language (e.g. French → English → Arabic)
- Speaker detection, with **narrator / interviewer / participant** roles and names stated in the recording
- Emotions (angry, sad, happy…), delivery (shouting, whispering, hesitant) and audio events (laughter, applause…)
- Voice description per speaker (female-/male-sounding, or "uncertain") — editable, never presented as identity
- Waveform player and **video player**: click any line, citation or timestamp to jump to that second
- Filter the transcript to show only participants or only the narrator

**Documents**
- PDF, DOCX, Markdown, HTML and text, with headings, tables and page numbers preserved
- Whole-document summaries with clickable page references, shown side by side with the page

**The assistant**
- Answers only from your sources, with **numbered citations**: hover to preview the exact passage, click to open it
- Every citation is checked against its source; weakly supported ones are flagged
- **Deep** mode shows the model's reasoning live
- Several conversations per project, follow-up questions understood in context
- **Long-term memory** of your research question, participants and preferences (viewable and editable)
- Can summarize whole sources or start transcriptions when you ask it to
- Uses tables for comparisons; renders code in copyable code blocks
- **General-knowledge mode** (optional): a toggle lets the assistant also answer beyond your sources (explain a concept, write code) while still citing sources when relevant

**Notes**
- A notes panel in every project (a tab, plus a dock reachable from any screen): write notes with a name and color
- Switch a note on to feed it to the assistant on every question
- The assistant can generate titled notes with numbered citations to the exact moment or page; save any answer as a note

**Qualitative coding**
- Select text in a transcript and tag it with a theme; AI-suggested themes
- **Participants × themes** table (heatmap), excerpts with memos

**Exports**: transcripts → Word / SRT subtitles, summaries and conversations → Word (with sources),
coding report → Word + CSV.

**Design**: glass interface with light/dark themes, accent colors, adjustable glass and background,
Windows 11 Mica window, collapsible panels, per-project colors.

## Requirements

| | Minimum | Recommended |
|---|---|---|
| OS | Windows 10/11 (64-bit) | Windows 11 |
| GPU | Runs on CPU (slow) | NVIDIA GPU with **8 GB** VRAM (RTX 3060 / 4060 / 5060 or better) |
| RAM | 16 GB | 32 GB |
| Disk | ~25 GB free | SSD |
| Internet | Only once, to download the models on first launch | — |

> Other programs that use the graphics card (games, video editors) slow the language model down a lot.
> The app tells you when this happens.

## Install

1. Download the `Research-Assistant_…_x64-setup.exe` installer from the [latest release](../../releases/latest) and run it.
   Windows may show *"Windows protected your PC"* because the installer isn't code-signed yet:
   click **More info → Run anyway**.
2. On first launch the app installs its own Python runtime (a few minutes, once).
3. The setup screen then downloads the AI models (~16 GB, once) — or, if you already have them,
   **"I already have the models"** links them from an existing folder without using extra space.
4. After that, everything works offline.

Your data lives in `%LOCALAPPDATA%\Research Assistant`; exports go to `Downloads\Research Assistant`.

## How it works

```
Desktop app (Tauri 2 + React)  ──HTTP──▶  Local engine (Python / FastAPI)
                                            ├─ Audio:   ffmpeg → Whisper → pyannote → emotion2vec+ / SenseVoice
                                            │           → voice & role analysis
                                            ├─ Docs:    Docling (layout, tables, OCR for scans)
                                            ├─ Search:  Qwen3-Embedding + LanceDB (vector + full-text)
                                            │           → bge-reranker
                                            └─ LLM:     llama.cpp (Qwen3.5 9B, Q4) — answers, summaries,
                                                        memory, citation checks
```

| Role | Model |
|---|---|
| Language model | Qwen3.5-9B (abliterated, Q4_K_M GGUF) via llama.cpp |
| Speech recognition | Whisper large-v3-turbo (faster-whisper) |
| Speaker diarization | pyannote speaker-diarization-community-1 |
| Emotions / audio events | emotion2vec+ large, SenseVoice Small |
| Voice description | wav2vec2-xlsr-53 gender recognition |
| Embeddings / reranker | Qwen3-Embedding-0.6B, bge-reranker-v2-m3 |
| Documents | Docling |

Everything is processed locally. The only network access is the one-time model download, done by a
separate setup process; the engine itself runs with Hugging Face offline mode enforced.

## Build from source

Prerequisites: [uv](https://docs.astral.sh/uv/), Node.js 20+, Rust (stable, MSVC toolchain),
Visual Studio Build Tools (C++), ffmpeg, an NVIDIA driver with CUDA 12.8+ for GPU acceleration.

```powershell
# 1. Python engine + models (models go to ./models, ~16 GB)
cd backend; uv sync; cd ..
uv run --project backend python scripts/download_models.py
#    llama.cpp: put a CUDA build of llama-server in bin/llama/  (https://github.com/ggml-org/llama.cpp/releases)

# 2. Run in development (browser UI at http://localhost:5173)
powershell -ExecutionPolicy Bypass -File dev.ps1

# 3. Desktop app
cd app; npm install
npm run desktop          # development window
npm run desktop:build    # installer → app/src-tauri/target/release/bundle/nsis/
```

Project layout: `backend/` (engine: pipelines, RAG, API), `app/` (React UI + Tauri shell),
`scripts/` (model download), `tests/eval_retrieval.py` (retrieval quality check), `prototypes/` (early CLI tools).

## License

[MIT](LICENSE) — the app's own code. The AI models and libraries it uses keep their own licenses
(listed in `THIRD_PARTY_NOTICES.txt` in the installation folder).

## Credits

Built on excellent open-source work: llama.cpp, faster-whisper, pyannote.audio, FunASR (emotion2vec, SenseVoice),
Docling, LanceDB, sentence-transformers, Tauri, React and Motion. The speaker-diarization model
(pyannote community-1, CC-BY-4.0) is bundled with attribution; all other models are downloaded from their
original authors on first launch. See `THIRD_PARTY_NOTICES.txt` in the installation folder.
