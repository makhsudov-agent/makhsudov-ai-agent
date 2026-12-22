"""
Qo'ng'iroq pulti: agent akkauntidan ovozli va video qo'ng'iroqlarni boshqaradi.

Ikki xil rejim bitta qo'ng'iroq ustida ishlaydi va suhbat davomida almashadi:
  human  siz o'zingiz gaplashasiz: kompyuter mikrofoni, karnayi va kamerasi (yoki ekran / rasm / video fayl)
  ai     agent gaplashadi (sidecar.py dagi Gemini Live yoki oddiy rejim)

Holat bitta joyda (`self.c`) turadi: ilova, bot va sidecar shuni ko'radi. Bir vaqtda faqat bitta qo'ng'iroq bo'ladi.
Telegram'ga bog'liq qismlar `hooks` orqali beriladi, shuning uchun modul Telegram'siz ham sinaladi (test_desk*.py).
"""
import asyncio
import base64
import json
import os
import time
from pathlib import Path

import power
from video import QUALITY, JpegEncoder, MicMeter, VideoError, VideoPump

LOG_MAX = 500
DIAL_TIMEOUT = 60
END_VISIBLE_S = 20       # tugagan qo'ng'iroq natijasi ilovada shuncha ko'rinadi
PREVIEW_IDLE_S = 12      # hech kim kadr so'ramasa oldindan ko'rish o'zi o'chadi (kamera yoniq qolmasin)
POLL_IDLE_S = 4          # ilova oynasi yopiq bo'lsa JPEG tayyorlanmaydi

OUTCOME_TEXT = {
    "done": "Qo'ng'iroq tugadi",
    "missed": "Javobsiz qo'ng'iroq",
    "declined": "Suhbatdosh qo'ng'iroqni rad etdi",
    "rejected": "Qo'ng'iroq rad etildi",
    "busy": "Suhbatdosh hozir band",
    "unanswered": "Javob berilmadi",
    "cancelled": "Qo'ng'iroq bekor qilindi",
    "lost": "Aloqa uzildi",
    "failed": "Qo'ng'iroq ulanmadi",
}


class DeskError(Exception):
    def __init__(self, message, status=400, kind="call"):
        super().__init__(message)
        self.message, self.status, self.kind = message, status, kind


def outcome_of(error):
    """py-tgcalls xatosini natija nomiga aylantiradi."""
    n, m = type(error).__name__, str(error).upper()
    if n == "CallBusy":
        return "busy"
    if n in ("CallDeclined", "CallDiscarded"):
        return "declined"
    if n == "TimedOutAnswer":
        return "unanswered"
    if "CALL_ALREADY_DECLINED" in m or "CALL_ALREADY_ACCEPTED" in m:
        return "missed"
    return "failed"


def clean_device_name(name):
    """«Default - Mikrofon (X)» -> «Mikrofon (X)»: dshow ro'yxatidagi nom bilan bir xil bo'ladi."""
    for prefix in ("Default - ", "Communication - "):
        if name.startswith(prefix):
            return name[len(prefix):]
    return name


def unique_devices(items):
    """Bir qurilma Windows'da uch marta chiqadi (standart, aloqa, o'zi): bittasi qoladi, standarti belgilanadi."""
    default = next((clean_device_name(d.name) for d in items if d.name.startswith("Default - ")), "")
    seen = {}
    for d in items:
        name = clean_device_name(d.name)
        if name not in seen or not d.name.startswith(("Default - ", "Communication - ")):
            seen[name] = d
    out = [{"id": name, "name": name, "default": name == default} for name in seen]
    if out and not default:
        out[0]["default"] = True
    return out


class CallDesk:
    def __init__(self, calls, hooks, data_dir, ffmpeg="ffmpeg", now=time.time):
        self.calls, self.hooks, self.now = calls, hooks, now
        self.ffmpeg = ffmpeg or "ffmpeg"
        self.c = None
        self.last = None
        self.n = 0
        self.dial_task = None
        self.side_tasks = set()
        self.lock = asyncio.Lock()
        self.log_file = Path(data_dir) / "call" / "desk-log.json"
        self.tick = asyncio.Event()
        self.polled_at = 0.0
        self.remote = JpegEncoder(self.ffmpeg, max_side=960, fps=15, on_update=self._wake)
        self.local = JpegEncoder(self.ffmpeg, max_side=400, fps=12, on_update=self._wake)
        self.pump = VideoPump(self.ffmpeg, self._on_local_frame, self._on_pump_error)
        self.meter = MicMeter(self.ffmpeg)
        self.preview = None
        self.incoming_video = {}
        self.dropped = {}        # uid -> aloqa uzilgan vaqt: «suhbatdosh qo'ydi» bilan «internet uzildi» farqlanadi
        self.idle = asyncio.Event()  # oldingi qo'ng'iroq to'liq yopilguncha yangisi terilmaydi
        self.idle.set()

    # ---- umumiy ----
    def _wake(self):
        self.tick.set()

    def _spawn(self, coro):
        task = asyncio.create_task(coro)
        self.side_tasks.add(task)
        task.add_done_callback(self.side_tasks.discard)
        return task

    def _power(self):
        """Qo'ng'iroq yoki kamera sinovi paytida Windows bizni sekinlashtirmaydi."""
        power.boost(self.c or self.preview, awake=bool(self.c))

    def busy(self):
        return self.c is not None

    def _new(self, peer, name, mode, direction, **extra):
        self.n += 1
        self.last = None
        self.c = {"id": f"{int(self.now() * 1000)}-{self.n}", "peer": int(peer), "name": str(name or ""), "mode": mode,
                  "direction": direction, "phase": "dialing" if direction == "out" else "incoming",
                  "video": False, "source": None, "quality": "sd", "mic": "", "speaker": "",
                  "muted": False, "deaf": False, "purpose": "", "started": self.now(), "connected": 0.0,
                  "emojis": "", "note": "", "warning": "", "used_ai": mode == "ai", "used_video": False, **extra}
        self._power()
        return self.c

    def snapshot(self):
        c = self.c or (self.last if self.last and self.now() - self.last["ended"] < END_VISIBLE_S else None)
        out = {"ok": True, "call": None, "preview": None, "now": self.now()}
        if c:
            keys = ("id", "peer", "name", "mode", "direction", "phase", "quality", "mic", "speaker", "muted", "deaf",
                    "purpose", "started", "connected", "emojis", "note", "warning", "outcome", "ended", "reason")
            row = {k: c.get(k) for k in keys}
            row["source"] = public_source(c.get("source"))
            row["video"] = bool(c.get("video") or (c["phase"] == "incoming" and self._ring_video(c["peer"])))
            row["remote_video"] = c is self.c and self.remote.fresh()
            row["remote_size"] = list(self.remote.dim) if row["remote_video"] else None
            end = c.get("ended") or self.now()
            row["seconds"] = max(0, int(end - c["connected"])) if c.get("connected") else 0
            out["call"] = row
        if self.preview:
            out["preview"] = {"source": public_source(self.preview.get("source")), "mic": self.preview.get("mic", ""),
                              "level": self.meter.level, "error": self.preview.get("error") or self.meter.error}
        return out

    # ---- qurilmalar ----
    def raw_devices(self):
        return self.hooks.devices()

    def devices(self):
        d = self.raw_devices()
        return {"ok": True, "mics": unique_devices(d.microphone), "speakers": unique_devices(d.speaker),
                "cameras": [{"id": x.name, "name": x.name, "default": i == 0} for i, x in enumerate(d.camera)],
                "screen": os.name == "nt", "qualities": list(QUALITY)}

    def _device(self, items, name):
        """Tanlangan nom bo'yicha qurilma; topilmasa Windows'dagi standarti."""
        if name:
            for d in items:
                if clean_device_name(d.name) == name:
                    return d
        return next((d for d in items if d.name.startswith("Default - ")), items[0] if items else None)

    # ---- oqimlar ----
    def _human_stream(self, c):
        t = self.hooks.types
        mic = self._device(self.raw_devices().microphone, c["mic"])
        if mic is None:
            raise DeskError("Mikrofon topilmadi. Uni ulab, qaytadan urinib ko'ring.", 409, "device")
        device = t.InputDevice(mic.name, mic.metadata, False)
        if c["source"]:
            w, h, fps = QUALITY[c["quality"]]
            return t.MediaStream(t.ExternalMedia.VIDEO, audio_path=device,
                                 video_parameters=t.VideoParameters(w, h, fps))
        return t.MediaStream(device, video_flags=t.MediaStream.Flags.IGNORE)

    def _human_record(self, c):
        t = self.hooks.types
        spk = None if c["deaf"] else self._device(self.raw_devices().speaker, c["speaker"])
        if spk is None:
            return t.RecordStream(audio=False, camera=True, screen=True)
        return t.RecordStream(audio=t.SpeakerDevice(spk.name, spk.metadata), camera=True, screen=True)

    def _out_stream(self, c):
        return self.hooks.ai_stream() if c["mode"] == "ai" else self._human_stream(c)

    # ---- video kadrlar ----
    async def _on_local_frame(self, data, w, h):
        c = self.c
        if c and c["phase"] == "active" and c["mode"] == "human":
            try:
                await self.hooks.send_video(c["peer"], data, w, h)
            except Exception:  # noqa: BLE001  (ulanish almashayotgan payt: keyingi kadr ketadi)
                pass
        if self._watched():
            await self.local.feed(data, w, h)

    async def _on_pump_error(self, text):
        if self.preview is not None:
            self.preview["error"] = text
            self.preview["source"] = None
        c = self.c
        if c and c["source"]:
            c["warning"] = text
            c["source"] = None
            self._spawn(self._drop_video(c))
        self._wake()

    async def _drop_video(self, c):
        await self.local.close()
        if self.c is c and c["phase"] == "active" and c["mode"] == "human":
            try:
                await self.calls.play(c["peer"], self._human_stream(c))
            except Exception as e:  # noqa: BLE001
                print("video o'chirilmadi:", repr(e))

    async def on_remote_frame(self, chat_id, frame, w, h, rotation=0):
        c = self.c
        if not c or c["mode"] != "human" or int(chat_id) != c["peer"]:
            return
        c["used_video"] = True
        if self._watched():
            await self.remote.feed(frame, w, h, rotation)

    def _watched(self):
        return time.monotonic() - self.polled_at < POLL_IDLE_S

    async def frame(self, remote_seq=0, local_seq=0, wait=0.4):
        """Yangi kadr kelguncha qisqa kutadi (uzoq so'rov): ilova ortiqcha so'rov yubormaydi."""
        self.polled_at = time.monotonic()
        deadline = self.polled_at + max(0.0, min(1.0, float(wait)))

        def fresh():
            return (self.remote.seq != remote_seq and self.remote.fresh()) or (self.local.seq != local_seq and self.local.fresh())

        while not fresh():
            left = deadline - time.monotonic()
            if left <= 0:
                break
            self.tick.clear()
            try:
                await asyncio.wait_for(self.tick.wait(), left)
            except asyncio.TimeoutError:
                break
        out = {"ok": True}
        for key, enc, seen in (("remote", self.remote, remote_seq), ("local", self.local, local_seq)):
            row = {"seq": enc.seq, "live": enc.fresh()}
            if enc.seq != seen and enc.fresh():
                row["url"] = "data:image/jpeg;base64," + base64.b64encode(enc.jpeg).decode("ascii")
                row["w"], row["h"] = enc.dim
            if enc.failed:
                row["error"] = enc.failed
            out[key] = row
        return out

    # ---- qo'ng'iroqni boshlash / qabul qilish ----
    def _apply_options(self, c, opts):
        q = str(opts.get("quality") or c["quality"])
        c["quality"] = q if q in QUALITY else "sd"
        for k in ("mic", "speaker"):
            if opts.get(k) is not None:
                c[k] = str(opts.get(k) or "")[:200]
        c["purpose"] = str(opts.get("purpose") or c["purpose"] or "").strip()[:600]
        source = opts.get("source")
        if c["mode"] == "human" and source:
            c["source"], c["video"] = clean_source(source), True

    async def start(self, peer, name="", mode="human", **opts):
        """Chiquvchi qo'ng'iroq: darhol qaytadi, jarayon snapshot() da ko'rinadi."""
        if self.c:
            raise DeskError("Hozir boshqa qo'ng'iroq davom etmoqda.", 409, "busy")
        mode = "ai" if mode == "ai" else "human"
        try:
            await asyncio.wait_for(self.idle.wait(), 15)
        except asyncio.TimeoutError as e:
            raise DeskError("Oldingi qo'ng'iroq hali yopilmoqda. Bir necha soniyadan keyin urinib ko'ring.", 409, "busy") from e
        await self.stop_preview()
        if self.c:
            raise DeskError("Hozir boshqa qo'ng'iroq davom etmoqda.", 409, "busy")
        c = self._new(peer, name, mode, "out")
        try:
            self._apply_options(c, opts)
            if mode == "human":
                self._human_stream(c)  # mikrofon yo'qligi terishdan oldin aytiladi
        except (DeskError, VideoError) as e:
            self.c = None
            self._power()
            raise e if isinstance(e, DeskError) else DeskError(str(e), 400, "device")
        self.dial_task = asyncio.create_task(self._connect(c))
        return self.dial_task

    async def _connect(self, c):
        uid = c["peer"]
        try:
            if c["direction"] == "out":
                await self.hooks.cleanup(uid)
            if c["source"]:
                await self.pump.start(c["source"], c["quality"])
            await self.calls.play(uid, self._out_stream(c), self.hooks.types.CallConfig(timeout=DIAL_TIMEOUT))
            if self.c is not c:
                return
            c["phase"], c["connected"] = "active", self.now()
            self._spawn(self._watch(c))
            await self._attach(c)
        except asyncio.CancelledError:
            raise
        except Exception as e:  # noqa: BLE001
            print(f"qo'ng'iroq ulanmadi: {type(e).__name__}: {e}")
            if self.c is not c:
                return
            outcome, active = outcome_of(e), c["phase"] == "active"
            kind, text = ("call", str(e)) if isinstance(e, (DeskError, VideoError)) else self.hooks.explain(e)
            if active:  # ulandi, lekin ovoz qurilmasi ochilmadi: Telegram tomonda ham uzamiz
                await self._end_active(c, "failed", reason=text)
                return
            self._close(c, outcome, text if outcome == "failed" else "")
            await self.hooks.cleanup(uid)
            await self._finish(c, outcome, kind=kind)

    async def _attach(self, c):
        """Ulangan qo'ng'iroqqa ovoz (va video) chiqishini bog'laydi."""
        uid = c["peer"]
        try:
            c["emojis"] = str(await self.hooks.emojis(uid) or "")
        except Exception:  # noqa: BLE001
            pass
        if c["mode"] == "ai":
            await self.hooks.ai_attach(dict(c))
            return
        await self.calls.record(uid, self._human_record(c))
        if c["muted"]:
            await self.calls.mute(uid)
        self.hooks.notify("started", kind=c["direction"], mode="human", user_id=uid, name=c["name"],
                          incoming=c["direction"] == "in", video=bool(c["source"]))

    async def _watch(self, c):
        """Internet uzilsa kutubxona har doim ham xabar bermaydi: qo'ng'iroq haqiqatan borligini tekshirib turamiz."""
        gone = 0
        while self.c is c:
            await asyncio.sleep(2)
            try:
                gone = 0 if await self.hooks.alive(c["peer"]) else gone + 1
            except Exception:  # noqa: BLE001
                gone += 1
            if gone >= 2 and self.c is c:
                await self._end_active(c, "lost", leave=False)
                return

    def ring(self, uid, name=""):
        """Kiruvchi qo'ng'iroq jiringladi."""
        if self.c:
            return None
        self._spawn(self.stop_preview())
        return self._new(uid, name, "human", "in")

    def set_ring_video(self, uid, video):
        self.incoming_video[int(uid)] = (bool(video), self.now())

    def _ring_video(self, uid):
        video, at = self.incoming_video.get(int(uid), (False, 0))
        return video and self.now() - at < 120

    async def answer(self, mode="human", **opts):
        c = self.c
        if not c or c["phase"] != "incoming":
            raise DeskError("Javob beriladigan qo'ng'iroq yo'q.", 409, "state")
        c["mode"] = "ai" if mode == "ai" else "human"
        c["used_ai"] = c["mode"] == "ai"
        try:
            self._apply_options(c, opts)
            if c["mode"] == "human":
                self._human_stream(c)
        except (DeskError, VideoError) as e:
            raise e if isinstance(e, DeskError) else DeskError(str(e), 400, "device")
        c["phase"] = "connecting"
        self.dial_task = asyncio.create_task(self._connect(c))
        return self.dial_task

    # ---- tugatish ----
    def _close(self, c, outcome, reason=""):
        """Shu ondan qo'ng'iroq tugagan hisoblanadi (ilova darhol ko'radi), texnik yopish esa ortidan davom etadi."""
        self.c = None
        self._power()
        self.idle.clear()
        c.update(phase="ended", outcome=outcome, ended=self.now(), reason=reason or OUTCOME_TEXT.get(outcome, ""), source=None)
        self.last = c

    async def hangup(self):
        """Har qanday bosqichda ishlaydi: rad etish, bekor qilish yoki tugatish."""
        c = self.c
        if not c:
            await self.stop_preview()
            return
        if c["phase"] == "active":
            await self._end_active(c, "done")
            return
        outcome = "rejected" if c["phase"] == "incoming" else "cancelled"
        self._close(c, outcome)  # shu ondan boshlab _connect natijasi e'tiborsiz qoladi
        try:
            # play() suhbat qulfini ushlab turadi, leave_call kutib qoladi: Telegram'ga rad javobini o'zimiz beramiz
            await asyncio.wait_for(self.hooks.discard(c["peer"]), 8)
        except Exception as e:  # noqa: BLE001
            print("discard:", repr(e))
        await self._cancel_dial()
        await self.hooks.cleanup(c["peer"])
        await self._finish(c, outcome)

    async def _cancel_dial(self):
        task, self.dial_task = self.dial_task, None
        if task is not None and not task.done() and task is not asyncio.current_task():
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)

    async def _end_active(self, c, outcome, leave=True, reason=""):
        if self.c is not c:
            return
        self._close(c, outcome, reason)
        if c["mode"] == "ai":
            await self.hooks.ai_stop()
        if leave:
            try:
                await asyncio.wait_for(self.calls.leave_call(c["peer"]), 8)
            except Exception as e:  # noqa: BLE001
                print("leave_call:", repr(e))
        await self.hooks.cleanup(c["peer"])
        await self._finish(c, outcome)

    def mark_dropped(self, uid):
        """Aloqaning o'zi uzildi (tarmoq): ortidan keladigan «tugadi» xabari oddiy tugash deb yozilmaydi."""
        self.dropped[int(uid)] = self.now()

    async def link_lost(self, uid):
        """Kutubxona Telegram'ga xabar berib bo'lgan: bizdagi holat ham darhol yopiladi (aks holda «ulangan» bo'lib qolardi)."""
        c = self.c
        if c and c["phase"] == "active" and int(uid) == c["peer"]:
            await self._end_active(c, "lost", leave=False)

    async def on_left(self, uid):
        """Telegram: suhbatdosh tugatdi, rad etdi yoki jiringlash to'xtadi."""
        c = self.c
        if not c or int(uid) != c["peer"]:
            return
        if c["phase"] == "active":
            if self.dropped.pop(c["peer"], 0) >= c["connected"]:
                await self._end_active(c, "lost", leave=False)
            else:
                await self._end_active(c, "done", leave=False, reason="Suhbatdosh qo'ng'iroqni tugatdi")
        elif c["phase"] == "incoming":
            self._close(c, "missed")
            await self.hooks.cleanup(c["peer"])
            await self._finish(c, "missed")
        else:
            await asyncio.sleep(0.4)  # play() aniq sababni (band / rad etdi) o'zi aytishi uchun
            if self.c is c and c["phase"] != "active":
                outcome = "declined" if c["direction"] == "out" else "missed"
                self._close(c, outcome)
                await self._cancel_dial()
                await self.hooks.cleanup(c["peer"])
                await self._finish(c, outcome)

    async def _finish(self, c, outcome, kind=""):
        try:
            if self.preview is None and self.c is None:
                await self.pump.stop()
                await self.local.close()
            await self.remote.close()
        finally:
            self.idle.set()
        self._log(c)
        self._wake()
        seconds = max(0, int(c["ended"] - c["connected"])) if c["connected"] else 0
        print(f"qo'ng'iroq yopildi: {c['direction']}/{c['mode']}, {outcome}, {seconds} s, sabab: {c['reason']}")
        fields = dict(user_id=c["peer"], name=c["name"], incoming=c["direction"] == "in", mode=c["mode"], outcome=outcome, seconds=seconds)
        if c["connected"]:
            self.hooks.notify("ended", **fields)
        elif outcome == "missed":
            self.hooks.notify("missed", **fields)
        elif outcome in ("failed", "busy", "declined", "unanswered") or (outcome == "cancelled" and c["mode"] == "ai"):
            text = c["reason"]
            self.hooks.notify("error", text, "unanswered" if outcome != "failed" else (kind or "other"), **fields)

    # ---- suhbat davomidagi boshqaruv ----
    def _active(self, human=False):
        c = self.c
        if not c or c["phase"] != "active":
            raise DeskError("Hozir ulangan qo'ng'iroq yo'q.", 409, "state")
        if human and c["mode"] != "human":
            raise DeskError("Buning uchun avval qo'ng'iroqni o'zingizga oling.", 409, "state")
        return c

    async def mute(self, on):
        c = self.c
        if not c:
            raise DeskError("Hozir qo'ng'iroq yo'q.", 409, "state")
        on = bool(on)
        if c["phase"] == "active":
            c = self._active(human=True)
            await (self.calls.mute if on else self.calls.unmute)(c["peer"])
        c["muted"] = on

    async def deafen(self, on):
        c = self._active(human=True)
        c["deaf"] = bool(on)
        await self.calls.record(c["peer"], self._human_record(c))

    async def set_devices(self, mic=None, speaker=None):
        c = self._active(human=True)
        if mic is not None and mic != c["mic"]:
            c["mic"] = str(mic)[:200]
            await self.calls.play(c["peer"], self._human_stream(c))
            if c["muted"]:
                await self.calls.mute(c["peer"])
        if speaker is not None and speaker != c["speaker"]:
            c["speaker"] = str(speaker)[:200]
            await self.calls.record(c["peer"], self._human_record(c))

    async def set_video(self, source=None, quality=None):
        """Kamera / ekran / faylni yoqadi yoki o'chiradi (source=None)."""
        async with self.lock:
            c = self._active(human=True)
            try:
                source = clean_source(source) if source else None
            except VideoError as e:
                raise DeskError(str(e), 400, "device") from e
            quality = quality if quality in QUALITY else c["quality"]
            had, resized = bool(c["source"]), quality != c["quality"]
            c["quality"], c["source"], c["warning"] = quality, source, ""
            if source:
                c["video"] = c["used_video"] = True
                await self.pump.start(source, quality)
            else:
                await self.pump.stop()
                await self.local.close()
            if had != bool(source) or (source and resized):  # manba turi almashsa Telegram tomonini qayta sozlash shart emas
                await self.calls.play(c["peer"], self._human_stream(c))
                if c["muted"]:
                    await self.calls.mute(c["peer"])

    async def switch(self, mode, purpose=""):
        """Suhbatni uzmasdan agentga topshirish yoki o'zingizga olish."""
        async with self.lock:
            c = self._active()
            mode = "ai" if mode == "ai" else "human"
            if mode == c["mode"]:
                return
            uid = c["peer"]
            if mode == "ai":
                await self.pump.stop()
                await self.local.close()
                await self.remote.close()
                if c["muted"]:
                    await self.calls.unmute(uid)
                c.update(mode="ai", used_ai=True, handover=True, source=None, muted=False, deaf=False, purpose=str(purpose or c["purpose"])[:600])
                await self.calls.play(uid, self.hooks.ai_stream())
                self.hooks.notify("ended", user_id=uid, name=c["name"], incoming=c["direction"] == "in", mode="human", handover=True)
                await self.hooks.ai_attach(dict(c))
            else:
                await self.hooks.ai_stop()
                self.hooks.notify("ended", user_id=uid, name=c["name"], incoming=c["direction"] == "in", mode="ai", handover=True)
                c.update(mode="human", purpose="")
                await self.calls.play(uid, self._human_stream(c))
                await self._attach(c)

    # ---- qo'ng'iroqdan oldingi tekshiruv ----
    async def start_preview(self, source=None, mic="", quality="sd"):
        if self.c:
            raise DeskError("Tekshiruv qo'ng'iroq paytida ishlamaydi.", 409, "busy")
        await self.stop_preview()
        try:
            source = clean_source(source) if source else None
            self.preview = {"source": source, "mic": mic, "error": ""}
            self._power()
            self.polled_at = time.monotonic()
            if source:
                await self.pump.start(source, quality)
            if mic:
                await self.meter.start(clean_device_name(str(mic)))
        except VideoError as e:
            await self.stop_preview()
            raise DeskError(str(e), 400, "device") from e
        self._spawn(self._preview_guard(self.preview))

    async def _preview_guard(self, mine):
        while self.preview is mine:
            await asyncio.sleep(2)
            if self.preview is mine and time.monotonic() - self.polled_at > PREVIEW_IDLE_S:
                await self.stop_preview()

    async def stop_preview(self):
        if self.preview is None:
            return
        self.preview = None
        self._power()
        await self.pump.stop()
        await self.local.close()
        await self.meter.stop()

    # ---- jurnal va izohlar ----
    def read_log(self):
        try:
            rows = json.loads(self.log_file.read_text(encoding="utf-8"))
            return rows if isinstance(rows, list) else []
        except (OSError, ValueError):
            return []

    def _write_log(self, rows):
        try:
            self.log_file.parent.mkdir(parents=True, exist_ok=True)
            tmp = self.log_file.with_suffix(".tmp")
            tmp.write_text(json.dumps(rows[-LOG_MAX:], ensure_ascii=False), encoding="utf-8")
            os.replace(tmp, self.log_file)
        except OSError as e:
            print("qo'ng'iroq jurnali saqlanmadi:", e)

    def _log(self, c):
        row = {k: c.get(k) for k in ("id", "peer", "name", "mode", "direction", "started", "connected", "ended", "outcome", "note", "used_ai", "used_video")}
        row["reason"] = c.get("reason", "")
        self._write_log([x for x in self.read_log() if x.get("id") != row["id"]] + [row])

    def note(self, call_id, text):
        text = str(text or "").strip()[:2000]
        for c in (self.c, self.last):
            if c and c["id"] == call_id:
                c["note"] = text
                if c is self.c:
                    return
        rows = self.read_log()
        row = next((x for x in rows if x.get("id") == call_id), None)
        if row is None:
            raise DeskError("Bu qo'ng'iroq jurnalda topilmadi.", 404, "state")
        row["note"] = text
        self._write_log(rows)


def public_source(source):
    if not source:
        return None
    if source["kind"] == "file":
        return {"kind": "file", "name": Path(source["path"]).name}
    return {k: v for k, v in source.items() if k in ("kind", "name")}


def clean_source(source):
    """Ilovadan kelgan manbani tekshiradi (faqat ma'lum turlar)."""
    from video import source_candidates
    if not isinstance(source, dict):
        raise VideoError("Video manbasi noto'g'ri.")
    kind = str(source.get("kind") or "")
    out = {"kind": kind}
    if kind == "camera":
        out["name"] = str(source.get("name") or "")[:200]
    elif kind == "file":
        out["path"] = str(source.get("path") or "")[:1000]
    elif kind == "test" and not os.environ.get("CALL_TEST_SOURCE"):
        raise VideoError("Video manbasi noma'lum.")
    source_candidates(out, "sd")
    return out


class TgHooks:
    """CallDesk ning py-tgcalls ga bog'langan qismi. ai_* va notify sidecar.py dan keladi."""

    def __init__(self, calls, notify, explain, ai_stream, ai_attach, ai_stop):
        from types import SimpleNamespace

        from ntgcalls import NTgCalls
        from pytgcalls.media_devices.input_device import InputDevice
        from pytgcalls.media_devices.speaker_device import SpeakerDevice
        from pytgcalls.types import CallConfig, Device, ExternalMedia, Frame, MediaStream, RecordStream
        from pytgcalls.types.raw import VideoParameters
        self.calls, self.notify, self.explain = calls, notify, explain
        self.ai_stream, self.ai_attach, self.ai_stop = ai_stream, ai_attach, ai_stop
        self.on_drop = self.on_dropped = None
        self._watch_link()
        self._list, self._frame, self._camera = NTgCalls.get_media_devices, Frame, Device.CAMERA
        self.types = SimpleNamespace(CallConfig=CallConfig, ExternalMedia=ExternalMedia, MediaStream=MediaStream, RecordStream=RecordStream,
                                     InputDevice=InputDevice, SpeakerDevice=SpeakerDevice, VideoParameters=VideoParameters)

    def _watch_link(self):
        """Kutubxona aloqa uzilganini aytmaydi, faqat qo'ng'iroqni yopadi: holatni undan oldin o'zimiz ko'ramiz."""
        from ntgcalls import ConnectionState
        original = self.calls._handle_connection_changed

        async def changed(uid, net):
            lost = self.on_drop and net.state in (ConnectionState.FAILED, ConnectionState.TIMEOUT)
            if lost:
                self.on_drop(uid)
            try:
                await original(uid, net)
            finally:
                if lost:
                    await self.on_dropped(uid)
        self.calls._handle_connection_changed = changed

    def devices(self):
        return self._list()

    async def send_video(self, uid, data, w, h):
        await self.calls.send_frame(uid, self._camera, data, self._frame.Info(int(time.time() * 1000), w, h))

    async def emojis(self, uid):
        return await self.calls._binding.get_emojis_fingerprint(uid)

    async def alive(self, uid):
        return uid in await self.calls._binding.calls()

    async def discard(self, uid):
        """Rad javobi. Terish so'rovi hali Telegram'dan qaytmagan bo'lsa, u kelguncha biroz kutamiz (aks holda telefon jiringlab qoladi)."""
        for _ in range(30):
            if await self.calls._app.get_input_call(uid) is not None:
                await self.calls._app.discard_call(uid, False)
                return
            await asyncio.sleep(0.1)

    async def cleanup(self, uid):
        """py-tgcalls xatodan keyin p2p holatini tozalamaydi: eski g_a_hash qolsa, keyingi chiquvchi urinish «kiruvchi» deb
        qabul qilinadi va Telegram DH_G_A_HASH_INVALID qaytaradi. Shuning uchun har urinishdan oldin va keyin tozalaymiz."""
        self.calls._p2p_configs.pop(uid, None)
        for step in (lambda: self.calls._binding.stop(uid), lambda: self.calls._clear_cache(uid)):
            try:
                res = step()
                if asyncio.iscoroutine(res) or asyncio.isfuture(res):
                    await res
            except Exception:  # noqa: BLE001
                pass


def merge_history(remote, local):
    """Telegram'dagi qo'ng'iroqlar tarixi + bizdagi jurnal (rejim, izoh). Mos kelganlari birlashtiriladi."""
    used, out = set(), []
    for r in remote:
        best = None
        for i, x in enumerate(local):
            if i in used or int(x.get("peer") or 0) != int(r["peer"]) or (x.get("direction") == "out") != bool(r["out"]):
                continue
            # Telegram xabari qo'ng'iroq boshida yoki tugashida belgilanadi: ikkalasiga ham yaqinligini ko'ramiz
            gap = min(abs(float(x.get("started") or 0) - r["date"]), abs(float(x.get("ended") or 0) - r["date"]))
            if gap <= 90 and (best is None or gap < best[0]):
                best = (gap, i)
        row = dict(r)
        if best:
            used.add(best[1])
            x = local[best[1]]
            row.update(log_id=x.get("id"), mode=x.get("mode"), used_ai=bool(x.get("used_ai")), note=x.get("note") or "")
            if x.get("outcome") == "lost" and row.get("outcome") == "done":
                row["outcome"] = "lost"
        out.append(row)
    return out
