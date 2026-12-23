"""Telegramning o'z sozlamalari: profil, maxfiylik, qurilmalar, bloklanganlar, bildirishnoma va avto-o'chirish.

O'qish hech narsani o'zgartirmaydi. O'zgartirish faqat confirm=True bilan. Joriy seans tugatilmaydi, «hammasini chiqarish» amali yo'q:
egasining telefoni tasodifan chiqib ketmasin. Telefon raqami to'liq ko'rsatilmaydi, 2FA paroli bu yerdan o'zgarmaydi.
"""
from __future__ import annotations

import asyncio
import os
import re
import time
from datetime import date
from pathlib import Path

from plus_common import ToolError, card, flag, stamp, text_arg, whole

SETTINGS_READ = frozenset({"settings_get", "privacy_get", "sessions", "blocked", "username_check"})
SETTINGS_WRITE = frozenset({"profile_save", "username_save", "privacy_set", "session_end", "sessions_ttl", "unblock", "notify_set",
                            "default_ttl", "account_ttl", "profile_photo", "profile_photo_delete"})
PRIVACY = {
    "last_seen": "StatusTimestamp", "photo": "ProfilePhoto", "phone": "PhoneNumber", "phone_find": "AddedByPhone", "about": "About",
    "birthday": "Birthday", "forwards": "Forwards", "calls": "PhoneCall", "calls_p2p": "PhoneP2P", "invites": "ChatInvite",
    "voice": "VoiceMessages",
}
NOTIFY = {"users": "InputNotifyUsers", "groups": "InputNotifyChats", "channels": "InputNotifyBroadcasts"}
MUTED = 0x7FFFFFFF
PHOTO_BYTES = 10 * 1024 * 1024
USERNAME = re.compile(r"^[A-Za-z][A-Za-z0-9_]{4,31}$")
SESSION_DAYS = {7, 30, 90, 180, 365}
ACCOUNT_DAYS = {30, 90, 180, 365, 548, 730}
DEFAULT_TTL = {0, 86400, 604800, 2678400}


def privacy_value(rules) -> dict:
    """Telegram qoidalari ro'yxati → everybody / contacts / nobody va istisnolar soni."""
    base, allow, deny = "nobody", 0, 0
    for rule in rules or []:
        name = type(rule).__name__
        if name == "PrivacyValueAllowAll":
            base = "everybody"
        elif name == "PrivacyValueAllowContacts":
            base = "contacts"
        elif name in ("PrivacyValueAllowUsers", "PrivacyValueAllowChatParticipants"):
            allow += len(getattr(rule, "users", None) or getattr(rule, "chats", None) or [])
        elif name in ("PrivacyValueDisallowUsers", "PrivacyValueDisallowChatParticipants"):
            deny += len(getattr(rule, "users", None) or getattr(rule, "chats", None) or [])
    return {"value": base, "allow": allow, "deny": deny}


def hide_phone(phone) -> str:
    digits = re.sub(r"\D", "", str(phone or ""))
    return f"+{digits[:3]} ••• •• {digits[-2:]}" if len(digits) > 6 else ""


class SettingsMixin:
    async def _maybe(self, request, fallback=None):
        """Bitta bo'lim ishlamasa ham (masalan Telegram cheklovi) qolgan sozlamalar ko'rinsin."""
        try:
            return await self.client(request)
        except Exception as e:  # noqa: BLE001
            print("sozlama o'qilmadi:", type(e).__name__)
            return fallback

    async def _settings_get(self, _peer, _body):
        from telethon.tl import types as t
        from telethon.tl.functions import account as a, messages as m, users as u
        full = await self.client(u.GetFullUserRequest("me"))
        me = next((x for x in full.users if getattr(x, "is_self", False)), full.users[0])
        info = full.full_user
        password, ttl, history, auths, *notify = await asyncio.gather(
            self._maybe(a.GetPasswordRequest()), self._maybe(a.GetAccountTTLRequest()), self._maybe(m.GetDefaultHistoryTTLRequest()),
            self._maybe(a.GetAuthorizationsRequest()), *[self._maybe(a.GetNotifySettingsRequest(getattr(t, n)())) for n in NOTIFY.values()])
        born = getattr(info, "birthday", None)
        rows = {}
        for key, value in zip(NOTIFY, notify):
            if value is not None:
                until = getattr(value, "mute_until", None)
                until = until.timestamp() if hasattr(until, "timestamp") else int(until or 0)
                rows[key] = {"on": until <= time.time(), "preview": getattr(value, "show_previews", None) is not False}
        return {
            "profile": {"id": str(me.id), "first": me.first_name or "", "last": me.last_name or "", "username": me.username or "",
                        "about": info.about or "", "phone": hide_phone(me.phone), "premium": bool(me.premium), "photo": type(getattr(me, "photo", None)).__name__ == "UserProfilePhoto",
                        "about_max": 140 if me.premium else 70,
                        "birthday": {"d": born.day, "m": born.month, "y": born.year or 0} if born else None},
            "password": None if password is None else {"on": bool(password.has_password), "recovery": bool(password.has_recovery)},
            "account_days": int(getattr(ttl, "days", 0) or 0), "default_ttl": int(getattr(history, "period", 0) or 0),
            "sessions": len(getattr(auths, "authorizations", None) or []),
            "session_days": int(getattr(auths, "authorization_ttl_days", 0) or 0), "notify": rows}

    async def _profile_save(self, _peer, body):
        from telethon.tl import types as t
        from telethon.tl.functions import account as a
        first = text_arg(body, "first", 64, "Ism", required=True)
        me = await self.client.get_me()
        await self.client(a.UpdateProfileRequest(first_name=first, last_name=text_arg(body, "last", 64, "Familiya"),
                                                 about=text_arg(body, "about", 140 if me.premium else 70, "Tarjimayi hol")))
        if flag(body.get("birthdayChanged")):
            day, month, year = (whole(body.get(k), 0, 9999, 0) for k in ("day", "month", "year"))
            born = None
            if day or month:
                try:
                    date(year or 2000, month, day)
                except ValueError:
                    raise ToolError("Tug'ilgan sana noto'g'ri.") from None
                born = t.Birthday(day=day, month=month, year=year or None)
            await self.client(a.UpdateBirthdayRequest(birthday=born))
        return {"saved": True}

    def _photo_file(self, value) -> Path:
        """Faqat dastur tayyorlagan rasm: tmp/relay papkasining bevosita ichida, haqiqiy JPEG yoki PNG, 10 MB gacha."""
        relay = os.environ.get("ACCOUNT_RELAY_DIR")
        folder = Path(relay) if relay else Path(self.base.data_dir or ".") / "tmp" / "relay"
        try:
            raw = Path(str(value or ""))
            real = raw.resolve(strict=True)
            good = not raw.is_symlink() and real.is_file() and real.parent == folder.resolve() and 0 < real.stat().st_size <= PHOTO_BYTES
            if good:
                with open(real, "rb") as f:
                    good = f.read(8).startswith((b"\xff\xd8\xff", b"\x89PNG"))
        except (OSError, ValueError):
            good = False
        if not good:
            raise ToolError("Rasm yaroqsiz: JPEG yoki PNG, 10 MB gacha bo'lsin.")
        return real

    async def _forget_photo(self):
        me = await self.client.get_me()
        cache = getattr(self.ghost, "_avatar_cache", None)
        if isinstance(cache, dict):
            for key in (str(me.id), "me"):
                cache.pop(key, None)

    async def _profile_photo(self, _peer, body):
        from telethon.tl.functions.photos import UploadProfilePhotoRequest
        file = await self.client.upload_file(str(self._photo_file(body.get("file"))))
        await self.client(UploadProfilePhotoRequest(file=file))
        await self._forget_photo()
        return {"saved": True}

    async def _profile_photo_delete(self, _peer, _body):
        """Hozirgi profil rasmi olib tashlanadi."""
        from telethon.tl.functions.photos import UpdateProfilePhotoRequest
        from telethon.tl.types import InputPhotoEmpty
        await self.client(UpdateProfilePhotoRequest(id=InputPhotoEmpty()))
        await self._forget_photo()
        return {"removed": True}

    @staticmethod
    def _username_arg(body) -> str:
        name = str(body.get("username") or "").strip().lstrip("@")
        if name and not USERNAME.match(name):
            raise ToolError("Username 5–32 belgi: lotin harfi, raqam va _ bo'ladi, harfdan boshlanadi.")
        return name

    async def _username_check(self, _peer, body):
        from telethon.tl.functions.account import CheckUsernameRequest
        name = self._username_arg(body)
        me = await self.client.get_me()
        if not name or name.lower() == (me.username or "").lower():
            return {"free": True, "same": True}
        return {"free": bool(await self.client(CheckUsernameRequest(name))), "same": False}

    async def _username_save(self, _peer, body):
        from telethon.tl.functions.account import UpdateUsernameRequest
        name = self._username_arg(body)
        await self.client(UpdateUsernameRequest(name))
        return {"username": name}

    async def _privacy_get(self, _peer, _body):
        from telethon.tl import types as t
        from telethon.tl.functions.account import GetPrivacyRequest
        found = await asyncio.gather(*[self._maybe(GetPrivacyRequest(getattr(t, f"InputPrivacyKey{n}")())) for n in PRIVACY.values()])
        return {"rules": {k: privacy_value(v.rules) for k, v in zip(PRIVACY, found) if v is not None}}

    async def _privacy_set(self, _peer, body):
        from telethon import utils
        from telethon.tl import types as t
        from telethon.tl.functions.account import GetPrivacyRequest, SetPrivacyRequest
        name, value = PRIVACY.get(str(body.get("key") or "")), str(body.get("value") or "")
        if not name:
            raise ToolError("Maxfiylik turi noto'g'ri.")
        if value not in ("everybody", "contacts", "nobody"):
            raise ToolError("Qiymat noto'g'ri.")
        if name == "AddedByPhone" and value == "nobody":
            raise ToolError("Raqam orqali topishni Telegram faqat «Hamma» yoki «Kontaktlar» qilib beradi.")
        key = getattr(t, f"InputPrivacyKey{name}")()
        now = await self.client(GetPrivacyRequest(key))
        people = {x.id: x for x in now.users}
        # Istisnolar (alohida ruxsat berilgan yoki taqiqlangan odamlar) saqlanib qoladi
        rules = []
        for rule in now.rules:
            kind = type(rule).__name__
            if kind in ("PrivacyValueAllowUsers", "PrivacyValueDisallowUsers"):
                users = [utils.get_input_user(people[i]) for i in rule.users if i in people]
                if users:
                    rules.append(getattr(t, f"Input{kind}")(users=users))
            elif kind in ("PrivacyValueAllowChatParticipants", "PrivacyValueDisallowChatParticipants"):
                rules.append(getattr(t, f"Input{kind}")(chats=list(rule.chats)))
        rules.append({"everybody": t.InputPrivacyValueAllowAll, "contacts": t.InputPrivacyValueAllowContacts,
                      "nobody": t.InputPrivacyValueDisallowAll}[value]())
        if value == "contacts":
            rules.append(t.InputPrivacyValueDisallowAll())
        done = await self.client(SetPrivacyRequest(key=key, rules=rules))
        return {"rule": privacy_value(done.rules)}

    async def _sessions(self, _peer, _body):
        from telethon.tl.functions.account import GetAuthorizationsRequest
        found = await self.client(GetAuthorizationsRequest())
        rows = [{"id": str(x.hash), "current": bool(x.current), "device": str(x.device_model or "")[:80],
                 "platform": " ".join(s for s in (x.platform, x.system_version) if s)[:80],
                 "app": f"{x.app_name or ''} {x.app_version or ''}".strip()[:80], "place": str(x.country or x.region or "")[:80],
                 "active": stamp(x.date_active), "created": stamp(x.date_created), "official": bool(x.official_app),
                 "waiting": bool(x.password_pending)} for x in found.authorizations]
        rows.sort(key=lambda r: (not r["current"], -(r["active"] or 0)))
        return {"items": rows, "days": int(found.authorization_ttl_days or 0)}

    async def _session_end(self, _peer, body):
        from telethon.tl.functions.account import GetAuthorizationsRequest, ResetAuthorizationRequest
        wanted = str(body.get("session") or "")
        found = await self.client(GetAuthorizationsRequest())
        row = next((x for x in found.authorizations if str(x.hash) == wanted), None)
        if row is None:
            raise ToolError("Bu qurilma ro'yxatda yo'q: allaqachon chiqarilgan bo'lishi mumkin.", 404, "session")
        if row.current or not row.hash:
            raise ToolError("Dasturning o'z seansini bu yerdan tugatib bo'lmaydi.", 400, "session")
        await self.client(ResetAuthorizationRequest(hash=row.hash))
        return {"ended": True}

    @staticmethod
    def _choice(body, allowed, label):
        value = body.get("value")
        if isinstance(value, bool) or not str(value).isdigit() or int(value) not in allowed:
            raise ToolError(f"{label} noto'g'ri.")
        return int(value)

    async def _sessions_ttl(self, _peer, body):
        from telethon.tl.functions.account import SetAuthorizationTTLRequest
        days = self._choice(body, SESSION_DAYS, "Muddat")
        await self.client(SetAuthorizationTTLRequest(authorization_ttl_days=days))
        return {"days": days}

    async def _account_ttl(self, _peer, body):
        from telethon.tl.functions.account import SetAccountTTLRequest
        from telethon.tl.types import AccountDaysTTL
        days = self._choice(body, ACCOUNT_DAYS, "Muddat")
        await self.client(SetAccountTTLRequest(ttl=AccountDaysTTL(days=days)))
        return {"days": days}

    async def _default_ttl(self, _peer, body):
        from telethon.tl.functions.messages import SetDefaultHistoryTTLRequest
        period = self._choice(body, DEFAULT_TTL, "Muddat")
        await self.client(SetDefaultHistoryTTLRequest(period=period))
        return {"period": period}

    async def _blocked(self, _peer, body):
        from telethon import utils
        from telethon.tl.functions.contacts import GetBlockedRequest
        found = await self.client(GetBlockedRequest(offset=whole(body.get("offset"), 0, 100000, 0), limit=100))
        known = {utils.get_peer_id(e): e for e in [*found.users, *found.chats]}
        items = [{**card(known[k]), "date": stamp(b.date)} for b in found.blocked if (k := utils.get_peer_id(b.peer_id)) in known]
        return {"items": items, "count": int(getattr(found, "count", 0) or len(items))}

    async def _unblock(self, peer, _body):
        from telethon.tl.functions.contacts import UnblockRequest
        await self.client(UnblockRequest(id=await self.client.get_input_entity(peer)))
        return {"unblocked": True}

    async def _notify_set(self, _peer, body):
        from telethon.tl import types as t
        from telethon.tl.functions.account import UpdateNotifySettingsRequest
        name = NOTIFY.get(str(body.get("key") or ""))
        if not name:
            raise ToolError("Bildirishnoma turi noto'g'ri.")
        settings = {}
        if body.get("on") is not None:
            settings["mute_until"] = 0 if flag(body.get("on")) else MUTED
        if body.get("preview") is not None:
            settings["show_previews"] = flag(body.get("preview"))
        if not settings:
            raise ToolError("O'zgarish yo'q.")
        await self.client(UpdateNotifySettingsRequest(peer=getattr(t, name)(), settings=t.InputPeerNotifySettings(**settings)))
        return {"saved": True}
