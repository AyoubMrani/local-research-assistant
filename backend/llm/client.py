"""OpenAI-compatible client for the local llama-server (swap engines by changing the URL)."""
from collections.abc import Iterator

from openai import OpenAI

from core.config import LLM_HOST, LLM_PORT

_client = OpenAI(base_url=f"http://{LLM_HOST}:{LLM_PORT}/v1", api_key="local")


def chat_stream(messages: list[dict], think: bool = False, temperature: float | None = None,
                max_tokens: int = 2048) -> Iterator[str]:
    # Qwen recommended sampling: non-thinking 0.7/0.8, thinking 0.6/0.95
    temp = temperature if temperature is not None else (0.6 if think else 0.7)
    stream = _client.chat.completions.create(
        model="local",
        messages=messages,
        stream=True,
        temperature=temp,
        top_p=0.95 if think else 0.8,
        max_tokens=max_tokens,
        extra_body={"chat_template_kwargs": {"enable_thinking": think}, "top_k": 20},
    )
    for chunk in stream:
        if chunk.choices and chunk.choices[0].delta.content:
            yield chunk.choices[0].delta.content


def chat_stream_with_reasoning(messages: list[dict], think: bool, max_tokens: int | None = None):
    """Yields ("reasoning", text) while the model thinks (Deep mode), then ("answer", text).
    llama-server sends the thinking in a separate `reasoning_content` field."""
    stream = _client.chat.completions.create(
        model="local",
        messages=messages,
        stream=True,
        temperature=0.6 if think else 0.7,
        top_p=0.95 if think else 0.8,
        # thinking needs room: a few hundred to a few thousand tokens before the answer starts
        max_tokens=max_tokens or (7000 if think else 2048),
        extra_body={"chat_template_kwargs": {"enable_thinking": think}, "top_k": 20},
    )
    for chunk in stream:
        if not chunk.choices:
            continue
        d = chunk.choices[0].delta
        extra = getattr(d, "model_extra", None) or {}
        if extra.get("reasoning_content"):
            yield "reasoning", extra["reasoning_content"]
        if d.content:
            yield "answer", d.content


def chat(messages: list[dict], **kw) -> str:
    return "".join(chat_stream(messages, **kw))


def chat_json(messages: list[dict], max_tokens: int = 400) -> dict:
    """Non-streaming call constrained to a JSON object (llama-server turns this into a grammar)."""
    import json

    r = _client.chat.completions.create(
        model="local",
        messages=messages,
        temperature=0.2,
        top_p=0.8,
        max_tokens=max_tokens,
        response_format={"type": "json_object"},
        extra_body={"chat_template_kwargs": {"enable_thinking": False}, "top_k": 20},
    )
    text = r.choices[0].message.content or "{}"
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        a, b = text.find("{"), text.rfind("}")
        return json.loads(text[a:b + 1]) if a >= 0 and b > a else {}
