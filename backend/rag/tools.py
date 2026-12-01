"""Let the assistant act, not only search: summarize whole sources or start transcriptions.

A cheap keyword check runs first; only when it matches does a small LLM call decide the action and
which sources it applies to (so ordinary questions pay nothing extra).
"""
import re

TRIGGER = re.compile(
    r"summar|overview|résum|resum|synth|en bref|tl;?dr|ملخص|لخص|"
    r"transcri|retranscri|تفريغ|"
    r"what (is|are) .* about|de quoi parle|that interview|cet entretien|this interview|the interview|l'entretien",
    re.IGNORECASE,
)

PROMPT = """You route a researcher's request to the right action.
Actions:
- "summarize": the user wants a summary / overview / synthesis of one or more WHOLE sources
  (e.g. "summarize interview 2", "what is the report about overall?", "résume l'entretien").
- "transcribe": the user asks to transcribe a recording that is not transcribed yet.
- "search": anything else (specific questions, comparisons of details, quotes, facts).
Pick the sources the request refers to, by id, from the list (use all interviews if it says "all interviews").
If it is ambiguous which source is meant and there is only one of that kind, pick it.
Return JSON: {"action": "search" | "summarize" | "transcribe", "source_ids": ["..."]}"""


def route(question: str, history: list[dict], sources: list[dict]) -> dict:
    if not TRIGGER.search(question) or not sources:
        return {"action": "search", "source_ids": []}
    from llm.client import chat_json

    listing = "\n".join(
        f'- id={s["id"]} | {s["kind"]} | "{s["title"]}" | '
        f'{"transcribed" if s["status"] == "ready" else "NOT transcribed yet" if s["status"] == "stored" else s["status"]}'
        for s in sources
    )
    recent = "\n".join(f"{m['role'].upper()}: {m['content'][:300]}" for m in history[-4:])
    try:
        data = chat_json([
            {"role": "system", "content": PROMPT},
            {"role": "user", "content": f"Sources:\n{listing}\n\nRecent conversation:\n{recent or '(none)'}\n\n"
                                        f"Request: {question}"},
        ], max_tokens=120)
    except Exception as e:
        print("router failed:", e)
        return {"action": "search", "source_ids": []}
    action = data.get("action") if data.get("action") in ("search", "summarize", "transcribe") else "search"
    known = {s["id"] for s in sources}
    ids = [i for i in (data.get("source_ids") or []) if i in known][:4]
    if action != "search" and not ids:
        action = "search"
    return {"action": action, "source_ids": ids}


def lang_of(text: str) -> str:
    try:
        from fast_langdetect import detect
        return detect(text.replace("\n", " "), model="lite", k=1)[0]["lang"]
    except Exception:
        return "en"


def transcribe_message(titles: list[str], already: list[str], lang: str) -> str:
    fr = lang == "fr"
    out = []
    if titles:
        names = ", ".join(f"**{t}**" for t in titles)
        out.append(
            f"J'ai lancé la transcription de {names}. Vous pouvez suivre la progression dans la **Bibliothèque** ; "
            "je pourrai répondre à vos questions dessus dès qu'elle sera terminée."
            if fr else
            f"I've started transcribing {names}. You can follow the progress in the **Library** — "
            "I'll be able to answer questions about it as soon as it's done."
        )
    if already:
        names = ", ".join(f"**{t}**" for t in already)
        out.append(f"{names} : déjà transcrit." if fr else f"{names}: already transcribed.")
    return "\n\n".join(out)
