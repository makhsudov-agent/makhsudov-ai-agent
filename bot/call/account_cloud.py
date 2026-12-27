"""Bulut va katta fayllar: bo'laklarga bo'lingan faylni bitta fayl qilib yuklash, to'g'ridan-to'g'ri diskka saqlash
(kesh orqali ikki marta joy olmaydi) va Telegramni shaxsiy fayl ombori sifatida ko'rsatish.

Saqlash joyini faqat asosiy oyna tanlaydi: u relay/saves ichiga yozgan belgi (token) bo'yicha yo'l o'qiladi.
"""
from __future__ import annotations

import asyncio
import json
import os
import re
import shutil
import time
from pathlib import Path

from live_actions import _protected_message
from plus_common import ToolError, friendly, ids, stamp, text_arg, whole
from transfer import DOWN

CLOUD_READ = frozenset({"cloud_list", "cloud_info", "file_save", "save_stop", "save_retry"})
CLOUD_WRITE = frozenset({"cloud_delete", "cloud_move"})
PART = re.compile(r"^Qism (\d{1,4})/(\d{1,4}) · (.{1,200}) · ([\d.]+ [KMGT]?B) · #(q[0-9a-f]{10})$")
TOKEN = re.compile(r"^[0-9a-f]{32}$")
TAG = re.compile(r"(?<![\w/&])#(\w{1,40})")
FILTERS = {"all": "Empty", "photo": "Photos", "video": "Video", "file": "Document", "music": "Music", "gif": "Gif", "voice": "Voice"}
COUNTED = ("photo", "video", "file", "music", "gif", "voice")


def part_of(message) -> dict | None:
    """Bo'lak belgisi (izohning birinchi qatorida) va fayl nomi mos kelsa: {n, of, name, mark}."""
    m = PART.match(str(getattr(message, "message", "") or "").split("\n", 1)[0])
    if not m:
        return None
    n, of = int(m[1]), int(m[2])
    name = str(getattr(getattr(message, "file", None), "name", "") or "")
    return {"n": n, "of": of, "name": m[3], "total": m[4], "mark": m[5]} if 1 <= n <= of <= 2000 and name.endswith(f".{n:03d}") else None


def size_of(message) -> int:
    return int(getattr(getattr(message, "file", None), "size", 0) or 0)


def resume_at(have: int, sizes: list[int]) -> int:
    """Uzilgan joy: qaysi bo'lakda bo'lsa, o'sha bo'lak boshidan hisoblab 1 MB ga karrali nuqta."""
    base = 0
    for size in sizes:
        if have < base + size:
            return base + (have - base) // DOWN * DOWN
        base += size
    return base


class CloudMixin:
    @property
    def _saves(self) -> dict:
        return self.__dict__.setdefault("saves", {})

    async def _sources(self, peer, message) -> list:
        """Oddiy fayl: o'zi. Bo'lingan fayl: hamma bo'laklari tartib bilan."""
        part = part_of(message)
        if part is None or part["of"] == 1:
            return [message]
        found = {}

        def take(rows):
            for m in rows:
                p = part_of(m) if m is not None else None
                if p and p["mark"] == part["mark"] and p["of"] == part["of"] and size_of(m):
                    found.setdefault(p["n"], m)

        take([message])
        take([m async for m in self.client.iter_messages(peer, search=f"#{part['mark']}", limit=part["of"] + 50)])
        if len(found) < part["of"]:  # qidiruv yangi xabarni darhol topmasligi mumkin: yonidagilar ko'riladi
            near = 400 + part["of"] * 2
            take([m async for m in self.client.iter_messages(peer, min_id=max(0, message.id - near), max_id=message.id + near, limit=near * 2)])
        lost = part["of"] - len(found)
        if lost:
            raise ToolError(f"Faylning {part['of']} qismidan {lost} tasi topilmadi: o'chirilgan yoki hali yuborilmoqda.", 404, "media")
        return [found[n] for n in range(1, part["of"] + 1)]

    async def _fetch(self, peer, sources, have: int, write):
        """Bo'laklarni ketma-ket bitta faylga yuklaydi. `have`: resume_at bergan nuqta."""
        base = 0
        for message in sources:
            size = size_of(message)
            if have < base + size:
                async def refresh(number=message.id):
                    fresh = await self.client.get_messages(peer, ids=number)
                    if fresh is None or not getattr(fresh, "media", None):
                        raise ToolError("Fayl suhbatdan o'chirilgan.", 404, "media")
                    return fresh.media
                await self.transfer.download(message.media, size, max(0, have - base), write, refresh)
            base += size
            have = max(have, base)

    # ---------- diskka saqlash ----------
    def _save_target(self, token) -> tuple[Path, Path]:
        note = self._relay() / "saves" / f"{token}.json"
        try:
            if not TOKEN.match(str(token or "")) or note.is_symlink():
                raise ValueError
            path = Path(str(json.loads(note.read_text(encoding="utf-8"))["path"]))
            if not path.is_absolute() or not path.parent.is_dir():
                raise ValueError
        except (OSError, ValueError, KeyError, TypeError):
            raise ToolError("Saqlash joyi topilmadi. Faylni qaytadan saqlang.", kind="file") from None
        return path, note

    async def _file_save(self, peer, body):
        token = str(body.get("key") or "")
        if token in self._saves:
            return self._save_view(self._saves[token])
        path, note = self._save_target(token)
        message = await self._message(peer, body)
        sources = await self._sources(peer, message)
        if any(_protected_message(m) for m in sources):
            raise ToolError("Himoyalangan media saqlanmaydi.", 403, "privacy")
        size = sum(size_of(m) for m in sources)
        if not size:
            raise ToolError("Bu xabarda saqlanadigan fayl yo'q.", 404, "media")
        draft = path.with_name(path.name + ".qism")
        if any(j["path"] == path and j["state"] in ("queued", "load") for j in self._saves.values()):
            raise ToolError("Shu nomga hozir boshqa fayl saqlanmoqda. Boshqa nom tanlang.", kind="file")
        for key in [k for k, j in self._saves.items() if j["path"] == path and j["state"] == "error"]:
            self._saves.pop(key)
        draft.unlink(missing_ok=True)  # boshqa faylning chala nusxasi aralashib ketmasin; davom ettirish faqat save_retry orqali
        have = 0
        if shutil.disk_usage(path.parent).free + have < size + 200 * 1024 * 1024:
            raise ToolError("Diskda joy yetmaydi. Boshqa disk yoki papkani tanlang.", kind="file")
        part = part_of(message)
        job = {"id": token, "peer": peer, "chat": str(body.get("peer") or ""), "msg": message.id, "path": path, "draft": draft, "note": note, "sources": sources, "size": size,
               "name": path.name, "of": part["of"] if part else 1, "state": "queued", "error": "", "have": min(have, size), "at": time.time()}
        for key in [k for k, j in self._saves.items() if j["state"] == "done" and j["at"] < time.time() - 900]:
            self._saves.pop(key)
        self._saves[token] = job
        self._save_begin(job)
        return self._save_view(job)

    def _save_begin(self, job):
        job.update(state="queued", error="", at=time.time())
        self._keep_saves()
        job["task"] = asyncio.get_running_loop().create_task(self._save_run(job))

    @staticmethod
    def _save_view(job):
        return {"job": job["id"], "chat": job["chat"], "msg_id": job["msg"], "name": job["name"], "total": job["size"], "have": job["have"], "state": job["state"],
                "error": job["error"], "of": job["of"]}

    def _saves_view(self):
        return [self._save_view(j) for j in self._saves.values() if j["state"] != "done" or time.time() - j["at"] < 900]

    async def _save_run(self, job):
        gate = self.__dict__.setdefault("save_gate", asyncio.Semaphore(3))
        try:
            async with gate:
                job["state"] = "load"
                if job["sources"] is None:
                    job["sources"] = await self._sources(job["peer"], await self._message(job["peer"], {"msgId": job["msg"]}))
                sources, draft = job["sources"], job["draft"]
                ready = self._cached_copy(sources, job["size"])
                if ready:
                    await asyncio.to_thread(shutil.copyfile, ready, draft)
                else:
                    have = resume_at(min(draft.stat().st_size if draft.is_file() else 0, job["size"]), [size_of(m) for m in sources])
                    job["have"] = have
                    with draft.open("r+b" if draft.is_file() else "wb") as out:
                        out.seek(have)
                        out.truncate()

                        def write(data):
                            out.write(data)
                            job["have"] += len(data)

                        await self._fetch(job["peer"], sources, have, write)
                if draft.stat().st_size != job["size"]:
                    raise ConnectionError("fayl to'liq kelmadi")
                os.replace(draft, job["path"])
                job["note"].unlink(missing_ok=True)
                job.update(state="done", have=job["size"], at=time.time())
        except asyncio.CancelledError:
            raise
        except ToolError as e:
            job.update(state="error", error=e.message)
        except Exception as e:  # noqa: BLE001  (sabab UI da ko'rinadi)
            full = getattr(e, "errno", None) == 28
            job.update(state="error", error=friendly(e) or ("Diskda joy qolmadi." if full else "Yozishga ruxsat yo'q: boshqa papkani tanlang." if isinstance(e, PermissionError)
                                                            else "Internet uzildi. «Qayta» tugmasi qolgan joyidan davom ettiradi."))
        finally:
            self._keep_saves()

    def _cached_copy(self, sources, size):
        if len(sources) != 1:
            return None
        part = self._cache() / f"{self._media_key(sources[0], size)}.bin"
        return part if part.is_file() and part.stat().st_size == size else None

    def _save_job(self, body):
        job = self._saves.get(str(body.get("key") or body.get("job") or ""))
        if job is None:
            raise ToolError("Bu yuklash topilmadi.", 404)
        return job

    async def _save_stop(self, _peer, body):
        """To'xtatadi va chala faylni o'chiradi (tayyor fayl qoladi)."""
        job = self._save_job(body)
        task = job.get("task")
        if task and not task.done():
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)
        self._saves.pop(job["id"], None)
        if job["state"] != "done":
            for path in (job["draft"], job["note"]):
                try:
                    path.unlink(missing_ok=True)
                except OSError:
                    pass
        self._keep_saves()
        return {**self._save_view(job), "state": job["state"] if job["state"] == "done" else "cancelled"}

    async def _save_retry(self, _peer, body):
        job = self._save_job(body)
        if job["state"] == "error":
            self._save_target(job["id"])
            self._save_begin(job)
        return self._save_view(job)

    def _saves_file(self) -> Path:
        return Path(self.base.data_dir or ".") / "account-saves.json"

    def _keep_saves(self):
        rows = [{"id": j["id"], "chat": j["chat"], "msg": j["msg"], "size": j["size"], "of": j["of"], "at": j["at"]} for j in self._saves.values() if j["state"] != "done"]
        try:
            if rows:
                self._saves_file().write_text(json.dumps(rows), encoding="utf-8")
            else:
                self._saves_file().unlink(missing_ok=True)
        except OSError:
            pass

    async def _restore_saves(self):
        """Dastur yopilganda chala qolgan yuklashlar: «Qayta» bosilsa qolgan joyidan davom etadi."""
        if self.__dict__.get("saves_restored"):
            return
        self.__dict__["saves_restored"] = True
        try:
            rows = json.loads(self._saves_file().read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return
        for row in rows if isinstance(rows, list) else []:
            try:
                path, note = self._save_target(row["id"])
                draft = path.with_name(path.name + ".qism")
                self._saves.setdefault(row["id"], {
                    "id": row["id"], "peer": await self.base._peer(row["chat"]), "chat": str(row["chat"]), "msg": int(row["msg"]), "path": path, "draft": draft, "note": note, "sources": None,
                    "size": int(row["size"]), "name": path.name, "of": int(row["of"]), "state": "error", "error": "Dastur yopilgan edi. «Qayta» tugmasi qolgan joyidan davom ettiradi.",
                    "have": draft.stat().st_size if draft.is_file() else 0, "at": time.time()})
            except (ToolError, OSError, KeyError, TypeError, ValueError):
                continue

    # ---------- bulut ----------
    def _cloud_row(self, m) -> dict | None:
        size = size_of(m)
        if not getattr(m, "media", None) or not size or _protected_message(m):
            return None
        part, text = part_of(m), str(m.message or "")
        if part:
            text = text.split("\n", 1)[1] if "\n" in text else ""
        file = m.file
        name = part["name"] if part else str(getattr(file, "name", "") or "")
        return {"msg_id": m.id, "date": stamp(m.date), "name": name, "size": size, "mime": str(getattr(file, "mime_type", "") or ""), "kind": self._kind_of(m), "text": text[:300],
                "tags": [x for x in TAG.findall(text)][:6], "part": part, "dur": int(getattr(file, "duration", 0) or 0)}

    async def _cloud_list(self, peer, body):
        from telethon.tl import types as t
        kind = str(body.get("kind") or "all")
        if kind not in FILTERS:
            raise ToolError("Fayl turi noto'g'ri.")
        limit, before = whole(body.get("limit"), 10, 100, 60), whole(body.get("beforeId"), 0, 2 ** 31 - 1, 0)
        query = text_arg(body, "query", 100, "Qidiruv")
        rows, last, seen = [], before, 0
        want = getattr(t, f"InputMessagesFilter{FILTERS[kind]}")()
        async for m in self.client.iter_messages(peer, limit=limit if kind != "all" else 600, offset_id=before, search=query or None, filter=want):
            seen, last = seen + 1, m.id
            row = self._cloud_row(m)
            if row:
                rows.append(row)
            if len(rows) >= limit:
                break
        return {"items": rows, "next": last if seen >= limit else 0}

    async def _cloud_info(self, peer, _body):
        """Turlar bo'yicha son (Telegram o'zi beradi) va hajm (oxirgi 2000 tagacha fayl bo'yicha)."""
        from telethon.tl import types as t
        from telethon.tl.functions.messages import GetSearchCountersRequest
        got = await self.client(GetSearchCountersRequest(peer=await self.client.get_input_entity(peer), filters=[getattr(t, f"InputMessagesFilter{FILTERS[k]}")() for k in COUNTED]))
        counts = {k: int(getattr(c, "count", 0) or 0) for k, c in zip(COUNTED, got)}
        memo, mark = self.__dict__.setdefault("cloud_memo", {}), (str(_body.get("peer")), tuple(counts.values()))
        if memo.get("mark") != mark:
            sizes, more, tags = dict.fromkeys(COUNTED, 0), False, {}
            for kind in ("file", "video", "photo", "music"):
                if not counts[kind]:
                    continue
                n = 0
                async for m in self.client.iter_messages(peer, limit=500, filter=getattr(t, f"InputMessagesFilter{FILTERS[kind]}")()):
                    n += 1
                    sizes[kind] += size_of(m)
                    for tag in TAG.findall(str(m.message or "")):
                        if not re.fullmatch(r"q[0-9a-f]{10}", tag):
                            tags[tag] = tags.get(tag, 0) + 1
                more = more or counts[kind] > n
            memo.clear()
            memo.update(mark=mark, data={"sizes": sizes, "total": sum(sizes.values()), "more": more, "tags": [{"name": k, "count": v} for k, v in sorted(tags.items(), key=lambda x: -x[1])[:40]]})
        me = await self.client.get_me()
        premium = bool(getattr(me, "premium", False))
        return {"counts": counts, **memo["data"], "premium": premium, "piece": 4000 * DOWN if premium else 2000 * DOWN}

    async def _own_storage(self, peer):
        """O'chirish va ko'chirish faqat o'z omborida: Saqlangan xabarlar yoki o'zi ochgan kanal/guruh."""
        entity = await self.client.get_entity(peer)
        if not (getattr(entity, "is_self", False) or getattr(entity, "creator", False)):
            raise ToolError("Bu amal faqat o'zingizning omboringizda ishlaydi.", 403)
        return entity

    async def _cloud_delete(self, peer, body):
        await self._own_storage(peer)
        numbers = []
        for number in ids(body):
            message = await self._message(peer, {"msgId": number})
            try:
                numbers += [m.id for m in await self._sources(peer, message)]
            except ToolError:
                numbers.append(number)
        numbers = list(dict.fromkeys(numbers))
        await self.client.delete_messages(peer, numbers, revoke=True)
        self.__dict__.pop("cloud_memo", None)
        return {"deleted": numbers}

    async def _cloud_move(self, peer, body):
        """Papka = izohdagi #teg: rasmiy Telegramda ham shu teg bosilsa o'sha fayllar chiqadi."""
        await self._own_storage(peer)
        tag = re.sub(r"\W+", "_", text_arg(body, "value", 40, "Papka nomi")).strip("_")
        if tag and tag.isdigit():
            raise ToolError("Papka nomida kamida bitta harf bo'lsin.")
        moved = 0
        for number in ids(body):
            message = await self._message(peer, {"msgId": number})
            text = str(message.message or "")
            head, rest = "", text
            if part_of(message):
                head, _, rest = text.partition("\n")
            rest = re.sub(r"[ \t]{2,}", " ", TAG.sub("", rest)).strip()
            fresh = "\n".join(x for x in (head, rest, f"#{tag}" if tag else "") if x)
            if fresh != text:
                await self.client.edit_message(peer, number, fresh, parse_mode=None)
            moved += 1
        self.__dict__.pop("cloud_memo", None)
        return {"moved": moved, "tag": tag}
