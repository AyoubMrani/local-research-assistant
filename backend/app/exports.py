"""Exports to Word (.docx), subtitles (.srt) and CSV. Files go to Downloads/Research Assistant/."""
import csv
import json
import re
import subprocess
import sys
import time
from pathlib import Path

from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.shared import Pt, RGBColor
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from sqlmodel import select

from . import storage
from .coding import _codes, _excerpts, _sources, matrix_data, speaker_name
from .db import Conversation, Message, Project, Source, session

router = APIRouter()
EXPORT_DIR = Path.home() / "Downloads" / "Research Assistant"
ACCENT = RGBColor(0x6D, 0x28, 0xD9)
MUTED = RGBColor(0x6B, 0x72, 0x80)


def _safe(name: str) -> str:
    name = re.sub(r'[<>:"/\\|?*\x00-\x1f]', " ", name).strip()
    return re.sub(r"\s+", " ", name)[:80] or "export"


def _out_path(name: str, ext: str) -> Path:
    EXPORT_DIR.mkdir(parents=True, exist_ok=True)
    p = EXPORT_DIR / f"{_safe(name)}.{ext}"
    i = 2
    while p.exists():
        p = EXPORT_DIR / f"{_safe(name)} ({i}).{ext}"
        i += 1
    return p


def _ts(sec: float, srt: bool = False) -> str:
    sec = max(0.0, sec)
    h, rem = divmod(int(sec), 3600)
    m, s = divmod(rem, 60)
    if srt:
        return f"{h:02d}:{m:02d}:{s:02d},{int((sec - int(sec)) * 1000):03d}"
    return f"{h:02d}:{m:02d}:{s:02d}"


# ------------------------------------------------------------------ markdown → docx (enough for answers & summaries)
INLINE = re.compile(r"(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)")


def _runs(par, text: str) -> None:
    for part in INLINE.split(text):
        if not part:
            continue
        if part.startswith("**") and part.endswith("**"):
            par.add_run(part[2:-2]).bold = True
        elif part.startswith("*") and part.endswith("*") and len(part) > 2:
            par.add_run(part[1:-1]).italic = True
        elif part.startswith("`") and part.endswith("`"):
            par.add_run(part[1:-1]).font.name = "Consolas"
        else:
            par.add_run(part)


def add_markdown(doc: Document, md: str) -> None:
    for raw in md.splitlines():
        line = raw.rstrip()
        if not line.strip():
            continue
        s = line.lstrip()
        if s.startswith("### "):
            doc.add_heading(s[4:], level=4)
        elif s.startswith("## "):
            doc.add_heading(s[3:], level=3)
        elif s.startswith("# "):
            doc.add_heading(s[2:], level=2)
        elif re.match(r"^[-*•]\s+", s):
            _runs(doc.add_paragraph(style="List Bullet" if len(line) - len(s) < 2 else "List Bullet 2"),
                  re.sub(r"^[-*•]\s+", "", s))
        elif re.match(r"^\d+[.)]\s+", s):
            _runs(doc.add_paragraph(style="List Number"), re.sub(r"^\d+[.)]\s+", "", s))
        elif s.startswith(">"):
            p = doc.add_paragraph(style="Intense Quote")
            _runs(p, s.lstrip("> "))
        else:
            _runs(doc.add_paragraph(), s)


def _base_doc(title: str, subtitle: str) -> Document:
    doc = Document()
    st = doc.styles["Normal"]
    st.font.name = "Calibri"
    st.font.size = Pt(11)
    doc.add_heading(title, level=0)
    p = doc.add_paragraph()
    r = p.add_run(subtitle)
    r.font.color.rgb = MUTED
    r.font.size = Pt(9.5)
    return doc


def _meta_line(*parts: str) -> str:
    return " · ".join(p for p in parts if p) + f" · Exported {time.strftime('%Y-%m-%d %H:%M')} from Research Assistant (local)"


# ------------------------------------------------------------------ transcript
def export_transcript_docx(src: Source) -> Path:
    tr = storage.read_transcript(src.project_id, src.id)
    if not tr:
        raise HTTPException(400, "Not transcribed yet")
    names = json.loads(src.speakers_json or "{}")
    langs = ", ".join(tr.get("languages") or [])
    doc = _base_doc(src.title, _meta_line(f"Interview · {_ts(tr['duration'])}", f"Languages: {langs}" if langs else "",
                                          f"{len(tr['speakers'])} speakers"))
    info = tr.get("speaker_info") or {}
    if tr.get("speakers"):
        doc.add_heading("Speakers", level=1)
        table = doc.add_table(rows=1, cols=4)
        table.style = "Light Grid Accent 1"
        for i, h in enumerate(["Speaker", "Name", "Role", "Voice"]):
            table.rows[0].cells[i].text = h
        for label in tr["speakers"]:
            si = info.get(label, {})
            c = table.add_row().cells
            c[0].text = label
            c[1].text = names.get(label, "")
            c[2].text = (si.get("role") or "").capitalize()
            c[3].text = {"female": "Female-sounding", "male": "Male-sounding"}.get(si.get("voice"), "Uncertain" if si else "")
    if src.summary:
        doc.add_heading("Summary", level=1)
        add_markdown(doc, src.summary)
    # coded themes per turn (by time overlap)
    excerpts = _excerpts(src.project_id, src.id)
    codes = {c.id: c for c in _codes(src.project_id)}
    doc.add_heading("Transcript", level=1)
    for t in tr["turns"]:
        p = doc.add_paragraph()
        p.paragraph_format.space_after = Pt(6)
        ts = p.add_run(f"[{_ts(t['start'])}] ")
        ts.font.color.rgb = MUTED
        ts.font.size = Pt(9)
        sp = p.add_run(names.get(t["speaker"], t["speaker"]))
        sp.bold = True
        sp.font.color.rgb = ACCENT
        role = (info.get(t["speaker"]) or {}).get("role")
        if role in ("narrator", "interviewer"):
            rr = p.add_run(f" [{role}]")
            rr.font.size = Pt(8.5)
            rr.font.color.rgb = MUTED
        tags = ([t["emotion"]] if t.get("emotion") else []) + t.get("delivery", [])
        if tags:
            tg = p.add_run(f" ({', '.join(tags)})")
            tg.italic = True
            tg.font.color.rgb = MUTED
        p.add_run(": " + t["text"])
        for ev in t.get("events", []):
            e = p.add_run(f" [{ev}]")
            e.italic = True
            e.font.color.rgb = MUTED
        themes = sorted({codes[e.code_id].name for e in excerpts
                         if e.code_id in codes and e.start <= t["end"] and e.end >= t["start"] and e.start >= 0})
        if themes:
            th = p.add_run(f"   ⟨{', '.join(themes)}⟩")
            th.font.size = Pt(8.5)
            th.font.color.rgb = ACCENT
    out = _out_path(f"{src.title} - transcript", "docx")
    doc.save(out)
    return out


def export_transcript_srt(src: Source) -> Path:
    tr = storage.read_transcript(src.project_id, src.id)
    if not tr:
        raise HTTPException(400, "Not transcribed yet")
    names = json.loads(src.speakers_json or "{}")
    blocks, n = [], 1
    for t in tr["turns"]:
        # Long turns are split into ~12-second subtitle blocks.
        words = t["text"].split()
        dur = max(t["end"] - t["start"], 0.5)
        pieces = max(1, round(dur / 12))
        per = max(1, -(-len(words) // pieces))
        for i in range(0, len(words), per):
            a = t["start"] + dur * i / max(len(words), 1)
            b = t["start"] + dur * min(i + per, len(words)) / max(len(words), 1)
            spk = names.get(t["speaker"], t["speaker"])
            blocks.append(f"{n}\n{_ts(a, True)} --> {_ts(b, True)}\n{spk}: {' '.join(words[i:i + per])}\n")
            n += 1
    out = _out_path(f"{src.title}", "srt")
    out.write_text("\n".join(blocks), encoding="utf-8")
    return out


def export_source_summary_docx(src: Source) -> Path:
    if not src.summary:
        raise HTTPException(400, "No summary yet")
    doc = _base_doc(f"{src.title} — summary", _meta_line(src.kind.capitalize()))
    add_markdown(doc, src.summary)
    out = _out_path(f"{src.title} - summary", "docx")
    doc.save(out)
    return out


# ------------------------------------------------------------------ conversation
def _cite_label(c: dict) -> str:
    if c.get("summary"):
        return "whole-source summary"
    if c.get("kind") == "interview" and c.get("start", -1) >= 0:
        return _ts(c["start"])
    if c.get("page", -1) > 0:
        return f"p. {c['page']}"
    return ""


def export_conversation_docx(conv: Conversation) -> Path:
    with session() as s:
        msgs = s.exec(select(Message).where(Message.conversation_id == conv.id).order_by(Message.created_at)).all()
        project = s.get(Project, conv.project_id)
    doc = _base_doc(conv.title, _meta_line(f"Project: {project.name if project else ''}", f"{len(msgs)} messages"))
    for m in msgs:
        if m.role == "user":
            h = doc.add_paragraph()
            r = h.add_run("Question")
            r.bold = True
            r.font.color.rgb = ACCENT
            p = doc.add_paragraph()
            p.add_run(m.content).italic = True
            continue
        sources = json.loads(m.sources_json or "[]")
        checks = json.loads(m.checks_json or "{}")
        h = doc.add_paragraph()
        r = h.add_run("Answer")
        r.bold = True
        r.font.color.rgb = ACCENT
        add_markdown(doc, m.content)
        if sources:
            used = {int(x) for g in re.findall(r"\[(\d+(?:\s*,\s*\d+)*)\]", m.content) for x in g.split(",")}
            weak = set(checks.get("weak") or [])
            sp = doc.add_paragraph()
            sr = sp.add_run("Sources")
            sr.bold = True
            sr.font.size = Pt(9.5)
            for c in sources:
                if used and c["n"] not in used:
                    continue
                p = doc.add_paragraph(style="List Number")
                head = p.add_run(f"{c['title']}" + (f" — {_cite_label(c)}" if _cite_label(c) else ""))
                head.bold = True
                head.font.size = Pt(9.5)
                if c["n"] in weak:
                    w = p.add_run("  (weakly supported — check)")
                    w.font.size = Pt(9)
                    w.font.color.rgb = RGBColor(0xD9, 0x77, 0x06)
                ex = p.add_run("\n" + re.sub(r"\s+", " ", c["text"])[:400] + "…")
                ex.font.size = Pt(9)
                ex.font.color.rgb = MUTED
        doc.add_paragraph()
    out = _out_path(f"{conv.title} - conversation", "docx")
    doc.save(out)
    return out


# ------------------------------------------------------------------ coding report
def export_coding_docx(pid: str) -> Path:
    with session() as s:
        project = s.get(Project, pid)
    codes = _codes(pid)
    srcs = _sources(pid)
    excerpts = _excerpts(pid)
    m = matrix_data(pid)
    doc = _base_doc(f"{project.name if project else 'Project'} — coding report",
                    _meta_line(f"{len(codes)} themes", f"{len(excerpts)} coded excerpts"))

    doc.add_heading("Codebook", level=1)
    if not codes:
        doc.add_paragraph("No themes yet.")
    for c in codes:
        n = sum(1 for e in excerpts if e.code_id == c.id)
        p = doc.add_paragraph(style="List Bullet")
        r = p.add_run(c.name)
        r.bold = True
        p.add_run(f" ({n} excerpt{'s' if n != 1 else ''})" + (f" — {c.description}" if c.description else ""))

    if m["rows"] and codes:
        doc.add_heading("Participants × themes", level=1)
        table = doc.add_table(rows=1, cols=len(codes) + 1)
        table.style = "Light Grid Accent 1"
        hdr = table.rows[0].cells
        hdr[0].text = "Participant"
        for i, c in enumerate(codes, start=1):
            hdr[i].text = c.name
        for row in m["rows"]:
            cells = table.add_row().cells
            cells[0].text = f"{row['participant']}" + (f" ({row['source_title']})" if row["kind"] == "interview" else "")
            for i, c in enumerate(codes, start=1):
                v = m["cells"].get(row["key"], {}).get(c["id"] if isinstance(c, dict) else c.id, 0)
                cells[i].text = str(v) if v else ""
                cells[i].paragraphs[0].alignment = WD_ALIGN_PARAGRAPH.CENTER

    doc.add_heading("Coded excerpts", level=1)
    for c in codes:
        items = [e for e in excerpts if e.code_id == c.id]
        if not items:
            continue
        doc.add_heading(c.name, level=2)
        for e in items:
            src = srcs.get(e.source_id)
            where = _ts(e.start) if e.start >= 0 else (f"p. {e.page}" if e.page > 0 else "")
            who = speaker_name(src, e.speaker)
            p = doc.add_paragraph(style="Intense Quote")
            p.add_run(e.text)
            meta = doc.add_paragraph()
            r = meta.add_run(" · ".join(x for x in [who, src.title if src else "", where] if x))
            r.font.size = Pt(9)
            r.font.color.rgb = MUTED
            if e.note:
                nt = doc.add_paragraph()
                nr = nt.add_run(f"Note: {e.note}")
                nr.italic = True
                nr.font.size = Pt(9.5)
    out = _out_path(f"{project.name if project else 'project'} - coding report", "docx")
    doc.save(out)
    return out


def export_coding_csv(pid: str) -> Path:
    m = matrix_data(pid)
    codes = m["codes"]
    out = _out_path("coding matrix", "csv")
    with out.open("w", newline="", encoding="utf-8-sig") as f:   # BOM so Excel reads accents correctly
        w = csv.writer(f)
        w.writerow(["Participant", "Source"] + [c["name"] for c in codes])
        for row in m["rows"]:
            w.writerow([row["participant"], row["source_title"]] +
                       [m["cells"].get(row["key"], {}).get(c["id"], 0) for c in codes])
    return out


# ------------------------------------------------------------------ routes
def _done(p: Path) -> dict:
    return {"path": str(p), "name": p.name, "folder": str(p.parent)}


def _src(sid: str) -> Source:
    with session() as s:
        src = s.get(Source, sid)
    if not src:
        raise HTTPException(404)
    return src


@router.post("/api/sources/{sid}/export")
def export_source(sid: str, format: str = "docx"):
    src = _src(sid)
    if format == "srt":
        return _done(export_transcript_srt(src))
    if format == "summary":
        return _done(export_source_summary_docx(src))
    if src.kind != "interview":
        return _done(export_source_summary_docx(src))
    return _done(export_transcript_docx(src))


@router.post("/api/conversations/{cid}/export")
def export_conversation(cid: str):
    with session() as s:
        conv = s.get(Conversation, cid)
    if not conv:
        raise HTTPException(404)
    return _done(export_conversation_docx(conv))


@router.post("/api/projects/{pid}/coding/export")
def export_coding(pid: str, format: str = "docx"):
    return _done(export_coding_csv(pid) if format == "csv" else export_coding_docx(pid))


class RevealIn(BaseModel):
    path: str


@router.post("/api/reveal")
def reveal(body: RevealIn):
    """Open Explorer with the exported file selected (only files inside the export folder)."""
    p = Path(body.path).resolve()
    if EXPORT_DIR.resolve() not in p.parents or not p.exists():
        raise HTTPException(400, "Not an exported file")
    if sys.platform == "win32":
        subprocess.Popen(["explorer", "/select,", str(p)])
    elif sys.platform == "darwin":
        subprocess.Popen(["open", "-R", str(p)])
    else:
        subprocess.Popen(["xdg-open", str(p.parent)])
    return {"ok": True}
