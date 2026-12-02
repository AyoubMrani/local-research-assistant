"""Optional web search for the assistant (the 'Web' toggle).

Keyless by default (DuckDuckGo). If the user saves a free API key in Settings (Tavily or Brave),
that is used instead for reliable results. This is the ONE place the app reaches the open internet:
only the search query and the fetched pages leave the machine; the model still runs locally.
"""
from __future__ import annotations

import json
import os
import re
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urlparse

import httpx
from bs4 import BeautifulSoup

from core.config import DATA

CFG_PATH = DATA / "websearch.json"
UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36")


# ------------------------------------------------------------------ config (optional API key)
def load_cfg() -> dict:
    try:
        return json.loads(CFG_PATH.read_text(encoding="utf-8"))
    except Exception:
        return {}


def save_cfg(provider: str, key: str) -> None:
    CFG_PATH.write_text(json.dumps({"provider": provider, "key": key}), encoding="utf-8")


def clear_cfg() -> None:
    CFG_PATH.unlink(missing_ok=True)


def status() -> dict:
    """What Settings shows — never returns the key itself."""
    cfg = load_cfg()
    return {"configured": bool(cfg.get("key")), "provider": cfg.get("provider", "")}


def domain(url: str) -> str:
    try:
        return urlparse(url).netloc.replace("www.", "")
    except Exception:
        return url


# ------------------------------------------------------------------ providers
def _tavily(query: str, k: int, key: str) -> list[dict]:
    r = httpx.post("https://api.tavily.com/search",
                   json={"api_key": key, "query": query, "max_results": k,
                         "search_depth": "basic", "include_raw_content": False},
                   timeout=25)
    r.raise_for_status()
    return [{"title": x.get("title") or domain(x["url"]), "url": x["url"],
             "snippet": x.get("content", "")} for x in r.json().get("results", [])]


def _brave(query: str, k: int, key: str) -> list[dict]:
    r = httpx.get("https://api.search.brave.com/res/v1/web/search",
                  params={"q": query, "count": k},
                  headers={"X-Subscription-Token": key, "Accept": "application/json"}, timeout=25)
    r.raise_for_status()
    hits = r.json().get("web", {}).get("results", [])
    return [{"title": x.get("title") or domain(x["url"]), "url": x["url"],
             "snippet": BeautifulSoup(x.get("description", ""), "lxml").get_text(" ", strip=True)}
            for x in hits]


_RECENT = re.compile(r"\b(latest|recent|newest|new|current|up.?to.?date|2024|2025|2026|this year)\b", re.I)


def _abstract(inv: dict | None) -> str:
    """OpenAlex gives abstracts as an inverted index {word: [positions]}; rebuild the text."""
    if not inv:
        return ""
    words: list[tuple[int, str]] = []
    for word, positions in inv.items():
        for p in positions:
            words.append((p, word))
    words.sort()
    return " ".join(w for _, w in words)


def _openalex(query: str, k: int) -> list[dict]:
    """Keyless academic/research search (OpenAlex). Reliable from any network — no bot blocking,
    no key. Returns scholarly works (papers, reports, theses) with abstracts and links."""
    # Default: rank by relevance. If the user asked for "latest/recent", keep relevance ranking but
    # restrict to the last 3 years (pure date-sort returns recent-but-off-topic papers).
    params: dict = {"search": query, "per-page": k, "sort": "relevance_score:desc"}
    if _RECENT.search(query):
        import datetime
        since = (datetime.date.today() - datetime.timedelta(days=365 * 3)).isoformat()
        params["filter"] = f"from_publication_date:{since}"
    r = httpx.get("https://api.openalex.org/works", params=params,
                  headers={"User-Agent": "ResearchAssistant/1.0 (local research app)"}, timeout=20)
    r.raise_for_status()
    out = []
    for w in r.json().get("results", []):
        loc = w.get("primary_location") or {}
        oa = w.get("open_access") or {}
        url = oa.get("oa_url") or loc.get("landing_page_url") or w.get("doi") or w.get("id")
        if not url:
            continue
        authors = [a.get("author", {}).get("display_name", "") for a in (w.get("authorships") or [])[:3]]
        venue = (loc.get("source") or {}).get("display_name") or ""
        year = w.get("publication_year") or ""
        meta = " · ".join(x for x in [", ".join(a for a in authors if a), str(year), venue] if x)
        abstract = _abstract(w.get("abstract_inverted_index"))
        snippet = (meta + "\n" + abstract).strip() if abstract else meta
        out.append({"title": w.get("title") or w.get("display_name") or url, "url": url, "snippet": snippet})
    return out


def _ddg(query: str, k: int) -> list[dict]:
    """Keyless general-web fallback (DuckDuckGo). Often bot-challenged — best-effort only."""
    out: list[dict] = []
    headers = {"User-Agent": UA, "Accept-Language": "en-US,en;q=0.9"}
    for base in ("https://html.duckduckgo.com/html/", "https://lite.duckduckgo.com/lite/"):
        try:
            r = httpx.post(base, data={"q": query, "kl": "wt-wt"}, headers=headers,
                           timeout=15, follow_redirects=True)
            soup = BeautifulSoup(r.text, "lxml")
            anchors = soup.select("a.result__a") or soup.select("a.result-link")
            for a in anchors:
                href = a.get("href", "")
                m = re.search(r"[?&]uddg=([^&]+)", href)
                if m:
                    from urllib.parse import unquote
                    href = unquote(m.group(1))
                if href.startswith("http") and not href.startswith("https://duckduckgo.com"):
                    out.append({"title": a.get_text(" ", strip=True), "url": href, "snippet": ""})
                if len(out) >= k:
                    break
            if out:
                return out
        except Exception:
            continue
    return out


def search(query: str, k: int = 5) -> list[dict]:
    """-> [{title, url, snippet}]. With a saved API key, searches the general web (Tavily/Brave).
    Keyless, it searches research databases (OpenAlex) — reliable everywhere — then falls back to DuckDuckGo."""
    if os.environ.get("PHD_WEB_FAKE"):
        return _fake(query, k)
    cfg = load_cfg()
    prov, key = cfg.get("provider"), cfg.get("key")
    try:
        if key and prov == "tavily":
            return _tavily(query, k, key)
        if key and prov == "brave":
            return _brave(query, k, key)
    except Exception as e:
        raise RuntimeError(f"The {prov} web search failed ({e}). Check the API key in Settings.") from e
    try:
        hits = _openalex(query, k)
        if hits:
            return hits
    except Exception:
        pass
    return _ddg(query, k)


# ------------------------------------------------------------------ fetch readable page text
def fetch_text(url: str, limit: int = 1800) -> str:
    try:
        r = httpx.get(url, headers={"User-Agent": UA}, timeout=10, follow_redirects=True)
        if r.status_code != 200:
            return ""   # a blocked/429/error page is not usable content
        ct = r.headers.get("content-type", "")
        if "html" not in ct and "text" not in ct:
            return ""
        soup = BeautifulSoup(r.text, "lxml")
        for tag in soup(["script", "style", "nav", "header", "footer", "aside", "form", "noscript"]):
            tag.decompose()
        main = soup.find("article") or soup.find("main") or soup.body or soup
        parts = [p.get_text(" ", strip=True) for p in main.find_all(["p", "li", "h1", "h2", "h3"])]
        text = "\n".join(p for p in parts if len(p) > 40)
        return text[:limit]
    except Exception:
        return ""


def web_sources(query: str, k: int = 5) -> list[dict]:
    """Search, fetch the top pages, and return them in the same shape as other citations
    (so the chat/citation UI can show and open them)."""
    hits = search(query, k)
    if not hits:
        return []
    # Only fetch the page when we don't already have a usable snippet (OpenAlex gives full abstracts;
    # fetching arbitrary pages often gets blocked, so don't rely on it).
    def body_for(h: dict) -> str:
        if len((h.get("snippet") or "")) >= 200:
            return ""
        return fetch_text(h["url"])
    with ThreadPoolExecutor(max_workers=min(5, len(hits))) as pool:
        bodies = list(pool.map(body_for, hits))
    sources = []
    for h, body in zip(hits, bodies):
        text = (h.get("snippet") + "\n" + body).strip() if (body and h.get("snippet")) else (body or h.get("snippet") or h["title"]).strip()
        sources.append({
            "source_id": "web:" + h["url"], "source_type": "web",
            "source_title": h["title"][:160] or domain(h["url"]), "url": h["url"],
            "text": text, "start": -1.0, "end": -1.0, "page": -1, "speaker": "", "is_summary": False,
        })
    return sources


def _fake(query: str, k: int) -> list[dict]:
    """Dev-only (PHD_WEB_FAKE): canned results so the full pipeline can be tested offline."""
    return [
        {"title": "Grounded theory — Wikipedia", "url": "https://en.wikipedia.org/wiki/Grounded_theory",
         "snippet": "Grounded theory is a systematic methodology that has been largely applied to "
                    "qualitative research conducted by social scientists. It operates inductively."},
        {"title": "Thematic analysis in qualitative research (Braun & Clarke)",
         "url": "https://www.tandfonline.com/doi/abs/10.1191/1478088706qp063oa",
         "snippet": "Thematic analysis is a method for identifying, analysing and reporting patterns "
                    "(themes) within data."},
    ][:k]
