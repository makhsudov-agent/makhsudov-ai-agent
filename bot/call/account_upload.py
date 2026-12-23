"""Fayl yuborish: albom, asl fayl nomi, haqiqiy o'lcham va davomiylik, foiz, bekor qilish va davom ettirish.

Yuborish fonda ketadi: UI `files_state` bilan foizni kuzatadi. Fayllar navbat bilan yuboriladi, tartib buzilmaydi.
Manba faqat tmp/relay papkasining bevosita ichidan olinadi; yuborilgach nusxa o'chiriladi.
"""
from __future__ import annotations

import asyncio
import mimetypes
import os
import random
import re
import secrets
import shutil
import tempfile
import time
from pathlib import Path

import voice_note
from plus_common import ToolError, flag, friendly
from video import VideoError, kill, spawn

UPLOAD_READ = frozenset({"files_state"})
UPLOAD_WRITE = frozenset({"files_send", "files_cancel", "files_retry"})
MAX_FILES = 50
MAX_BYTES = 2000 * 1024 * 1024
PHOTO_BYTES = 9 * 1024 * 1024
PART = 512 * 1024
BIG = 10 * 1024 * 1024
WORKERS = 4
CAPTION, CAPTION_PREMIUM = 1024, 2048
OWN = re.compile(r"^(desktop|studio|voice)-")
KINDS = {
    "photo": {".jpg", ".jpeg", ".png", ".webp", ".bmp"}, "video": {".mp4", ".mov", ".m4v"}, "gif": {".gif"},
    "music": {".mp3", ".m4a", ".flac", ".aac", ".wav", ".ogg", ".opus"},
}
MIMES = {".mp4": "video/mp4", ".m4v": "video/mp4", ".mov": "video/quicktime", ".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".flac": "audio/flac",
         ".ogg": "audio/ogg", ".opus": "audio/ogg", ".wav": "audio/wav", ".aac": "audio/aac", ".webp": "image/webp", ".gif": "image/gif", ".pdf": "application/pdf"}


def clean_name(value, source: Path) -> str:
    """Foydalanuvchi ko'rgan nom: yo'lsiz, boshqaruv belgilarisiz; kengaytma haqiqiy faylniki."""
    raw = re.sub(r"[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]", "", str(value or "")).replace("\\", "/").rsplit("/", 1)[-1]
    raw = re.sub(r'[<>:"|?*]', "_", raw).strip(" .")
    ext = source.suffix
    stem = raw[:-len(ext)] if ext and raw.lower().endswith(ext.lower()) else raw
    return (stem.strip(" .")[:120] or "fayl") + ext


def kind_of(name: str, as_file: bool) -> str:
    if as_file:
        return "file"
    ext = Path(name).suffix.lower()
    return next((kind for kind, exts in KINDS.items() if ext in exts), "file")


def split(items: list[dict]) -> list[list[dict]]:
    """Ketma-ket bir xil turdagilar bitta albom (10 tagacha): rasm+video, musiqa, hujjat. GIF doim alohida."""
    out: list[list[dict]] = []
    last = ""
    for item in items:
        family = "media" if item["kind"] in ("photo", "video") else item["kind"]
        if out and family == last and family != "gif" and len(out[-1]) < 10:
            out[-1].append(item)
        else:
            out.append([item])
        last = family
    return out


def parse_probe(text: str) -> dict:
    """ffmpeg -i chiqishidan davomiylik, o'lcham (burilish hisobga olingan), nom va ijrochi."""
    out = {"seconds": 0.0, "w": 0, "h": 0, "audio": bool(re.search(r"Stream #.*Audio:", text)), "title": "", "performer": ""}
    m = re.search(r"Duration: (\d+):(\d+):(\d+(?:\.\d+)?)", text)
    if m:
        out["seconds"] = int(m[1]) * 3600 + int(m[2]) * 60 + float(m[3])
    for line in text.splitlines():
        size = re.search(r"Stream #.*Video:.*?[ ,](\d{2,5})x(\d{2,5})", line)
        if size and "attached pic" not in line:
            out["w"], out["h"] = int(size[1]), int(size[2])
            break
    turn = re.search(r"rotation of (-?\d+(?:\.\d+)?)|^\s*rotate\s*:\s*(-?\d+)", text, re.M)
    if turn and round(abs(float(turn[1] or turn[2]))) % 180 == 90:
        out["w"], out["h"] = out["h"], out["w"]
    for key, tag in (("title", "title"), ("performer", "artist")):
        m = re.search(rf"^\s*{tag}\s*:\s*(.+?)\s*$", text, re.M | re.I)
        if m:
            out[key] = m[1][:120]
    return out


async def probe(path: Path) -> dict:
    proc = None
    try:
        proc = await spawn(os.environ.get("FFMPEG_BIN") or "ffmpeg", ["-loglevel", "info", "-i", str(path)])
        _, err = await asyncio.wait_for(proc.communicate(), 20)
        return parse_probe((err or b"").decode("utf-8", "replace"))
    except (asyncio.TimeoutError, OSError, ValueError, RuntimeError, VideoError):
        return parse_probe("")
    finally:
        if proc is not None and proc.returncode is None:
            await kill(proc)


async def picture(source: Path, target: Path, side: int, quality: int = 4) -> bool:
    """Birinchi kadr yoki muqova JPEG holida, uzun tomoni `side` dan oshmaydi."""
    box = f"scale='min({side},iw)':'min({side},ih)':force_original_aspect_ratio=decrease,format=yuvj420p"
    done = await voice_note.run(["-y", "-i", str(source), "-an", "-frames:v", "1", "-vf", box, "-q:v", str(quality), str(target)], 40)
    return done is not None and target.is_file() and target.stat().st_size > 0


class UploadMixin:
    @property
    def _uploads(self) -> dict:
        return self.__dict__.setdefault("uploads", {})

    def _relay(self) -> Path:
        relay = os.environ.get("ACCOUNT_RELAY_DIR")
        return (Path(relay) if relay else Path(self.base.data_dir or ".") / "tmp" / "relay").resolve()

    def _staged(self, value) -> Path:
        try:
            raw = Path(str(value or ""))
            real = raw.resolve(strict=True)
            good = not raw.is_symlink() and real.is_file() and real.parent == self._relay()
            size = real.stat().st_size if good else 0
        except (OSError, ValueError):
            good = False
        if not good:
            raise ToolError("Fayl topilmadi. Uni qaytadan tanlang.", kind="file")
        if not size:
            raise ToolError("Bo'sh faylni yuborib bo'lmaydi.", kind="file")
        if size > MAX_BYTES:
            raise ToolError("Bitta fayl 2 GB dan oshmasin.", kind="file")
        return real

    # ---------- buyruqlar ----------
    async def _files_send(self, peer, body):
        files = body.get("files")
        if not isinstance(files, list) or not files:
            raise ToolError("Fayl tanlanmagan.")
        if len(files) > MAX_FILES:
            raise ToolError(f"Bir martada {MAX_FILES} tagacha fayl yuboring.")
        names = body.get("names") if isinstance(body.get("names"), list) else []
        same = tuple(str(f) for f in files)
        for old in self._uploads.values():  # javob yo'lda yo'qolib so'rov takrorlansa, ikkinchi marta yuborilmaydi
            if old["same"] == same and old["state"] != "cancelled":
                return self._upload_view(old)
        as_file, items = flag(body.get("asFile")), []
        for i, value in enumerate(files):
            path = self._staged(value)
            name = clean_name(names[i] if i < len(names) else path.name, path)
            items.append({"path": path, "name": name, "size": path.stat().st_size, "kind": kind_of(name, as_file), "have": 0})
        if len({i["path"] for i in items}) != len(items):
            raise ToolError("Bitta fayl ikki marta tanlangan.")
        text, found = self._content(body) if str(body.get("text") or "").strip() else ("", [])
        length = len(text.encode("utf-16-le")) // 2
        if length > CAPTION and length > (CAPTION_PREMIUM if getattr(await self.client.get_me(), "premium", False) else CAPTION):
            raise ToolError(f"Izoh {CAPTION} belgidan uzun. Uni qisqartiring yoki alohida xabar qiling.")
        delivery = await self._delivery(peer, body)
        reply = await self._reply(body)
        rest = await self._reply({"thread": body.get("thread")})
        now = time.time()
        for key in [k for k, j in self._uploads.items() if j["at"] < now - 900 and j["state"] in ("done", "cancelled")]:
            self._uploads.pop(key)
        groups = [{"items": g, "random": [secrets.randbits(62) + 1 for _ in g], "sent": False} for g in split(items)]
        job = {"id": secrets.token_hex(8), "same": same, "at": now, "peer": await self.client.get_input_entity(peer), "chat": str(body.get("peer") or ""), "state": "queued",
               "error": "", "stop": False, "ids": [], "groups": groups, "text": text, "entities": found, "delivery": delivery, "reply": reply, "rest": rest,
               "spoiler": flag(body.get("spoiler")) and not as_file, "as_file": as_file, "scheduled": bool(delivery["schedule_date"])}
        self._uploads[job["id"]] = job
        self._begin(job)
        return self._upload_view(job)

    async def _files_state(self, _peer, _body):
        return {"jobs": [self._upload_view(j) for j in self._uploads.values() if j["state"] not in ("done", "cancelled") or time.time() - j["at"] < 900]}

    def _upload_job(self, body):
        job = self._uploads.get(str(body.get("job") or ""))
        if job is None:
            raise ToolError("Bu yuborish topilmadi.", 404)
        return job

    async def _files_cancel(self, _peer, body):
        """Yuborilgan qism qaytarilmaydi; qolgani to'xtaydi va nusxalari o'chadi."""
        job = self._upload_job(body)
        if job["state"] in ("done", "cancelled"):
            return self._upload_view(job)
        job["stop"] = True
        if job["state"] != "sending":  # Telegramga ketayotgan so'rov uzilmaydi: natijasi noma'lum qolmasin
            job["task"].cancel()
            await asyncio.gather(job["task"], return_exceptions=True)
            if job["state"] != "done":
                self._finish(job, "cancelled")
        return self._upload_view(job)

    async def _files_retry(self, _peer, body):
        job = self._upload_job(body)
        if job["state"] != "error":
            raise ToolError("Bu yuborishni qayta boshlab bo'lmaydi.")
        for group in job["groups"]:
            for item in group["items"] if not group["sent"] else ():
                self._staged(item["path"])
                item["have"] = 0
        job.update(state="queued", error="", stop=False, at=time.time())
        self._begin(job)
        return self._upload_view(job)

    @staticmethod
    def _upload_view(job):
        items = [i for g in job["groups"] for i in g["items"]]
        return {"job": job["id"], "chat": job["chat"], "state": job["state"], "error": job["error"], "count": len(items), "name": items[0]["name"],
                "sent": sum(len(g["items"]) for g in job["groups"] if g["sent"]), "total": sum(i["size"] for i in items), "have": sum(min(i["have"], i["size"]) for i in items),
                "ids": job["ids"], "scheduled": job["scheduled"]}

    # ---------- ish ----------
    def _begin(self, job):
        job["task"] = asyncio.get_running_loop().create_task(self._upload_run(job))

    @staticmethod
    def _forget_files(job):
        for item in (i for g in job["groups"] for i in g["items"]):
            if OWN.match(item["path"].name):
                item["path"].unlink(missing_ok=True)

    def _finish(self, job, state, error=""):
        job.update(state=state, error=error, at=time.time())
        if state != "error":
            try:
                self._forget_files(job)
            except OSError:
                pass  # fayl band: keyingi ishga tushishda tozalanadi

    async def _upload_run(self, job):
        lock = self.__dict__.setdefault("upload_lock", asyncio.Lock())
        folder = None
        try:
            async with lock:
                folder = Path(await asyncio.to_thread(tempfile.mkdtemp, prefix=".send-"))
                for n, group in enumerate(job["groups"]):
                    if group["sent"]:
                        continue
                    if job["stop"]:
                        return self._finish(job, "cancelled")
                    job["state"] = "upload"
                    await self._upload_group(job, group, folder, first=n == 0)
            self._finish(job, "done")
        except asyncio.CancelledError:
            self._finish(job, "cancelled")
        except ToolError as e:
            self._finish(job, "error", e.message)
        except Exception as e:  # noqa: BLE001  (sabab UI da tushunarli matn bo'lib chiqadi)
            lost = isinstance(e, (ConnectionError, OSError, asyncio.TimeoutError))
            self._finish(job, "error", friendly(e) or ("Internet uzildi. «Qayta» tugmasi qolgan joyidan davom ettiradi." if lost else "Fayl yuborilmadi."))
        finally:
            if folder is not None:
                shutil.rmtree(folder, ignore_errors=True)
            try:
                await self.base.stay_offline()
            except Exception:  # noqa: BLE001  (oflayn holat asosiy amal emas)
                pass

    async def _upload_group(self, job, group, folder, first):
        from telethon import utils
        from telethon.errors import RPCError
        from telethon.tl import types as t
        from telethon.tl.functions.messages import SendMediaRequest, SendMultiMediaRequest, UploadMediaRequest
        items, album, media = group["items"], len(group["items"]) > 1, []
        for item in items:
            one = await self._upload_media(job, item, folder)
            if album:  # albomga faqat Telegram qabul qilib bo'lgan media qo'shiladi
                got = await self.client(UploadMediaRequest(peer=job["peer"], media=one))
                hide = job["spoiler"] or None
                one = (t.InputMediaPhoto(id=utils.get_input_photo(got.photo), spoiler=hide) if getattr(got, "photo", None)
                       else t.InputMediaDocument(id=utils.get_input_document(got.document), spoiler=hide))
            media.append(one)
        if job["stop"]:
            raise asyncio.CancelledError
        at = 0 if items[0]["kind"] in ("photo", "video") else len(items) - 1  # hujjatlar izohi pastda, rasmlarniki umumiy
        caption = [(job["text"], job["entities"]) if first and i == at else ("", None) for i in range(len(items))]
        common = {"peer": job["peer"], "reply_to": job["reply"] if first else job["rest"], "clear_draft": first or None, **job["delivery"]}
        job["state"] = "sending"
        try:
            if album:
                rows = [t.InputSingleMedia(media=m, random_id=group["random"][i], message=caption[i][0], entities=caption[i][1] or None) for i, m in enumerate(media)]
                done = await self.client(SendMultiMediaRequest(multi_media=rows, **common))
            else:
                done = await self.client(SendMediaRequest(media=media[0], message=caption[0][0], entities=caption[0][1] or None, random_id=group["random"][0], **common))
        except RPCError as e:
            if "RANDOM_ID_DUPLICATE" not in str(getattr(e, "message", "")):
                raise
            done = None  # uzilishdan oldin yetib borgan ekan: ikkinchi nusxa ketmaydi
        group["sent"] = True
        single = getattr(done, "id", None)
        job["ids"] += [single] if single else [u.id for u in getattr(done, "updates", None) or [] if type(u).__name__ == "UpdateMessageID"]

    async def _upload_media(self, job, item, folder):
        from telethon.tl import types as t
        path, kind, ext, tag = item["path"], item["kind"], item["path"].suffix.lower(), secrets.token_hex(4)
        hide = job["spoiler"] or None
        if kind == "photo":
            info = await probe(path)
            w, h = info["w"], info["h"]
            if w and h and max(w, h) > 20 * min(w, h):
                kind = "file"  # Telegram juda uzun rasmni surat sifatida qabul qilmaydi
            else:
                source = path
                if ext not in (".jpg", ".jpeg", ".png") or item["size"] > PHOTO_BYTES or w + h > 10000:
                    source = folder / f"{tag}.jpg"
                    if not await picture(path, source, 2560, 2):
                        source, kind = path, "file"
                if kind == "photo":
                    return t.InputMediaUploadedPhoto(file=await self._upload_bytes(job, item, source, f"{Path(item['name']).stem}{source.suffix}"), spoiler=hide)
        attributes = [t.DocumentAttributeFilename(item["name"])]
        silent = False
        info = await probe(path) if kind in ("video", "music", "gif") else {}
        if kind == "video":
            if info["w"] and info["h"]:
                attributes.append(t.DocumentAttributeVideo(duration=info["seconds"], w=info["w"], h=info["h"], supports_streaming=True))
                silent = not info["audio"]  # ovozsiz video GIF ga aylanib qolmasin
            else:
                kind = "file"
        elif kind == "music" and info["audio"]:
            attributes.append(t.DocumentAttributeAudio(duration=round(info["seconds"]), title=info["title"] or None, performer=info["performer"] or None))
        elif kind == "gif":
            attributes.append(t.DocumentAttributeAnimated())
            if info["w"] and info["h"]:
                attributes.append(t.DocumentAttributeImageSize(w=info["w"], h=info["h"]))
        thumb = None
        if kind in ("video", "music", "gif") or ext in KINDS["photo"] | KINDS["video"]:
            small = folder / f"{tag}-t.jpg"
            if await picture(path, small, 320):
                thumb = await self.client.upload_file(str(small), file_name="thumb.jpg")
        mime = MIMES.get(ext) or mimetypes.guess_type(item["name"])[0] or "application/octet-stream"
        return t.InputMediaUploadedDocument(file=await self._upload_bytes(job, item, path, item["name"]), mime_type=mime, attributes=attributes, thumb=thumb,
                                            nosound_video=silent or None, force_file=(kind == "file") or None, spoiler=hide if kind in ("video", "gif") else None)

    async def _upload_bytes(self, job, item, source: Path, name: str):
        """Katta fayl bir necha bo'lakda parallel ketadi; uzilgan bo'lak qayta yuboriladi."""
        from telethon.tl.functions.upload import SaveBigFilePartRequest
        from telethon.tl.types import InputFileBig
        size = source.stat().st_size

        def moved(have):
            item["have"] = int(have / size * item["size"])

        if size <= BIG:
            handle = await self.client.upload_file(str(source), file_name=name, progress_callback=lambda have, _total: moved(have))
            item["have"] = item["size"]
            return handle
        number, parts, sent = random.randrange(1, 2**62), -(-size // PART), 0
        queue = iter(range(parts))
        with open(source, "rb") as f:
            async def worker():
                nonlocal sent
                for index in queue:
                    f.seek(index * PART)
                    data = f.read(PART)
                    for attempt in range(6):
                        try:
                            if not await self.client(SaveBigFilePartRequest(number, index, parts, data)):
                                raise ConnectionError("bo'lak qabul qilinmadi")
                            break
                        except (ConnectionError, asyncio.TimeoutError):
                            if attempt == 5:
                                raise
                            await asyncio.sleep(2 ** attempt)
                    sent += len(data)
                    moved(sent)

            tasks = [asyncio.ensure_future(worker()) for _ in range(WORKERS)]
            try:
                await asyncio.gather(*tasks)
            finally:
                for task in tasks:
                    task.cancel()
                await asyncio.gather(*tasks, return_exceptions=True)
        return InputFileBig(number, parts, name)
