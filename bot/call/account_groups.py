"""Guruh va kanal boshqaruvi: a'zolar, huquqlar, sozlamalar, takliflar, qo'shilish so'rovlari, amallar jurnali."""
from __future__ import annotations

import re
from datetime import datetime, timedelta, timezone

from plus_common import ToolError, flag, stamp, text_arg, title_of, whole

GROUP_READ = frozenset({"group_info", "members", "admin_log", "join_requests", "invites"})
GROUP_WRITE = frozenset({
    "edit_chat", "leave_chat", "delete_chat", "member_kick", "member_ban", "member_mute", "member_free", "member_promote", "member_demote",
    "members_add", "chat_rights", "slowmode", "group_toggle", "request_answer", "invite_create", "invite_revoke",
})
CHAT_KINDS = ("Channel", "Chat")
# UI kaliti -> Telegram taqiq maydonlari (taqiq: True = mumkin emas)
RIGHTS = {
    "text": ("send_messages", "send_plain"), "photos": ("send_photos",), "videos": ("send_videos", "send_roundvideos"), "voices": ("send_voices",),
    "files": ("send_docs", "send_audios"), "stickers": ("send_stickers", "send_gifs", "send_games", "send_inline"), "links": ("embed_links",),
    "polls": ("send_polls",), "invite": ("invite_users",), "pin": ("pin_messages",), "info": ("change_info",), "topics": ("manage_topics",),
}
ADMIN = ("change_info", "post_messages", "edit_messages", "delete_messages", "ban_users", "invite_users", "pin_messages", "manage_call", "manage_topics", "add_admins", "anonymous")
SLOW = (0, 10, 30, 60, 300, 900, 3600)
LOG = {
    "ChangeTitle": "nomni o'zgartirdi", "ChangeAbout": "tavsifni o'zgartirdi", "ChangePhoto": "rasmni o'zgartirdi", "ChangeUsername": "havolani o'zgartirdi",
    "UpdatePinned": "xabarni qadadi yoki yechdi", "EditMessage": "xabarni tahrirladi", "DeleteMessage": "xabarni o'chirdi", "ParticipantJoin": "qo'shildi",
    "ParticipantLeave": "chiqib ketdi", "ParticipantInvite": "odam qo'shdi", "ParticipantToggleBan": "a'zo cheklovini o'zgartirdi",
    "ParticipantToggleAdmin": "admin huquqini o'zgartirdi", "ToggleInvites": "taklif huquqini o'zgartirdi", "ToggleSignatures": "imzolarni o'zgartirdi",
    "TogglePreHistoryHidden": "eski tarix ko'rinishini o'zgartirdi", "DefaultBannedRights": "umumiy huquqlarni o'zgartirdi", "ToggleSlowMode": "sekin rejimni o'zgartirdi",
    "ToggleNoForwards": "nusxalash himoyasini o'zgartirdi", "ParticipantJoinByInvite": "havola orqali qo'shildi", "ParticipantJoinByRequest": "so'rov orqali qabul qilindi",
    "ChangeHistoryTTL": "avto o'chirishni o'zgartirdi", "StartGroupCall": "guruh qo'ng'irog'ini boshladi", "DiscardGroupCall": "guruh qo'ng'irog'ini tugatdi",
    "CreateTopic": "mavzu ochdi", "EditTopic": "mavzuni tahrirladi", "DeleteTopic": "mavzuni o'chirdi", "ToggleForum": "mavzular rejimini o'zgartirdi",
    "SendMessage": "xabar yubordi", "ChangeLinkedChat": "bog'langan suhbatni o'zgartirdi", "ExportedInviteEdit": "taklif havolasini tahrirladi",
    "ExportedInviteRevoke": "taklif havolasini bekor qildi", "ExportedInviteDelete": "taklif havolasini o'chirdi", "StopPoll": "so'rovnomani yopdi",
}


def allowed(rights):
    """Taqiqlar -> «nimalar mumkin» (UI uchun)."""
    return {k: not any(getattr(rights, f, False) for f in fields) for k, fields in RIGHTS.items()}


class GroupsMixin:
    async def _group(self, peer, channel=False):
        entity = await self._entity(peer, ("Channel",) if channel else CHAT_KINDS,
                                    "Bu sozlama faqat katta guruh yoki kanalda bor." if channel else "Bu amal faqat guruh va kanalda ishlaydi.")
        return entity

    async def _group_info(self, peer, _body):
        entity = await self._group(peer)
        channel = type(entity).__name__ == "Channel"
        if channel:
            from telethon.tl.functions.channels import GetFullChannelRequest
            full = (await self.client(GetFullChannelRequest(entity))).full_chat
        else:
            from telethon.tl.functions.messages import GetFullChatRequest
            full = (await self.client(GetFullChatRequest(entity.id))).full_chat
        mine = getattr(entity, "admin_rights", None)
        creator = bool(entity.creator)
        rights = {k: creator or bool(getattr(mine, k, False)) for k in ADMIN}
        listed = getattr(getattr(full, "participants", None), "participants", None) or []
        return {
            "id": str(self.base._chat_id(peer)), "title": title_of(entity), "about": (full.about or "")[:255], "channel": bool(getattr(entity, "broadcast", False)),
            "big": channel, "creator": creator, "admin": creator or mine is not None, "rights": rights, "username": getattr(entity, "username", None) or "",
            "members": int(getattr(full, "participants_count", None) or getattr(entity, "participants_count", 0) or len(listed)),
            "admins": int(getattr(full, "admins_count", None) or 0), "banned": int(getattr(full, "kicked_count", None) or 0),
            "requests": int(getattr(full, "requests_pending", None) or 0), "slowmode": int(getattr(full, "slowmode_seconds", None) or 0),
            "ttl": int(full.ttl_period or 0), "link": getattr(full.exported_invite, "link", "") or "", "can": allowed(entity.default_banned_rights),
            "toggles": {"noforwards": bool(entity.noforwards), "forum": bool(getattr(entity, "forum", False)), "signatures": bool(getattr(entity, "signatures", False)),
                        "join_request": bool(getattr(entity, "join_request", False)), "history_hidden": bool(getattr(full, "hidden_prehistory", False))},
        }

    async def _members(self, peer, body):
        from telethon.tl import types as t
        entity = await self._group(peer)
        query, limit = text_arg(body, "query", 60), whole(body.get("limit"), 1, 200, 100)
        kind = str(body.get("kind") or "all")
        filters = {"all": None, "admins": t.ChannelParticipantsAdmins(), "bots": t.ChannelParticipantsBots(), "banned": t.ChannelParticipantsKicked(q=query)}
        if kind not in filters:
            raise ToolError("Noma'lum ro'yxat.")
        big = type(entity).__name__ == "Channel"
        options = {"limit": limit}
        if big and filters[kind] is not None:
            options["filter"] = filters[kind]
        elif query:
            options["search"] = query
        rows = []
        async for u in self.client.iter_participants(entity, **options):
            part = getattr(u, "participant", None)
            name = type(part).__name__
            role = "owner" if name.endswith("Creator") else "admin" if name.endswith("Admin") else "banned" if name.endswith("Banned") else "member"
            if not big and ((kind == "admins" and role not in ("owner", "admin")) or (kind == "bots" and not u.bot) or kind == "banned"):
                continue
            banned = getattr(part, "banned_rights", None)
            if role == "banned" and not getattr(banned, "view_messages", False):
                role = "muted"
            held = getattr(part, "admin_rights", None)
            rows.append({**({"rights": [k for k in ADMIN if getattr(held, k, False)]} if held is not None else {}),
                         "id": str(u.id), "name": title_of(u), "username": u.username or "", "role": role, "bot": bool(u.bot), "me": bool(u.is_self),
                         "rank": (getattr(part, "rank", "") or "")[:32], "until": stamp(getattr(banned, "until_date", None)),
                         "status": self._status(u.status), "joined": stamp(getattr(part, "date", None))})
        order = {"owner": 0, "admin": 1}
        rows.sort(key=lambda r: order.get(r["role"], 2))
        return {"items": rows, "more": len(rows) >= limit}

    @staticmethod
    def _status(status):
        return {"UserStatusOnline": "online", "UserStatusRecently": "recently", "UserStatusLastWeek": "week", "UserStatusLastMonth": "month",
                "UserStatusOffline": "offline"}.get(type(status).__name__, "")

    async def _member(self, peer, body):
        entity = await self._group(peer)
        user = await self.client.get_entity(await self.base._peer(body.get("user")))
        if type(user).__name__ != "User":
            raise ToolError("Odam tanlanmagan.")
        if user.is_self:
            raise ToolError("Hisobning o'ziga bu amalni qo'llab bo'lmaydi.")
        return entity, user

    async def _member_kick(self, peer, body):
        entity, user = await self._member(peer, body)
        await self.client.kick_participant(entity, user)

    async def _member_ban(self, peer, body):
        entity, user = await self._member(peer, body)
        if type(entity).__name__ == "Chat":
            raise ToolError("Oddiy guruhda bloklash yo'q: «Chiqarish» dan foydalaning.")
        await self.client.edit_permissions(entity, user, self._until(body), view_messages=False)

    async def _member_mute(self, peer, body):
        entity, user = await self._member(peer, body)
        if type(entity).__name__ == "Chat" or getattr(entity, "broadcast", False):
            raise ToolError("Ovozsiz qilish faqat katta guruhda ishlaydi.")
        await self.client.edit_permissions(entity, user, self._until(body), send_messages=False)

    async def _member_free(self, peer, body):
        entity, user = await self._member(peer, body)
        if type(entity).__name__ == "Chat":
            raise ToolError("Oddiy guruhda cheklovlar yo'q.")
        await self.client.edit_permissions(entity, user)

    @staticmethod
    def _until(body):
        hours = whole(body.get("hours"), 0, 24 * 366, 0)
        return timedelta(hours=hours) if hours else None

    async def _member_promote(self, peer, body):
        entity, user = await self._member(peer, body)
        if type(entity).__name__ == "Chat":
            await self.client.edit_admin(entity, user, is_admin=True)
            return
        asked = body.get("rights") if isinstance(body.get("rights"), dict) else {}
        rights = {k: flag(asked.get(k)) for k in ADMIN}
        if not getattr(entity, "broadcast", False):
            rights.pop("post_messages"), rights.pop("edit_messages")
        else:
            rights.pop("pin_messages"), rights.pop("manage_topics"), rights.pop("anonymous")
        if not any(rights.values()):
            raise ToolError("Kamida bitta huquqni belgilang.")
        await self.client.edit_admin(entity, user, title=text_arg(body, "rank", 16, "Unvon") or None, **rights)

    async def _member_demote(self, peer, body):
        entity, user = await self._member(peer, body)
        await self.client.edit_admin(entity, user, is_admin=False)

    async def _members_add(self, peer, body):
        entity = await self._group(peer)
        people = [await self.client.get_input_entity(await self.base._peer(p)) for p in (body.get("users") or [])[:50]]
        if not people:
            raise ToolError("Odam tanlanmagan.")
        missing = 0
        if type(entity).__name__ == "Channel":
            from telethon.tl.functions.channels import InviteToChannelRequest
            missing = len(getattr(await self.client(InviteToChannelRequest(channel=entity, users=people)), "missing_invitees", None) or [])
        else:
            from telethon.tl.functions.messages import AddChatUserRequest
            for person in people:
                missing += len(getattr(await self.client(AddChatUserRequest(chat_id=entity.id, user_id=person, fwd_limit=50)), "missing_invitees", None) or [])
        return {"added": len(people) - missing, "missing": missing}

    # ---------- suhbat sozlamalari ----------
    async def _edit_chat(self, peer, body):
        entity = await self._group(peer)
        big, done = type(entity).__name__ == "Channel", False
        if isinstance(body.get("title"), str) and body["title"].strip() != (entity.title or ""):
            title = text_arg(body, "title", 128, "Nom", True)
            if big:
                from telethon.tl.functions.channels import EditTitleRequest
                await self.client(EditTitleRequest(channel=entity, title=title))
            else:
                from telethon.tl.functions.messages import EditChatTitleRequest
                await self.client(EditChatTitleRequest(chat_id=entity.id, title=title))
            done = True
        if isinstance(body.get("about"), str) and body.get("aboutChanged") is True:
            from telethon.tl.functions.messages import EditChatAboutRequest
            await self.client(EditChatAboutRequest(peer=await self.client.get_input_entity(peer), about=text_arg(body, "about", 255, "Tavsif")))
            done = True
        if not done:
            raise ToolError("O'zgarish yo'q.")

    async def _leave_chat(self, peer, _body):
        await self._group(peer)
        await self.client.delete_dialog(peer)

    async def _delete_chat(self, peer, body):
        """Guruh/kanalni hamma uchun butunlay o'chiradi: egasi nomni aynan yozishi shart."""
        entity = await self._group(peer)
        if not entity.creator:
            raise ToolError("Faqat suhbat egasi uni butunlay o'chira oladi.")
        if str(body.get("title") or "").strip() != (entity.title or "").strip():
            raise ToolError("Yozilgan nom suhbat nomiga mos kelmadi.", 403, "confirm")
        if type(entity).__name__ == "Channel":
            from telethon.tl.functions.channels import DeleteChannelRequest
            await self.client(DeleteChannelRequest(channel=entity))
        else:
            from telethon.tl.functions.messages import DeleteChatRequest
            await self.client(DeleteChatRequest(chat_id=entity.id))

    async def _chat_rights(self, peer, body):
        from telethon.tl.functions.messages import EditChatDefaultBannedRightsRequest
        from telethon.tl.types import ChatBannedRights
        entity = await self._group(peer)
        if getattr(entity, "broadcast", False):
            raise ToolError("Kanalda a'zo huquqlari yo'q.")
        asked = body.get("can") if isinstance(body.get("can"), dict) else {}
        old = entity.default_banned_rights
        fields = {f: bool(getattr(old, f, False)) for group in RIGHTS.values() for f in group}
        # Yangi Telegram maydonlari ham (masalan, reaksiya) o'z holicha qolsin
        fields.update({f: True for f in ("edit_rank", "send_reactions", "manage_linked_peers") if getattr(old, f, False)})
        for key, group in RIGHTS.items():
            if isinstance(asked.get(key), bool):
                fields.update({f: not asked[key] for f in group})
        await self.client(EditChatDefaultBannedRightsRequest(peer=await self.client.get_input_entity(peer), banned_rights=ChatBannedRights(until_date=None, **fields)))

    async def _slowmode(self, peer, body):
        from telethon.tl.functions.channels import ToggleSlowModeRequest
        entity, seconds = await self._group(peer, True), whole(body.get("seconds"), 0, 3600, -1)
        if seconds not in SLOW or getattr(entity, "broadcast", False):
            raise ToolError("Sekin rejim faqat katta guruhda va belgilangan oraliqlarda ishlaydi.")
        await self.client(ToggleSlowModeRequest(channel=entity, seconds=seconds))

    async def _group_toggle(self, peer, body):
        from telethon.tl.functions import channels as c
        from telethon.tl.functions.messages import ToggleNoForwardsRequest
        key, on = str(body.get("key") or ""), flag(body.get("on"))
        if key == "noforwards":
            await self._group(peer)
            await self.client(ToggleNoForwardsRequest(peer=await self.client.get_input_entity(peer), enabled=on))
            return
        entity = await self._group(peer, True)
        request = {"history_hidden": lambda: c.TogglePreHistoryHiddenRequest(channel=entity, enabled=on),
                   "join_request": lambda: c.ToggleJoinRequestRequest(channel=entity, enabled=on),
                   "forum": lambda: c.ToggleForumRequest(channel=entity, enabled=on, tabs=False, sidebar=False),
                   "signatures": lambda: c.ToggleSignaturesRequest(channel=entity, signatures_enabled=on or None)}.get(key)
        if request is None:
            raise ToolError("Noma'lum sozlama.")
        await self.client(request())

    # ---------- jurnal, so'rovlar, takliflar ----------
    async def _admin_log(self, peer, body):
        entity, rows = await self._group(peer, True), []
        async for e in self.client.iter_admin_log(entity, limit=whole(body.get("limit"), 1, 100, 50), search=text_arg(body, "query", 60) or None):
            name = type(e.action).__name__.removeprefix("ChannelAdminLogEventAction")
            message = getattr(e.action, "message", None)
            detail = getattr(e.action, "new_value", "") if name in ("ChangeTitle", "ChangeAbout", "ChangeUsername") else getattr(message, "message", "") or ""
            rows.append({"date": stamp(e.date), "who": title_of(e.user) if e.user else "Noma'lum", "text": LOG.get(name, re.sub(r"(?<!^)(?=[A-Z])", " ", name).lower()),
                         "detail": str(detail or "")[:300]})
        return {"items": rows}

    async def _join_requests(self, peer, body):
        from telethon.tl.functions.messages import GetChatInviteImportersRequest
        from telethon.tl.types import InputPeerEmpty
        found = await self.client(GetChatInviteImportersRequest(peer=await self.client.get_input_entity(peer), offset_date=None, offset_user=InputPeerEmpty(),
                                                                limit=whole(body.get("limit"), 1, 100, 50), requested=True))
        names = {u.id: u for u in found.users}
        return {"items": [{"id": str(x.user_id), "name": title_of(names.get(x.user_id)), "username": getattr(names.get(x.user_id), "username", "") or "",
                           "about": (x.about or "")[:200], "date": stamp(x.date)} for x in found.importers], "count": found.count}

    async def _request_answer(self, peer, body):
        from telethon.tl.functions.messages import HideChatJoinRequestRequest
        user = await self.client.get_input_entity(await self.base._peer(body.get("user")))
        await self.client(HideChatJoinRequestRequest(peer=await self.client.get_input_entity(peer), user_id=user, approved=flag(body.get("on")) or None))

    async def _invites(self, peer, _body):
        from telethon.tl.functions.messages import GetExportedChatInvitesRequest
        await self._group(peer)
        found = await self.client(GetExportedChatInvitesRequest(peer=await self.client.get_input_entity(peer), admin_id=await self.client.get_input_entity("me"), limit=50))
        return {"items": [self._invite_row(x) for x in found.invites if getattr(x, "link", "")]}

    @staticmethod
    def _invite_row(x):
        return {"link": x.link, "title": x.title or "", "uses": x.usage or 0, "limit": x.usage_limit or 0, "expires": stamp(x.expire_date), "main": bool(x.permanent),
                "request": bool(x.request_needed), "waiting": x.requested or 0}

    async def _invite_create(self, peer, body):
        from telethon.tl.functions.messages import ExportChatInviteRequest
        hours, limit, request = whole(body.get("hours"), 0, 24 * 365, 0), whole(body.get("uses"), 0, 99999, 0), flag(body.get("on"))
        done = await self.client(ExportChatInviteRequest(
            peer=await self.client.get_input_entity(peer), title=text_arg(body, "title", 32, "Nom") or None, request_needed=request or None,
            expire_date=datetime.now(timezone.utc) + timedelta(hours=hours) if hours else None, usage_limit=None if request or not limit else limit))
        return {"invite": self._invite_row(done)}

    async def _invite_revoke(self, peer, body):
        from telethon.tl.functions.messages import EditExportedChatInviteRequest
        await self.client(EditExportedChatInviteRequest(peer=await self.client.get_input_entity(peer), link=text_arg(body, "link", 200, "Havola", True), revoked=True))
