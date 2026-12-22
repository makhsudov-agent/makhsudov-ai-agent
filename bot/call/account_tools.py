"""Agent hisobi uchun qo'shimcha asboblar: profil, umumiy fayllar, o'chirilganlar arxivi,
rejadagi xabarlar, suhbat sozlamalari, umumiy qidiruv, eksport va qo'ng'iroqlar tarixi.

Qoidalar:
* o'qish amallari hech narsani «o'qildi» deb belgilamaydi va akkauntni onlayn ko'rsatmaydi;
* o'zgartiruvchi amallar (WRITE_ACTIONS) faqat confirm=True bilan ishlaydi; bot tomoni bundan
  oldin desktop tasdig'ini ham tekshiradi;
* himoyalangan (noforwards, view-once, TTL) xabar matni va mediasi eksportga chiqmaydi.
"""
from __future__ import annotations

import random
import re
import time
from types import SimpleNamespace
from datetime import datetime, timedelta, timezone

from account_plus import AccountPlus
from live_actions import _protected_message
from plus_common import ToolError

READ_ACTIONS = frozenset({"profile", "shared", "archive", "edits", "scheduled", "search", "export", "contacts"})
WRITE_ACTIONS = frozenset({
    "pin", "unpin", "mute", "unmute", "archive_chat", "unarchive_chat", "mark_read", "mark_unread",
    "block", "unblock", "schedule_cancel", "schedule_now", "contact_add", "contact_delete", "contact_note",
})
SHARED_KINDS = ("photo", "video", "file", "link", "voice", "music")
MAX_EXPORT = 3000


def _stamp(value):
    return int(value.timestamp()) if value else 0


def _whole(value, low, high, default):
    try:
        return max(low, min(high, int(value)))
    except (TypeError, ValueError, OverflowError):
        return default


def person_title(e):
    name = getattr(e, "title", None) or " ".join(x for x in (getattr(e, "first_name", ""), getattr(e, "last_name", "")) if x)
    return (str(name or "").strip() or getattr(e, "username", "") or "Noma'lum")[:80]


def presence(status):
    """Telegram holati: (tur, oxirgi vaqt). «recently» va shunga o'xshashlar aniq vaqtni bermaydi."""
    name = type(status).__name__
    if name == "UserStatusOnline":
        return "online", 0
    if name == "UserStatusOffline":
        return "offline", _stamp(getattr(status, "was_online", None))
    return {"UserStatusRecently": "recently", "UserStatusLastWeek": "week", "UserStatusLastMonth": "month"}.get(name, "hidden"), 0


def call_outcome(action, out):
    reason = type(getattr(action, "reason", None)).__name__
    seconds = int(getattr(action, "duration", 0) or 0)
    if seconds > 0:
        return "done", seconds
    if reason.endswith("Busy"):
        return "busy" if out else "declined", 0
    if reason.endswith("Missed"):
        return "unanswered" if out else "missed", 0
    if reason.endswith("Disconnect"):
        return "lost", 0
    return "cancelled" if out else "missed", 0


class AccountTools:
    def __init__(self, client, ghost, *, resolve_peer, stay_offline, data_dir=None):
        self.client, self.ghost = client, ghost
        self.resolve_peer, self.stay_offline = resolve_peer, stay_offline
        self.data_dir = data_dir
        self.plus = AccountPlus(self)

    async def dispatch(self, body):
        action = str(body.get("action") or "").strip().lower()
        if self.plus.handles(action):
            return await self.plus.run(action, body)
        if action not in READ_ACTIONS and action not in WRITE_ACTIONS:
            raise ToolError("Noma'lum amal.")
        if action in WRITE_ACTIONS and body.get("confirm") is not True:
            raise ToolError("Bu amal uchun tasdiq kerak.", 403, "confirm")
        if action == "search":
            return {"ok": True, **await self.search(body)}
        if action == "contacts":
            return {"ok": True, **await self._contacts(body)}
        if action == "contact_add":
            try:
                return {"ok": True, **await self._contact_add(body)}
            finally:
                await self.stay_offline()
        peer = await self._peer(body.get("peer"))
        try:
            return {"ok": True, **(await getattr(self, f"_{action}")(peer, body) or {})}
        finally:
            if action in WRITE_ACTIONS:
                await self.stay_offline()

    async def _peer(self, peer):
        if peer in (None, "", 0) or isinstance(peer, bool):
            raise ToolError("Suhbat tanlanmagan.")
        try:
            return await self.resolve_peer(peer)
        except (ValueError, TypeError):
            raise ToolError("Suhbat topilmadi.", 404, "peer") from None

    @staticmethod
    def _chat_id(peer):
        from telethon import utils
        return peer if isinstance(peer, int) else utils.get_peer_id(peer)

    async def _full_user(self, entity):
        from telethon.tl.functions.users import GetFullUserRequest
        return (await self.client(GetFullUserRequest(entity))).full_user

    # ---------- profil ----------
    async def _profile(self, peer, body):
        entity = await self.client.get_entity(peer)
        kind = type(entity).__name__
        out = {"id": self._chat_id(peer), "name": person_title(entity), "username": getattr(entity, "username", "") or "",
               "verified": bool(getattr(entity, "verified", False)), "scam": bool(getattr(entity, "scam", False) or getattr(entity, "fake", False)),
               "protected": bool(getattr(entity, "noforwards", False))}
        if kind == "User":
            full = await self._full_user(entity)
            state, seen = presence(getattr(entity, "status", None))
            birthday = getattr(full, "birthday", None)
            out.update({
                "type": "bot" if getattr(entity, "bot", False) else "user", "about": (full.about or "")[:400],
                "phone": getattr(entity, "phone", "") or "", "premium": bool(getattr(entity, "premium", False)),
                "contact": bool(getattr(entity, "contact", False)), "mutual": bool(getattr(entity, "mutual_contact", False)),
                "deleted": bool(getattr(entity, "deleted", False)), "status": state, "last_seen": seen,
                "blocked": bool(full.blocked), "common_count": int(full.common_chats_count or 0),
                "can_call": bool(full.phone_calls_available) and not full.phone_calls_private,
                "can_video": bool(full.video_calls_available), "scheduled": bool(full.has_scheduled),
                "ttl": int(full.ttl_period or 0),
                "birthday": f"{birthday.day:02d}.{birthday.month:02d}" + (f".{birthday.year}" if birthday.year else "") if birthday else "",
            })
            out["common"] = await self._common(entity) if out["common_count"] else []
        else:
            if kind in ("Channel", "ChannelForbidden"):
                from telethon.tl.functions.channels import GetFullChannelRequest
                full = (await self.client(GetFullChannelRequest(entity))).full_chat
            else:
                from telethon.tl.functions.messages import GetFullChatRequest
                full = (await self.client(GetFullChatRequest(entity.id))).full_chat
            members = getattr(full, "participants_count", None) or getattr(entity, "participants_count", None) or 0
            out.update({"type": "channel" if getattr(entity, "broadcast", False) else "group", "about": (getattr(full, "about", "") or "")[:400],
                        "members": int(members), "online": int(getattr(full, "online_count", 0) or 0),
                        "scheduled": bool(getattr(full, "has_scheduled", False)), "ttl": int(getattr(full, "ttl_period", 0) or 0),
                        "can_call": False, "can_video": False, "blocked": False})
        out["counters"] = await self._counters(peer)
        out["archive"] = self._archive_counts(self._chat_id(peer))
        return {"profile": out}

    async def _common(self, entity):
        from telethon.tl.functions.messages import GetCommonChatsRequest
        try:
            found = await self.client(GetCommonChatsRequest(user_id=entity, max_id=0, limit=20))
        except Exception:  # noqa: BLE001  (umumiy guruhlar ikkinchi darajali)
            return []
        from telethon import utils
        return [{"id": utils.get_peer_id(c), "name": person_title(c)} for c in found.chats]

    @staticmethod
    def _filters():
        from telethon.tl import types as t
        return {"photo": t.InputMessagesFilterPhotos, "video": t.InputMessagesFilterVideo, "file": t.InputMessagesFilterDocument,
                "link": t.InputMessagesFilterUrl, "voice": t.InputMessagesFilterRoundVoice, "music": t.InputMessagesFilterMusic}

    async def _counters(self, peer):
        from telethon.tl.functions.messages import GetSearchCountersRequest
        filters = self._filters()
        try:
            rows = await self.client(GetSearchCountersRequest(peer=peer, filters=[f() for f in filters.values()]))
        except Exception:  # noqa: BLE001  (hisoblagichsiz ham profil foydali)
            return {}
        by_type = {type(r.filter): int(r.count) for r in rows}
        return {k: by_type.get(f, 0) for k, f in filters.items()}

    # ---------- umumiy fayllar ----------
    async def _shared(self, peer, body):
        kind = str(body.get("kind") or "photo")
        if kind not in SHARED_KINDS:
            raise ToolError("Noma'lum fayl turi.")
        limit = _whole(body.get("limit"), 1, 60, 30)
        rows, last = [], 0
        async for m in self.client.iter_messages(peer, limit=limit, filter=self._filters()[kind](),
                                                 offset_id=_whole(body.get("offset_id"), 0, 2**31 - 1, 0)):
            last = m.id
            protected = _protected_message(m)
            file = getattr(m, "file", None)
            row = {"msg_id": m.id, "date": _stamp(m.date), "out": bool(m.out), "protected": protected,
                   "text": "" if protected else (m.raw_text or "")[:300], "mime": getattr(file, "mime_type", "") or "",
                   "name": (getattr(file, "name", "") or "")[:120], "size": int(getattr(file, "size", 0) or 0),
                   "seconds": int(getattr(file, "duration", 0) or 0)}
            if kind == "link":
                row["links"] = [] if protected else self._links(m)
            rows.append(row)
        return {"kind": kind, "items": rows, "next": last if len(rows) >= limit else 0}

    @staticmethod
    def _links(m):
        found = []
        for entity, text in (m.get_entities_text() or []):
            name = type(entity).__name__
            url = getattr(entity, "url", "") if name == "MessageEntityTextUrl" else text if name == "MessageEntityUrl" else ""
            if name == "MessageEntityUrl" and "://" not in url:
                url = f"https://{url}"
            if url.lower().startswith(("http://", "https://")) and url not in found:
                found.append(url[:500])
        return found[:5]

    # ---------- o'chirilgan va tahrirlangan xabarlar (lokal arxiv) ----------
    def _archive_counts(self, chat_id):
        one = lambda q: int(self.ghost.db.execute(q, (chat_id,)).fetchone()[0])  # noqa: E731
        return {"deleted": one("SELECT COUNT(*) FROM msg WHERE chat_id=? AND deleted_at IS NOT NULL"),
                "edited": one("SELECT COUNT(*) FROM msg WHERE chat_id=? AND edits>0"),
                "saved": one("SELECT COUNT(*) FROM msg WHERE chat_id=?")}

    async def _archive(self, peer, body):
        chat_id = self._chat_id(peer)
        where = {"deleted": "deleted_at IS NOT NULL", "edited": "edits>0"}.get(str(body.get("kind") or "deleted"))
        if where is None:
            raise ToolError("Noma'lum arxiv turi.")
        limit, offset = _whole(body.get("limit"), 1, 100, 50), _whole(body.get("offset"), 0, 10**6, 0)
        rows = self.ghost.db.execute(
            "SELECT id,sender_name,date,text,kind,media_path,edits,deleted_at,ttl FROM msg "
            f"WHERE chat_id=? AND {where} ORDER BY COALESCE(deleted_at,date) DESC, id DESC LIMIT ? OFFSET ?",
            (chat_id, limit + 1, offset)).fetchall()
        items = [{"msg_id": r[0], "from_name": r[1] or "", "date": r[2] or 0, "text": (r[3] or "")[:1500], "kind": r[4] or "",
                  "has_media": bool(r[5]), "edits": r[6] or 0, "deleted_at": r[7] or 0, "ttl": r[8] or 0} for r in rows[:limit]]
        return {"items": items, "next": offset + limit if len(rows) > limit else 0, "counts": self._archive_counts(chat_id)}

    async def _edits(self, peer, body):
        rows = self.ghost.db.execute("SELECT at,old_text,new_text FROM edit WHERE chat_id=? AND id=? ORDER BY at DESC LIMIT 50",
                                     (self._chat_id(peer), _whole(body.get("msgId"), 0, 2**31 - 1, 0))).fetchall()
        return {"items": [{"at": r[0], "old": (r[1] or "")[:1500], "new": (r[2] or "")[:1500]} for r in rows]}

    # ---------- rejadagi xabarlar ----------
    async def _scheduled(self, peer, body):
        from telethon.tl.functions.messages import GetScheduledHistoryRequest
        found = await self.client(GetScheduledHistoryRequest(peer=peer, hash=0))
        rows = [{"msg_id": m.id, "date": _stamp(getattr(m, "date", None)), "text": (getattr(m, "message", "") or "")[:1500],
                 "has_media": bool(getattr(m, "media", None))} for m in getattr(found, "messages", [])]
        return {"items": sorted(rows, key=lambda r: r["date"])}

    @staticmethod
    def _ids(body):
        raw = body.get("msgIds") if isinstance(body.get("msgIds"), list) else [body.get("msgId")]
        ids = [int(x) for x in raw[:100] if str(x or "").isdigit() and int(x) > 0]
        if not ids:
            raise ToolError("Xabar tanlanmagan.")
        return ids

    async def _schedule_cancel(self, peer, body):
        from telethon.tl.functions.messages import DeleteScheduledMessagesRequest
        await self.client(DeleteScheduledMessagesRequest(peer=peer, id=self._ids(body)))

    async def _schedule_now(self, peer, body):
        from telethon.tl.functions.messages import SendScheduledMessagesRequest
        await self.client(SendScheduledMessagesRequest(peer=peer, id=self._ids(body)))

    # ---------- suhbat sozlamalari ----------
    async def _pin(self, peer, body, on=True):
        from telethon.tl.functions.messages import ToggleDialogPinRequest
        from telethon.tl.types import InputDialogPeer
        await self.client(ToggleDialogPinRequest(peer=InputDialogPeer(await self.client.get_input_entity(peer)), pinned=on))

    async def _unpin(self, peer, body):
        await self._pin(peer, body, False)

    async def _mute(self, peer, body):
        """hours=0: muddatsiz ovozsiz."""
        hours = _whole(body.get("hours"), 0, 24 * 365, 0)
        until = datetime.now(timezone.utc) + timedelta(hours=hours) if hours else datetime(2038, 1, 1, tzinfo=timezone.utc)
        await self._notify(peer, until)

    async def _unmute(self, peer, body):
        await self._notify(peer, datetime.fromtimestamp(0, timezone.utc))

    async def _notify(self, peer, until):
        from telethon.tl.functions.account import UpdateNotifySettingsRequest
        from telethon.tl.types import InputNotifyPeer, InputPeerNotifySettings
        await self.client(UpdateNotifySettingsRequest(peer=InputNotifyPeer(await self.client.get_input_entity(peer)),
                                                      settings=InputPeerNotifySettings(mute_until=until)))

    async def _archive_chat(self, peer, body):
        await self.client.edit_folder(peer, 1)

    async def _unarchive_chat(self, peer, body):
        await self.client.edit_folder(peer, 0)

    async def _mark_read(self, peer, body):
        """Suhbatdosh ikki belgini ko'radi: faqat egasi o'zi bosganda."""
        await self.client.send_read_acknowledge(peer, clear_mentions=True)

    async def _mark_unread(self, peer, body):
        from telethon.tl.functions.messages import MarkDialogUnreadRequest
        from telethon.tl.types import InputDialogPeer
        await self.client(MarkDialogUnreadRequest(peer=InputDialogPeer(await self.client.get_input_entity(peer)), unread=True))

    async def _block(self, peer, body, on=True):
        from telethon.tl.functions.contacts import BlockRequest, UnblockRequest
        entity = await self.client.get_entity(peer)
        if type(entity).__name__ != "User":
            raise ToolError("Faqat odam yoki botni bloklash mumkin.")
        if getattr(entity, "is_self", False) or entity.id == int(self.ghost.owner_id or 0):
            raise ToolError("Egasini yoki agentning o'zini bloklab bo'lmaydi.")
        await self.client((BlockRequest if on else UnblockRequest)(id=await self.client.get_input_entity(peer)))

    async def _unblock(self, peer, body):
        await self._block(peer, body, False)

    # ---------- Telegram kontaktlari ----------
    @staticmethod
    def _contact_text(value, name, maximum, required=False):
        if value is None:
            value = ""
        if not isinstance(value, (str, int, float)):
            raise ToolError(f"{name} matn shaklida bo'lishi kerak.")
        text = str(value)
        if "\x00" in text or len(text) > maximum or (required and not text.strip()):
            raise ToolError(f"{name} maydonini tekshiring.")
        return text

    @staticmethod
    def _contact_user_row(user, contact=None):
        user = user or SimpleNamespace()
        note_value = getattr(user, "note", None) or getattr(contact, "note", None)
        note = str(getattr(note_value, "text", note_value) or "")[:200]
        return {
            "id": int(getattr(user, "id", 0) or 0),
            "name": person_title(user),
            "first_name": str(getattr(user, "first_name", "") or "")[:64],
            "last_name": str(getattr(user, "last_name", "") or "")[:64],
            "username": str(getattr(user, "username", "") or "")[:64],
            "phone": str(getattr(user, "phone", "") or "")[:32],
            "note": note,
            "mutual": bool(getattr(contact, "mutual", False) or getattr(user, "mutual_contact", False)),
        }

    async def _contacts(self, body):
        from telethon.tl.functions.contacts import GetContactsRequest

        found = await self.client(GetContactsRequest(hash=0))
        users = {int(getattr(user, "id", 0) or 0): user for user in getattr(found, "users", None) or []}
        rows = []
        for contact in getattr(found, "contacts", None) or []:
            user_id = int(getattr(contact, "user_id", 0) or 0)
            user = users.get(user_id)
            if user is None:
                continue
            rows.append(self._contact_user_row(user, contact))
        rows.sort(key=lambda row: (row["name"].casefold(), row["id"]))
        return {"items": rows[:200], "count": len(rows)}

    async def _contact_add(self, body):
        from telethon.tl import types
        from telethon.tl.functions.contacts import ImportContactsRequest

        phone = re.sub(r"[\s()\-]", "", self._contact_text(body.get("phone"), "Telefon raqami", 32, True))
        if not re.fullmatch(r"\+?\d{7,15}", phone):
            raise ToolError("Telefon raqamini to'g'ri formatda kiriting: +998901234567")
        first = self._contact_text(body.get("firstName", body.get("first_name")), "Ism", 64, True).strip()
        last = self._contact_text(body.get("lastName", body.get("last_name", "")), "Familiya", 64).strip()
        note = self._contact_text(body.get("note"), "Kontakt eslatmasi", 200)
        contact = types.InputPhoneContact(
            client_id=random.SystemRandom().randint(1, 2**63 - 1), phone=phone,
            first_name=first, last_name=last,
            note=types.TextWithEntities(text=note, entities=[]) if note else None,
        )
        found = await self.client(ImportContactsRequest(contacts=[contact]))
        users = {int(getattr(user, "id", 0) or 0): user for user in getattr(found, "users", None) or []}
        imported = []
        for row in getattr(found, "imported", None) or []:
            user_id = int(getattr(row, "user_id", 0) or 0)
            item = self._contact_user_row(users.get(user_id), row)
            item["client_id"] = int(getattr(row, "client_id", 0) or 0)
            imported.append(item)
        return {"imported": imported[:20], "retry": [int(x) for x in getattr(found, "retry_contacts", None) or []][:20]}

    async def _contact_user(self, peer):
        entity = await self.client.get_entity(peer)
        if type(entity).__name__ not in {"User", "UserSelf", "UserEmpty"}:
            raise ToolError("Faqat foydalanuvchi kontaktini boshqarish mumkin.")
        if getattr(entity, "is_self", False) or int(getattr(entity, "id", 0) or 0) == int(self.ghost.owner_id or 0):
            raise ToolError("Egasining kontaktini o'zgartirib bo'lmaydi.")
        return entity

    async def _contact_delete(self, peer, body):
        from telethon.tl.functions.contacts import DeleteContactsRequest

        entity = await self._contact_user(peer)
        await self.client(DeleteContactsRequest(id=[await self.client.get_input_entity(entity)]))
        return {"id": int(getattr(entity, "id", 0) or 0), "deleted": True}

    async def _contact_note(self, peer, body):
        from telethon.tl import types
        from telethon.tl.functions.contacts import UpdateContactNoteRequest

        entity = await self._contact_user(peer)
        note = self._contact_text(body.get("note"), "Kontakt eslatmasi", 200)
        await self.client(UpdateContactNoteRequest(
            id=await self.client.get_input_entity(entity),
            note=types.TextWithEntities(text=note, entities=[]),
        ))
        return {"id": int(getattr(entity, "id", 0) or 0), "note": note}

    # ---------- barcha suhbatlarda qidirish ----------
    async def search(self, body):
        from telethon import utils
        from telethon.tl.functions.messages import SearchRequest
        from telethon.tl.types import InputMessagesFilterEmpty, InputPeerEmpty

        query = str(body.get("query") or "").strip()[:100]
        if len(query) < 2:
            raise ToolError("Kamida 2 ta harf yozing.")
        kind = str(body.get("kind") or "").strip().lower()
        filters = self._filters()
        if kind and kind not in filters:
            raise ToolError("Noma'lum media turi.")
        limit = _whole(body.get("limit"), 1, 60, 30)
        days = _whole(body.get("days"), 0, 3650, 0)
        chat = await self._peer(body.get("chat")) if body.get("chat") not in (None, "") else InputPeerEmpty()
        from_id = await self._peer(body.get("from")) if body.get("from") not in (None, "") else None
        min_date = datetime.now(timezone.utc) - timedelta(days=days) if days else None
        found = await self.client(SearchRequest(
            peer=chat, q=query, filter=filters[kind]() if kind else InputMessagesFilterEmpty(),
            min_date=min_date, max_date=None,
            offset_id=_whole(body.get("offset_id"), 0, 2**31 - 1, 0), add_offset=0,
            limit=limit, max_id=0, min_id=0, hash=0, from_id=from_id,
        ))
        rows = getattr(found, "messages", None) or []
        chats = {utils.get_peer_id(item): item for item in getattr(found, "chats", None) or []}
        users = {item.id: item for item in getattr(found, "users", None) or []}
        items = []
        for message in rows:
            protected = _protected_message(message)
            chat_id = getattr(message, "chat_id", None) or utils.get_peer_id(message.peer_id)
            entity = getattr(message, "chat", None) or chats.get(chat_id) or users.get(getattr(message, "sender_id", None))
            items.append({
                "chat_id": chat_id, "chat": person_title(entity) if entity is not None else "Suhbat",
                "msg_id": message.id, "out": bool(message.out), "date": _stamp(message.date),
                "text": "" if protected else (message.raw_text or "")[:300], "protected": protected,
            })
        last = items[-1]["msg_id"] if items else 0
        return {"query": query, "items": items, "next": last if len(items) >= limit else 0,
                "filters": {"kind": kind, "days": days, "chat": str(body.get("chat") or ""), "from": str(body.get("from") or "")}}

    # ---------- eksport ----------
    async def _export(self, peer, body):
        """Suhbatni matn uchun qatorlar qilib qaytaradi; faylni ilova «Saqlash» oynasi orqali yozadi."""
        entity = await self.client.get_entity(peer)
        limit = _whole(body.get("limit"), 1, MAX_EXPORT, 1000)
        days = _whole(body.get("days"), 0, 3650, 0)
        since = time.time() - days * 86400 if days else 0
        names, rows = {}, []
        closed = bool(getattr(entity, "noforwards", False))
        async for m in self.client.iter_messages(peer, limit=limit):
            if since and _stamp(m.date) < since:
                break
            if m.sender_id not in names:
                names[m.sender_id] = person_title(m.sender) if m.sender is not None else ""
            protected = closed or _protected_message(m)
            rows.append({"msg_id": m.id, "date": _stamp(m.date), "out": bool(m.out), "from": names[m.sender_id],
                         "text": "[himoyalangan xabar]" if protected else (m.raw_text or ""),
                         "kind": self.ghost._kind(m) if getattr(m, "media", None) else "",
                         "file": "" if protected else (getattr(getattr(m, "file", None), "name", "") or "")})
        rows.reverse()
        return {"name": person_title(entity), "items": rows, "truncated": len(rows) >= limit}

    # ---------- qo'ng'iroqlar ----------
    async def callable_person(self, peer, video=False):
        entity = await self.client.get_entity(await self._peer(peer))
        if type(entity).__name__ != "User":
            raise ToolError("Faqat odamga qo'ng'iroq qilish mumkin: guruh va kanalga emas.")
        if getattr(entity, "bot", False) or entity.id == 777000:
            raise ToolError("Botga qo'ng'iroq qilib bo'lmaydi.")
        if getattr(entity, "deleted", False):
            raise ToolError("Bu hisob o'chirilgan.")
        full = await self._full_user(entity)
        name = person_title(entity)
        if full.blocked:
            raise ToolError(f"{name} bloklangan. Avval blokdan chiqaring.", 409, "blocked")
        if full.phone_calls_private or not full.phone_calls_available:
            raise ToolError(f"{name} maxfiylik sozlamasida qo'ng'iroqlarni cheklagan. Undan agent hisobini kontaktga qo'shishini so'rang.", 409, "privacy")
        if video and not full.video_calls_available:
            raise ToolError(f"{name} video qo'ng'iroqni qabul qila olmaydi. Ovozli qo'ng'iroq qiling.", 409, "privacy")
        return {"id": entity.id, "name": name}

    async def call_history(self, peer=None, limit=50, offset_id=0, missed=False):
        from telethon import utils
        from telethon.tl.functions.messages import SearchRequest
        from telethon.tl.types import InputMessagesFilterPhoneCalls, InputPeerEmpty
        limit = _whole(limit, 1, 100, 50)
        # Umumiy qidiruv (SearchGlobal) qo'ng'iroq filtrini qabul qilmaydi: barcha suhbatlar uchun bo'sh peer yuboriladi.
        found = await self.client(SearchRequest(
            peer=await self._peer(peer) if peer else InputPeerEmpty(), q="", filter=InputMessagesFilterPhoneCalls(missed=missed or None),
            min_date=None, max_date=None, offset_id=_whole(offset_id, 0, 2**31 - 1, 0), add_offset=0, limit=limit, max_id=0, min_id=0, hash=0))
        people = {u.id: u for u in getattr(found, "users", None) or []}
        messages = getattr(found, "messages", None) or []
        rows, last = [], 0
        for m in messages:
            last = m.id
            action = getattr(m, "action", None)
            if type(action).__name__ != "MessageActionPhoneCall":
                continue
            outcome, seconds = call_outcome(action, bool(m.out))
            chat_id = utils.get_peer_id(m.peer_id)
            chat = people.get(chat_id)
            rows.append({"peer": chat_id, "name": person_title(chat) if chat is not None else "Noma'lum", "msg_id": m.id,
                         "date": _stamp(m.date), "out": bool(m.out), "video": bool(action.video), "outcome": outcome, "seconds": seconds})
        return rows, last if last and len(messages) >= limit else 0
