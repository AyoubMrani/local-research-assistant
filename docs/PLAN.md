# Research Assistant — Build Plan

Local, private research assistant: projects → interviews (audio/video → speakers + emotions + text) + articles → RAG chat with citations and long-term memory. Glass / futuristic Apple-style UI.

## Hardware target
Acer · RTX 5070 Laptop 8 GB · 32 GB DDR5 · Windows 11. Must stay smooth with Chrome open.
Rule: **one big model on the GPU at a time** (LLM is paused during audio processing).

## Models (in `models/`, downloaded by `scripts/download_models.py`)
| Role | Repo | Where |
|---|---|---|
| LLM | `mradermacher/Huihui-Qwen3.5-9B-abliterated-i1-GGUF` (i1-Q4_K_M, 5.6 GB) | GPU, llama-server |
| ASR | `deepdml/faster-whisper-large-v3-turbo-ct2` | GPU |
| Diarization | `pyannote/speaker-diarization-community-1` | GPU |
| Emotion | `emotion2vec/emotion2vec_plus_large` | GPU |
| Audio events | `FunAudioLLM/SenseVoiceSmall` | GPU/CPU |
| Embeddings | `Qwen/Qwen3-Embedding-0.6B` | CPU |
| Reranker | `BAAI/bge-reranker-v2-m3` | CPU |

LLM runtime: llama.cpp `llama-server` (CUDA 13.5 build, in `bin/llama/`), OpenAI-compatible API on `127.0.0.1:8080`.
Fallback plan: if the abliterated model hallucinates more, compare against official Qwen3.5-9B on `tests/eval.json`.

## Stack
- Desktop: Tauri 2 (Mica window effect) + React 19 + Vite + TS + Tailwind v4 + shadcn/ui + Motion
- Backend: Python 3.11 (uv) + FastAPI + SQLite (SQLModel) + LanceDB
- Audio: faster-whisper (word timestamps) + pyannote 4 + emotion2vec+ + librosa prosody + SenseVoice events
- Docs: Docling (PyMuPDF fallback)

## Design system — "Glass"
- Layers: native Mica + animated mesh gradient → glass panels (`backdrop-filter: blur(24px) saturate(180%)`) → floating controls
- Tokens: `--glass-bg`, `--glass-border`, `--glass-highlight`, `--glass-shadow`, `--glass-intensity`, radii 22/14/pill
- Font: Inter / Geist. Spring motion (stiffness 300, damping 30).
- Settings → Appearance: Light/Dark/Auto, accent color, **glass intensity slider**, **background calm↔vivid slider**, text size slider, Reduce transparency, Reduce motion.
- Speaker colors + tinted emotion chips. Blur only on 3–5 big panels.

## Roadmap (each phase has a "done when")
0. **Prototypes** — transcription+speakers+emotion, Docling, minimal RAG. *Done when:* 30-min interview < ~5 min, speakers mostly right, cited answers correct, smooth with Chrome open.
1. **Backend core** — FastAPI, SQLite schema, LanceDB per project, job queue + WebSocket progress, GPU model manager.
2. **RAG + memory** — hybrid search, rerank, citation prompt + validation, query rewriting, streaming, memory extraction, map-reduce summaries, eval set (≥85%).
3. **Design system + shell** — Tauri, tokens, glass components, Appearance settings.
4. **Features UI** — Home, Library, Transcript viewer (wavesurfer), Article viewer, Chat, Memory, Ctrl+K search.
5. **Polish** — first-run model setup, empty/error states, shortcuts, perf.
6. **Research features** — qualitative coding, theme matrix, exports (DOCX/SRT).
7. **Packaging** — PyInstaller sidecar + Tauri installer.

## Status
- [x] Repo + structure, model download script, llama.cpp build (b12870, CUDA 13.5)
- [x] Phase 0 prototypes working end-to-end (`prototypes/transcribe.py`, `prototypes/rag_chat.py`)
- [x] Multilingual speech (per-segment language detection, per-turn labels) — tested FR→EN→AR→FR
- [ ] Phase 0 sign-off: test a real 30-min interview with Chrome open
- [x] Phase 1 backend core: FastAPI (port 47821), SQLite, job queue + GPU lock, SSE events, chat streaming, offline mode
- [x] UI (browser, Vite on :5173): home, library w/ live progress, transcript player, chat w/ citations, settings
- [x] Tauri desktop shell: Mica window, custom title bar, engine auto start/stop, splash, icon, NSIS installer
- [x] Multiple conversations per project (auto titles, rename, delete; old chats migrated)
- [x] Phase 2: long-term memory (auto-learned + Memory tab), follow-up query rewriting, citation verification
      (window-based reranker check, threshold 0.08), retrieval eval: 14/14 hit@8, MRR 0.88 (`tests/eval_retrieval.py`)
- [x] Numbered citations with hover preview of the exact passage; click opens the cited moment (highlighted) or page (+ passage banner)
- [x] Transcribe on demand ("stored" recordings) + whole-source summaries (map-reduce, clickable timestamps/pages);
      the assistant routes "summarize X" / "transcribe X" requests to these tools itself
- [x] Qualitative coding: select text → tag theme, highlights, Themes tab (participants × themes heatmap, excerpts, memos),
      AI theme suggestions
- [x] Exports: transcript → Word / SRT, summary → Word, conversation → Word (with sources), coding report → Word + CSV
- [x] Collapsible sidebar (Ctrl+B) and conversation list
- [x] Standalone installer: engine source + uv.exe + pyannote (CC-BY-4.0) bundled; first launch installs a private
      Python runtime (uv sync, shared uv cache) into %LOCALAPPDATA%\PhD Assistant; setup screen downloads models,
      llama.cpp, ffmpeg, Docling models (resumable downloads, mirror fallback) or imports them from a folder
      (hard links, optional project import, Browse… picker); engine crash/timeout shown with Retry
- [x] Scrolling fixed (setup screen) + thin themed scrollbars everywhere
- [x] Speaker analysis: voice (female/male-sounding; wav2vec2-xlsr-53 per speaker over up to 12 turns + pitch
      cross-check -> "uncertain" when unsure) and role (narrator / interviewer / participant: stats + LLM),
      names stated in the recording (pattern rules, LLM names verified); filter Everyone/Participants/Narrator;
      editable; roles visible to the assistant, in exports and in the coding table

Run in dev (browser): `powershell -ExecutionPolicy Bypass -File dev.ps1` → http://localhost:5173
Run desktop (dev):    `cd app; npm run desktop`
Build installer:      `cd app; npm run desktop:build` → app/src-tauri/target/release/bundle/nsis/

## Phase 0 measurements (RTX 5070 Laptop 8 GB)
- LLM: loads in 10 s, 5.5 GB VRAM @ 12K ctx, first token 0.6 s, ~38 tok/s
- Audio (2.5-min clip): ~84 s total, mostly one-time model loading; pyannote inference ~7 s
- Docling (GPU, no OCR on digital PDFs): ~0.3–1 s/page; 76-page PDF indexed in 25 s
- Chat: retrieval 0.9 s, first token ~2.7 s; LLM + reranker on GPU = 6.9 GB VRAM
- Lessons: bulk embeddings must run on GPU (CPU took >10 min); preload query models at startup;
  Whisper turbo emits ALL-CAPS stretches (fixed in merge.fix_caps); small diarization fragments smoothed.
