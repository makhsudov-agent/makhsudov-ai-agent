"""Haqiqiy py-tgcalls bilan mahalliy qo'ng'iroq: ikkita «akkaunt» bitta jarayonda gaplashadi. Telegram'ga ulanilmaydi.

  python bot/call/test_desk_loopback.py                 sun'iy ovoz va video
  CALL_TEST_DEVICES=1 python bot/call/test_desk_loopback.py   kompyuter mikrofoni/karnayi ham (hech narsa saqlanmaydi)
"""
import asyncio
import os
import sys
import tempfile
import time
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
os.environ["CALL_TEST_SOURCE"] = "1"
try:
    import pytgcalls  # noqa: F401
    from ntgcalls import DhConfig, NTgCalls
    READY = True
except ImportError:
    READY = False
import desk as D  # noqa: E402

DEVICES = os.environ.get("CALL_TEST_DEVICES") == "1"
PRIME = bytes.fromhex(
    "C71CAEB9C6B1C9048E6C522F70F13F73980D40238E3E21C14934D037563D930F48198A0AA7C14058229493D22530F4DBFA336F6E0AC925139543AED44CCE7C37"
    "20FD51F69458705AC68CD4FE6B6B13ABDC9746512969328454F18FAF8C595F642477FE96BB2A941D5BCD1D4AC8CC49880708FA9B378E3C4F3A9060BEE67CF9A4"
    "A4A695811051907E162753B56B0F6B410DBA74D8A84B2A14B3144E0EF1284754FD17ED950D5965B4B9DD46582DB1178D169C6BC465B0D6FF9CA3928FEF5B9AE4"
    "E418FC15E83EBEA0F87FA9FF5EED70050DED2849F47BF959D956850CE929851F0D8115F635B105EE2E4E15D04B2454BF6F4FADF034B10403119CD8E3B92FCC5B")


class FakeApp:
    """Telegram serveri o'rnida: ikki tomon orasida kalit va signal xabarlarini tashiydi."""
    package_name, is_connected, no_updates = "telethon", True, False

    def __init__(self, uid):
        self.uid, self.peer, self.handler, self.open, self.video = uid, None, None, False, None

    def add_handler(self, f):
        self.handler = f

    async def get_id(self):
        return self.uid

    async def resolve_peer(self, x):
        return x

    def set_in_call(self, *_):
        pass

    async def set_call_status(self, *_):
        pass

    async def get_input_call(self, _):
        return 1 if self.open else None

    async def get_dhc(self):
        return DhConfig(3, PRIME, os.urandom(256))

    def tell(self, update):
        asyncio.get_running_loop().create_task(self.peer.handler(update))

    async def request_call(self, _, g_a_hash, protocol, video):
        from pytgcalls.types import RawCallUpdate
        self.open = self.peer.open = True
        self.video = video
        self.tell(RawCallUpdate(self.uid, RawCallUpdate.Type.REQUESTED, g_a_hash, self.proto()))

    def proto(self):
        from pytgcalls.types import CallProtocol
        return CallProtocol(["9.0.0"], True, [])

    async def accept_call(self, _, g_b, protocol):
        from pytgcalls.types import RawCallUpdate
        self.tell(RawCallUpdate(self.uid, RawCallUpdate.Type.ACCEPTED, g_b, self.proto()))

    async def confirm_call(self, _, g_a, fp, protocol):
        from pytgcalls.types import RawCallUpdate
        self.tell(RawCallUpdate(self.uid, RawCallUpdate.Type.CONFIRMED, g_a, self.proto(), fp))
        return self.proto()

    async def send_signaling(self, _, data):
        from pytgcalls.types import RawCallUpdate
        self.tell(RawCallUpdate(self.uid, RawCallUpdate.Type.SIGNALING_DATA, signaling_data=data))

    async def discard_call(self, _, missed=False):
        from pytgcalls.types import ChatUpdate
        if self.open:
            self.open = self.peer.open = False
            self.tell(ChatUpdate(self.uid, ChatUpdate.Status.DISCARDED_CALL))


class Side:
    def __init__(self, uid, other, tmp):
        from telethon import TelegramClient
        from telethon.sessions import MemorySession

        from pytgcalls import PyTgCalls, filters
        from pytgcalls.types import AudioQuality, ChatUpdate, Device, Direction, ExternalMedia, MediaStream, RecordStream  # noqa: F401
        from pytgcalls.types.raw import AudioParameters
        self.uid, self.other, self.events, self.heard, self.seen = uid, other, [], 0, 0
        self.calls = calls = PyTgCalls(TelegramClient(MemorySession(), 1, "x"))
        self.app = calls._app = FakeApp(uid)
        self.ai_on = False
        voice = AudioParameters(48000, 1)

        async def ai_attach(c):
            self.ai_on = True
            self.task = asyncio.create_task(self.talk(Device.MICROPHONE))
            await calls.record(other, RecordStream(audio=True, audio_parameters=AudioParameters(16000, 1)))

        async def ai_stop():
            self.ai_on = False

        def notify(event, detail="", kind="", **f):
            self.events.append((event, detail, f))

        self.hooks = D.TgHooks(calls, notify, lambda e: ("other", repr(e)),
                               lambda: MediaStream(ExternalMedia.AUDIO, audio_parameters=voice, video_flags=MediaStream.Flags.IGNORE), ai_attach, ai_stop)
        self.desk = D.CallDesk(calls, self.hooks, tmp)
        self.hooks.on_drop, self.hooks.on_dropped = self.desk.mark_dropped, self.desk.link_lost
        if not DEVICES:  # mikrofon o'rniga tashqi manba, karnay o'rniga hisoblagich
            from pytgcalls.types.raw import VideoParameters

            def stream(c):
                if c["source"]:
                    return MediaStream(ExternalMedia.AUDIO | ExternalMedia.VIDEO, audio_parameters=voice, video_parameters=VideoParameters(*D.QUALITY[c["quality"]]))
                return MediaStream(ExternalMedia.AUDIO, audio_parameters=voice, video_flags=MediaStream.Flags.IGNORE)
            self.desk._human_stream = stream
            self.desk._human_record = lambda c: RecordStream(audio=True, audio_parameters=voice, camera=True, screen=True)

        @calls.on_update(filters.stream_frame(Direction.INCOMING, Device.MICROPHONE))
        async def audio(_, u):
            self.heard += sum(len(f.frame) for f in u.frames)

        @calls.on_update(filters.stream_frame(Direction.INCOMING, Device.CAMERA))
        async def video(_, u):
            f = u.frames[-1]
            self.seen += len(u.frames)
            self.size = (f.info.width, f.info.height)
            await self.desk.on_remote_frame(u.chat_id, f.frame, f.info.width, f.info.height, f.info.rotation)

        @calls.on_update(filters.chat_update(ChatUpdate.Status.INCOMING_CALL))
        async def incoming(_, u):
            self.desk.ring(u.chat_id, "Ali")

        @calls.on_update(filters.chat_update(ChatUpdate.Status.LEFT_CALL))
        async def left(_, u):
            await self.desk.on_left(u.chat_id)

    async def talk(self, mic):
        while self.ai_on:
            try:
                await self.calls.send_frame(self.other, mic, b"\x10\x05" * 480)
            except Exception:  # noqa: BLE001
                pass
            await asyncio.sleep(0.01)

    def call(self):
        return self.desk.snapshot()["call"] or {}


async def until(cond, s=12, why=""):
    t = time.monotonic()
    while time.monotonic() - t < s:
        if cond():
            return
        await asyncio.sleep(0.03)
    raise AssertionError("kutilgan holat bo'lmadi: " + why)


@unittest.skipUnless(READY, "py-tgcalls o'rnatilmagan")
class Loopback(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        asyncio.get_running_loop().set_debug(False)  # debug rejimi band kompyuterda kadrlarni kechiktiradi
        self.tmp = tempfile.TemporaryDirectory()
        self.a, self.b = Side(1, 2, self.tmp.name + "/a"), Side(2, 1, self.tmp.name + "/b")
        self.a.app.peer, self.b.app.peer = self.b.app, self.a.app
        await self.a.calls.start()
        await self.b.calls.start()

    async def asyncTearDown(self):
        for x in (self.a, self.b):
            x.ai_on = False
            await x.desk.hangup()
        self.tmp.cleanup()

    async def connect(self, **k):
        await self.a.desk.start(2, "Vali", **k)
        await until(lambda: self.b.call().get("phase") == "incoming", why="jiringlash")
        await self.b.desk.answer("human")
        await until(lambda: self.a.call()["phase"] == self.b.call()["phase"] == "active", why="ulanish")

    async def test_video_call_handover_and_hangup(self):
        a, b = self.a, self.b
        await self.connect(source={"kind": "test"})
        self.assertTrue(a.app.video)
        await until(lambda: a.call()["emojis"] and a.call()["emojis"] == b.call()["emojis"], why="emojilar")
        got = {}
        for _ in range(40):
            r = await b.desk.frame(got.get("seq", 0), 0, 0.5)
            if r["remote"].get("url"):
                got = r["remote"]
                break
        self.assertTrue(got, "B tomonga video kelmadi")
        print("video:", b.size, "JPEG", got["w"], got["h"], len(got["url"]))
        # B ham kamera yoqadi (ovozlidan videoga o'tish)
        await b.desk.set_video({"kind": "test"}, "hd")
        await until(lambda: a.seen > 10, why="B video")
        n = b.seen
        await asyncio.sleep(2)
        fps = (b.seen - n) / 2
        print("fps", fps)
        self.assertGreater(fps, 12)
        # sifatni qo'ng'iroq ichida oshirish
        await a.desk.set_video({"kind": "test"}, "fhd")
        n = b.seen
        await until(lambda: b.seen > n + 20, why="HD video")
        await a.desk.set_video(None)
        await asyncio.sleep(0.5)
        n = b.seen
        await asyncio.sleep(0.7)
        self.assertLessEqual(b.seen - n, 2)
        # suhbatni agentga topshirish, keyin qaytarib olish: aloqa uzilmaydi
        h = b.heard
        await a.desk.switch("ai", "test")
        if not DEVICES:
            await until(lambda: b.heard > h + 48000, why="AI ovozi")
        await a.desk.switch("human")
        await a.desk.set_video({"kind": "test"}, "sd")
        n = b.seen
        await until(lambda: b.seen > n + 20, why="qayta video")
        self.assertEqual(b.call()["phase"], "active")
        await a.desk.hangup()
        await until(lambda: b.call()["phase"] == "ended", why="tugash")
        self.assertEqual((a.call()["outcome"], b.call()["outcome"]), ("done", "done"))
        self.assertFalse(await a.hooks.alive(2) or await b.hooks.alive(1))

    async def test_broken_link_is_reported_as_lost(self):
        """Kutubxonaning o'z holat xabari orqali: aloqa uzilsa «Aloqa uzildi», oddiy tugash emas."""
        from ntgcalls import ConnectionState
        a = self.a
        await self.connect()
        await a.calls._handle_connection_changed(2, type("Net", (), {"state": ConnectionState.FAILED})())
        await until(lambda: a.call()["phase"] == "ended", why="uzilish")
        self.assertEqual(a.call()["outcome"], "lost")

    async def test_cancel_decline_then_call_again(self):
        a, b = self.a, self.b
        await a.desk.start(2, "Vali")
        await until(lambda: b.call().get("phase") == "incoming", why="1")
        await asyncio.wait_for(a.desk.hangup(), 5)
        await until(lambda: b.call()["phase"] == "ended", why="2")
        self.assertEqual((a.call()["outcome"], b.call()["outcome"]), ("cancelled", "missed"))
        await a.desk.start(2, "Vali")
        await until(lambda: b.call().get("phase") == "incoming", why="3")
        await b.desk.hangup()
        await until(lambda: a.call()["phase"] == "ended", why="4")
        self.assertEqual((a.call()["outcome"], b.call()["outcome"]), ("declined", "rejected"))
        await self.connect()  # eski holat qolib ketmagan: yana ulanadi
        self.assertFalse(a.app.video)
        await b.desk.hangup()
        await until(lambda: a.call()["phase"] == "ended", why="5")


if __name__ == "__main__":
    unittest.main()
