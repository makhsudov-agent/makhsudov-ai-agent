"""Media ko'rish oynasi va pleyer uchun: katta faylni bo'laklab lokal keshga yuklash (yuklanayotganda ham ko'riladi),
kesh hajmi, barcha chatlardan qidirish va bir nechta suhbatga forward.

UI ga fayl yo'li berilmaydi: faqat kalit (nom). Himoyalangan (TTL, bir martalik, noforwards) media keshga tushmaydi.
"""
from __future__ import annotations

import asyncio
import hashlib
import json
import mimetypes
import os
import random
import re
import shutil
import time
from pathlib import Path
from typing import Any

from live_actions import _protected_message
from account_cloud import resume_at, size_of
from plus_common import ToolError, card, flag, friendly, ids, stamp, text_arg, whole

VIEW_READ = frozenset({"media_open", "media_stop", "cache_info", "search_all"})
VIEW_WRITE = frozenset({"cache_clear", "cache_limit", "forward_to"})
GB = 1024 ** 3
CACHE_CHOICES = (3, 10, 25, 50, 100, 250)  # GB
CACHE_DEFAULT = 10
KEY = re.compile(r"^[0-9a-f]{32}$")
SEARCH_FILTERS = {
    "all": "InputMessagesFilterEmpty", "media": "InputMessagesFilterPhotoVideo", "file": "InputMessagesFilterDocument",
    "link": "InputMessagesFilterUrl", "music": "InputMessagesFilterMusic", "voice": "InputMessagesFilterVoice",
}


def cache_dir(data_dir) -> Path:
    relay = os.environ.get("ACCOUNT_RELAY_DIR")
    base = Path(relay).parent if relay else Path(data_dir or ".") / "tmp"
    return base / "account-media"


class ViewerMixin:
    def _cache(self) -> Path:
        folder = cache_dir(self.base.data_dir)
        folder.mkdir(parents=True, exist_ok=True)
        return folder

    @staticmethod
    def _meta(folder: Path, key: str) -> dict | None:
        try:
            meta = json.loads((folder / f"{key}.json").read_text(encoding="utf-8"))
            return meta if isinstance(meta, dict) else None
        except (OSError, ValueError):
            return None

    def _state(self, folder: Path, key: str, meta: dict) -> dict:
        part = folder / f"{key}.bin"
        have = part.stat().st_size if part.is_file() else 0
        job = self.jobs.get(key)
        error = job["error"] if job else ""
        return {"key": key, "size": meta["size"], "have": min(have, meta["size"]), "done": have >= meta["size"], "error": error,
                "mime": meta["mime"], "name": meta["name"], "active": bool(job and not job["task"].done())}

    async def _media_open(self, peer, body):
        """Yuklashni boshlaydi yoki holatini qaytaradi: qayta chaqirish xavfsiz (uzilsa kelgan joyidan davom etadi)."""
        folder = self._cache()
        known = str(body.get("key") or "")
        if KEY.match(known) and known in self.jobs:
            meta = self._meta(folder, known)
            if meta:
                return self._state(folder, known, meta)
        message = await self._message(peer, body)
        if _protected_message(message):
            raise ToolError("Himoyalangan media ko'rsatilmaydi va saqlanmaydi.", 403, "privacy")
        if not getattr(message, "media", None) or not size_of(message):
            raise ToolError("Bu xabarda ochiladigan media yo'q.", 404, "media")
        sources = await self._sources(peer, message)
        size = sum(size_of(m) for m in sources)
        name, mime = self.ghost._media_name(message), self.ghost._media_mime(message)
        if len(sources) > 1:  # bo'lingan fayl: asl nomi va turi bilan bitta fayl bo'lib ochiladi
            name = re.sub(r"\.\d{3,4}$", "", name)
            mime = mimetypes.guess_type(name)[0] or "application/octet-stream"
        key = self._media_key(message if len(sources) == 1 else sources[0], size)
        meta = {"size": size, "mime": mime, "name": name}
        (folder / f"{key}.json").write_text(json.dumps(meta, ensure_ascii=False), encoding="utf-8")
        part = folder / f"{key}.bin"
        have = part.stat().st_size if part.is_file() else 0
        if have > size:
            part.unlink()
            have = 0
        job = self.jobs.get(key)
        if have < size and shutil.disk_usage(folder).free + have < size + GB:
            raise ToolError("Diskda joy yetmaydi: joy bo'shating yoki faylni boshqa diskka saqlang.", 413, "file")
        if have < size and (job is None or job["task"].done()):
            part.touch()
            job = {"error": "", "at": time.time()}
            job["task"] = asyncio.ensure_future(self._pull(peer, sources, part, size, job))
            self.jobs[key] = job
        elif have >= size:
            os.utime(part)
        self._trim(folder, key)
        return self._state(folder, key, meta)

    @staticmethod
    def _media_key(message, size: int) -> str:
        source = getattr(message, "document", None) or getattr(message, "photo", None)
        return hashlib.sha256(f"{getattr(source, 'id', 0)}:{size}:{getattr(source, 'access_hash', 0)}".encode()).hexdigest()[:32]

    async def _pull(self, peer, sources, part: Path, size: int, job: dict):
        """Bir necha ulanishdan parallel yuklaydi; fayl doim boshidan uzluksiz o'sadi, shuning uchun yuklanayotganda ham ochiladi."""
        try:
            for attempt in range(3):
                offset = resume_at(part.stat().st_size, [size_of(m) for m in sources])
                try:
                    with part.open("r+b", buffering=0) as out:
                        out.seek(offset)
                        out.truncate()
                        def write_chunk(data):
                            if out.tell() + len(data) > size:
                                raise ToolError("Fayl e’lon qilingan hajmdan katta.", 413, "file")
                            return out.write(data)
                        await self._fetch(peer, sources, offset, write_chunk)
                    if part.stat().st_size >= size:
                        return
                    raise ConnectionError("fayl to'liq kelmadi")
                except (ConnectionError, TimeoutError, OSError):
                    if attempt == 2:
                        raise
                    await asyncio.sleep(1.5 * (attempt + 1))
        except asyncio.CancelledError:
            raise
        except ToolError as e:
            try: part.unlink(missing_ok=True)
            except OSError: pass
            job["error"] = str(e)
        except Exception as e:  # noqa: BLE001  (sabab UI ga holat bilan boradi)
            job["error"] = "Yuklab bo'lmadi. Internetni tekshirib, qayta oching."
            print("media yuklanmadi:", type(e).__name__)

    async def _media_stop(self, _peer, body):
        key = str(body.get("key") or "")
        job = self.jobs.pop(key, None) if KEY.match(key) else None
        if job and not job["task"].done():
            job["task"].cancel()
        return {"stopped": bool(job)}

    def _files(self, folder: Path):
        rows = []
        for part in folder.glob("*.bin"):
            try:
                info = part.stat()
                rows.append((info.st_mtime, info.st_size, part))
            except OSError:
                continue
        return sorted(rows, key=lambda row: row[0])

    def _busy(self, key):
        job = self.jobs.get(key)
        return bool(job and not job["task"].done())

    @staticmethod
    def _drop(part: Path) -> bool:
        try:
            part.unlink()
            part.with_suffix(".json").unlink(missing_ok=True)
            return True
        except OSError:  # hozir o'ynalayotgan fayl Windowsda band
            return False

    def _trim(self, folder: Path, keep: str):
        rows, limit = self._files(folder), self._cache_max()
        total = sum(size for _, size, _ in rows)
        for _, size, part in rows:
            if total <= limit:
                break
            if part.stem != keep and not self._busy(part.stem) and self._drop(part):
                total -= size

    async def _cache_info(self, _peer, _body):
        kinds = {"photo": 0, "video": 0, "audio": 0, "file": 0}
        folder, count = self._cache(), 0
        for _, size, part in self._files(folder):
            mime = str((self._meta(folder, part.stem) or {}).get("mime") or "")
            head = mime.split("/")[0]
            kinds[{"image": "photo", "video": "video", "audio": "audio"}.get(head, "file")] += size
            count += 1
        return {"kinds": kinds, "total": sum(kinds.values()), "count": count, "max": self._cache_max(), "choices": [n * GB for n in CACHE_CHOICES], "free": shutil.disk_usage(folder).free}

    def _cache_max(self) -> int:
        try:
            chosen = int(json.loads((self._cache() / "limit.txt").read_text(encoding="utf-8")))
        except (OSError, ValueError, TypeError):
            chosen = CACHE_DEFAULT
        return (chosen if chosen in CACHE_CHOICES else CACHE_DEFAULT) * GB

    async def _cache_limit(self, _peer, body):
        chosen = whole(body.get("value"), 0, 1000, 0)
        if chosen not in CACHE_CHOICES:
            raise ToolError("Kesh hajmini ro'yxatdan tanlang.")
        (self._cache() / "limit.txt").write_text(str(chosen), encoding="utf-8")
        self._trim(self._cache(), "")
        return {"max": chosen * GB}

    async def _cache_clear(self, _peer, _body):
        freed = 0
        for _, size, part in self._files(self._cache()):
            if not self._busy(part.stem) and self._drop(part):
                freed += size
        return {"freed": freed}

    # ---------- barcha chatlardan qidirish ----------
    async def _search_all(self, _peer, body):
        from telethon import utils
        from telethon.tl import types as t
        from telethon.tl.functions.messages import SearchGlobalRequest
        kind = str(body.get("kind") or "all")
        if kind not in SEARCH_FILTERS:
            raise ToolError("Qidiruv turi noto'g'ri.")
        query = text_arg(body, "query", 100, "Qidiruv", required=kind == "all", minimum=2)
        found = await self.client(SearchGlobalRequest(
            q=query, filter=getattr(t, SEARCH_FILTERS[kind])(), min_date=None, max_date=None, offset_rate=0,
            offset_peer=t.InputPeerEmpty(), offset_id=0, limit=whole(body.get("limit"), 1, 50, 30)))
        chats = {utils.get_peer_id(e): e for e in [*found.users, *found.chats]}
        items = []
        for m in found.messages:
            if type(m).__name__ != "Message":
                continue
            where = utils.get_peer_id(m.peer_id)
            sender = chats.get(utils.get_peer_id(m.from_id)) if m.from_id else None
            secret = _protected_message(m)
            items.append({
                "peer": str(where), "chat": card(chats[where]) if where in chats else {"id": str(where), "name": "Suhbat"},
                "msg_id": m.id, "date": stamp(m.date), "out": bool(m.out), "text": "" if secret else str(m.message or "")[:300],
                "from": card(sender)["name"] if sender is not None else "", "kind": "" if secret else self._kind_of(m)})
        return {"items": items, "count": int(getattr(found, "count", 0) or len(items))}

    def _kind_of(self, message) -> str:
        try:
            return str(self.ghost._kind(message) or "") if getattr(message, "media", None) else ""
        except Exception:  # noqa: BLE001
            return ""

    # ---------- bir nechta suhbatga forward ----------
    async def _forward_to(self, peer, body):
        targets = body.get("peers")
        if not isinstance(targets, list) or not targets:
            raise ToolError("Kamida bitta suhbat tanlang.")
        if len(targets) > 10:
            raise ToolError("Bir martada 10 tagacha suhbat tanlanadi.")
        source = await self.client.get_input_entity(peer)
        wanted = ids(body)
        messages = await self.client.get_messages(source, ids=wanted)
        messages = [m for m in (messages if isinstance(messages, (list, tuple)) else [messages]) if m is not None]
        if len(messages) != len(wanted):
            raise ToolError("Ba'zi xabarlar topilmadi: o'chirilgan bo'lishi mumkin.", 404, "message")
        if any(_protected_message(m) for m in messages):
            raise ToolError("Himoyalangan xabarni ulashib bo'lmaydi.", 403, "privacy")
        chat = await self.client.get_entity(source)
        if getattr(chat, "noforwards", False):
            raise ToolError("Bu suhbat egasi ulashishni taqiqlagan.", 403, "privacy")
        note = text_arg(body, "text", 1024, "Izoh")
        silent, hide = flag(body.get("silent")), flag(body.get("dropAuthor"))
        captions = hide and flag(body.get("dropCaptions"))
        from telethon.tl.functions.messages import ForwardMessagesRequest
        sent, failed = [], []
        for target in dict.fromkeys(str(x) for x in targets):
            try:
                entity = await self.client.get_input_entity(await self.base._peer(target))
                if note:
                    await self.client.send_message(entity, note, silent=silent, parse_mode=None)
                await self.client(ForwardMessagesRequest(
                    from_peer=source, id=[m.id for m in messages], to_peer=entity, silent=silent or None, drop_author=hide or None,
                    drop_media_captions=captions or None, random_id=[random.getrandbits(62) for _ in messages]))
                sent.append(target)
            except Exception as e:  # noqa: BLE001  (bitta suhbat xatosi qolganini to'xtatmasin)
                failed.append({"peer": target, "error": friendly(e) or getattr(e, "message", "") or type(e).__name__})
        if not sent:
            raise ToolError(f"Yuborilmadi: {failed[0]['error']}"[:300], 400, "telegram")
        return {"sent": sent, "failed": failed, "messages": len(messages)}
