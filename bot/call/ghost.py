"""
Agent akkauntining "arvoh" kuzatuvi (AyuGram uslubida, lekin to'liq LOKAL).

Nima qiladi (faqat shaxsiy chatlar, egasi va botlardan tashqari):
  * har bir kiruvchi xabar (matn, rasm, video, ovoz, dumaloq video, fayl) lokal SQLite arxivga yoziladi,
    media kompyuterga yuklab olinadi va bot orqali egasiga yuboriladi;
  * bir martalik (o'chib ketadigan) rasm/video/ovoz ochilmasdan oldin saqlab qolinadi;
  * xabar o'chirilsa: kim, qachon yozgani va nima yozgani (media bilan) egasiga yuboriladi;
  * xabar tahrirlansa: "oldin" va "keyin" matni egasiga yuboriladi.

Maxfiylik va "arvoh" rejimi:
  * hech qanday xabar O'QILGAN deb belgilanmaydi (read receipt yuborilmaydi), media ochilgan deb belgilanmaydi;
  * akkaunt "onlayn" ko'rinmasligi uchun vaqti-vaqti bilan offline holat yuboriladi;
  * ma'lumot faqat shu kompyuterda (~/.makhsudov-agent/agent-archive, OneDrive'dan tashqarida) saqlanadi va faqat egasining botiga yuboriladi:
    hech qanday tashqi serverga, AI'ga yoki bulutga jo'natilmaydi.

Sozlamalar: .env (GHOST_*) va bot ichidan /kuzatuv buyrug'i (bot/data/ghost.json, darhol kuchga kiradi).
"""
import asyncio
import inspect
import json
import re
import sqlite3
import time
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace

from account_tools import call_outcome
from live_actions import LiveActionError, _poll_media, _poll_text, _protected_message
from message_extras import dialog_extras, message_extras

DEFAULTS = {
    "enabled": True,        # butun kuzatuv
    "media": True,          # media fayllarni yuklab, botga yuborish
    "ttl": True,            # bir martalik / o'chib ketadigan media
    "deleted": True,        # o'chirilgan xabarlarni ko'rsatish
    "edits": True,          # tahrirlarni ko'rsatish (oldin -> keyin)
    "offline": True,        # akkauntni onlayn ko'rsatmaslik
    "groups": False,        # guruhlardagi xabarlar ham (odatda o'chiq: juda ko'p bo'ladi)
    "max_mb": 20,           # bundan katta faylni yuklamaydi (bot API cheklovi 50 MB)
    "keep_days": 30,        # lokal arxivdagi media necha kun saqlanadi
    # Agent akkountini avtonom boshqarish sozlamalari (Node tomondagi ghost.json bilan bir xil)
    "auto_reply": "confirm", # off = faqat hisobot, confirm = ✅ tasdiq, auto = avtomatik javob
    "auto_call": False,     # egasi emas boshqa kontaktlarga qo'ng'iroq ruxsatlari
    "call_mode": "known",   # known = kontaktlar, all = barcha Telegram ID'lari
    "ai_context": False,    # AI ga chat tarixini berish (maxfiylik: default o'chiq)
    "voice_reply": False,   # avtomatik javobni ovozli xabar qilib yuborish
    "max_replies_minute": 5,
    "reply_cooldown_ms": 30000,
}

SERVICE_ID = 777000  # Telegram xizmat akkaunti (kirish kodlari): kodlar yashiriladi
MAX_CHAT_MEDIA_BYTES = 20 * 1024 * 1024


def _bool(v, default):
    if v is None or v == "":
        return default
    return str(v).strip().lower() not in ("0", "false", "off", "no", "yoq")


class Ghost:
    def __init__(self, client, env, owner_id, data_dir: Path, post):
        """post(payload: dict) -> None : bot ko'prigiga /event yuboradi (sinxron, executor'da chaqiriladi)."""
        self.client = client
        self.env = env
        self.owner_id = owner_id
        self.post = post
        # Arxiv OneDrive'dan TASHQARIDA (bulutga sinxronlanmasin): GHOST_ARCHIVE_DIR yoki ~/.makhsudov-agent/agent-archive
        self.root = Path(env.get("GHOST_ARCHIVE_DIR") or (Path.home() / ".makhsudov-agent" / "agent-archive"))
        self.media_dir = self.root / "media"
        self.media_dir.mkdir(parents=True, exist_ok=True)  # root ham shu bilan yaratiladi
        self.cfg_file = data_dir / "ghost.json"
        self.db = sqlite3.connect(str(self.root / "archive.db"), check_same_thread=False)
        self.db.execute("""CREATE TABLE IF NOT EXISTS msg (
            chat_id INTEGER, id INTEGER, sender_id INTEGER, sender_name TEXT, username TEXT, date INTEGER,
            text TEXT, kind TEXT, media_key TEXT, media_path TEXT, ttl INTEGER, private INTEGER,
            edits INTEGER DEFAULT 0, deleted_at INTEGER, PRIMARY KEY (chat_id, id))""")
        self.db.execute("""CREATE TABLE IF NOT EXISTS edit (
            chat_id INTEGER, id INTEGER, at INTEGER, old_text TEXT, new_text TEXT)""")
        self.db.execute("CREATE INDEX IF NOT EXISTS msg_id ON msg (id)")
        self.db.commit()
        self.outbox_file = self.root / "event-outbox.json"
        try:
            saved_outbox = json.loads(self.outbox_file.read_text(encoding="utf-8"))
            self.outbox = saved_outbox if isinstance(saved_outbox, list) else []
        except Exception:  # noqa: BLE001
            self.outbox = []
        self._flushing = False
        self.sync_file = self.root / "reconcile.json"
        try:
            self.last_reconcile = int(json.loads(self.sync_file.read_text(encoding="utf-8"))["at"])
        except Exception:  # noqa: BLE001  (birinchi ishga tushirganda faqat so'nggi 5 daqiqa)
            self.last_reconcile = int(time.time()) - 300
        self._reconciling = False
        self.loop = None

    # ---------- sozlamalar ----------
    def cfg(self):
        c = dict(DEFAULTS)
        env = self.env
        c["enabled"] = _bool(env.get("GHOST_MODE", env.get("NOTIFY_STRANGERS")), c["enabled"])
        c["media"] = _bool(env.get("GHOST_FORWARD_MEDIA"), c["media"])
        c["ttl"] = _bool(env.get("GHOST_SAVE_TTL"), c["ttl"])
        c["deleted"] = _bool(env.get("GHOST_SAVE_DELETED"), c["deleted"])
        c["edits"] = _bool(env.get("GHOST_SAVE_EDITS"), c["edits"])
        c["offline"] = _bool(env.get("GHOST_OFFLINE"), c["offline"])
        c["groups"] = _bool(env.get("GHOST_GROUPS"), c["groups"])
        c["auto_call"] = _bool(env.get("GHOST_AUTO_CALL"), c["auto_call"])
        c["ai_context"] = _bool(env.get("GHOST_AI_CONTEXT"), c["ai_context"])
        c["voice_reply"] = _bool(env.get("GHOST_VOICE_REPLY"), c["voice_reply"])
        c["auto_reply"] = str(env.get("GHOST_AUTO_REPLY") or c["auto_reply"]).strip().lower()
        if c["auto_reply"] not in ("off", "confirm", "auto"):
            c["auto_reply"] = "confirm"
        c["call_mode"] = "all" if str(env.get("GHOST_CALL_MODE") or c["call_mode"]).strip().lower() == "all" else "known"
        for k, envk in (("max_mb", "GHOST_MEDIA_MAX_MB"), ("keep_days", "GHOST_KEEP_DAYS"),
                        ("max_replies_minute", "GHOST_MAX_REPLIES_MINUTE"), ("reply_cooldown_ms", "GHOST_REPLY_COOLDOWN_MS")):
            try:
                c[k] = int(env.get(envk) or c[k])
            except ValueError:
                pass
        try:  # bot ichidagi /kuzatuv sozlamalari .env dan ustun
            over = json.loads(self.cfg_file.read_text(encoding="utf-8"))
            for k in DEFAULTS:
                if k in over:
                    c[k] = over[k]
        except Exception:  # noqa: BLE001
            pass
        return c

    async def _ensure_connected(self):
        """Telegram uzilganda so'rov oldidan klientni qayta ulash."""
        check = getattr(self.client, "is_connected", None)
        if callable(check) and not check():
            await self.client.connect()

    # ---------- yordamchilar ----------
    def _save_outbox(self):
        try:
            tmp = self.outbox_file.with_suffix(".tmp")
            tmp.write_text(json.dumps(self.outbox[-200:], ensure_ascii=False), encoding="utf-8")
            tmp.replace(self.outbox_file)
        except Exception as e:  # noqa: BLE001
            print("arvoh: outbox saqlanmadi:", e)

    def _enqueue(self, payload):
        key = (payload.get("event"), payload.get("chat_id"), payload.get("msg_id"), payload.get("from_id"))
        if any((x.get("event"), x.get("chat_id"), x.get("msg_id"), x.get("from_id")) == key for x in self.outbox):
            return
        self.outbox.append(payload)
        self.outbox = self.outbox[-200:]
        self._save_outbox()

    async def _post(self, payload):
        await asyncio.get_running_loop().run_in_executor(None, lambda: self.post(payload))

    async def _send(self, payload):
        try:
            await self._post(payload)
        except Exception as e:  # noqa: BLE001
            self._enqueue(payload)
            print("arvoh: botga yuborilmadi, outbox ga qo'shildi:", e)

    async def flush_outbox(self):
        if self._flushing:
            return
        self._flushing = True
        try:
            while self.outbox:
                payload = self.outbox[0]
                try:
                    await self._post(payload)
                except Exception as e:  # noqa: BLE001
                    print("arvoh: outbox hozircha yuborilmadi:", e)
                    break
                self.outbox.pop(0)
                self._save_outbox()
        finally:
            self._flushing = False

    async def outbox_worker(self):
        while True:
            await self.flush_outbox()
            await asyncio.sleep(30)

    @staticmethod
    def _kind(m):
        if m.voice:
            return "ovozli xabar"
        if m.video_note:
            return "dumaloq video"
        if m.gif:
            return "gif"
        if m.sticker:
            return "stiker"
        if m.photo:
            return "rasm"
        if m.video:
            return "video"
        if m.audio:
            return "audio"
        if m.document:
            return "fayl"
        if m.geo:
            return "joylashuv"
        if m.contact:
            return "kontakt"
        if m.poll:
            return "so'rovnoma"
        if type(getattr(m, "media", None)).__name__ == "MessageMediaToDo":
            return "vazifalar"
        return "matn"

    @staticmethod
    def _poll(m):
        """Renderer uchun raw TL obyektlarsiz, xavfsiz poll DTO'si."""
        media = _poll_media(m)
        if media is None:
            return None
        poll = getattr(media, "poll", media)
        if not hasattr(poll, "answers"):
            return None
        if _protected_message(m):
            return {"protected": True}
        results_object = getattr(media, "results", None)
        result_rows = list(getattr(results_object, "results", None) or [])
        answers = []
        for index, answer in enumerate(list(getattr(poll, "answers", None) or [])[:32]):
            option = getattr(answer, "option", None)
            result = next((row for row in result_rows if getattr(row, "option", None) == option), None)
            answers.append({
                "index": index,
                "text": _poll_text(getattr(answer, "text", ""))[:300],
                "voters": int(getattr(result, "voters", 0) or 0),
                "chosen": bool(getattr(result, "chosen", False)),
                "correct": bool(getattr(result, "correct", False)),
            })
        return {
            "id": int(getattr(poll, "id", 0) or 0),
            "question": _poll_text(getattr(poll, "question", ""))[:300],
            "answers": answers,
            "closed": bool(getattr(poll, "closed", False)),
            "multiple_choice": bool(getattr(poll, "multiple_choice", False)),
            "quiz": bool(getattr(poll, "quiz", False)),
            "creator": bool(getattr(poll, "creator", False)),
            "revoting_disabled": bool(getattr(poll, "revoting_disabled", False)),
            "total_voters": int(getattr(results_object, "total_voters", 0) or 0),
            "can_view_stats": bool(getattr(results_object, "can_view_stats", False)),
            "public": bool(getattr(poll, "public_voters", False)),
            "open": bool(getattr(poll, "open_answers", False)),
            "shuffle": bool(getattr(poll, "shuffle_answers", False)),
            "hidden": bool(getattr(poll, "hide_results_until_close", False)),
            "close_at": Ghost._close_at(poll, m),
            # Izoh faqat ovoz berilgach yoki yopilgach keladi: javobni oldindan aytib qo'ymaydi
            "solution": str(getattr(results_object, "solution", None) or "")[:400],
        }

    @staticmethod
    def _close_at(poll, m):
        date, period = getattr(poll, "close_date", None), getattr(poll, "close_period", None)
        if date:
            return int(date if isinstance(date, int) else date.timestamp())
        return int(m.date.timestamp()) + int(period) if isinstance(period, int) and period and getattr(m, "date", None) else 0

    @staticmethod
    def _service(m):
        """Xizmat xabari (matnsiz): qo'ng'iroq bo'lsa tafsiloti bilan. Oddiy xabarda ("", None)."""
        action = getattr(m, "action", None)
        name = type(action).__name__
        if not name.startswith("MessageAction") or name == "MessageActionEmpty":
            return "", None
        if name != "MessageActionPhoneCall":
            return "xizmat xabari", None
        outcome, seconds = call_outcome(action, bool(getattr(m, "out", False)))
        video = bool(getattr(action, "video", False))
        return ("video qo'ng'iroq" if video else "qo'ng'iroq"), {"video": video, "outcome": outcome, "seconds": seconds}

    @staticmethod
    def _media_key(m):
        o = m.photo or m.document
        return str(getattr(o, "id", "")) if o else ""

    @staticmethod
    def _ttl(m):
        periods = [getattr(m, "ttl_period", None)]
        if getattr(m, "media", None):
            periods.append(getattr(m.media, "ttl_seconds", None))
        values = [int(x) for x in periods if x]
        return max(values) if values else 0

    @staticmethod
    def _mask_codes(text):
        return re.sub(r"\d", "•", text or "")

    async def _who(self, m):
        try:
            s = await m.get_sender()
        except Exception:  # noqa: BLE001
            s = None
        name = " ".join(x for x in [getattr(s, "first_name", "") or getattr(s, "title", ""), getattr(s, "last_name", "")] if x).strip()
        return s, (name or "Noma'lum")[:80], (getattr(s, "username", "") or "")[:40]

    def _wanted(self, m, c):
        if m.out or not c["enabled"]:
            return False
        if not m.is_private and not c["groups"]:
            return False
        if m.sender_id == self.owner_id:
            return False
        return True

    async def _download_limited(self, message, file, limit, *, thumb=None):
        """Download during/after limit; legacy clients uchun actual-size fallback."""
        def progress(current, _total):
            if current is not None and int(current) > limit:
                raise LiveActionError("Media limitdan katta", status=413, kind="file")

        kwargs = {}
        if thumb is not None:
            kwargs["thumb"] = thumb
        try:
            parameters = inspect.signature(self.client.download_media).parameters
            supports_progress = "progress_callback" in parameters or any(
                p.kind == inspect.Parameter.VAR_KEYWORD for p in parameters.values())
        except (TypeError, ValueError):
            supports_progress = True
        if supports_progress:
            kwargs["progress_callback"] = progress
        try:
            result = await self.client.download_media(message, file=file, **kwargs)
        except Exception:
            if file != bytes:
                try: Path(file).unlink(missing_ok=True)
                except OSError: pass
            raise
        if file == bytes:
            data = bytes(result or b"")
            if len(data) > limit:
                raise LiveActionError("Media limitdan katta", status=413, kind="file")
            return data
        if isinstance(result, (bytes, bytearray)):
            data = bytes(result)
            if len(data) > limit:
                raise LiveActionError("Media limitdan katta", status=413, kind="file")
            Path(file).write_bytes(data)
            return str(file)
        target = Path(result or file)
        if not target.exists():
            return ""
        if target.stat().st_size > limit:
            target.unlink(missing_ok=True)
            raise LiveActionError("Media limitdan katta", status=413, kind="file")
        return str(target)

    async def _download(self, m, c, ttl):
        # Automatic arxiv yo'li explicit download bilan bir xil fail-closed privacy policy'da.
        if _protected_message(m):
            return ""
        if not (c["media"] or (ttl and c["ttl"])) or not m.media or m.sticker:
            return ""
        size = getattr(m.file, "size", 0) or 0 if m.file else 0
        limit = max(1, min(int(c["max_mb"] or 20), 20)) * 1024 * 1024
        if size and size > limit:
            return ""
        day = time.strftime("%Y-%m-%d")
        d = self.media_dir / day
        d.mkdir(parents=True, exist_ok=True)
        target = d / f"{m.chat_id}_{m.id}"
        try:
            # download_media xabarni ochilgan/o'qilgan deb BELGILAMAYDI.
            result = await self._download_limited(m, str(target), limit)
            if not result:
                return ""
            # Fake/legacy client bytes qaytarishi mumkin; limit va path safety shu yerda.
            if not isinstance(result, (str, Path)):
                data = bytes(result)
                if len(data) > limit:
                    return ""
                target.write_bytes(data)
                result = str(target)
            path = Path(result)
            if path.stat().st_size > limit:
                path.unlink(missing_ok=True)
                return ""
            return str(path)
        except Exception as e:  # noqa: BLE001
            try: target.unlink(missing_ok=True)
            except OSError: pass
            print("arvoh: media yuklanmadi:", type(e).__name__)
            return ""

    def _row(self, chat_id, msg_id):
        cur = self.db.execute("SELECT chat_id,id,sender_id,sender_name,username,date,text,kind,media_key,media_path,ttl,edits,deleted_at,private "
                              "FROM msg WHERE chat_id=? AND id=?", (chat_id, msg_id))
        return cur.fetchone()

    # ---------- hodisalar ----------
    async def on_new(self, event):
        m = event.message
        c = self.cfg()
        if not self._wanted(m, c):
            return
        sender, name, username = await self._who(m)
        if getattr(sender, "bot", False):
            return
        kind = self._kind(m)
        ttl = self._ttl(m)
        text = m.raw_text or ""
        if m.sender_id == SERVICE_ID:
            text = self._mask_codes(text)  # kirish kodi botga yuborilsa Telegram uni bekor qiladi
        path = await self._download(m, c, ttl)
        self.db.execute("INSERT OR REPLACE INTO msg (chat_id,id,sender_id,sender_name,username,date,text,kind,media_key,media_path,ttl,private) "
                        "VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
                        (m.chat_id, m.id, m.sender_id or 0, name, username, int(m.date.timestamp()) if m.date else int(time.time()),
                         text, kind, self._media_key(m), path, ttl, 1 if m.is_private else 0))
        self.db.commit()
        chat_title = ""
        if not m.is_private:
            try:
                chat_title = (getattr(await m.get_chat(), "title", "") or "")[:80]
            except Exception:  # noqa: BLE001
                pass
        await self._send({"event": "message", "account": "agent", "from_name": name, "username": username,
                          "from_id": int(m.sender_id or 0), "kind": kind, "text": text[:3500], "file": path,
                          "ttl": ttl, "chat": chat_title, "msg_id": m.id, "chat_id": m.chat_id,
                          "private": bool(m.is_private), "protected": bool(_protected_message(m)),
                          "backfill": bool(getattr(m, "_backfill", False))})

    async def on_edit(self, event):
        m = event.message
        c = self.cfg()
        if not c["edits"] or not self._wanted(m, c):
            return
        row = self._row(m.chat_id, m.id)
        new_text = m.raw_text or ""
        new_key = self._media_key(m)
        if row is None:  # kuzatuv yoqilishidan oldingi xabar: hozirgisini eslab qolamiz
            await self.on_new(event)
            return
        old_text, old_key = row[6] or "", row[8] or ""
        if new_text == old_text and new_key == old_key:
            return  # reaksiya va h.k.: matn o'zgarmagan
        path = ""
        if new_key != old_key:
            path = await self._download(m, c, self._ttl(m))
        now = int(time.time())
        self.db.execute("INSERT INTO edit (chat_id,id,at,old_text,new_text) VALUES (?,?,?,?,?)", (m.chat_id, m.id, now, old_text, new_text))
        self.db.execute("UPDATE msg SET text=?, media_key=?, media_path=COALESCE(NULLIF(?,''), media_path), edits=edits+1 WHERE chat_id=? AND id=?",
                        (new_text, new_key, path, m.chat_id, m.id))
        self.db.commit()
        await self._send({"event": "edited", "account": "agent", "from_name": row[3], "username": row[4], "from_id": row[2],
                          "kind": self._kind(m), "old_text": old_text[:1700], "text": new_text[:1700], "file": path,
                          "media_changed": new_key != old_key, "sent_at": row[5], "edits": (row[11] or 0) + 1, "msg_id": m.id, "chat_id": m.chat_id,
                          "private": bool(getattr(m, "is_private", True)), "protected": bool(_protected_message(m))})

    async def on_delete(self, event):
        c = self.cfg()
        if not c["enabled"] or not c["deleted"]:
            return
        now = int(time.time())
        for msg_id in event.deleted_ids:
            if event.chat_id is not None:
                rows = self.db.execute("SELECT chat_id FROM msg WHERE chat_id=? AND id=? AND deleted_at IS NULL", (event.chat_id, msg_id)).fetchall()
            else:  # shaxsiy chat va oddiy guruhlarda Telegram chat_id bermaydi: ID bu yerda akkaunt bo'yicha yagona
                rows = self.db.execute("SELECT chat_id FROM msg WHERE id=? AND private=1 AND deleted_at IS NULL", (msg_id,)).fetchall()
            for (chat_id,) in rows:
                row = self._row(chat_id, msg_id)
                if row is None:
                    continue
                self.db.execute("UPDATE msg SET deleted_at=? WHERE chat_id=? AND id=?", (now, chat_id, msg_id))
                self.db.commit()
                await self._send({"event": "deleted", "account": "agent", "from_name": row[3], "username": row[4], "from_id": row[2],
                                  "kind": row[7], "text": (row[6] or "")[:3500], "file": row[9] or "", "sent_at": row[5],
                                  "ttl": row[10] or 0, "msg_id": msg_id, "chat_id": chat_id, "private": bool(row[12])})

    # ---------- so'rovlar (agent hisobni tekshirishi uchun) ----------
    def recent(self, since=0, limit=50, include_deleted=False):
        """Lokal arxivdagi kiruvchi xabarlar (yangi -> eski). since: unix vaqt."""
        q = ("SELECT chat_id,id,sender_id,sender_name,username,date,text,kind,media_path,ttl,deleted_at,private "
             "FROM msg WHERE date >= ?")
        if not include_deleted:
            q += " AND deleted_at IS NULL"
        q += " ORDER BY date DESC LIMIT ?"
        rows = self.db.execute(q, (int(since), max(1, min(int(limit), 200)))).fetchall()
        out = []
        for r in rows:
            out.append({"chat_id": r[0], "msg_id": r[1], "from_id": r[2], "from_name": r[3], "username": r[4],
                        "date": r[5], "text": (r[6] or "")[:1500], "kind": r[7], "has_media": bool(r[8]),
                        "file": r[8] or "", "ttl": r[9] or 0, "deleted": bool(r[10]), "private": bool(r[11])})
        return out

    @staticmethod
    def _muted(d):
        settings = getattr(getattr(d, "dialog", None), "notify_settings", None)
        until = getattr(settings, "mute_until", None)
        if not until:
            return False
        try:
            stamp = until.timestamp() if hasattr(until, "timestamp") else int(until)
        except (TypeError, ValueError, OverflowError):
            return False
        return stamp > time.time()

    async def dialogs(self, limit=20):
        """So'nggi suhbatlar (o'qilmaganlar soni bilan). O'qilgan deb belgilamaydi."""
        await self._ensure_connected()
        out = []
        async for d in self.client.iter_dialogs(limit=max(1, min(int(limit), 100))):
            e = d.entity
            name = getattr(e, "title", None) or " ".join(x for x in [getattr(e, "first_name", ""), getattr(e, "last_name", "")] if x).strip() or "Noma'lum"
            last_message = getattr(d, "message", None)
            last_text = (getattr(last_message, "raw_text", "") or "")[:200] if last_message else ""
            last_date = int(last_message.date.timestamp()) if last_message and getattr(last_message, "date", None) else 0
            last_kind = ""
            if last_message is not None and getattr(last_message, "media", None):
                try:
                    last_kind = self._kind(last_message)
                except Exception:  # noqa: BLE001
                    last_kind = "media"
            elif last_message is not None and not last_text:
                last_kind = self._service(last_message)[0]
            out.append({"id": d.id, "name": name[:80], "username": (getattr(e, "username", "") or "")[:40],
                        "unread": int(getattr(d, "unread_count", 0) or 0), "is_user": bool(getattr(d, "is_user", False)),
                        "is_group": bool(getattr(d, "is_group", False)), "is_channel": bool(getattr(d, "is_channel", False)),
                        "last": last_text, "date": last_date,
                        "last_out": bool(getattr(last_message, "out", False)) if last_message is not None else False,
                        "last_kind": last_kind,
                        "pinned": bool(getattr(d, "pinned", False)), "archived": bool(getattr(d, "archived", False)),
                        "muted": self._muted(d), "mentions": int(getattr(d, "unread_mentions_count", 0) or 0),
                        "is_bot": bool(getattr(e, "bot", False)), "is_self": bool(getattr(e, "is_self", False)), "verified": bool(getattr(e, "verified", False)),
                        "has_photo": bool(getattr(e, "photo", None)) and type(getattr(e, "photo", None)).__name__ not in ("ChatPhotoEmpty", "UserProfilePhotoEmpty"),
                        **dialog_extras(d)})
        return out

    async def avatar(self, peer):
        """Kichik profil rasmi (bytes yoki None). Xotirada 6 soat saqlanadi; o'qilgan deb belgilamaydi."""
        await self._ensure_connected()
        if isinstance(peer, str) and peer.lstrip("-").isdigit():
            peer = int(peer)
        key = str(peer)
        cache = getattr(self, "_avatar_cache", None)
        if cache is None:
            cache = self._avatar_cache = {}
        hit = cache.get(key)
        if hit and time.time() - hit[0] < 6 * 3600:
            return hit[1]
        ent = await self.client.get_entity(peer)
        data = await self.client.download_profile_photo(ent, file=bytes, download_big=False)
        data = bytes(data) if data else None
        if data and len(data) > 512 * 1024:
            data = None
        if len(cache) >= 400:
            for old in sorted(cache, key=lambda k: cache[k][0])[:100]:
                cache.pop(old, None)
        cache[key] = (time.time(), data)
        return data

    @staticmethod
    def _reactions(m):
        rows = []
        results = getattr(getattr(m, "reactions", None), "results", None) or []
        for r in list(results)[:8]:
            reaction = getattr(r, "reaction", None)
            emoji = getattr(reaction, "emoticon", None) or ("⭐" if type(reaction).__name__ == "ReactionPaid" else "•")
            custom = getattr(reaction, "document_id", None)
            rows.append({"e": str(emoji)[:8], "n": int(getattr(r, "count", 0) or 0),
                         "mine": getattr(r, "chosen_order", None) is not None, **({"d": str(custom)} if isinstance(custom, int) else {})})
        return rows

    @staticmethod
    def _forward_name(m):
        fwd = getattr(m, "fwd_from", None)
        if not fwd:
            return None
        name = getattr(fwd, "from_name", None) or getattr(fwd, "post_author", None) or ""
        if not name:
            forward = getattr(m, "forward", None)
            for attr in ("sender", "chat"):
                ent = getattr(forward, attr, None) if forward is not None else None
                if ent is not None:
                    name = getattr(ent, "title", None) or " ".join(x for x in [getattr(ent, "first_name", ""), getattr(ent, "last_name", "")] if x).strip()
                    if name:
                        break
        return str(name or "")[:80]

    @staticmethod
    def _media_mime(m):
        file = getattr(m, "file", None)
        mime = str(getattr(file, "mime_type", "") or "").split(";")[0].strip().lower()
        if not re.fullmatch(r"[a-z0-9.+-]+/[a-z0-9.+-]+", mime):
            if getattr(m, "photo", None):
                mime = "image/jpeg"
            elif getattr(m, "voice", None):
                mime = "audio/ogg"
            elif getattr(m, "video_note", None) or getattr(m, "video", None):
                mime = "video/mp4"
            elif getattr(m, "audio", None):
                mime = "audio/mpeg"
            else:
                mime = "application/octet-stream"
        # Active content is never returned as a preview data URL.
        if mime in {"text/html", "image/svg+xml", "application/xhtml+xml", "application/javascript"}:
            mime = "application/octet-stream"
        return mime

    @staticmethod
    def _media_name(m):
        file = getattr(m, "file", None)
        document = getattr(m, "document", None)
        raw = getattr(file, "name", "") or getattr(document, "file_name", "") or ""
        raw = re.split(r"[/\\]", str(raw))[-1]
        raw = re.sub(r"[\x00-\x1f<>:\"/\\|?*]", "_", raw).strip(" .")[:120]
        if not raw:
            raw = f"telegram-{int(getattr(m, 'id', 0) or 0)}"
        if "." not in raw:
            extension = {
                "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp",
                "audio/ogg": ".ogg", "audio/webm": ".webm", "audio/wav": ".wav",
                "audio/mpeg": ".mp3", "audio/mp4": ".m4a", "video/mp4": ".mp4",
                "video/webm": ".webm", "video/quicktime": ".mov",
            }.get(Ghost._media_mime(m), ".bin")
            raw += extension
        return raw

    @staticmethod
    def _reply_metadata(m):
        reply = getattr(m, "reply_to", None)
        reply_id = getattr(m, "reply_to_msg_id", None)
        if reply_id is None and reply is not None:
            reply_id = getattr(reply, "reply_to_msg_id", None) or getattr(reply, "id", None)
        if not reply_id:
            return {}
        text = getattr(reply, "raw_text", "") if reply is not None else ""
        return {
            "reply_to": int(reply_id),
            "reply_text": str(text or "")[:400],
            "reply_protected": bool(_protected_message(reply)) if reply is not None else False,
        }

    async def message_row(self, m):
        """Bitta xabarning UI uchun xavfsiz ko'rinishi (media bayti va lokal yo'lsiz)."""
        _sender, from_name, username = await self._who(m)
        text = (m.raw_text or "")[:4096]
        media = getattr(m, "media", None)
        file = getattr(m, "file", None)
        item = {"msg_id": m.id, "out": bool(m.out), "from_id": int(m.sender_id or 0),
                "from_name": from_name, "username": username,
                "date": int(m.date.timestamp()) if m.date else 0, "text": text,
                "kind": self._kind(m), "ttl": self._ttl(m),
                "ttl_period": int(getattr(m, "ttl_period", 0) or 0),
                "noforwards": bool(getattr(m, "noforwards", False)),
                "pinned": bool(getattr(m, "pinned", False)),
                "scheduled": bool(getattr(m, "from_scheduled", False)),
                "has_media": bool(media), "protected": bool(_protected_message(m))}
        reactions = self._reactions(m)
        if reactions:
            item["reactions"] = reactions
        poll = self._poll(m)
        if poll is not None:
            item["poll"] = poll
        if getattr(m, "edit_date", None) and not getattr(m, "edit_hide", False):
            item["edited"] = True
        forward_name = self._forward_name(m)
        if forward_name is not None:
            item["forwarded"] = True
            item["fwd_name"] = forward_name
        views = getattr(m, "views", None)
        if isinstance(views, int) and views > 0:
            item["views"] = views
        if media:
            item.update({
                "media_kind": self._kind(m), "mime": self._media_mime(m),
                "file_name": self._media_name(m), "media_size": int(getattr(file, "size", 0) or 0),
            })
        service, phone_call = self._service(m)
        if service:
            item["kind"] = service
            if phone_call:
                item["call"] = phone_call
        item.update(self._reply_metadata(m))
        item.update(message_extras(m))
        return item

    async def read_chat(self, peer, limit=20, query="", before_id=0):
        """Chatdagi so'nggi xabarlar (o'qilgan deb BELGILAMAYDI).

        Media faqat xavfsiz metadata bilan keladi; lokal archive path rendererga
        berilmaydi. Query faqat shu lokal, chegaralangan chat history ichida izlaydi.
        before_id > 0 bo'lsa shu ID dan eskiroq xabarlar keladi (yuqoriga scroll).
        """
        await self._ensure_connected()
        if isinstance(peer, str) and peer.lstrip("-").isdigit():
            peer = int(peer)
        ent = await self.client.get_entity(peer)
        out = []
        q = str(query or "").strip()[:100].casefold()
        result_limit = max(1, min(int(limit), 60))
        scan_limit = 200 if q else result_limit
        options = {"limit": scan_limit}
        try:
            before = int(before_id or 0)
        except (TypeError, ValueError, OverflowError):
            before = 0
        if before > 0:
            options["offset_id"] = before
        async for m in self.client.iter_messages(ent, **options):
            item = await self.message_row(m)
            if q and q not in f"{item['text']} {item['from_name']} {item['username']}".casefold():
                continue
            out.append(item)
            if len(out) >= result_limit:
                break
        return out

    @staticmethod
    def _preview_size(message):
        """Chat ichidagi kichik ko'rinish uchun o'rtacha o'lchamdagi thumbnail (bo'lmasa None)."""
        photo = getattr(message, "photo", None)
        sizes = list(getattr(photo, "sizes", None) or []) if photo is not None else []
        if not sizes:
            document = getattr(message, "document", None)
            sizes = list(getattr(document, "thumbs", None) or []) if document is not None else []
        by_type = {getattr(s, "type", ""): s for s in sizes if type(s).__name__ in ("PhotoSize", "PhotoSizeProgressive", "PhotoCachedSize")}
        for wanted in ("x", "m", "s"):
            if wanted in by_type:
                return by_type[wanted]
        return None

    def _thumb_path(self, peer, message_id):
        """Kichik rasmlar diskda turadi: chat qayta ochilganda Telegramdan so'ralmaydi (cleanup eskisini o'chiradi)."""
        folder = getattr(self, "media_dir", None)
        name = re.sub(r"[^\w-]", "", str(peer))
        return folder / "thumbs" / f"{name}_{message_id}.jpg" if folder and name else None

    async def _thumb_message(self, peer, message_id):
        """Bir vaqtda so'ralgan kichik rasmlar bitta so'rovga yig'iladi (har biriga alohida get_messages ketmaydi)."""
        pool = self.__dict__.setdefault("_thumb_pool", {})
        batch = pool.get(peer)
        if batch is None:
            batch = pool[peer] = {"ids": set(), "task": None}

            async def fetch():
                await asyncio.sleep(0.03)
                pool.pop(peer, None)
                rows = await self.client.get_messages(await self.client.get_input_entity(peer), ids=list(batch["ids"]))
                return {m.id: m for m in rows if m is not None}
            batch["task"] = asyncio.ensure_future(fetch())
        batch["ids"].add(message_id)
        return (await asyncio.shield(batch["task"])).get(message_id)

    async def download_media(self, peer, message_id, thumb=False):
        """Faqat explicit, lokal so'rov bilan media bytes qaytaradi.

        TTL/noforwards/story/view-once kabi protected medya preview/download
        qilinmaydi. download_media(file=bytes) read receipt yubormaydi.
        thumb=True: faqat rasm/video kichik nusxasi (chat ichida ko'rsatish uchun).
        """
        await self._ensure_connected()
        if isinstance(peer, str) and peer.lstrip("-").isdigit():
            peer = int(peer)
        if isinstance(message_id, bool):
            raise LiveActionError("Xabar ID noto'g'ri", status=400, kind="message")
        try:
            message_id = int(message_id)
        except (TypeError, ValueError, OverflowError):
            raise LiveActionError("Xabar ID noto'g'ri", status=400, kind="message") from None
        if message_id <= 0:
            raise LiveActionError("Xabar ID noto'g'ri", status=400, kind="message")
        spot = self._thumb_path(peer, message_id) if thumb else None
        if spot is not None and spot.is_file():
            return {"data": spot.read_bytes(), "name": f"thumb-{message_id}.jpg", "mime": "image/jpeg"}
        message = await self._thumb_message(peer, message_id) if thumb else await self.client.get_messages(await self.client.get_entity(peer), ids=message_id)
        if message is None:
            raise LiveActionError("Xabar topilmadi", status=404, kind="message")
        if _protected_message(message):
            raise LiveActionError("Maxfiy/TTL/view-once mediasini ko'rish yoki yuklab olish taqiqlangan", status=403, kind="privacy")
        if not getattr(message, "media", None):
            raise LiveActionError("Bu xabarda media yo'q", status=404, kind="media")
        if thumb:
            size = self._preview_size(message)
            if size is None:
                raise LiveActionError("Bu media uchun kichik ko'rinish yo'q", status=404, kind="media")
            raw = await self._download_limited(message, bytes, 2 * 1024 * 1024, thumb=size)
            data = bytes(raw or b"")
            if not data or len(data) > 2 * 1024 * 1024:
                raise LiveActionError("Kichik ko'rinish yuklanmadi", status=502, kind="media")
            if spot is not None:
                try:
                    spot.parent.mkdir(parents=True, exist_ok=True)
                    draft = spot.with_suffix(f".{id(raw)}")
                    draft.write_bytes(data)
                    draft.replace(spot)
                except OSError:
                    pass
            return {"data": data, "name": f"thumb-{message_id}.jpg", "mime": "image/jpeg"}
        file = getattr(message, "file", None)
        declared = int(getattr(file, "size", 0) or 0)
        if declared > MAX_CHAT_MEDIA_BYTES:
            raise LiveActionError("Media 20 MB dan katta; yuklab bo'lmaydi", status=413, kind="file")
        raw = await self._download_limited(message, bytes, MAX_CHAT_MEDIA_BYTES)
        data = bytes(raw or b"")
        if not data:
            raise LiveActionError("Media yuklanmadi", status=502, kind="media")
        if len(data) > MAX_CHAT_MEDIA_BYTES:
            raise LiveActionError("Media 20 MB dan katta; yuklab bo'lmaydi", status=413, kind="file")
        return {"data": data, "name": self._media_name(message), "mime": self._media_mime(message)}

    # ---------- fon vazifalari ----------
    async def keep_offline(self):
        from telethon.tl.functions.account import UpdateStatusRequest
        while True:
            try:
                if self.cfg()["offline"]:
                    await self.client(UpdateStatusRequest(offline=True))
            except Exception:  # noqa: BLE001
                pass
            await asyncio.sleep(60)

    async def cleanup(self):
        while True:
            try:
                keep = max(1, int(self.cfg()["keep_days"]))
                limit = time.time() - keep * 86400
                for d in self.media_dir.iterdir():
                    if d.name == "thumbs":  # papka doim yangilanib turadi: fayllar yoshi bo'yicha
                        for f in d.iterdir():
                            if f.stat().st_mtime < limit:
                                f.unlink(missing_ok=True)
                    elif d.is_dir() and d.stat().st_mtime < limit:
                        for f in d.iterdir():
                            f.unlink(missing_ok=True)
                        d.rmdir()
                self.db.execute("DELETE FROM msg WHERE date < ?", (int(limit),))
                self.db.execute("DELETE FROM edit WHERE at < ?", (int(limit),))
                self.db.commit()
            except Exception as e:  # noqa: BLE001
                print("arvoh: tozalashda xato:", e)
            await asyncio.sleep(6 * 3600)

    async def reconcile_recent(self):
        """Sidecar uzilgan paytgi so'nggi xabarlarni chegaralangan, backfill belgili tiklash.

        Faqat shaxsiy, matnli, owner/bot bo'lmagan xabarlar; archive'da borlari o'tkazib yuboriladi.
        Backfill xabarlari egasiga hisobot bo'ladi, avtomatik AI javobi qo'zg'almaydi.
        """
        if self._reconciling:
            return
        self._reconciling = True
        try:
            await self._ensure_connected()
            since = int(self.last_reconcile)
            now = int(time.time())
            if now - since < 60:
                return
            sent = 0
            async for dialog in self.client.iter_dialogs(limit=20):
                entity = dialog.entity
                if not bool(getattr(dialog, "is_user", False)):
                    continue
                chat_id = int(dialog.id)
                row = self.db.execute("SELECT MAX(date) FROM msg WHERE chat_id=?", (chat_id,)).fetchone()
                after = max(since, int(row[0] or 0))
                # Telethon'ning qo'llab-quvvatlanadigan parametrlari: offset_date + reverse.
                # min_date parametri yo'q; reverse=True rejimida offset_date yangi xabarlardan boshlaydi.
                async for m in self.client.iter_messages(
                    entity,
                    limit=60,
                    offset_date=datetime.fromtimestamp(after, timezone.utc),
                    reverse=True,
                ):
                    if sent >= 10:
                        break
                    message_date = int(m.date.timestamp()) if getattr(m, "date", None) else 0
                    if message_date <= after:
                        continue
                    if m.out or not m.is_private or not (m.raw_text or "").strip():
                        continue
                    if self._row(chat_id, m.id) is not None:
                        continue
                    sender = await m.get_sender()
                    if sender is None or getattr(sender, "bot", False) or int(m.sender_id or 0) == int(self.owner_id):
                        continue
                    m._backfill = True
                    await self.on_new(SimpleNamespace(message=m))
                    sent += 1
                if sent >= 10:
                    break
            self.last_reconcile = now
            self.sync_file.write_text(json.dumps({"at": now}), encoding="utf-8")
        except Exception as e:  # noqa: BLE001
            print("arvoh: reconciliation xatosi:", e)
        finally:
            self._reconciling = False

    async def reconcile_worker(self):
        await asyncio.sleep(15)
        while True:
            await self.reconcile_recent()
            await asyncio.sleep(300)

    def install(self):
        from telethon import events
        self.client.add_event_handler(self._safe(self.on_new), events.NewMessage(incoming=True))
        self.client.add_event_handler(self._safe(self.on_edit), events.MessageEdited(incoming=True))
        self.client.add_event_handler(self._safe(self.on_delete), events.MessageDeleted())
        asyncio.get_running_loop().create_task(self.keep_offline())
        asyncio.get_running_loop().create_task(self.cleanup())
        asyncio.get_running_loop().create_task(self.outbox_worker())
        asyncio.get_running_loop().create_task(self.reconcile_worker())
        c = self.cfg()
        print(f"Arvoh kuzatuvi: {'yoqiq' if c['enabled'] else 'o`chiq'} (media {c['media']}, bir martalik {c['ttl']}, "
              f"o'chirilgan {c['deleted']}, tahrir {c['edits']}, offline {c['offline']}, guruhlar {c['groups']}). Arxiv: {self.root}")

    @staticmethod
    def _safe(fn):
        async def wrapper(event):
            try:
                await fn(event)
            except Exception as e:  # noqa: BLE001
                print(f"arvoh: {fn.__name__} xatosi:", e)
        return wrapper
