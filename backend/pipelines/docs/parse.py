"""Parse articles (PDF/DOCX/MD/HTML/TXT) into section-aware chunks with page numbers."""
from dataclasses import dataclass, field
from functools import lru_cache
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


def needs_ocr(path: Path) -> bool:
    """True for scanned PDFs (almost no text layer)."""
    if path.suffix.lower() != ".pdf":
        return False
    import pymupdf

    with pymupdf.open(str(path)) as pdf:
        sample = [pdf[i] for i in range(min(len(pdf), 5))]
        chars = sum(len(p.get_text("text").strip()) for p in sample)
    return chars / max(len(sample), 1) < 200


@lru_cache(maxsize=2)
def _converter(ocr: bool):
    from docling.datamodel.base_models import InputFormat
    from docling.datamodel.pipeline_options import (AcceleratorDevice, AcceleratorOptions,
                                                    PdfPipelineOptions, TableFormerMode)
    from docling.document_converter import DocumentConverter, PdfFormatOption

    from core.gpu import device

    from core.config import DOCLING_MODELS

    opts = PdfPipelineOptions(do_ocr=ocr, do_table_structure=True)
    if DOCLING_MODELS.exists() and any(DOCLING_MODELS.iterdir()):
        opts.artifacts_path = str(DOCLING_MODELS)   # installed app: models downloaded at setup
    opts.table_structure_options.mode = TableFormerMode.FAST
    opts.accelerator_options = AcceleratorOptions(
        device=AcceleratorDevice.CUDA if device() == "cuda" else AcceleratorDevice.CPU,
        num_threads=6,
    )
    return DocumentConverter(format_options={InputFormat.PDF: PdfFormatOption(pipeline_options=opts)})


@lru_cache(maxsize=1)
def _tokenizer(max_tokens: int):
    # Use our local embedding model's tokenizer (Docling's default downloads one from the internet).
    from docling_core.transforms.chunker.tokenizer.huggingface import HuggingFaceTokenizer
    from transformers import AutoTokenizer

    from core.config import MODEL_PATHS
    return HuggingFaceTokenizer(tokenizer=AutoTokenizer.from_pretrained(str(MODEL_PATHS["embed"])),
                                max_tokens=max_tokens)


def _parse_docling(path: Path, max_tokens: int) -> ParsedDoc:
    from docling.chunking import HybridChunker

    doc = _converter(needs_ocr(path)).convert(str(path)).document
    chunker = HybridChunker(tokenizer=_tokenizer(max_tokens), merge_peers=True)
    chunks = []
    for ch in chunker.chunk(doc):
        page = None
        for item in ch.meta.doc_items:
            if item.prov:
                page = item.prov[0].page_no
                break
        chunks.append(DocChunk(text=chunker.contextualize(ch), page=page,
                               headings=list(ch.meta.headings or [])))
    return ParsedDoc(title=_title(doc, path), chunks=chunks, markdown=doc.export_to_markdown())


def _title(doc, path: Path) -> str:
    """Best guess: docling 'title' item → PDF metadata → first heading on page 1 → filename."""
    for t in doc.texts:
        if str(getattr(t, "label", "")).endswith("title") and len(t.text) > 3:
            return t.text.strip()
    if path.suffix.lower() == ".pdf":
        import pymupdf
        with pymupdf.open(str(path)) as pdf:
            meta = (pdf.metadata or {}).get("title", "").strip()
        if len(meta) > 3 and not meta.lower().startswith(("microsoft", "untitled")):
            return meta
    for t in doc.texts:
        if "header" in str(getattr(t, "label", "")) and t.prov and t.prov[0].page_no <= 2:
            return t.text.strip()
    return path.stem


def _parse_pymupdf(path: Path, target_chars: int = 2000) -> ParsedDoc:
    import pymupdf as fitz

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
