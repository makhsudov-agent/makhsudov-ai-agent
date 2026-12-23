import asyncio
import importlib.util
import tempfile
import time
import unittest
from unittest.mock import patch
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace

import voice_note
from live_actions import LiveActionError, LiveActions


class FakeClient:
    def __init__(self, original=None):
        self.calls = []
        self.send_count = 0
        self.originals = {}
        self.original = original or SimpleNamespace(id=7, noforwards=False, media=None, chat_id=123, out=True, is_channel=False)

    async def get_input_entity(self, peer):
        self.calls.append(("resolve", peer))
        return f"entity:{peer}"

    async def get_peer_id(self, entity):
        return 123

    async def send_message(self, entity, message, **kwargs):
        self.calls.append(("send_message", entity, message, kwargs))
        self.send_count += 1
        return SimpleNamespace(id=100 + self.send_count)

    async def send_file(self, entity, file, **kwargs):
        self.calls.append(("send_file", entity, file, kwargs))
        return SimpleNamespace(id=102)

    async def get_messages(self, entity, ids):
        self.calls.append(("get_messages", entity, ids))
        return self.originals.get(ids, self.original)

    async def forward_messages(self, entity, message_id, **kwargs):
        self.calls.append(("forward_messages", entity, message_id, kwargs))
        if isinstance(message_id, (list, tuple)):
            return [SimpleNamespace(id=103 + index) for index in range(len(message_id))]
        return [SimpleNamespace(id=103)]

    async def edit_message(self, entity, message_id, text):
        self.calls.append(("edit_message", entity, message_id, text))

    async def delete_messages(self, entity, message_id, revoke):
        self.calls.append(("delete_messages", entity, message_id, revoke))

    async def pin_message(self, entity, message_id, **kwargs):
        self.calls.append(("pin_message", entity, message_id, kwargs))

    async def unpin_message(self, entity, message_id, **kwargs):
        self.calls.append(("unpin_message", entity, message_id, kwargs))

    async def __call__(self, request):
        self.calls.append(("raw", request))
        return SimpleNamespace()


class LiveActionsTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.relay = Path(self.tmp.name) / "relay"
        self.relay.mkdir()
        self.client = FakeClient()
        self.actions = LiveActions(self.client, self.relay)

    def tearDown(self):
        self.tmp.cleanup()

    async def test_allowlist_is_fail_closed(self):
        with self.assertRaises(LiveActionError) as ctx:
            await self.actions.dispatch({"action": "eval", "peer": 123})
        self.assertEqual(ctx.exception.kind, "allowlist")
        self.assertFalse(self.client.calls)

    async def test_disconnected_resolve_is_offline_not_peer_404(self):
        class OfflineClient(FakeClient):
            async def get_input_entity(self, peer):
                raise ConnectionError("Cannot send requests while disconnected")

        actions = LiveActions(OfflineClient(), self.relay, explain=lambda error: ("offline", "Telegram offline"))
        with self.assertRaises(LiveActionError) as ctx:
            await actions.dispatch({"action": "send", "peer": 123, "text": "x"})
        self.assertEqual(ctx.exception.status, 503)
        self.assertEqual(ctx.exception.kind, "offline")

    async def test_zero_peer_is_rejected_in_all_forms(self):
        for peer in (0, "0"):
            with self.assertRaises(LiveActionError):
                await self.actions.dispatch({"action": "send", "peer": peer, "text": "x"})

    async def test_text_send_and_reply_options(self):
        result = await self.actions.dispatch({
            "action": "reply", "peer": "@some_user", "text": "Salom",
            "replyTo": 7, "silent": True,
        })
        self.assertTrue(result["ok"])
        call = next(c for c in self.client.calls if c[0] == "send_message")
        self.assertEqual(call[3]["reply_to"], 7)
        self.assertTrue(call[3]["silent"])

    async def test_file_must_be_inside_relay(self):
        outside = Path(self.tmp.name) / "secret.txt"
        outside.write_text("not allowed", encoding="utf-8")
        with self.assertRaises(LiveActionError) as ctx:
            await self.actions.dispatch({"action": "send", "peer": 123, "file": str(outside)})
        self.assertEqual(ctx.exception.kind, "file")
        self.assertFalse(any(c[0] == "send_file" for c in self.client.calls))

        inside = self.relay / "photo.jpg"
        inside.write_bytes(b"image")
        result = await self.actions.dispatch({"action": "send", "peer": 123, "file": str(inside), "text": "photo"})
        self.assertEqual(result["id"], 102)
        call = next(c for c in self.client.calls if c[0] == "send_file")
        self.assertEqual(call[2], str(inside.resolve()))

    async def test_symlink_inside_relay_is_rejected(self):
        outside = Path(self.tmp.name) / "outside.txt"
        outside.write_text("secret", encoding="utf-8")
        link = self.relay / "link.txt"
        try:
            link.symlink_to(outside)
        except OSError as exc:
            if exc.errno in (1, 13):
                self.skipTest("symlink yaratish ruxsati yo'q")
            raise
        with self.assertRaises(LiveActionError) as ctx:
            await self.actions.dispatch({"action": "send", "peer": 123, "file": str(link)})
        self.assertEqual(ctx.exception.kind, "file")
        self.assertEqual(outside.read_text(encoding="utf-8"), "secret")

    async def test_forward_and_copy_keep_privacy_guard(self):
        self.client.original = SimpleNamespace(id=7, noforwards=True, media=None)
        with self.assertRaises(LiveActionError) as ctx:
            await self.actions.dispatch({"action": "copy", "peer": 123, "fromPeer": 456, "msgId": 7})
        self.assertEqual(ctx.exception.kind, "privacy")
        self.assertFalse(any(c[0] == "forward_messages" for c in self.client.calls))

        self.client.original = SimpleNamespace(id=7, noforwards=False, media=None, ttl_period=30)
        with self.assertRaises(LiveActionError) as ctx:
            await self.actions.dispatch({"action": "copy", "peer": 123, "fromPeer": 456, "msgId": 7})
        self.assertEqual(ctx.exception.kind, "privacy")

        story_media = type("MessageMediaStory", (), {})()
        self.client.original = SimpleNamespace(id=7, noforwards=False, media=story_media)
        with self.assertRaises(LiveActionError) as ctx:
            await self.actions.dispatch({"action": "copy", "peer": 123, "fromPeer": 456, "msgId": 7})
        self.assertEqual(ctx.exception.kind, "privacy")

        self.client.original = SimpleNamespace(id=7, noforwards=False, media=None)
        result = await self.actions.dispatch({"action": "forward", "peer": 123, "fromPeer": 456, "msgId": 7})
        self.assertEqual(result["id"], 103)
        result = await self.actions.dispatch({"action": "copy", "peer": 123, "fromPeer": 456, "msgId": 7})
        self.assertEqual(result["id"], 101)
        self.assertTrue(any(c[0] == "send_message" and c[2] is self.client.original for c in self.client.calls))

    async def test_media_and_schedule_actions_are_validated(self):
        with self.assertRaises(LiveActionError):
            await self.actions.dispatch({"action": "media", "peer": 123, "text": "faylsiz"})
        with self.assertRaises(LiveActionError):
            await self.actions.dispatch({"action": "schedule", "peer": 123, "text": "vaqtsiz"})
        inside = self.relay / "voice.ogg"
        inside.write_bytes(b"audio")
        result = await self.actions.dispatch({"action": "media", "peer": 123, "file": str(inside), "kind": "voice"})
        self.assertEqual(result["id"], 102)

    async def test_voice_webm_is_converted_to_ogg_and_cleaned(self):
        inside = self.relay / "voice.webm"
        inside.write_bytes(b"webm-audio")

        class Process:
            returncode, pid = 0, 0

            def __init__(self, output):
                self.output = output

            async def communicate(self):
                if self.output.suffix == ".ogg":
                    self.output.write_bytes(b"ogg-opus")
                return (b"", b"")

            def kill(self):
                self.returncode = -9

        async def fake_exec(*command, **kwargs):
            return Process(Path(command[-1]))

        with patch("asyncio.create_subprocess_exec", new=fake_exec):
            result = await self.actions.dispatch({
                "action": "media", "peer": 123, "file": str(inside), "kind": "voice",
            })
        self.assertTrue(result["ok"])
        call = next(c for c in self.client.calls if c[0] == "send_file")
        self.assertTrue(call[2].endswith(".ogg"))
        self.assertTrue(call[3]["voice_note"])
        self.assertFalse(Path(call[2]).exists(), "converted temporary OGG must be cleaned")

    async def test_view_once_and_trim_reach_telegram(self):
        class InputPeerUser:
            user_id = 5

        class InputPeerChannel:
            channel_id = 6

        source = self.relay / "voice.ogg"
        source.write_bytes(b"OggS")
        cuts = []

        async def cut(path, folder, trim=None):
            cuts.append(voice_note.span(trim))
            made = folder / "made.ogg"
            made.write_bytes(b"OggS")
            return made

        person = LiveActions(self.client, self.relay, resolve_peer=lambda _: asyncio.sleep(0, InputPeerUser()))
        room = LiveActions(self.client, self.relay, resolve_peer=lambda _: asyncio.sleep(0, InputPeerChannel()))
        body = {"action": "send", "peer": 5, "file": str(source), "kind": "voice", "viewOnce": True}
        with patch("voice_note.to_opus", new=cut), patch("voice_note.voice_attributes", new=lambda _: asyncio.sleep(0, [])):
            self.assertTrue((await person.dispatch({**body, "trim": [0.5, 2]}))["ok"])
            sent = [c for c in self.client.calls if c[0] == "send_file"]
            self.assertEqual((sent[-1][3]["ttl"], cuts), (0x7FFFFFFF, [["-ss", "0.500", "-t", "1.500"]]))
            await person.dispatch({**body, "viewOnce": False})
            sent = [c for c in self.client.calls if c[0] == "send_file"]
            self.assertNotIn("ttl", sent[-1][3])
            self.assertEqual(len(cuts), 1, "kesilmagan OGG qayta ishlanmaydi")
            for actions, extra in ((room, {}), (person, {"kind": "photo"}), (person, {"trim": [3, 1]}), (person, {"trim": "x"}),
                                   (person, {"trim": [0, float("nan")]}), (person, {"scheduleAt": int(time.time() * 1000) + 3600_000})):
                with self.assertRaises(LiveActionError):
                    await actions.dispatch({**body, **extra})
        self.assertEqual(len([c for c in self.client.calls if c[0] == "send_file"]), 2)

    async def test_delete_is_chat_bound_and_revoke_is_explicit(self):
        self.client.original.chat_id = 999
        with self.assertRaises(LiveActionError) as ctx:
            await self.actions.dispatch({"action": "delete", "peer": 123, "msgId": 7})
        self.assertEqual(ctx.exception.kind, "chat_binding")
        self.client.original.chat_id = 123
        self.client.original.is_channel = True
        with self.assertRaises(LiveActionError) as ctx:
            await self.actions.dispatch({"action": "delete", "peer": 123, "msgId": 7, "revoke": False})
        self.assertEqual(ctx.exception.kind, "revoke")
        self.client.original.out = False
        with self.assertRaises(LiveActionError) as ctx:
            await self.actions.dispatch({"action": "delete", "peer": 123, "msgId": 7, "revoke": True})
        self.assertEqual(ctx.exception.kind, "ownership")

    async def test_bulk_forward_copy_and_privacy_precheck(self):
        self.client.originals = {
            7: SimpleNamespace(id=7, noforwards=False, media=None, chat_id=123, out=True, is_channel=False),
            8: SimpleNamespace(id=8, noforwards=False, media=None, chat_id=123, out=True, is_channel=False),
        }
        result = await self.actions.dispatch({"action": "forward", "peer": 999, "fromPeer": 123, "msgIds": [7, 8]})
        call = next(call for call in self.client.calls if call[0] == "forward_messages")
        self.assertEqual(call[2], [7, 8])
        self.assertEqual(result["ids"], [103, 104])

        self.client.calls.clear()
        self.client.send_count = 0
        result = await self.actions.dispatch({"action": "copy", "peer": 999, "fromPeer": 123, "msgIds": [7, 8]})
        sends = [call for call in self.client.calls if call[0] == "send_message"]
        self.assertEqual(len(sends), 2)
        self.assertEqual(result["ids"], [101, 102])

        self.client.calls.clear()
        self.client.originals[8].noforwards = True
        with self.assertRaises(LiveActionError) as ctx:
            await self.actions.dispatch({"action": "forward", "peer": 999, "fromPeer": 123, "msgIds": [7, 8]})
        self.assertEqual(ctx.exception.kind, "privacy")
        self.assertFalse(any(call[0] in {"send_message", "forward_messages"} for call in self.client.calls))

    async def test_schedule_must_be_in_future(self):
        now = datetime(2026, 1, 1, tzinfo=timezone.utc)
        actions = LiveActions(self.client, self.relay, now=lambda: now)
        with self.assertRaises(LiveActionError):
            await actions.dispatch({"action": "send", "peer": 123, "text": "x", "scheduleAt": now - timedelta(seconds=1)})
        result = await actions.dispatch({
            "action": "send", "peer": 123, "text": "x",
            "scheduleAt": int((now + timedelta(minutes=5)).timestamp() * 1000),
        })
        self.assertTrue(result["scheduled"])

    async def test_delete_defaults_to_local_only(self):
        await self.actions.dispatch({"action": "delete", "peer": 123, "msgId": 7})
        call = next(c for c in self.client.calls if c[0] == "delete_messages")
        self.assertFalse(call[3])

    async def test_edit_pin_unpin_and_schedule_dispatch(self):
        await self.actions.dispatch({"action": "edit", "peer": 123, "msgId": 7, "text": "yangi matn"})
        await self.actions.dispatch({"action": "pin", "peer": 123, "msgId": 7})
        await self.actions.dispatch({"action": "unpin", "peer": 123, "msgId": 7})
        future = int((datetime.now(timezone.utc) + timedelta(minutes=5)).timestamp() * 1000)
        result = await self.actions.dispatch({"action": "schedule", "peer": 123, "text": "keyin", "scheduleAt": future})
        self.assertTrue(result["scheduled"])
        names = [call[0] for call in self.client.calls]
        self.assertIn("edit_message", names)
        self.assertIn("pin_message", names)
        self.assertIn("unpin_message", names)

    @unittest.skipUnless(importlib.util.find_spec("telethon") is not None, "Telethon optional sidecar dependency")
    async def test_reaction_poll_contact_and_location_dispatch(self):
        await self.actions.dispatch({"action": "reaction", "peer": 123, "msgId": 7, "reaction": "👍"})
        await self.actions.dispatch({"action": "poll", "peer": 123, "question": "Qaysi variant?", "options": ["A", "B"]})
        await self.actions.dispatch({"action": "contact", "peer": 123, "phone": "+998901234567", "firstName": "Ali"})
        await self.actions.dispatch({"action": "location", "peer": 123, "lat": 41.3, "lon": 69.2})
        self.assertTrue(any(call[0] == "raw" for call in self.client.calls), "reaction raw Telethon request")
        self.assertGreaterEqual(len([call for call in self.client.calls if call[0] == "send_file"]), 3)


if __name__ == "__main__":
    unittest.main()
