"""Xabar va suhbat uchun qo'shimcha maydonlar: matn bezagi, bot tugmalari, havola ko'rinishi,
izohlar soni, forum, qoralama va o'qilganlik chegarasi. Faqat o'qiydi: tarmoq so'rovi yubormaydi.
"""
from __future__ import annotations

from typing import Any

MAX_ENTITIES = 200
ENTITY_KINDS = {
    "MessageEntityBold": "bold", "MessageEntityItalic": "italic", "MessageEntityUnderline": "underline",
    "MessageEntityStrike": "strike", "MessageEntitySpoiler": "spoiler", "MessageEntityCode": "code",
    "MessageEntityPre": "pre", "MessageEntityBlockquote": "quote", "MessageEntityTextUrl": "link",
    "MessageEntityUrl": "url", "MessageEntityMention": "mention", "MessageEntityMentionName": "user",
    "MessageEntityHashtag": "hashtag", "MessageEntityCashtag": "hashtag", "MessageEntityBotCommand": "command",
    "MessageEntityEmail": "email", "MessageEntityPhone": "phone",
    "MessageEntityCustomEmoji": "emoji",
}


def _text(value: Any) -> str:
    """TextWithEntities yoki oddiy matn."""
    return str(getattr(value, "text", value) or "")


def entities(message: Any) -> list[dict]:
    """Bezaklar (offset/uzunlik UTF-16 birligida: JavaScript satri bilan bir xil)."""
    out = []
    rows = getattr(message, "entities", None)
    for e in (rows if isinstance(rows, (list, tuple)) else [])[:MAX_ENTITIES]:
        kind = ENTITY_KINDS.get(type(e).__name__)
        if not kind:
            continue
        row = {"t": kind, "o": int(e.offset), "l": int(e.length)}
        if kind == "link":
            row["u"] = str(e.url or "")[:2000]
        elif kind == "user":
            row["id"] = int(e.user_id)
        elif kind == "pre" and getattr(e, "language", ""):
            row["lang"] = str(e.language)[:30]
        elif kind == "quote" and getattr(e, "collapsed", False):
            row["c"] = 1
        elif kind == "emoji":
            row["d"] = str(e.document_id)
        out.append(row)
    return out


def todo_list(message: Any) -> dict | None:
    """Vazifalar ro'yxati (checklist): bajarilgani va kim bajargani."""
    media = getattr(message, "media", None)
    if type(media).__name__ != "MessageMediaToDo":
        return None
    from live_actions import _protected_message
    if _protected_message(message):
        return {"protected": True}
    done = {c.id: c for c in media.completions or []}
    names = {}
    for x in done.values():
        who = _peer_id(x.completed_by)
        found = getattr(message, "_entities", None) or {}
        entity = found.get(who) if isinstance(found, dict) else None
        names[x.id] = str(getattr(entity, "first_name", None) or getattr(entity, "title", None) or "")[:40]
    mine = bool(getattr(message, "out", False))
    locked = type(getattr(message, "fwd_from", None)).__name__ == "MessageFwdHeader"
    return {"title": _text(media.todo.title)[:255], "append": not locked and (mine or bool(media.todo.others_can_append)),
            "complete": not locked and (mine or bool(media.todo.others_can_complete)),
            "items": [{"id": int(i.id), "text": _text(i.title)[:200], **({"done": True, "by": names[i.id], "at": int(done[i.id].date.timestamp()) if done[i.id].date else 0} if i.id in done else {})}
                      for i in (media.todo.list or [])[:60]]}


BUTTON_KINDS = {
    "InlineButtonTypeCallback": "callback", "InlineButtonTypeUrl": "url", "InlineButtonTypeUrlAuth": "url",
    "InlineButtonTypeCopy": "copy", "InlineButtonTypeSwitchInline": "inline", "InlineButtonTypeUserProfile": "user",
    "InlineButtonTypeWebView": "app", "InlineButtonTypeBuy": "app", "InlineButtonTypeGame": "app",
    "ButtonTypeDefault": "text",
}


def buttons(message: Any) -> dict:
    """Bot tugmalari. Callback ma'lumoti UI ga berilmaydi: tugma qator/ustun bo'yicha bosiladi."""
    markup = getattr(message, "reply_markup", None)
    name = type(markup).__name__
    if name not in ("ReplyInlineMarkup", "ReplyKeyboardMarkup"):
        return {}
    rows = []
    for row in (markup.rows or [])[:40]:
        line = []
        for b in (row.buttons or [])[:12]:
            kind = BUTTON_KINDS.get(type(b.type).__name__, "app")
            item = {"text": str(b.text or "")[:120], "k": kind}
            if kind == "url":
                item["u"] = str(b.type.url or "")[:2000]
            elif kind == "copy":
                item["u"] = str(b.type.copy_text or "")[:300]
            elif kind == "inline":
                item["u"] = str(b.type.query or "")[:300]
            elif kind == "user":
                item["id"] = int(b.type.user_id)
            line.append(item)
        rows.append(line)
    return {"buttons" if name == "ReplyInlineMarkup" else "keyboard": rows} if rows else {}


def web_preview(message: Any) -> dict | None:
    media = getattr(message, "media", None)
    page = getattr(media, "webpage", None)
    if type(page).__name__ != "WebPage":
        return None
    return {"url": str(page.url or "")[:2000], "site": str(page.site_name or page.display_url or "")[:80],
            "title": str(page.title or "")[:160], "text": str(page.description or "")[:400],
            "photo": type(getattr(page, "photo", None)).__name__ == "Photo"}


def waveform(raw: Any) -> list[int]:
    """Telegram to'lqini: 5 bitli 100 ta qiymat (0–31), baytlarga ketma-ket joylangan."""
    data = bytes(raw or b"")[:63]
    bits = int.from_bytes(data, "little")
    return [(bits >> (i * 5)) & 31 for i in range(min(100, len(data) * 8 // 5))]


def media_details(message: Any) -> dict | None:
    """Pleyer va ko'rish oynasi uchun: o'lcham, davomiylik, to'lqin, qo'shiq nomi."""
    media = getattr(message, "media", None)
    name = type(media).__name__
    if name == "MessageMediaPhoto":
        sizes = [s for s in (getattr(getattr(media, "photo", None), "sizes", None) or []) if getattr(s, "w", 0)]
        best = max(sizes, key=lambda s: s.w * s.h, default=None)
        return {"kind": "photo", "w": int(best.w), "h": int(best.h)} if best else {"kind": "photo"}
    if name != "MessageMediaDocument" or type(getattr(media, "document", None)).__name__ != "Document":
        return None
    out: dict[str, Any] = {"kind": "file"}
    for a in media.document.attributes or []:
        kind = type(a).__name__
        if kind == "DocumentAttributeAudio":
            out.update(kind="voice" if a.voice else "music", dur=round(float(a.duration or 0), 1))
            if a.waveform:
                out["wave"] = waveform(a.waveform)
            if a.title:
                out["title"] = str(a.title)[:120]
            if a.performer:
                out["performer"] = str(a.performer)[:120]
        elif kind == "DocumentAttributeVideo":
            out.update(kind="round" if a.round_message else "gif" if out["kind"] == "gif" else "video",
                       dur=round(float(a.duration or 0), 1), w=int(a.w or 0), h=int(a.h or 0))
        elif kind == "DocumentAttributeAnimated":
            out["kind"] = "gif"
        elif kind == "DocumentAttributeSticker":
            return None
        elif kind == "DocumentAttributeImageSize":
            out.update(w=int(a.w or 0), h=int(a.h or 0))
    if out["kind"] == "file" and str(media.document.mime_type or "").startswith("image/"):
        out["kind"] = "photo"
    if out["kind"] == "file":
        return None
    if getattr(media, "spoiler", False):
        out["spoiler"] = True
    return out


def _peer_id(peer: Any) -> int:
    if peer is None:
        return 0
    from telethon import utils
    try:
        return int(utils.get_peer_id(peer))
    except (TypeError, ValueError):
        return 0


def message_extras(message: Any) -> dict:
    """read_chat qatoriga qo'shiladigan ixtiyoriy maydonlar (bo'sh bo'lsa umuman qo'shilmaydi)."""
    out: dict[str, Any] = {}
    rows = entities(message)
    if rows:
        out["entities"] = rows
    out.update(buttons(message))
    details = media_details(message)
    if details:
        out["av"] = details
    todo = todo_list(message)
    if todo:
        out["todo"] = todo
    web = web_preview(message)
    if web:
        out["web"] = web
    dice = getattr(message, "media", None)
    if type(dice).__name__ == "MessageMediaDice":
        out["dice"] = {"e": str(dice.emoticon or "")[:8], "v": int(dice.value or 0)}
    replies = getattr(message, "replies", None)
    if type(replies).__name__ == "MessageReplies" and (replies.comments or replies.replies):
        out["replies"] = {"n": int(replies.replies or 0), "comments": bool(replies.comments)}
    for source, target in (("forwards", "forwards"), ("grouped_id", "grouped"), ("via_bot_id", "via_bot")):
        value = getattr(message, source, None)
        if isinstance(value, int) and value > 0:
            out[target] = str(value) if target == "grouped" else value
    author = getattr(message, "post_author", None)
    if isinstance(author, str) and author:
        out["author"] = author[:80]
    reply = getattr(message, "reply_to", None)
    if type(reply).__name__ == "MessageReplyHeader":
        if reply.quote_text:
            out["quote"] = str(reply.quote_text)[:600]
        if reply.forum_topic:
            out["topic"] = int(reply.reply_to_top_id or reply.reply_to_msg_id or 0)
    fwd = getattr(message, "fwd_from", None)
    if type(fwd).__name__ == "MessageFwdHeader" and fwd.channel_post:
        origin = _peer_id(fwd.from_id)
        if origin:
            out["origin"] = {"peer": str(origin), "msg": int(fwd.channel_post)}
    return out


PRESENCE = {"UserStatusOnline": "online", "UserStatusOffline": "offline", "UserStatusRecently": "recently",
            "UserStatusLastWeek": "week", "UserStatusLastMonth": "month"}


def dialog_extras(dialog: Any) -> dict:
    """Suhbatlar ro'yxati uchun: ✓✓ chegarasi, Telegramdagi qoralama, forum, onlayn holat."""
    out: dict[str, Any] = {}
    raw, entity = getattr(dialog, "dialog", None), getattr(dialog, "entity", None)
    if type(raw).__name__ == "Dialog":
        out["read_out"] = int(raw.read_outbox_max_id or 0)
        if raw.unread_mark:
            out["unread_mark"] = True
        if raw.unread_reactions_count:
            out["reactions_unread"] = int(raw.unread_reactions_count)
        draft = raw.draft
        if type(draft).__name__ == "DraftMessage" and draft.message:
            out["draft"], out["draft_at"] = str(draft.message)[:4096], int(draft.date.timestamp()) if draft.date else 0
    kind = type(entity).__name__
    if kind == "User":
        out["contact"] = bool(entity.contact)
        if not entity.bot and not entity.is_self:
            state = PRESENCE.get(type(entity.status).__name__, "")
            if state:
                out["status"] = state
        if entity.is_self:
            out["self"] = True
        if entity.premium:
            out["premium"] = True
    elif kind in ("Channel", "Chat"):
        out["creator"] = bool(entity.creator)
        out["admin"] = bool(entity.creator or entity.admin_rights)
        if getattr(entity, "forum", False):
            out["forum"] = True
        if getattr(entity, "noforwards", False):
            out["noforwards"] = True
        # Kanalga yozish huquqi: oddiy obunachi yoza olmaydi
        if getattr(entity, "broadcast", False):
            out["can_post"] = bool(entity.creator or getattr(entity.admin_rights, "post_messages", False))
    return out
