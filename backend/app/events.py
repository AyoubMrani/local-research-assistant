"""Tiny pub/sub: worker threads publish, Server-Sent-Events clients receive."""
import asyncio
import json
import threading

_subscribers: set[asyncio.Queue] = set()
_loop: asyncio.AbstractEventLoop | None = None
_lock = threading.Lock()


def bind_loop(loop: asyncio.AbstractEventLoop) -> None:
    global _loop
    _loop = loop


def subscribe() -> asyncio.Queue:
    q: asyncio.Queue = asyncio.Queue(maxsize=500)
    with _lock:
        _subscribers.add(q)
    return q


def unsubscribe(q: asyncio.Queue) -> None:
    with _lock:
        _subscribers.discard(q)


def publish(event: str, data: dict) -> None:
    """Thread-safe: can be called from worker threads."""
    if _loop is None:
        return
    msg = f"event: {event}\ndata: {json.dumps(data)}\n\n"

    def _put():
        with _lock:
            subs = list(_subscribers)
        for q in subs:
            if not q.full():
                q.put_nowait(msg)

    _loop.call_soon_threadsafe(_put)
