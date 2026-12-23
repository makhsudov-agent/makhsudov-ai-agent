"""
Qo'ng'iroq uchun video quvurlari (ffmpeg orqali, qo'shimcha Python kutubxonasisiz).

  VideoPump    kamera / ekran / rasm yoki video fayl -> xom yuv420p kadrlar (py-tgcalls ga tashqi manba sifatida beriladi)
  JpegEncoder  xom yuv420p kadr -> JPEG (ilova oynasida ko'rsatish uchun; suhbatdosh va o'zimizning tasvir)
  MicMeter     mikrofon balandligi (qo'ng'iroqdan oldingi tekshiruv)

Hech narsa diskka yozilmaydi: kadrlar faqat xotirada turadi va oxirgisi saqlanadi.
"""
import asyncio
import os
import re
import shutil
import subprocess
import time
from pathlib import Path

import power

NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0) if os.name == "nt" else 0

# nomi: (en, bo'y, kadr/s). Barchasi 16:9 va juft o'lcham (yuv420p talabi)
QUALITY = {"sd": (640, 360, 24), "hd": (960, 540, 24), "fhd": (1280, 720, 24)}
IMAGE_EXT = {".jpg", ".jpeg", ".png", ".webp", ".bmp"}
VIDEO_EXT = {".mp4", ".mov", ".mkv", ".webm", ".avi", ".m4v"}

SOI, EOI = b"\xff\xd8", b"\xff\xd9"


class VideoError(Exception):
    pass


def explain_ffmpeg(text, kind="camera"):
    """ffmpeg xatosini oddiy o'zbekcha gapga aylantiradi."""
    low = (text or "").lower()
    if "could not run graph" in low or "already in use" in low or "device or resource busy" in low or "i/o error" in low:
        return "Kamera band: uni boshqa dastur ishlatyapti (Zoom, brauzer...). O'sha dasturni yoping."
    if "access" in low and "denied" in low or "permission" in low:
        return "Windows kameraga ruxsat bermadi. Sozlamalar → Maxfiylik → Kamera bo'limida ruxsatni yoqing."
    if "could not find video device" in low or "no such device" in low or "could not enumerate" in low:
        return "Tanlangan kamera topilmadi. Uni qayta ulang yoki boshqasini tanlang."
    if kind == "screen":
        return "Ekranni olib bo'lmadi. Kompyuter qulflanmaganini tekshiring."
    if kind == "file":
        return "Faylni ochib bo'lmadi: u buzilgan yoki formati mos emas."
    return "Kameradan tasvir kelmadi. Kamera qopqog'i va ulanishini tekshiring."


def source_candidates(source, quality, platform=None):
    """Manba uchun ffmpeg kirish argumentlari (birinchisi ishlamasa keyingisi sinaladi)."""
    platform = platform or os.name
    w, h, fps = QUALITY.get(quality, QUALITY["sd"])
    kind = (source or {}).get("kind")
    if kind == "camera":
        name = str(source.get("name") or "").strip()
        if not name or '"' in name or "\n" in name:
            raise VideoError("Kamera tanlanmagan.")
        if platform != "nt":
            raise VideoError("Kamera hozircha faqat Windows'da ishlaydi.")
        base = ["-f", "dshow", "-rtbufsize", "128M"]
        # Ko'p kameralar 720p ni 30 kadrda beradi; bo'lmasa kameraning o'z standart rejimi olinadi
        return [base + ["-video_size", "1280x720", "-framerate", "30", "-i", f"video={name}"],
                base + ["-video_size", "640x480", "-framerate", "30", "-i", f"video={name}"],
                base + ["-i", f"video={name}"]]
    if kind == "screen":
        if platform != "nt":
            raise VideoError("Ekran ulashish hozircha faqat Windows'da ishlaydi.")
        return [["-f", "gdigrab", "-framerate", str(min(fps, 15)), "-draw_mouse", "1", "-i", "desktop"]]
    if kind == "file":
        path = Path(str(source.get("path") or ""))
        ext = path.suffix.lower()
        if ext not in IMAGE_EXT | VIDEO_EXT or not path.is_file():
            raise VideoError("Rasm yoki video fayl topilmadi (jpg, png, webp, mp4, mov, mkv, webm).")
        if ext in IMAGE_EXT:
            return [["-loop", "1", "-framerate", "5", "-re", "-i", str(path)]]
        return [["-re", "-stream_loop", "-1", "-i", str(path)]]
    if kind == "test":  # faqat sinovlar uchun: sun'iy rangli tasvir
        return [["-re", "-f", "lavfi", "-i", f"testsrc=size={w}x{h}:rate={fps}"]]
    raise VideoError("Video manbasi noma'lum.")


def is_shim(program):
    """Chocolatey/Scoop «ffmpeg.exe» i kichik ishga tushirgich: haqiqiy ffmpeg uning ichida alohida jarayon bo'lib yuradi."""
    try:
        return os.name == "nt" and os.path.getsize(shutil.which(str(program)) or str(program)) < 1024 * 1024
    except OSError:
        return False


async def spawn(ffmpeg, args, stdin=False):
    try:
        proc = await asyncio.create_subprocess_exec(
            ffmpeg, "-hide_banner", "-loglevel", "error", *([] if stdin else ["-nostdin"]), *args,
            stdin=asyncio.subprocess.PIPE if stdin else asyncio.subprocess.DEVNULL,
            stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE,
            limit=4 * 1024 * 1024, creationflags=NO_WINDOW)
        proc.tree = is_shim(ffmpeg)
        power.boost_child(proc.pid)
        return proc
    except (FileNotFoundError, PermissionError) as e:
        raise VideoError("ffmpeg topilmadi. Sozlash bo'limidan «Vositalar»ni o'rnating.") from e


async def kill(proc):
    if proc is None:
        return
    if proc.returncode is None and getattr(proc, "tree", False):
        # Faqat ishga tushirgich o'chsa, ichidagi ffmpeg kamera yoki faylni band qilib qolaverardi
        try:
            killer = await asyncio.create_subprocess_exec("taskkill", "/T", "/F", "/PID", str(proc.pid), stdout=asyncio.subprocess.DEVNULL,
                                                          stderr=asyncio.subprocess.DEVNULL, creationflags=NO_WINDOW)
            await asyncio.wait_for(killer.wait(), 4)
        except (asyncio.TimeoutError, OSError):
            pass
    if proc.returncode is None:
        try:
            proc.kill()
        except (ProcessLookupError, OSError):
            pass
    try:
        await asyncio.wait_for(proc.wait(), 5)
    except (asyncio.TimeoutError, ProcessLookupError):
        pass


async def _tail(stream, keep):
    """stderr to'lib qolmasin: o'qib boramiz, oxirgi qatorlari xato izohi uchun saqlanadi."""
    try:
        while True:
            chunk = await stream.read(2048)
            if not chunk:
                return
            keep.append(chunk)
            del keep[:-8]
    except (asyncio.CancelledError, OSError):
        return


class VideoPump:
    """Bitta video manbasi. on_frame(bytes, w, h) har kadrda chaqiriladi."""

    def __init__(self, ffmpeg, on_frame, on_error=None, first_frame_s=7.0):
        self.ffmpeg, self.on_frame, self.on_error = ffmpeg, on_frame, on_error
        self.first_frame_s = first_frame_s
        self.proc = None
        self.task = None
        self.source = None
        self.size = (0, 0)
        self.ready = asyncio.Event()

    async def start(self, source, quality="sd"):
        await self.stop()
        candidates = source_candidates(source, quality)
        self.source, self.ready = dict(source), asyncio.Event()
        self.size = QUALITY.get(quality, QUALITY["sd"])[:2]
        self.task = asyncio.create_task(self._run(candidates, quality, source.get("kind")))

    async def stop(self):
        task, self.task = self.task, None
        self.source = None
        if task is not None:
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)
        proc, self.proc = self.proc, None
        await kill(proc)

    async def _run(self, candidates, quality, kind):
        w, h, fps = QUALITY.get(quality, QUALITY["sd"])
        size = w * h * 3 // 2
        vf = (f"fps={fps},scale={w}:{h}:force_original_aspect_ratio=decrease:flags=fast_bilinear,"
              f"pad={w}:{h}:(ow-iw)/2:(oh-ih)/2,format=yuv420p")
        why = ""
        for args in candidates:
            err = []
            try:
                proc = self.proc = await spawn(self.ffmpeg, ["-fflags", "nobuffer", *args, "-an", "-vf", vf, "-f", "rawvideo", "-"])
            except VideoError as e:
                why = str(e)
                break
            drain = asyncio.create_task(_tail(proc.stderr, err))
            got = False
            try:
                while True:
                    data = await asyncio.wait_for(proc.stdout.readexactly(size), None if got else self.first_frame_s)
                    got = True
                    self.ready.set()
                    res = self.on_frame(data, w, h)
                    if asyncio.iscoroutine(res):
                        await res
            except (asyncio.IncompleteReadError, asyncio.TimeoutError):
                pass
            finally:
                await kill(proc)
                drain.cancel()
            why = explain_ffmpeg(b"".join(err).decode("utf-8", "ignore"), kind)
            if got:
                break  # ishlab turib uzildi (kamera sug'urildi): boshqa rejim yordam bermaydi
        if self.on_error:
            res = self.on_error(why or "Video manbasi to'xtadi.")
            if asyncio.iscoroutine(res):
                await res


def split_jpegs(buf):
    """Oqimdan to'liq JPEG larni ajratadi: ([jpeg...], qoldiq)."""
    out = []
    while True:
        a = buf.find(SOI)
        if a < 0:
            return out, b""
        b = buf.find(EOI, a + 2)
        if b < 0:
            return out, buf[a:]
        out.append(buf[a:b + 2])
        buf = buf[b + 2:]


ROTATE = {90: "transpose=1,", 180: "hflip,vflip,", 270: "transpose=2,"}


def rotation_degrees(value):
    """ntgcalls VideoRotation (enum yoki son) -> 0/90/180/270."""
    if isinstance(value, (int, float)):
        deg = int(value)
    else:
        m = re.search(r"(\d+)$", str(getattr(value, "name", value) or ""))
        deg = int(m.group(1)) if m else 0
    return deg if deg in (0, 90, 180, 270) else 0


class JpegEncoder:
    """Oxirgi kadrni JPEG qilib ushlab turadi. Ulgurmasa kadr tashlanadi (kechikish yig'ilmaydi)."""

    def __init__(self, ffmpeg, max_side=960, fps=14, quality=5, on_update=None):
        self.ffmpeg, self.max_side, self.min_gap, self.q = ffmpeg, max_side, 1.0 / fps, quality
        self.on_update = on_update
        self.key = None
        self.proc = None
        self.tasks = []
        self.jpeg = b""
        self.seq = 0
        self.at = 0.0
        self.dim = (0, 0)
        self.fed_at = 0.0
        self.frames = 0
        self.failed = ""
        self._lock = asyncio.Lock()

    async def feed(self, data, w, h, rotation=0):
        now = time.monotonic()
        self.frames += 1
        if self.failed or w <= 0 or h <= 0 or len(data) < w * h * 3 // 2 or now - self.fed_at < self.min_gap:
            return
        if self._lock.locked():
            return
        self.fed_at = now
        async with self._lock:
            key = (w, h, rotation_degrees(rotation))
            if key != self.key or self.proc is None or self.proc.returncode is not None:
                try:
                    await self._restart(key)
                except VideoError as e:
                    self.failed = str(e)
                    return
            size = w * h * 3 // 2
            pipe = self.proc.stdin
            if pipe.is_closing() or pipe.transport.get_write_buffer_size() > size:
                return
            pipe.write(data[:size])

    async def _restart(self, key):
        await self._close_proc()
        w, h, rot = key
        scale = min(1.0, self.max_side / max(w, h))
        ow, oh = max(2, int(w * scale) // 2 * 2), max(2, int(h * scale) // 2 * 2)
        self.dim = (oh, ow) if rot in (90, 270) else (ow, oh)
        vf = f"scale={ow}:{oh}:flags=fast_bilinear,{ROTATE.get(rot, '')}format=yuvj420p"
        self.proc = await spawn(self.ffmpeg, [
            "-fflags", "nobuffer", "-probesize", "32", "-analyzeduration", "0",
            "-f", "rawvideo", "-pix_fmt", "yuv420p", "-s", f"{w}x{h}", "-r", "15", "-i", "pipe:0",
            "-an", "-vf", vf, "-threads", "1", "-c:v", "mjpeg", "-q:v", str(self.q),
            "-f", "image2pipe", "-flush_packets", "1", "pipe:1"], stdin=True)
        self.key = key
        self.tasks = [asyncio.create_task(self._read(self.proc)), asyncio.create_task(_tail(self.proc.stderr, []))]

    async def _read(self, proc):
        buf = b""
        while True:
            chunk = await proc.stdout.read(262144)
            if not chunk:
                return
            done, buf = split_jpegs(buf + chunk)
            if done:
                self.jpeg, self.at = done[-1], time.monotonic()
                self.seq += 1
                if self.on_update:
                    self.on_update()

    def fresh(self, within=2.5):
        return bool(self.jpeg) and time.monotonic() - self.at < within

    async def _close_proc(self):
        proc, self.proc, self.key = self.proc, None, None
        tasks, self.tasks = self.tasks, []
        for t in tasks:
            t.cancel()
        if tasks:
            await asyncio.gather(*tasks, return_exceptions=True)
        await kill(proc)

    async def close(self):
        async with self._lock:
            await self._close_proc()
            self.jpeg = b""
            self.failed = ""


class MicMeter:
    """Mikrofon balandligi 0..100. Ovoz saqlanmaydi, faqat daraja hisoblanadi."""

    def __init__(self, ffmpeg):
        self.ffmpeg = ffmpeg
        self.proc = None
        self.task = None
        self.level = 0
        self.error = ""

    async def start(self, name):
        await self.stop()
        self.error = ""
        if os.name != "nt" or not name:
            self.error = "Mikrofon tanlanmagan."
            return
        self.proc = await spawn(self.ffmpeg, ["-f", "dshow", "-audio_buffer_size", "50", "-i", f"audio={name}",
                                              "-ac", "1", "-ar", "8000", "-f", "s16le", "-"])
        self.task = asyncio.create_task(self._run(self.proc))

    async def _run(self, proc):
        drain = asyncio.create_task(_tail(proc.stderr, []))
        try:
            while True:
                pcm = await proc.stdout.readexactly(1600)  # 100 ms
                peak = max(abs(x) for x in memoryview(pcm).cast("h"))
                self.level = max(min(100, round((peak / 32768) ** 0.5 * 100)), int(self.level * 0.6))
        except asyncio.IncompleteReadError:
            self.level = 0
            self.error = "Mikrofon ochilmadi: Windows sozlamalarida mikrofonga ruxsatni tekshiring."
        finally:
            drain.cancel()

    async def stop(self):
        task, self.task = self.task, None
        if task is not None:
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)
        proc, self.proc = self.proc, None
        await kill(proc)
        self.level = 0
