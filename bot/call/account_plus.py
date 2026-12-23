"""Agent hisobi: haqiqiy Telegramdagi qolgan imkoniyatlar (4.5).

Chat papkalari, forum mavzulari, izohlar, ommaviy qidiruv va havolalar, matn bezagi, iqtibosli javob,
bot tugmalari va inline botlar, qoralama, ovozni matnga aylantirish, xabar ma'lumoti, «yozmoqda» holati.
Guruh boshqaruvi: account_groups.py, stiker/GIF/story: account_media.py.

Qoidalar (account_tools.py bilan bir xil):
* o'qish amallari hech narsani «o'qildi» yoki «ko'rildi» deb belgilamaydi, «yozmoqda» holati yuborilmaydi;
* o'zgartiruvchi amallar faqat confirm=True bilan ishlaydi;
* himoyalangan (noforwards, view-once, TTL) kontentning nusxasi berilmaydi.
"""
from __future__ import annotations

import asyncio
import re
import time
from datetime import datetime, timedelta, timezone
from typing import Any

from account_cloud import CLOUD_READ, CLOUD_WRITE, CloudMixin
from account_groups import GROUP_READ, GROUP_WRITE, GroupsMixin
from account_media import MEDIA_READ, MEDIA_WRITE, MediaMixin
from account_rich import RICH_READ, RICH_WRITE, RichMixin
from account_settings import SETTINGS_READ, SETTINGS_WRITE, SettingsMixin
from account_upload import UPLOAD_READ, UPLOAD_WRITE, UploadMixin
from account_viewer import VIEW_READ, VIEW_WRITE, ViewerMixin
from live_actions import _protected_message
from plus_common import ToolError, card, flag, friendly, ids, stamp, text_arg, title_of, whole

READ = frozenset({
    "folders", "topics", "thread_read", "comments", "find_public", "resolve_link", "similar", "transcribe", "msg_info",
    "msg_link", "mentions", "pinned", "at_date", "pulse", "bot_info", "inline_query",
}) | GROUP_READ | MEDIA_READ | VIEW_READ | SETTINGS_READ | UPLOAD_READ | RICH_READ | CLOUD_READ
WRITE = frozenset({
    "folder_save", "folder_delete", "folder_add", "folder_remove", "folder_order", "topic_create", "topic_edit", "join", "join_invite",
    "draft_save", "autodelete", "send_rich", "edit_rich", "button_press", "inline_send", "dice", "save_message", "unpin_all",
    "clear_history", "create_group", "create_channel",
}) | GROUP_WRITE | MEDIA_WRITE | VIEW_WRITE | SETTINGS_WRITE | UPLOAD_WRITE | RICH_WRITE | CLOUD_WRITE
# Bu amallarda suhbat (peer) bo'lmaydi
NO_PEER = frozenset({
    "folders", "folder_save", "folder_delete", "folder_order", "find_public", "resolve_link", "join_invite", "pulse", "create_group",
    "create_channel", "stickers", "sticker_set", "sticker_thumbs", "sticker_search", "sticker_fave", "sticker_add", "sticker_remove",
    "gifs", "stories", "media_stop", "cache_info", "cache_clear", "cache_limit", "save_stop", "save_retry", "search_all", "files_state", "files_cancel", "files_retry",
    "emoji_files", "privacy_people", "privacy_people_set",
}) | SETTINGS_READ | (SETTINGS_WRITE - {"unblock"})
FOLDER_FLAGS = ("contacts", "non_contacts", "groups", "broadcasts", "bots", "exclude_muted", "exclude_read", "exclude_archived")
TTL_PERIODS = {0, 86400, 604800, 2678400}
WHEN_ONLINE = 0x7FFFFFFE
MAX_TEXT = 4096
TYPING = {
    "SendMessageTypingAction": "yozmoqda", "SendMessageRecordAudioAction": "ovoz yozmoqda", "SendMessageUploadAudioAction": "ovoz yubormoqda",
    "SendMessageRecordRoundAction": "video xabar yozmoqda", "SendMessageUploadRoundAction": "video xabar yubormoqda",
    "SendMessageRecordVideoAction": "video yozmoqda", "SendMessageUploadVideoAction": "video yubormoqda",
    "SendMessageUploadPhotoAction": "rasm yubormoqda", "SendMessageUploadDocumentAction": "fayl yubormoqda",
    "SendMessageChooseStickerAction": "stiker tanlamoqda", "SendMessageGamePlayAction": "o'yin o'ynamoqda",
}


def _units(text: str) -> int:
    return len(text.encode("utf-16-le")) // 2


def _custom_emoji(e):
    from telethon.tl.types import MessageEntityCustomEmoji
    match = re.fullmatch(r"tg://emoji\?id=(\d{1,20})", str(getattr(e, "url", "") or ""))
    return MessageEntityCustomEmoji(offset=e.offset, length=e.length, document_id=int(match.group(1))) if match else e


def parse_markup(text: str):
    """**qalin**, __kursiv__, ^^tagi chizilgan^^, ~~o'chirilgan~~, ||yashirin||, `kod`, ```blok```, [matn](havola), «> » iqtibos.
    [😀](tg://emoji?id=123) Premium emoji bo'ladi: tahrirda asl emoji yo'qolmasin."""
    from telethon.extensions import markdown
    from telethon.helpers import add_surrogate, del_surrogate
    from telethon.tl import types as t
    plain, found = markdown.parse(text, {
        "**": t.MessageEntityBold, "__": t.MessageEntityItalic, "~~": t.MessageEntityStrike, "^^": t.MessageEntityUnderline,
        "||": t.MessageEntitySpoiler, "`": t.MessageEntityCode, "```": t.MessageEntityPre})
    found = [_custom_emoji(e) for e in found or []]
    raw = add_surrogate(plain)
    code = [(e.offset, e.offset + e.length) for e in found if type(e).__name__ in ("MessageEntityPre", "MessageEntityCode")]
    out, quotes, cuts, position, current = [], [], [], 0, None
    for line in raw.split("\n"):
        size = len(line)
        match = None if any(a <= position < b for a, b in code) else re.match(r"> ?", line)
        start = position - sum(n for _, n in cuts)
        if match:
            cuts.append((position, match.end()))
            line = line[match.end():]
            if current is None:
                current = [start, start + len(line)]
            else:
                current[1] = start + len(line)
        elif current is not None:
            quotes.append(current)
            current = None
        out.append(line)
        position += size + 1
    if current is not None:
        quotes.append(current)
    if cuts:
        for e in found:
            end = e.offset + e.length
            shift = lambda p: p - sum(min(n, p - at) for at, n in cuts if at < p)  # noqa: E731
            e.offset, e.length = shift(e.offset), shift(end) - shift(e.offset)
    found += [t.MessageEntityBlockquote(offset=a, length=b - a) for a, b in quotes if b > a]
    return del_surrogate("\n".join(out)), sorted((e for e in found if e.length > 0), key=lambda e: (e.offset, -e.length))


class AccountPlus(GroupsMixin, MediaMixin, ViewerMixin, SettingsMixin, UploadMixin, CloudMixin, RichMixin):
    """AccountTools ichidan chaqiriladi: klient, peer aniqlash va oflayn holat o'shaniki."""

    def __init__(self, base):
        self.base, self.client, self.ghost = base, base.client, base.ghost
        self.docs: dict[int, Any] = {}
        self.thumbs: dict[int, str] = {}
        self.jobs: dict[str, dict] = {}
        self.emoji: dict[int, Any] = {}
        self.stats_dc: dict[int, tuple] = {}
        self._watching = False
        self.seq, self.touched, self.typing, self.online = 0, {}, {}, {}

    @staticmethod
    def handles(action):
        return action in READ or action in WRITE

    async def run(self, action, body):
        write = action in WRITE
        if write and body.get("confirm") is not True:
            raise ToolError("Bu amal uchun tasdiq kerak.", 403, "confirm")
        try:
            peer = None if action in NO_PEER else await self.base._peer(body.get("peer"))
            return {"ok": True, **(await getattr(self, f"_{action}")(peer, body) or {})}
        except ToolError:
            raise
        except Exception as e:  # noqa: BLE001  (Telegram xatosi tushunarli matnga aylanadi)
            known = friendly(e)
            if known is None:
                raise
            raise ToolError(known, 400, "telegram") from None
        finally:
            if write:
                await self.base.stay_offline()

    async def _entity(self, peer, kinds=None, message="Bu amal bu suhbatda ishlamaydi."):
        entity = await self.client.get_entity(peer)
        if kinds and type(entity).__name__ not in kinds:
            raise ToolError(message)
        return entity

    async def _message(self, peer, body, shareable=False):
        message = await self.client.get_messages(peer, ids=ids(body)[0])
        if message is None:
            raise ToolError("Xabar topilmadi.", 404, "message")
        if shareable and _protected_message(message):
            raise ToolError("Himoyalangan xabar bilan bu amal bajarilmaydi.", 403, "privacy")
        return message

    async def _rows(self, messages):
        return [await self.ghost.message_row(m) for m in messages if m is not None and type(m).__name__ != "MessageEmpty"]

    # ---------- chat papkalari ----------
    async def _filters(self):
        from telethon.tl.functions.messages import GetDialogFiltersRequest
        found = await self.client(GetDialogFiltersRequest())
        return list(getattr(found, "filters", found) or [])

    async def _folders(self, _peer, _body):
        from telethon import utils
        rows = []
        for f in await self._filters():
            name = type(f).__name__
            if name not in ("DialogFilter", "DialogFilterChatlist"):
                continue
            row = {"id": f.id, "title": str(getattr(f.title, "text", f.title) or "")[:40], "emoji": f.emoticon or "", "shared": name.endswith("Chatlist")}
            for key in ("pinned", "include", "exclude"):
                peers = getattr(f, f"{key}_peers", None) or []
                row[key] = [self._self_id() if type(p).__name__ == "InputPeerSelf" else utils.get_peer_id(p) for p in peers][:200]
            row.update({k: True for k in FOLDER_FLAGS if getattr(f, k, None)})
            rows.append(row)
        return {"items": rows}

    def _self_id(self):
        return int(getattr(self.client, "_self_id", 0) or 0)

    async def _folder(self, body):
        wanted = whole(body.get("folder"), 2, 255, 0)
        for f in await self._filters():
            if getattr(f, "id", None) == wanted:
                return f
        raise ToolError("Papka topilmadi.", 404, "folder")

    async def _folder_update(self, f):
        from telethon.tl.functions.messages import UpdateDialogFilterRequest
        await self.client(UpdateDialogFilterRequest(id=f.id, filter=f))
        return {"id": f.id}

    async def _folder_save(self, _peer, body):
        from telethon.tl import types as t
        title = t.TextWithEntities(text=text_arg(body, "title", 12, "Papka nomi", True), entities=[])
        flags = body.get("flags") if isinstance(body.get("flags"), dict) else {}
        peers = [await self.client.get_input_entity(await self.base._peer(p)) for p in (body.get("peers") or [])[:100]]
        if body.get("folder"):
            f = await self._folder(body)
        else:
            used = {getattr(x, "id", 0) for x in await self._filters()}
            f = t.DialogFilter(id=next(i for i in range(2, 256) if i not in used), title=title, pinned_peers=[], include_peers=[], exclude_peers=[])
        f.title = title
        if type(f).__name__ == "DialogFilter":
            for key in FOLDER_FLAGS:
                setattr(f, key, True if flag(flags.get(key)) else None)
        if body.get("peers") is not None:
            f.include_peers, f.pinned_peers = peers, []
        if type(f).__name__ == "DialogFilter" and not (f.include_peers or f.pinned_peers or any(getattr(f, k) for k in FOLDER_FLAGS[:5])):
            raise ToolError("Papkaga kamida bitta suhbat yoki tur tanlang.")
        return await self._folder_update(f)

    async def _folder_delete(self, _peer, body):
        from telethon.tl.functions.messages import UpdateDialogFilterRequest
        f = await self._folder(body)
        if type(f).__name__ == "DialogFilterChatlist":
            raise ToolError("Ulashilgan papkani Telegram ilovasida o'chiring: u suhbatlardan chiqishni ham so'raydi.")
        await self.client(UpdateDialogFilterRequest(id=f.id, filter=None))

    async def _folder_change(self, peer, body, add):
        from telethon import utils
        f, target = await self._folder(body), await self.client.get_input_entity(peer)
        same = lambda p: type(p) is type(target) and utils.get_peer_id(p) == utils.get_peer_id(target)  # noqa: E731
        for key in ("pinned_peers", "include_peers", "exclude_peers"):
            if hasattr(f, key) and not (add and key == "pinned_peers"):
                setattr(f, key, [p for p in getattr(f, key) or [] if not same(p)])
        if add:
            if not any(same(p) for p in f.pinned_peers or []):
                f.include_peers = [*f.include_peers, target]
        elif type(f).__name__ == "DialogFilter" and any(getattr(f, k) for k in FOLDER_FLAGS[:5]):
            f.exclude_peers = [*f.exclude_peers, target]
        elif not f.include_peers and not f.pinned_peers:
            raise ToolError("Bu papkadagi oxirgi suhbat. Papkaning o'zini o'chiring.")
        return await self._folder_update(f)

    async def _folder_add(self, peer, body):
        return await self._folder_change(peer, body, True)

    async def _folder_remove(self, peer, body):
        return await self._folder_change(peer, body, False)

    async def _folder_order(self, _peer, body):
        from telethon.tl.functions.messages import UpdateDialogFiltersOrderRequest
        order = [int(x) for x in (body.get("order") or [])[:50] if str(x).isdigit()]
        if not order:
            raise ToolError("Tartib berilmagan.")
        # DialogFilterDefault («Hammasi») 0 raqami bilan tartibda qoladi
        await self.client(UpdateDialogFiltersOrderRequest(order=order if 0 in order else [0, *order]))

    # ---------- mavzular, izohlar, atrofdagi xabarlar ----------
    async def _topics(self, peer, body):
        from telethon.tl.functions.messages import GetForumTopicsRequest
        found = await self.client(GetForumTopicsRequest(peer=await self.client.get_input_entity(peer), offset_date=None, offset_id=0,
                                                        offset_topic=0, limit=whole(body.get("limit"), 1, 100, 60), q=text_arg(body, "query", 60) or None))
        tops = {m.id: m for m in getattr(found, "messages", None) or []}
        rows = []
        for x in found.topics:
            if type(x).__name__ != "ForumTopic":
                continue
            top = tops.get(x.top_message)
            rows.append({"id": x.id, "title": x.title[:128], "color": x.icon_color or 0, "unread": x.unread_count or 0, "closed": bool(x.closed),
                         "pinned": bool(x.pinned), "hidden": bool(x.hidden), "mine": bool(x.my), "date": stamp(getattr(top, "date", None)),
                         "last": "" if top is None or _protected_message(top) else (getattr(top, "message", "") or "")[:160]})
        return {"items": rows, "count": int(getattr(found, "count", len(rows)) or len(rows))}

    async def _topic_create(self, peer, body):
        from telethon.tl.functions.messages import CreateForumTopicRequest
        done = await self.client(CreateForumTopicRequest(peer=await self.client.get_input_entity(peer), title=text_arg(body, "title", 128, "Mavzu nomi", True)))
        created = next((u.message.id for u in getattr(done, "updates", []) if getattr(getattr(u, "message", None), "id", 0)), 0)
        return {"topic": created}

    async def _topic_edit(self, peer, body):
        from telethon.tl.functions.messages import EditForumTopicRequest
        change = {}
        if body.get("title"):
            change["title"] = text_arg(body, "title", 128, "Mavzu nomi", True)
        if isinstance(body.get("closed"), bool):
            change["closed"] = body["closed"]
        if not change:
            raise ToolError("O'zgarish berilmagan.")
        await self.client(EditForumTopicRequest(peer=await self.client.get_input_entity(peer), topic_id=whole(body.get("thread"), 1, 2**31 - 1, 1), **change))

    async def _thread_read(self, peer, body):
        """Mavzu/izoh ichidagi yoki berilgan xabar atrofidagi tarix."""
        limit, around = whole(body.get("limit"), 1, 60, 50), whole(body.get("around"), 0, 2**31 - 1, 0)
        options = {"limit": limit}
        thread = whole(body.get("thread"), 0, 2**31 - 1, 0)
        if thread:
            options["reply_to"] = thread
        if around:
            options.update(offset_id=around, add_offset=-(limit // 2))
        elif whole(body.get("beforeId"), 0, 2**31 - 1, 0):
            options["offset_id"] = whole(body.get("beforeId"), 0, 2**31 - 1, 0)
        rows = [m async for m in self.client.iter_messages(peer, **options)]
        return {"messages": await self._rows(rows)}

    async def _comments(self, peer, body):
        """Kanal posti izohlari qaysi guruhda va qaysi zanjirda ekanini topadi."""
        from telethon.tl.functions.messages import GetDiscussionMessageRequest
        from telethon import utils
        found = await self.client(GetDiscussionMessageRequest(peer=peer, msg_id=ids(body)[0]))
        if not found.messages:
            raise ToolError("Bu postda izohlar yo'q.", 404, "message")
        root = found.messages[-1]
        chat_id = utils.get_peer_id(root.peer_id)
        chat = next((c for c in found.chats if utils.get_peer_id(c) == chat_id), None)
        return {"chat": card(chat) if chat is not None else {"id": str(chat_id), "name": "Izohlar"}, "thread": root.id}

    async def _pinned(self, peer, body):
        from telethon.tl.types import InputMessagesFilterPinned
        rows = [m async for m in self.client.iter_messages(peer, limit=whole(body.get("limit"), 1, 60, 40), filter=InputMessagesFilterPinned())]
        return {"messages": await self._rows(rows)}

    async def _unpin_all(self, peer, _body):
        from telethon.tl.functions.messages import UnpinAllMessagesRequest
        await self.client(UnpinAllMessagesRequest(peer=await self.client.get_input_entity(peer)))

    async def _mentions(self, peer, body):
        """O'qilmagan eslatmalar; o'qilgan deb belgilanmaydi."""
        from telethon.tl.functions.messages import GetUnreadMentionsRequest
        found = await self.client(GetUnreadMentionsRequest(peer=await self.client.get_input_entity(peer), offset_id=0, add_offset=0,
                                                           limit=whole(body.get("limit"), 1, 50, 30), max_id=0, min_id=0))
        numbers = [m.id for m in found.messages]
        return {"messages": await self._rows(await self.client.get_messages(peer, ids=numbers)) if numbers else []}

    async def _at_date(self, peer, body):
        date = datetime.fromtimestamp(whole(body.get("date"), 1, 2**31 - 1, int(time.time())), timezone.utc)
        async for m in self.client.iter_messages(peer, limit=1, reverse=True, offset_date=date - timedelta(seconds=1)):
            return {"msg_id": m.id, "date": stamp(m.date)}
        raise ToolError("Bu sanadan keyin xabar yo'q.", 404, "message")

    # ---------- ommaviy qidiruv, havola, qo'shilish ----------
    async def _find_public(self, _peer, body):
        from telethon import utils
        from telethon.tl.functions.contacts import SearchRequest
        found = await self.client(SearchRequest(q=text_arg(body, "query", 64, "Qidiruv", True, 2), limit=whole(body.get("limit"), 1, 50, 30)))
        known = {utils.get_peer_id(e): e for e in [*found.users, *found.chats]}
        mine = {utils.get_peer_id(p) for p in found.my_results}
        order = [utils.get_peer_id(p) for p in [*found.my_results, *found.results]]
        return {"items": [{**card(known[i]), "mine": i in mine} for i in dict.fromkeys(order) if i in known]}

    async def _resolve_link(self, _peer, body):
        raw = text_arg(body, "link", 300, "Havola", True)
        path = re.sub(r"^(?:https?://)?(?:www\.)?(?:t\.me|telegram\.me|telegram\.dog)/", "", raw, flags=re.I)
        match = re.match(r"tg://resolve\?domain=(\w+)(?:.*?[?&]post=(\d+))?", raw, re.I)
        if match:
            path = "/".join(x for x in match.groups() if x)
        path = path.split("?")[0].split("#")[0].strip("/").removeprefix("@")
        invite = re.fullmatch(r"(?:joinchat/|\+)([\w-]{8,64})", path)
        if invite:
            return await self._invite_card(invite.group(1))
        pack = re.fullmatch(r"(?:addstickers|addemoji)/(\w{1,64})", path)
        if pack:
            return {"type": "stickers", "set": pack.group(1)}
        private = re.fullmatch(r"c/(\d+)(?:/(\d+))?(?:/(\d+))?", path)
        public = re.fullmatch(r"(?:s/)?([A-Za-z]\w{3,31})(?:/(\d+))?(?:/(\d+))?", path)
        if not private and not public:
            raise ToolError("Bu havola turi ilovada ochilmaydi.", 400, "link")
        first, second = (private or public).group(2), (private or public).group(3)
        peer = await self.base._peer(-(10**12 + int(private.group(1))) if private else public.group(1))
        entity = await self.client.get_entity(peer)
        out = {"type": "chat", "chat": card(entity), "msg_id": int(second or first or 0), "thread": int(first) if second else 0}
        if type(entity).__name__ == "Channel":
            from telethon.tl.functions.channels import GetFullChannelRequest
            full = (await self.client(GetFullChannelRequest(entity))).full_chat
            out["chat"].update(about=(full.about or "")[:400], members=int(full.participants_count or 0))
        return out

    async def _invite_card(self, code):
        from telethon.tl.functions.messages import CheckChatInviteRequest
        found = await self.client(CheckChatInviteRequest(code))
        chat = getattr(found, "chat", None)
        if chat is not None:
            return {"type": "chat", "chat": {**card(chat), "joined": type(found).__name__ == "ChatInviteAlready"}, "msg_id": 0,
                    **({} if type(found).__name__ == "ChatInviteAlready" else {"invite": code})}
        return {"type": "invite", "invite": code, "title": found.title[:120], "about": (found.about or "")[:400], "members": found.participants_count or 0,
                "channel": bool(found.broadcast), "request": bool(found.request_needed), "paid": bool(found.subscription_pricing),
                "scam": bool(found.scam or found.fake), "people": [title_of(u) for u in (found.participants or [])[:6]]}

    async def _join(self, peer, _body):
        from telethon.tl.functions.channels import JoinChannelRequest
        entity = await self._entity(peer, ("Channel",), "Bu suhbatga qo'shilib bo'lmaydi.")
        return self._join_result(await self.client(JoinChannelRequest(entity)), entity)

    async def _join_invite(self, _peer, body):
        from telethon.tl.functions.messages import ImportChatInviteRequest
        code = text_arg(body, "invite", 64, "Taklif", True)
        if not re.fullmatch(r"[\w-]{8,64}", code):
            raise ToolError("Taklif havolasi noto'g'ri.")
        return self._join_result(await self.client(ImportChatInviteRequest(code)))

    @staticmethod
    def _join_result(done, entity=None):
        if type(done).__name__.endswith("WebView"):
            raise ToolError("Bu suhbat qo'shilishdan oldin tekshiruv oynasini so'rayapti. Telegram ilovasida qo'shiling.")
        chats = getattr(getattr(done, "updates", done), "chats", None) or []
        return {"chat": {**card(chats[0] if chats else entity), "joined": True}} if chats or entity is not None else {}

    async def _similar(self, peer, _body):
        from telethon.tl.functions.channels import GetChannelRecommendationsRequest
        entity = await self._entity(peer, ("Channel",), "O'xshash kanallar faqat kanal uchun chiqadi.")
        found = await self.client(GetChannelRecommendationsRequest(channel=entity))
        return {"items": [card(c) for c in found.chats[:40]]}

    async def _create_group(self, _peer, body):
        from telethon.tl.functions.channels import CreateChannelRequest, InviteToChannelRequest
        title = text_arg(body, "title", 128, "Guruh nomi", True)
        people = [await self.client.get_input_entity(await self.base._peer(p)) for p in (body.get("peers") or [])[:50]]
        done = await self.client(CreateChannelRequest(title=title, about=text_arg(body, "about", 255), megagroup=True, forum=flag(body.get("forum")) or None))
        chat, missing = done.chats[0], 0
        if people:
            missing = len(getattr(await self.client(InviteToChannelRequest(channel=chat, users=people)), "missing_invitees", None) or [])
        return {"chat": card(chat), "missing": missing}

    async def _create_channel(self, _peer, body):
        from telethon.tl.functions.channels import CreateChannelRequest
        done = await self.client(CreateChannelRequest(title=text_arg(body, "title", 128, "Kanal nomi", True), about=text_arg(body, "about", 255), broadcast=True))
        return {"chat": card(done.chats[0])}

    # ---------- yuborish va tahrirlash ----------
    async def _reply(self, body):
        from telethon.tl.types import InputReplyToMessage
        reply, thread = whole(body.get("replyTo"), 0, 2**31 - 1, 0), whole(body.get("thread"), 0, 2**31 - 1, 0)
        if not reply and not thread:
            return None
        quote = str(body.get("quote") or "")[:1024] if reply else ""
        offset = whole(body.get("quoteOffset"), 0, 10**5, 0)
        return InputReplyToMessage(reply_to_msg_id=reply or thread, top_msg_id=thread or None, quote_text=quote or None, quote_offset=offset if quote else None)

    @staticmethod
    def _content(body):
        raw = str(body.get("text") or "").strip()
        if not raw:
            raise ToolError("Xabar matni bo'sh.")
        text, found = parse_markup(raw) if flag(body.get("markup")) else (raw, [])
        if not text.strip():
            raise ToolError("Xabar matni bo'sh.")
        if _units(text) > MAX_TEXT:
            raise ToolError(f"Xabar {MAX_TEXT} belgidan uzun. Uni bo'lib yuboring.")
        return text, found

    async def _delivery(self, peer, body):
        if flag(body.get("whenOnline")):
            await self._entity(peer, ("User",), "«Onlayn bo'lganda» faqat shaxsiy suhbatda ishlaydi.")
            return {"silent": flag(body.get("silent")) or None, "schedule_date": WHEN_ONLINE}
        at = whole(body.get("schedule"), 0, 2**31 - 3, 0)
        if at and at < time.time() + 10:
            raise ToolError("Reja vaqti kelajakda bo'lishi kerak.")
        return {"silent": flag(body.get("silent")) or None, "schedule_date": at or None}

    async def _send_rich(self, peer, body):
        from telethon.tl.functions.messages import SendMessageRequest
        text, found = self._content(body)
        done = await self.client(SendMessageRequest(
            peer=await self.client.get_input_entity(peer), message=text, entities=found or None, reply_to=await self._reply(body),
            no_webpage=flag(body.get("noPreview")) or None, clear_draft=True, **await self._delivery(peer, body)))
        return {"msg_id": self._sent_id(done), "scheduled": bool(body.get("schedule") or body.get("whenOnline"))}

    @staticmethod
    def _sent_id(done):
        if getattr(done, "id", None):
            return done.id
        return next((u.id for u in getattr(done, "updates", None) or [] if type(u).__name__ == "UpdateMessageID"), 0)

    async def _edit_rich(self, peer, body):
        from telethon.tl.functions.messages import EditMessageRequest
        text, found = self._content(body)
        message = await self._message(peer, body)
        if not message.out:
            raise ToolError("Faqat o'zingizning xabaringizni tahrirlash mumkin.")
        await self.client(EditMessageRequest(peer=await self.client.get_input_entity(peer), id=message.id, message=text, entities=found or [],
                                             no_webpage=flag(body.get("noPreview")) or None))
        return {"msg_id": message.id}

    async def _dice(self, peer, body):
        from telethon.tl.functions.messages import SendMediaRequest
        from telethon.tl.types import InputMediaDice
        icon = str(body.get("emoji") or "🎲")
        if icon not in ("🎲", "🎯", "🏀", "⚽", "🎳", "🎰"):
            raise ToolError("Noma'lum o'yin.")
        done = await self.client(SendMediaRequest(peer=await self.client.get_input_entity(peer), media=InputMediaDice(icon), message="",
                                                  reply_to=await self._reply(body)))
        return {"msg_id": self._sent_id(done)}

    async def _save_message(self, peer, body):
        message = await self._message(peer, body, shareable=True)
        await self.client.forward_messages("me", message.id, from_peer=peer)

    async def _draft_save(self, peer, body):
        """Qoralama Telegram buluti orqali telefonda ham ko'rinadi (bo'sh matn: qoralama o'chadi)."""
        from telethon.tl.functions.messages import SaveDraftRequest
        await self.client(SaveDraftRequest(peer=await self.client.get_input_entity(peer), message=str(body.get("text") or "")[:MAX_TEXT],
                                           reply_to=await self._reply(body)))

    async def _autodelete(self, peer, body):
        from telethon.tl.functions.messages import SetHistoryTTLRequest
        period = whole(body.get("period"), 0, 2678400, -1)
        if period not in TTL_PERIODS:
            raise ToolError("Muddat noto'g'ri.")
        await self.client(SetHistoryTTLRequest(peer=await self.client.get_input_entity(peer), period=period))

    async def _clear_history(self, peer, body):
        """Faqat shu hisobda tozalanadi; revoke=True shaxsiy suhbatda ikki tomonda o'chiradi."""
        entity, revoke = await self._entity(peer), flag(body.get("revoke"))
        if type(entity).__name__ == "Channel":
            if getattr(entity, "broadcast", False):
                raise ToolError("Kanal tarixini tozalab bo'lmaydi.")
            from telethon.tl.functions.channels import DeleteHistoryRequest
            await self.client(DeleteHistoryRequest(channel=entity, max_id=0, for_everyone=None))
            return
        from telethon.tl.functions.messages import DeleteHistoryRequest
        if revoke and type(entity).__name__ != "User":
            raise ToolError("Ikki tomonda o'chirish faqat shaxsiy suhbatda ishlaydi.")
        target = await self.client.get_input_entity(peer)
        for _ in range(50):
            done = await self.client(DeleteHistoryRequest(peer=target, max_id=0, just_clear=None if flag(body.get("remove")) else True, revoke=revoke or None))
            if not getattr(done, "offset", 0):
                return

    # ---------- botlar ----------
    async def _button_press(self, peer, body):
        from telethon.tl.functions.messages import GetBotCallbackAnswerRequest
        message = await self._message(peer, body)
        rows = getattr(getattr(message, "reply_markup", None), "rows", None) or []
        r, c = whole(body.get("row"), 0, 100, 0), whole(body.get("col"), 0, 100, 0)
        try:
            button = rows[r].buttons[c]
        except IndexError:
            raise ToolError("Tugma topilmadi: xabar yangilangan bo'lishi mumkin.", 404, "message") from None
        # Xabar orada o'zgargan bo'lsa, egasi ko'rmagan tugma bosilib ketmasin
        if str(body.get("label") or "") != str(button.text or "")[:120]:
            raise ToolError("Tugma o'zgargan. Suhbatni yangilab, qaytadan bosing.", 409, "message")
        if type(button.type).__name__ != "InlineButtonTypeCallback":
            raise ToolError("Bu tugma faqat Telegram ilovasida ishlaydi.")
        if button.type.requires_password:
            raise ToolError("Bu tugma ikki bosqichli parolni so'raydi. Uni Telegram ilovasida bosing.")
        done = await self.client(GetBotCallbackAnswerRequest(peer=await self.client.get_input_entity(peer), msg_id=message.id, data=button.type.data))
        return {"message": (done.message or "")[:400], "alert": bool(done.alert), "url": (done.url or "")[:2000]}

    async def _bot_info(self, peer, _body):
        entity = await self._entity(peer, ("User", "Channel", "Chat"))
        if type(entity).__name__ == "User":
            infos = [(await self.base._full_user(entity)).bot_info]
        elif type(entity).__name__ == "Channel":
            from telethon.tl.functions.channels import GetFullChannelRequest
            infos = (await self.client(GetFullChannelRequest(entity))).full_chat.bot_info or []
        else:
            from telethon.tl.functions.messages import GetFullChatRequest
            infos = (await self.client(GetFullChatRequest(entity.id))).full_chat.bot_info or []
        infos = [x for x in infos if x is not None]
        commands = [{"command": c.command, "text": c.description[:120]} for x in infos for c in (x.commands or [])]
        return {"about": (infos[0].description or "")[:500] if len(infos) == 1 else "", "commands": commands[:60]}

    async def _inline_query(self, peer, body):
        from telethon.tl.functions.messages import GetInlineBotResultsRequest
        name = text_arg(body, "bot", 40, "Bot", True).lstrip("@")
        bot = await self.client.get_entity(name)
        if not getattr(bot, "bot", False) or not getattr(bot, "bot_inline_placeholder", None):
            raise ToolError("Bu bot matn maydonidan ishlamaydi (inline emas).")
        found = await self.client(GetInlineBotResultsRequest(bot=bot, peer=await self.client.get_input_entity(peer), query=str(body.get("query") or "")[:256],
                                                             offset=str(body.get("offset") or "")[:64]))
        rows = []
        for r in found.results[:50]:
            media = getattr(r, "document", None) or getattr(r, "photo", None)
            row = {"id": r.id, "type": r.type, "title": (r.title or "")[:120], "text": (r.description or getattr(r.send_message, "message", "") or "")[:200]}
            if media is not None and getattr(media, "id", 0):
                row["doc"] = self._remember(media)
            rows.append(row)
        return {"query_id": str(found.query_id), "items": rows, "next": found.next_offset or "", "bot": card(bot)}

    async def _inline_send(self, peer, body):
        from telethon.tl.functions.messages import SendInlineBotResultRequest
        query, result = str(body.get("queryId") or ""), str(body.get("resultId") or "")[:256]
        if not re.fullmatch(r"-?\d{1,20}", query) or not result:
            raise ToolError("Natija tanlanmagan.")
        done = await self.client(SendInlineBotResultRequest(peer=await self.client.get_input_entity(peer), query_id=int(query), id=result,
                                                            reply_to=await self._reply(body), clear_draft=True))
        return {"msg_id": self._sent_id(done)}

    # ---------- xabar ma'lumoti ----------
    async def _transcribe(self, peer, body):
        from telethon.tl.functions.messages import TranscribeAudioRequest
        message = await self._message(peer, body, shareable=True)
        target = await self.client.get_input_entity(peer)
        for turn in range(10):
            done = await self.client(TranscribeAudioRequest(peer=target, msg_id=message.id))
            if not done.pending:
                break
            await asyncio.sleep(min(1 + turn, 3))
        if done.pending and not done.text:
            raise ToolError("Telegram hali matnga aylantirmoqda. Birozdan so'ng qayta bosing.", 202, "pending")
        return {"text": (done.text or "")[:6000], "left": done.trial_remains_num}

    async def _msg_link(self, peer, body):
        from telethon.tl.functions.channels import ExportMessageLinkRequest
        entity = await self._entity(peer, ("Channel",), "Havola faqat kanal va katta guruh xabarlarida bo'ladi.")
        return {"link": (await self.client(ExportMessageLinkRequest(channel=entity, id=ids(body)[0], thread=flag(body.get("thread")) or None))).link}

    async def _msg_info(self, peer, body):
        """Kim va qachon o'qigan, kim qanday reaksiya qo'ygan. Har qism alohida: biri bo'lmasa qolgani chiqadi."""
        from telethon.tl.functions import messages as m
        message, entity = await self._message(peer, body), await self._entity(peer)
        target, out = await self.client.get_input_entity(peer), {"date": 0, "views": 0, "forwards": 0, "readers": [], "reactions": [], "notes": []}
        out.update(date=stamp(message.date), edited=stamp(getattr(message, "edit_date", None)), views=int(message.views or 0), forwards=int(message.forwards or 0))
        if message.out and type(entity).__name__ == "User" and not getattr(entity, "bot", False):
            try:
                out["read_at"] = stamp((await self.client(m.GetOutboxReadDateRequest(peer=target, msg_id=message.id))).date)
            except Exception as e:  # noqa: BLE001
                name = type(e).__name__
                out["notes"].append("Hali o'qilmagan." if "NotReadYet" in name else "O'qilgan vaqti yashirilgan." if "Privacy" in name else "O'qilgan vaqti ma'lum emas.")
        elif message.out and not getattr(entity, "broadcast", False):
            try:
                rows = await self.client(m.GetMessageReadParticipantsRequest(peer=target, msg_id=message.id))
                out["readers"] = [{"id": str(r.user_id), "name": await self._name(r.user_id), "date": stamp(r.date)} for r in rows[:50]]
            except Exception:  # noqa: BLE001  (Telegram faqat kichik guruh va yangi xabarda beradi)
                out["notes"].append("Kim o'qigani faqat kichik guruh va yaqinda yuborilgan xabarda ko'rinadi.")
        if getattr(message, "reactions", None) is not None and not getattr(entity, "broadcast", False):
            try:
                from telethon import utils
                found = await self.client(m.GetMessageReactionsListRequest(peer=target, id=message.id, limit=50))
                names = {utils.get_peer_id(e): title_of(e) for e in [*found.users, *found.chats]}
                out["reactions"] = [{"id": str(utils.get_peer_id(r.peer_id)), "name": names.get(utils.get_peer_id(r.peer_id), "Noma'lum"),
                                     "e": getattr(r.reaction, "emoticon", None) or "•", "date": stamp(r.date)} for r in found.reactions]
            except Exception:  # noqa: BLE001
                out["notes"].append("Reaksiyalar ro'yxati bu suhbatda ochiq emas.")
        return out

    async def _name(self, user_id):
        try:
            return title_of(await self.client.get_entity(user_id))
        except Exception:  # noqa: BLE001
            return "Noma'lum"

    # ---------- jonli holat ----------
    def _watch(self):
        """Kiruvchi hodisalarni faqat tinglaydi (birinchi pulse so'rovida yoqiladi): tarmoqqa hech narsa yubormaydi."""
        if self._watching:
            return
        from telethon import events
        self.client.add_event_handler(self._on_update, events.Raw())
        self._watching = True

    async def _on_update(self, update):
        from telethon import utils
        from telethon.tl.types import PeerChannel, PeerChat
        name = type(update).__name__
        if name in ("UpdateUserTyping", "UpdateChatUserTyping", "UpdateChannelUserTyping"):
            who = update.user_id if name == "UpdateUserTyping" else utils.get_peer_id(update.from_id)
            peer = who if name == "UpdateUserTyping" else utils.get_peer_id(PeerChat(update.chat_id) if name == "UpdateChatUserTyping" else PeerChannel(update.channel_id))
            label = TYPING.get(type(update.action).__name__)
            row = self.typing.setdefault(peer, {})
            if label:
                row[who] = (label, time.time())
            else:
                row.pop(who, None)
            return
        if name == "UpdateUserStatus":
            self.online[update.user_id] = (type(update.status).__name__ == "UserStatusOnline", stamp(getattr(update.status, "was_online", None)))
            if len(self.online) > 3000:
                self.online.pop(next(iter(self.online)))
            return
        message = getattr(update, "message", None)
        peer = getattr(message, "peer_id", None) or getattr(update, "peer", None)
        if name in ("UpdateShortMessage", "UpdateShortChatMessage"):
            peer = update.user_id if name == "UpdateShortMessage" else PeerChat(update.chat_id)
        elif name in ("UpdateDeleteChannelMessages", "UpdateReadChannelOutbox"):
            peer = PeerChannel(update.channel_id)
        elif name == "UpdateDeleteMessages":
            peer = 0  # Telegram qaysi suhbat ekanini aytmaydi
        elif not name.startswith(("UpdateNew", "UpdateEdit", "UpdateReadHistoryOutbox", "UpdateMessageReactions", "UpdatePinned", "UpdateDraft")):
            return
        if peer is None:
            return
        self.seq += 1
        self.touched[peer if isinstance(peer, int) else utils.get_peer_id(peer)] = self.seq
        if len(self.touched) > 1000:
            self.touched = dict(sorted(self.touched.items(), key=lambda x: -x[1])[:500])

    async def _pulse(self, _peer, body):
        self._watch()
        since, now, typing = whole(body.get("since"), -1, 2**53, -1), time.time(), []
        for peer, people in list(self.typing.items()):
            fresh = {w: v for w, v in people.items() if now - v[1] < 6}
            if not fresh:
                self.typing.pop(peer, None)
                continue
            self.typing[peer] = fresh
            who, (label, _) = next(iter(fresh.items()))
            typing.append({"peer": str(peer), "name": await self._name(who) if who != peer else "", "label": label, "n": len(fresh)})
        # since > seq: xizmat qayta ishga tushgan, ilova hammasini yangilasin
        stale = since < 0 or since > self.seq
        watched = [int(x) for x in (body.get("peers") or [])[:100] if re.fullmatch(r"\d{1,20}", str(x))]
        return {"seq": self.seq, "changed": [] if stale else [str(p) for p, s in self.touched.items() if s > since], "restart": since > self.seq,
                "typing": typing[:40], "online": {str(p): {"on": self.online[p][0], "at": self.online[p][1]} for p in watched if p in self.online}}
