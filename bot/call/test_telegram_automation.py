import asyncio
import json
import tempfile
import time
import unittest
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace

import sidecar
from ghost import Ghost


class CallPermissionTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.data = Path(self.tmp.name)

    def tearDown(self):
        self.tmp.cleanup()

    def write(self, name, value):
        (self.data / name).write_text(json.dumps(value), encoding="utf-8")

    def test_owner_always_and_fail_closed(self):
        allowed, _ = sidecar.telegram_call_allowed(10, {}, self.data, 10)
        self.assertTrue(allowed)
        allowed, reason = sidecar.telegram_call_allowed(20, {}, self.data, 10)
        self.assertFalse(allowed)
        self.assertIn("auto_call", reason)
        allowed, _ = sidecar.telegram_call_allowed(0, {}, self.data, 10)
        self.assertFalse(allowed)

    def test_known_and_all_modes(self):
        self.write("ghost.json", {"auto_call": True, "call_mode": "known"})
        self.write("telegram-automation.json", {"allowedCallers": [20]})
        self.assertTrue(sidecar.telegram_call_allowed(20, {}, self.data, 10)[0])
        self.assertFalse(sidecar.telegram_call_allowed(30, {}, self.data, 10)[0])
        self.write("ghost.json", {"auto_call": True, "call_mode": "all"})
        self.assertTrue(sidecar.telegram_call_allowed(30, {}, self.data, 10)[0])

    def test_env_can_enable_but_json_overrides(self):
        env = {"GHOST_AUTO_CALL": "1", "GHOST_CALL_MODE": "all"}
        self.assertTrue(sidecar.telegram_call_allowed(30, env, self.data, 10)[0])
        self.write("ghost.json", {"auto_call": False})
        self.assertFalse(sidecar.telegram_call_allowed(30, env, self.data, 10)[0])


class SidecarConnectionTest(unittest.TestCase):
    def test_explain_disconnected_as_offline(self):
        kind, message = sidecar.explain(ConnectionError("Cannot send requests while disconnected"))
        self.assertEqual(kind, "offline")
        self.assertIn("outbox", message)

    def test_ensure_client_connected_reconnects_once(self):
        class Client:
            def __init__(self):
                self.connected = False
                self.connects = 0

            def is_connected(self):
                return self.connected

            async def connect(self):
                self.connects += 1
                self.connected = True

        client = Client()
        asyncio.run(sidecar.ensure_client_connected(client))
        asyncio.run(sidecar.ensure_client_connected(client))
        self.assertEqual(client.connects, 1)


class GhostSettingsTest(unittest.TestCase):
    def test_defaults_and_file_override(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            data = root / "data"
            data.mkdir()
            g = Ghost(None, {"GHOST_ARCHIVE_DIR": str(root / "archive")}, 10, data, lambda p: None)
            self.assertEqual(g.cfg()["auto_reply"], "confirm")
            self.assertFalse(g.cfg()["auto_call"])
            (data / "ghost.json").write_text(json.dumps({"auto_reply": "auto", "call_mode": "all"}), encoding="utf-8")
            c = g.cfg()
            self.assertEqual(c["auto_reply"], "auto")
            self.assertEqual(c["call_mode"], "all")
            g.db.close()


class GhostReliabilityTest(unittest.TestCase):
    def test_outbox_retries_after_bot_recovers(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            data = root / "data"
            data.mkdir()
            calls = []

            def post(payload):
                calls.append(payload)
                if len(calls) == 1:
                    raise RuntimeError("bot offline")

            g = Ghost(None, {"GHOST_ARCHIVE_DIR": str(root / "archive")}, 10, data, post)
            asyncio.run(g._send({"event": "message", "chat_id": 20, "msg_id": 8, "text": "salom"}))
            self.assertEqual(len(g.outbox), 1)
            asyncio.run(g.flush_outbox())
            self.assertEqual(g.outbox, [])
            self.assertEqual(len(calls), 2)
            g.db.close()

    def test_flood_wait_seconds(self):
        class FloodWait:
            seconds = 7

        self.assertEqual(sidecar.flood_wait_seconds(FloodWait()), 7)
        self.assertEqual(sidecar.flood_wait_seconds(RuntimeError("xato")), 0)


class GhostReconcileTest(unittest.TestCase):
    def test_reconcile_uses_supported_telethon_offset(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            data = root / "data"
            data.mkdir()
            captured = {}
            now = int(time.time())

            class Client:
                async def iter_dialogs(self, limit):
                    yield SimpleNamespace(entity=object(), is_user=True, id=20)

                def iter_messages(self, entity, **kwargs):
                    captured.update(kwargs)

                    async def generate():
                        yield SimpleNamespace(
                            out=False, is_private=True, raw_text="salom", id=1,
                            date=datetime.fromtimestamp(now + 5, timezone.utc), sender_id=30, get_sender=self.sender,
                        )

                    return generate()

                async def sender(self):
                    return SimpleNamespace(bot=False)

            client = Client()
            g = Ghost(client, {"GHOST_ARCHIVE_DIR": str(root / "archive")}, 10, data, lambda p: None)
            g.last_reconcile = now - 120
            seen = []

            async def on_new(event):
                seen.append(event.message.raw_text)

            g.on_new = on_new
            asyncio.run(g.reconcile_recent())
            self.assertTrue(captured["reverse"])
            self.assertIn("offset_date", captured)
            self.assertNotIn("min_date", captured)
            self.assertEqual(seen, ["salom"])
            g.db.close()


if __name__ == "__main__":
    unittest.main()
