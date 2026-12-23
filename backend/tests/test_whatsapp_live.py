import asyncio

from django.test import SimpleTestCase

from integrations.whatsapp import live


class WhatsAppLiveDeliveryTest(SimpleTestCase):
    def setUp(self):
        with live._lock:
            live._subscribers.clear()
            live._recent_events.clear()

    def test_event_is_delivered_only_to_active_user_subscription(self):
        async def scenario():
            queue = asyncio.Queue(maxsize=4)
            loop = asyncio.get_running_loop()
            live.subscribe("USR-A", loop, queue)
            live.publish("USR-B", {"type": "message", "text": "private"})
            live.publish("USR-A", {"type": "message", "text": "ephemeral"})
            self.assertEqual(await asyncio.wait_for(queue.get(), timeout=1),
                             '{"type":"message","text":"ephemeral"}')
            live.unsubscribe("USR-A", loop, queue)
            live.publish("USR-A", {"type": "message", "text": "discarded"})
            await asyncio.sleep(0)
            self.assertTrue(queue.empty())
        asyncio.run(scenario())

    def test_provider_event_deduplication_is_memory_only(self):
        self.assertTrue(live.claim_event("message:phone:wamid-1"))
        self.assertFalse(live.claim_event("message:phone:wamid-1"))
        self.assertTrue(live.claim_event("status:phone:wamid-1:read"))
        self.assertEqual(set(live._recent_events), {
            "message:phone:wamid-1", "status:phone:wamid-1:read",
        })
