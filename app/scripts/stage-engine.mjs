// Copies what the installed app needs to run its engine into src-tauri/engine-stage/
// (bundled by Tauri as the "engine" resource folder):
//   - the Python engine source (no virtualenv, no caches) + pyproject.toml + uv.lock
//   - uv.exe, which installs a private Python runtime on first launch
//   - the speaker-diarization model (pyannote community-1, CC-BY-4.0) + attribution
// Only changed files are copied, so it's cheap to run before every build.
import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..", "..");
const backend = path.join(root, "backend");
const out = path.join(root, "app", "src-tauri", "engine-stage");

function copyIfChanged(src, dst) {
  const s = fs.statSync(src);
  if (fs.existsSync(dst)) {
    const d = fs.statSync(dst);
    if (d.size === s.size && d.mtimeMs >= s.mtimeMs) return false;
  }
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
  return true;
}

function walk(dir, filter, rel = "") {
  const files = [];
  for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    const r = path.join(rel, e.name);
    if (e.isDirectory()) {
      if ([".venv", "__pycache__", ".pytest_cache"].includes(e.name)) continue;
      files.push(...walk(dir, filter, r));
    } else if (filter(r)) files.push(r);
  }
  return files;
}

let changed = 0;
const expected = new Set();
const put = (src, rel) => {
  expected.add(path.normalize(rel));
  if (copyIfChanged(src, path.join(out, rel))) changed++;
};

// 1. engine source
for (const f of walk(backend, (r) => r.endsWith(".py"))) put(path.join(backend, f), f);
for (const f of ["pyproject.toml", "uv.lock"]) put(path.join(backend, f), f);

// 2. uv.exe
let uv = process.env.UV_EXE;
if (!uv) {
  try {
    uv = execSync(process.platform === "win32" ? "where uv" : "which uv").toString().split(/\r?\n/)[0].trim();
  } catch {
    throw new Error("uv not found: install uv or set UV_EXE");
  }
}
put(uv, path.basename(uv));

// 3. bundled speaker-diarization model
const pyannote = path.join(root, "models", "pyannote");
if (!fs.existsSync(pyannote)) throw new Error("models/pyannote missing — run scripts/download_models.py pyannote first");
for (const f of walk(pyannote, (r) => !r.endsWith(".gif") && !r.includes(".cache"))) put(path.join(pyannote, f), path.join("bundled_models", "pyannote", f));

// 4. attribution for bundled / downloaded third-party components
const notices = `Research Assistant — third-party components

Bundled with the app:
- pyannote/speaker-diarization-community-1 — CC-BY-4.0 — pyannote.audio (Hervé Bredin et al.), https://huggingface.co/pyannote/speaker-diarization-community-1
- uv — Apache-2.0 / MIT — Astral, https://github.com/astral-sh/uv

Downloaded on first launch (each under its own license):
- Qwen3.5-9B (abliterated by huihui-ai, GGUF by mradermacher) — Apache-2.0
- Whisper large-v3-turbo (CTranslate2 conversion) — MIT
- emotion2vec+ large, SenseVoice Small — FunASR model license
- Qwen3-Embedding-0.6B — Apache-2.0; bge-reranker-v2-m3 — Apache-2.0
- wav2vec2-large-xlsr-53 gender recognition (alefiury) — Apache-2.0
- Docling models — Apache-2.0 / MIT (IBM)
- llama.cpp — MIT; FFmpeg (BtbN LGPL build, or gyan.dev build as fallback) — LGPL / GPL
- Python packages installed by uv: see each package's license.
`;
const noticesPath = path.join(out, "THIRD_PARTY_NOTICES.txt");
expected.add("THIRD_PARTY_NOTICES.txt");
if (!fs.existsSync(noticesPath) || fs.readFileSync(noticesPath, "utf8") !== notices) {
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(noticesPath, notices);
  changed++;
}

// remove files that no longer exist in the source
let removed = 0;
for (const f of walk(out, () => true)) {
  if (!expected.has(path.normalize(f))) {
    fs.rmSync(path.join(out, f));
    removed++;
  }
}
console.log(`engine staged in ${path.relative(root, out)}: ${expected.size} files (${changed} updated, ${removed} removed)`);
