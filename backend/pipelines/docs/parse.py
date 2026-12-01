"""Parse articles (PDF/DOCX/MD/HTML/TXT) into section-aware chunks with page numbers."""
from dataclasses import dataclass, field
from pathlib import Path


@dataclass
class DocChunk:
    text: str
    page: int | None
    headings: list[str] = field(default_factory=list)


@dataclass
class ParsedDoc:
    title: str
    chunks: list[DocChunk]
    markdown: str


def parse(path: Path, max_tokens: int = 512) -> ParsedDoc:
    if path.suffix.lower() == ".txt":
        return _parse_txt(path)
    try:
        return _parse_docling(path, max_tokens)
    except Exception as e:
        if path.suffix.lower() != ".pdf":
            raise
        print(f"[docs] Docling failed ({e}); using PyMuPDF fallback")
        return _parse_pymupdf(path)


def _parse_docling(path: Path, max_tokens: int) -> ParsedDoc:
    from docling.chunking import HybridChunker
    from docling.document_converter import DocumentConverter

    doc = DocumentConverter().convert(str(path)).document
    chunker = HybridChunker(max_tokens=max_tokens, merge_peers=True)
    chunks = []
    for ch in chunker.chunk(doc):
        page = None
        for item in ch.meta.doc_items:
            if item.prov:
                page = item.prov[0].page_no
                break
        chunks.append(DocChunk(text=chunker.contextualize(ch), page=page,
                               headings=list(ch.meta.headings or [])))
    title = next((t.text for t in doc.texts if getattr(t, "label", "") == "title"), path.stem)
    return ParsedDoc(title=title, chunks=chunks, markdown=doc.export_to_markdown())


def _parse_pymupdf(path: Path, target_chars: int = 2000) -> ParsedDoc:
    import fitz

    chunks, md = [], []
    with fitz.open(str(path)) as pdf:
        for i, page in enumerate(pdf, start=1):
            text = page.get_text("text").strip()
            md.append(text)
            for para_block in _split(text, target_chars):
                chunks.append(DocChunk(text=para_block, page=i))
    return ParsedDoc(title=path.stem, chunks=chunks, markdown="\n\n".join(md))


def _parse_txt(path: Path) -> ParsedDoc:
    text = path.read_text(encoding="utf-8", errors="ignore")
    return ParsedDoc(title=path.stem, chunks=[DocChunk(t, None) for t in _split(text, 2000)],
                     markdown=text)


def _split(text: str, target: int) -> list[str]:
    out, buf = [], ""
    for para in text.split("\n\n"):
        if len(buf) + len(para) > target and buf:
            out.append(buf.strip())
            buf = ""
        buf += para + "\n\n"
    if buf.strip():
        out.append(buf.strip())
    return out
