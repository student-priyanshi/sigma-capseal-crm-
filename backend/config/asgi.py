"""ASGI entry point for Django HTTP and authenticated session-only WhatsApp sockets."""

import asyncio
import json
import os

from asgiref.sync import sync_to_async
from django.core.asgi import get_asgi_application

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")
django_application = get_asgi_application()


async def _whatsapp_socket(scope, receive, send):
    from authentication.auth import find_or_link_user, verify_token
    from integrations.google_sheets import client
    from integrations.secure_store import SecureStoreError, token_store
    from integrations.whatsapp.live import subscribe, unsubscribe

    connect_event = await receive()
    origin = next((value.decode("latin1") for key, value in scope.get("headers", [])
                   if key.lower() == b"origin"), "")
    from django.conf import settings
    if (connect_event.get("type") != "websocket.connect"
            or origin not in settings.CORS_ALLOWED_ORIGINS):
        await send({"type": "websocket.close", "code": 4403})
        return
    await send({"type": "websocket.accept"})
    try:
        incoming = await asyncio.wait_for(receive(), timeout=15)
        if incoming.get("type") != "websocket.receive":
            return
        raw = incoming.get("text") or ""
        auth_message = json.loads(raw)
        token = auth_message.get("token", "") if auth_message.get("type") == "authenticate" else ""
        if not isinstance(token, str) or not token or len(token) > 8192:
            await send({"type": "websocket.close", "code": 4401})
            return
        claims = await sync_to_async(verify_token, thread_sensitive=True)(token)
        user = await sync_to_async(find_or_link_user, thread_sensitive=True)(claims)
        if user.get("Active", "").upper() != "TRUE":
            await send({"type": "websocket.close", "code": 4403})
            return
        user_id = user["User ID"]
        row = await sync_to_async(lambda: client.get_repository().find(
            "Users", **{"User ID": user_id}), thread_sensitive=True)()
        try:
            stored = await sync_to_async(token_store.get, thread_sensitive=True)(user_id, "whatsapp")
        except SecureStoreError:
            stored = None
        if (len(row) != 1 or row[0].get("WhatsApp Connected", "").upper() != "TRUE"
                or not stored or not stored.get("phone_number_id")):
            await send({"type": "websocket.close", "code": 4403})
            return
    except Exception:
        await send({"type": "websocket.close", "code": 4401})
        return

    loop = asyncio.get_running_loop()
    queue = asyncio.Queue(maxsize=100)
    subscribe(user_id, loop, queue)
    await send({"type": "websocket.send", "text": json.dumps({"type": "ready"})})

    async def send_events():
        while True:
            event = await queue.get()
            await send({"type": "websocket.send", "text": event})

    async def wait_for_disconnect():
        while True:
            event = await receive()
            if event["type"] == "websocket.disconnect":
                return
            if event["type"] == "websocket.receive":
                try:
                    control = json.loads(event.get("text") or "{}")
                except ValueError:
                    continue
                if control.get("type") == "clear":
                    while not queue.empty():
                        try:
                            queue.get_nowait()
                        except asyncio.QueueEmpty:
                            break
                    await send({"type": "websocket.send", "text": json.dumps({"type": "cleared"})})

    event_task = asyncio.create_task(send_events())
    disconnect_task = asyncio.create_task(wait_for_disconnect())
    try:
        await asyncio.wait({event_task, disconnect_task}, return_when=asyncio.FIRST_COMPLETED)
    finally:
        event_task.cancel()
        disconnect_task.cancel()
        unsubscribe(user_id, loop, queue)


async def application(scope, receive, send):
    if scope["type"] == "websocket" and scope.get("path") == "/ws/whatsapp/":
        await _whatsapp_socket(scope, receive, send)
        return
    await django_application(scope, receive, send)
