"""Qo'ng'iroq pulti holatlari (Telegram'siz, soxta kutubxona bilan): python bot/call/test_desk.py"""
import asyncio
import os
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace as NS

sys.path.insert(0, str(Path(__file__).resolve().parent))
os.environ["CALL_TEST_SOURCE"] = "1"
import desk as D  # noqa: E402


class CallBusy(Exception):
    pass


class CallDeclined(Exception):
    pass


class TimedOutAnswer(Exception):
    pass


class FakePump:
    def __init__(self):
        self.source, self.log = None, []

    async def start(self, source, quality="sd"):
        self.source = source
        self.log.append((source["kind"], quality))

    async def stop(self):
        self.source = None


class FakeCalls:
    """play() haqiqiysi kabi: birinchi marta javob kutadi (suhbat qulfi bilan), keyin faqat manbani almashtiradi."""

    def __init__(self):
        self.log, self.live, self.pick, self.lock = [], set(), None, asyncio.Lock()

    async def play(self, uid, stream, config=None):
        async with self.lock:
            self.log.append(("play", stream))
            if uid in self.live:
                return
            self.pick = asyncio.get_running_loop().create_future()
            await self.pick
            self.live.add(uid)

    async def record(self, uid, stream):
        self.log.append(("record", stream))

    async def leave_call(self, uid):
        async with self.lock:
            self.live.discard(uid)
            self.log.append(("leave", uid))

    async def mute(self, uid):
        self.log.append(("mute", uid))

    async def unmute(self, uid):
        self.log.append(("unmute", uid))


class Media(NS):
    def __eq__(self, other):
        return self is other


class FakeHooks:
    def __init__(self, calls):
        self.calls, self.events, self.log, self.discard_hangs = calls, [], [], False
        dev = [NS(name="Default - Mik", metadata="d"), NS(name="Mik", metadata="m"), NS(name="USB", metadata="u")]
        self.dev = NS(microphone=dev, speaker=[NS(name="Default - Kar", metadata="k")], camera=[NS(name="Cam", metadata="c")])

        class MS:
            class Flags:
                IGNORE = 1

            def __init__(s, *a, **k):
                s.kind, s.a, s.k = "video" if k.get("audio_path") else "voice", a, k
        self.types = NS(CallConfig=lambda timeout: ("cfg", timeout), ExternalMedia=NS(VIDEO="V"), MediaStream=MS,
                        RecordStream=lambda **k: ("rec", k), InputDevice=lambda *a: a, SpeakerDevice=lambda *a: a,
                        VideoParameters=lambda *a: a)

    def devices(self):
        return self.dev

    def notify(self, event, detail="", kind="", **f):
        self.events.append((event, kind, f))

    def explain(self, e):
        return "other", "Tushunarli xato"

    def ai_stream(self):
        return "ai"

    async def ai_attach(self, c):
        self.log.append(("ai_attach", c["peer"]))

    async def ai_stop(self):
        self.log.append(("ai_stop",))

    async def send_video(self, uid, data, w, h):
        self.log.append(("frame", uid))

    async def emojis(self, uid):
        return "ABCD"

    async def alive(self, uid):
        return uid in self.calls.live

    async def discard(self, uid):
        self.log.append(("discard", uid))

    async def cleanup(self, uid):
        self.calls.live.discard(uid)


async def soon():
    for _ in range(12):
        await asyncio.sleep(0)


class Desk(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.calls = FakeCalls()
        self.h = FakeHooks(self.calls)
        self.d = D.CallDesk(self.calls, self.h, self.tmp.name, ffmpeg="yoq-ffmpeg")
        self.d.pump = FakePump()

    async def asyncTearDown(self):
        await self.d.hangup()
        self.tmp.cleanup()

    async def up(self, **k):
        await self.d.start(7, "Ali", **k)
        await soon()
        self.calls.pick.set_result(1)
        await soon()

    def phase(self):
        return (self.d.snapshot()["call"] or {}).get("phase")

    async def test_voice_call_full_cycle(self):
        await self.d.start(7, "Ali")
        await soon()
        self.assertEqual(self.phase(), "dialing")
        with self.assertRaises(D.DeskError) as e:
            await self.d.start(8)
        self.assertEqual(e.exception.status, 409)
        self.calls.pick.set_result(1)
        await soon()
        s = self.d.snapshot()["call"]
        self.assertEqual((s["phase"], s["mode"], s["emojis"], s["video"]), ("active", "human", "ABCD", False))
        self.assertEqual(self.h.events[0][0], "started")
        self.assertEqual(self.h.events[0][2]["mode"], "human")
        self.d.note(s["id"], " muhim ")
        await self.d.hangup()
        self.assertEqual(self.h.events[-1][0], "ended")
        self.assertEqual(self.d.snapshot()["call"]["outcome"], "done")
        row = self.d.read_log()[-1]
        self.assertEqual((row["note"], row["outcome"], row["peer"]), ("muhim", "done", 7))
        self.assertFalse(self.d.busy())

    async def test_cancel_while_ringing_does_not_wait_for_lock(self):
        await self.d.start(7)
        await soon()
        await asyncio.wait_for(self.d.hangup(), 2)
        self.assertIn(("discard", 7), self.h.log)
        self.assertEqual(self.d.snapshot()["call"]["outcome"], "cancelled")
        self.assertFalse(self.calls.lock.locked())

    async def test_errors(self):
        for err, outcome, kind in ((CallBusy(), "busy", "unanswered"), (CallDeclined(), "declined", "unanswered"),
                                   (TimedOutAnswer(), "unanswered", "unanswered"), (RuntimeError("x"), "failed", "other")):
            await self.d.start(7)
            await soon()
            self.calls.pick.set_exception(err)
            await soon()
            c = self.d.snapshot()["call"]
            self.assertEqual((c["phase"], c["outcome"]), ("ended", outcome))
            self.assertEqual(self.h.events[-1][:2], ("error", kind))
        self.assertEqual(c["reason"], "Tushunarli xato")

    async def test_incoming_answer_decline_missed(self):
        self.d.ring(5, "Vali")
        self.d.set_ring_video(5, True)
        self.assertTrue(self.d.snapshot()["call"]["video"])
        await self.d.hangup()
        self.assertEqual(self.d.last["outcome"], "rejected")
        self.d.ring(5, "Vali")
        await self.d.on_left(5)
        self.assertEqual((self.d.last["outcome"], self.h.events[-1][0]), ("missed", "missed"))
        self.d.ring(5, "Vali")
        await self.d.answer("human", source={"kind": "test"})
        await soon()
        self.assertEqual(self.phase(), "connecting")
        self.calls.pick.set_result(1)
        await soon()
        self.assertEqual(self.phase(), "active")
        self.assertEqual(self.h.events[-1][2]["incoming"], True)
        await self.d.on_left(5)
        self.assertEqual(self.d.last["outcome"], "done")
        with self.assertRaises(D.DeskError):
            await self.d.answer()

    async def test_dropped_link_is_not_reported_as_hangup(self):
        for drop, outcome, reason in ((True, "lost", "Aloqa uzildi"), (False, "done", "Suhbatdosh qo'ng'iroqni tugatdi")):
            await self.up()
            if drop:
                self.d.mark_dropped(7)
            await self.d.on_left(7)
            self.calls.live.clear()
            self.assertEqual((self.d.last["outcome"], self.d.last["reason"]), (outcome, reason))
        row = {"peer": 7, "out": True, "date": 100, "outcome": "done", "seconds": 18}
        local = {"id": "a", "peer": 7, "direction": "out", "started": 80, "ended": 100, "outcome": "lost"}
        got = D.merge_history([row], [local])[0]
        self.assertEqual((got["outcome"], got["seconds"]), ("lost", 18))

    async def test_video_mute_devices(self):
        await self.up()
        await self.d.mute(True)
        await self.d.set_video({"kind": "test"}, "hd")
        self.assertEqual(self.d.pump.log, [("test", "hd")])
        self.assertEqual([x[0] for x in self.calls.log[-2:]], ["play", "mute"])  # ovoz o'chiqligicha qoladi
        self.assertEqual(self.calls.log[-2][1].kind, "video")
        await self.d._on_local_frame(b"x", 2, 2)
        self.assertIn(("frame", 7), self.h.log)
        await self.d.set_devices(mic="USB")
        self.assertEqual(self.calls.log[-2][1].k["audio_path"][0], "USB")
        await self.d.set_video(None)
        self.assertEqual(self.calls.log[-2][1].kind, "voice")
        self.assertIsNone(self.d.snapshot()["call"]["source"])
        await self.d.deafen(True)
        self.assertFalse(self.calls.log[-1][1][1]["audio"])
        with self.assertRaises(D.DeskError):
            await self.d.set_video({"kind": "http"})

    async def test_camera_failure_keeps_call(self):
        await self.up(source={"kind": "test"})
        await self.d._on_pump_error("Kamera band")
        await soon()
        c = self.d.snapshot()["call"]
        self.assertEqual((c["phase"], c["warning"], c["source"]), ("active", "Kamera band", None))
        self.assertEqual(self.calls.log[-1][1].kind, "voice")

    async def test_handover(self):
        await self.up(source={"kind": "test"})
        await self.d.mute(True)
        await self.d.switch("ai", "Uchrashuvni eslat")
        c = self.d.snapshot()["call"]
        self.assertEqual((c["mode"], c["muted"], c["source"], c["purpose"]), ("ai", False, None, "Uchrashuvni eslat"))
        self.assertEqual(self.calls.log[-1], ("play", "ai"))
        self.assertEqual(self.h.log[-1], ("ai_attach", 7))
        self.assertTrue(self.h.events[-1][2]["handover"])
        for coro in (self.d.mute(True), self.d.set_video({"kind": "test"}), self.d.deafen(True)):
            with self.assertRaises(D.DeskError):
                await coro
        await self.d.switch("human")
        self.assertIn(("ai_stop",), self.h.log)
        self.assertEqual(self.d.snapshot()["call"]["mode"], "human")
        self.assertEqual(self.h.events[-1][0], "started")
        self.assertEqual(self.calls.live, {7})  # aloqa uzilmagan

    async def test_no_mic(self):
        self.h.dev.microphone = []
        with self.assertRaises(D.DeskError) as e:
            await self.d.start(7)
        self.assertIn("Mikrofon topilmadi", e.exception.message)
        self.assertFalse(self.d.busy())

    async def test_speaker_failure_leaves_call(self):
        async def bad(uid, stream):
            raise RuntimeError("speaker")
        self.calls.record = bad
        await self.up()
        self.assertIn(("leave", 7), self.calls.log)
        self.assertEqual(self.d.last["outcome"], "failed")

    async def test_watchdog(self):
        await self.up()
        self.calls.live.clear()
        for _ in range(60):
            if not self.d.busy():
                break
            await asyncio.sleep(0.1)
        self.assertEqual(self.d.last["outcome"], "lost")

    async def test_frame_longpoll_and_log_limit(self):
        import time
        t = time.monotonic()
        r = await self.d.frame(0, 0, 0.2)
        self.assertGreater(time.monotonic() - t, 0.15)
        self.assertNotIn("url", r["remote"])
        self.d.remote.jpeg, self.d.remote.seq, self.d.remote.at = b"\xff\xd8", 3, time.monotonic()
        r = await self.d.frame(0, 0, 1)
        self.assertTrue(r["remote"]["url"].startswith("data:image/jpeg;base64,"))
        self.d._write_log([{"id": str(i)} for i in range(900)])
        self.assertEqual(len(self.d.read_log()), D.LOG_MAX)


class Pure(unittest.TestCase):
    def test_devices(self):
        r = D.unique_devices([NS(name="Default - B"), NS(name="Communication - A"), NS(name="A"), NS(name="B")])
        self.assertEqual({x["name"]: x["default"] for x in r}, {"A": False, "B": True})
        self.assertEqual(D.unique_devices([]), [])

    def test_merge_history(self):
        remote = [{"peer": 7, "date": 1000, "out": True}, {"peer": 7, "date": 5000, "out": False}]
        local = [{"id": "a", "peer": 7, "direction": "out", "started": 1010, "ended": 1100, "mode": "ai", "used_ai": True, "note": "n"},
                 {"id": "b", "peer": 8, "direction": "in", "started": 5000, "ended": 5000}]
        r = D.merge_history(remote, local)
        self.assertEqual((r[0]["log_id"], r[0]["note"]), ("a", "n"))
        self.assertNotIn("log_id", r[1])

    def test_test_source_locked_in_production(self):
        old = os.environ.pop("CALL_TEST_SOURCE")
        try:
            with self.assertRaises(D.VideoError):
                D.clean_source({"kind": "test"})
        finally:
            os.environ["CALL_TEST_SOURCE"] = old


if __name__ == "__main__":
    unittest.main()
