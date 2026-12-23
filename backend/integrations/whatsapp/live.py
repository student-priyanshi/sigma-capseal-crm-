"""Session-only WhatsApp event fan-out. No message data is written to disk or Sheets."""

import asyncio
import json
import threading
import time
from collections import defaultdict

_lock = threading.RLock()
_subscribers = defaultdict(set)  # CRM user ID -> (event loop, bounded asyncio queue)
_recent_events = {}  # short-lived provider event fingerprints only; never message content


def subscribe(user_id, loop, queue):
    with _lock:
        _subscribers[str(user_id)].add((loop, queue))


def unsubscribe(user_id, loop, queue):
    with _lock:
        subscribers = _subscribers.get(str(user_id))
        if subscribers:
            subscribers.discard((loop, queue))
            if not subscribers:
                _subscribers.pop(str(user_id), None)


def publish(user_id, event):
    """Queue an event only to active local sessions; silently discard it when offline."""
    encoded = json.dumps(event, separators=(",", ":"))
    with _lock:
        subscribers = tuple(_subscribers.get(str(user_id), ()))
    for loop, queue in subscribers:
        def enqueue(target=queue, data=encoded):
            if target.full():
                try:
                    target.get_nowait()
                except asyncio.QueueEmpty:
                    pass
            target.put_nowait(data)
        try:
            loop.call_soon_threadsafe(enqueue)
        except RuntimeError:
            unsubscribe(user_id, loop, queue)


def claim_event(fingerprint, ttl=600):
    now = time.monotonic()
    with _lock:
        expired = [key for key, stamp in _recent_events.items() if now - stamp > ttl]
        for key in expired:
            _recent_events.pop(key, None)
        if fingerprint in _recent_events:
            return False
        _recent_events[fingerprint] = now
        if len(_recent_events) > 10000:
            oldest = sorted(_recent_events, key=_recent_events.get)[:1000]
            for key in oldest:
                _recent_events.pop(key, None)
        return True
