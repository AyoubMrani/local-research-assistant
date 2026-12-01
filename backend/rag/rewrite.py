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
