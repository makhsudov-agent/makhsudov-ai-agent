import asyncio
import json
import tempfile
import unittest
from pathlib import Path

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


if __name__ == "__main__":
    unittest.main()
