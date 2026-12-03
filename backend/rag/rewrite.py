"""Turn a follow-up question into a standalone search query using the conversation so far.

"And what about the second interview?" -> "What does the second interview say about consent?"
Only the *search* uses the rewritten query; the assistant still answers the user's own words.
"""

PROMPT = """Rewrite the user's LATEST message as ONE standalone search query.
Use the conversation only to resolve references ("it", "the second one", "that speaker") into explicit names,
documents or topics. Do not add topics from earlier questions that the latest message does not refer to.
Keep it short (under 25 words) and in the user's language. If the message is already standalone, return it unchanged.
Return JSON: {"query": "..."}"""


def standalone_query(question: str, history: list[dict]) -> str:
    if not history:
        return question
    from llm.client import chat_json

    convo = "\n".join(f"{m['role'].upper()}: {m['content'][:600]}" for m in history[-6:])
    try:
        data = chat_json([
            {"role": "system", "content": PROMPT},
            {"role": "user", "content": f"Conversation:\n{convo}\n\nLatest message: {question}"},
        ], max_tokens=120)
        q = (data.get("query") or "").strip()
        if 3 <= len(q) <= 600:
            return q
    except Exception as e:
        print("query rewrite failed:", e)
    return question


WEB_PROMPT = """Write ONE web search query to find pages on the open internet that answer the user's question.
Use the project context to make the query SPECIFIC: name the actual product, technology or topic instead of vague
words like "this project", "it" or "a similar one". Prefer concrete keywords over a full sentence.
Keep it under 12 words. Do NOT include the user's name, email or other personal details. Return JSON: {"query": "..."}"""


def web_query(question: str, context: str = "", history: list[dict] | None = None) -> str:
    """A focused web-search query built from the user's question AND their project context
    (so "is there a similar one online?" becomes the actual topic, not the literal phrase)."""
    from llm.client import chat_json

    ctx = (context or "").strip()[:1500]
    convo = "\n".join(f"{m['role'].upper()}: {m['content'][:300]}" for m in (history or [])[-4:])
    user = (f"Project context (the user's own documents):\n{ctx}\n\n" if ctx else "") + \
           (f"Conversation so far:\n{convo}\n\n" if convo else "") + f"Question: {question}"
    try:
        data = chat_json([
            {"role": "system", "content": WEB_PROMPT},
            {"role": "user", "content": user},
        ], max_tokens=60)
        q = (data.get("query") or "").strip().strip('"')
        if 3 <= len(q) <= 200:
            return q
    except Exception as e:
        print("web query failed:", e)
    return question
