"""Stikerlar, saqlangan GIFlar va storylar. Ko'rish amallari «ko'rildi» belgisini yubormaydi."""
from __future__ import annotations

import asyncio
import base64
import inspect
import re

from live_actions import _protected_message
from plus_common import ToolError, card, flag, stamp, text_arg, title_of, whole

MEDIA_READ = frozenset({"stickers", "sticker_set", "sticker_thumbs", "sticker_search", "sticker_from", "gifs", "stories", "story_list", "story_media"})
MEDIA_WRITE = frozenset({"sticker_send", "sticker_fave", "sticker_add", "sticker_remove", "gif_save"})
MAX_DOCS = 4000
MAX_THUMB = 400 * 1024
MAX_STORY = 14 * 1024 * 1024


class MediaMixin:
    # ---------- hujjat keshi: UI faqat raqamli ID bilan ishlaydi ----------
    def _remember(self, doc):
        self.docs.pop(doc.id, None)
        self.docs[doc.id] = doc
        while len(self.docs) > MAX_DOCS:
            old = next(iter(self.docs))
            self.docs.pop(old)
            self.thumbs.pop(old, None)
        return str(doc.id)

    def _doc(self, body):
        raw = str(body.get("doc") or "")
        doc = self.docs.get(int(raw)) if re.fullmatch(r"-?\d{1,20}", raw) else None
        if doc is None:
            raise ToolError("Ro'yxat eskirgan. Oynani yopib qayta oching.", 404, "doc")
        return doc

    def _sticker_rows(self, docs):
        rows = []
        for d in docs or []:
            if type(d).__name__ != "Document":
                continue
            alt = next((a.alt for a in d.attributes if type(a).__name__ in ("DocumentAttributeSticker", "DocumentAttributeCustomEmoji")), "")
            rows.append({"doc": self._remember(d), "e": alt or "", "mime": d.mime_type})
        return rows

    @staticmethod
    def _set_row(s):
        return {"set": s.short_name, "title": s.title[:64], "count": s.count, "installed": bool(s.installed_date) and not s.archived}

    async def _stickers(self, _peer, _body):
        from telethon.tl.functions import messages as m
        everything, recent, faved = await asyncio.gather(self.client(m.GetAllStickersRequest(hash=0)), self.client(m.GetRecentStickersRequest(hash=0)),
                                                         self.client(m.GetFavedStickersRequest(hash=0)))
        return {"sets": [self._set_row(s) for s in everything.sets if not s.masks and not s.emojis][:200],
                "recent": self._sticker_rows(getattr(recent, "stickers", [])[:40]), "faved": self._sticker_rows(getattr(faved, "stickers", []))}

    @staticmethod
    def _set_input(body):
        from telethon.tl.types import InputStickerSetShortName
        name = str(body.get("set") or "")
        if not re.fullmatch(r"\w{1,64}", name):
            raise ToolError("Stiker to'plami tanlanmagan.")
        return InputStickerSetShortName(name)

    async def _sticker_set(self, _peer, body):
        from telethon.tl.functions.messages import GetStickerSetRequest
        found = await self.client(GetStickerSetRequest(stickerset=self._set_input(body), hash=0))
        return {**self._set_row(found.set), "items": self._sticker_rows(found.documents[:200]), "emoji": bool(found.set.emojis)}

    async def _sticker_search(self, _peer, body):
        from telethon.tl.functions.messages import SearchStickerSetsRequest
        found = await self.client(SearchStickerSetsRequest(q=text_arg(body, "query", 60, "Qidiruv", True, 2), hash=0))
        rows = []
        for x in getattr(found, "sets", [])[:20]:
            covers = getattr(x, "covers", None) or getattr(x, "documents", None) or [getattr(x, "cover", None)]
            rows.append({**self._set_row(x.set), "items": self._sticker_rows(covers[:5])})
        return {"sets": rows}

    async def _sticker_from(self, peer, body):
        """Xabardagi stikerning to'plami."""
        message = await self._message(peer, body)
        doc = getattr(message, "document", None)
        attr = next((a for a in getattr(doc, "attributes", None) or [] if type(a).__name__ == "DocumentAttributeSticker"), None)
        if attr is None:
            raise ToolError("Bu xabar stiker emas.")
        if type(attr.stickerset).__name__ == "InputStickerSetEmpty":
            raise ToolError("Bu stiker hech qaysi to'plamga kirmaydi.")
        from telethon.tl.functions.messages import GetStickerSetRequest
        found = await self.client(GetStickerSetRequest(stickerset=attr.stickerset, hash=0))
        return {**self._set_row(found.set), "items": self._sticker_rows(found.documents[:200]), "doc": str(doc.id)}

    async def _sticker_thumbs(self, _peer, body):
        wanted = [int(x) for x in (body.get("docs") or [])[:24] if re.fullmatch(r"-?\d{1,20}", str(x))]
        gate = asyncio.Semaphore(6)

        async def one(number):
            if number in self.thumbs or number not in self.docs:
                return
            async with gate:
                try:
                    self.thumbs[number] = await self._thumb(self.docs[number])
                except Exception:  # noqa: BLE001  (bitta rasm butun oynani to'xtatmasin)
                    pass

        await asyncio.gather(*(one(n) for n in wanted))
        return {"items": {str(n): self.thumbs[n] for n in wanted if self.thumbs.get(n)}}

    async def _thumb(self, doc):
        sizes = {getattr(s, "type", ""): s for s in (getattr(doc, "thumbs", None) or getattr(doc, "sizes", None) or [])
                 if type(s).__name__ in ("PhotoSize", "PhotoCachedSize", "PhotoSizeProgressive")}
        size = sizes.get("m") or sizes.get("s") or next(iter(sizes.values()), None)
        mime = getattr(doc, "mime_type", "")
        if size is not None:
            data = await self.client.download_media(doc, file=bytes, thumb=size)
        elif mime == "image/webp" and doc.size <= MAX_THUMB:
            data = await self.client.download_media(doc, file=bytes)
        else:
            return ""
        data = bytes(data or b"")
        if not data or len(data) > MAX_THUMB:
            return ""
        kind = "image/webp" if data[8:12] == b"WEBP" else "image/png" if data[:4] == b"\x89PNG" else "image/jpeg"
        return f"data:{kind};base64,{base64.b64encode(data).decode()}"

    async def _sticker_send(self, peer, body):
        """Stiker yoki saqlangan GIF yuboradi."""
        from telethon import utils
        from telethon.tl.functions.messages import SendMediaRequest
        from telethon.tl.types import InputMediaDocument
        doc = self._doc(body)
        done = await self.client(SendMediaRequest(peer=await self.client.get_input_entity(peer), media=InputMediaDocument(id=utils.get_input_document(doc)),
                                                  message="", silent=flag(body.get("silent")) or None, reply_to=await self._reply(body)))
        return {"msg_id": self._sent_id(done)}

    async def _sticker_fave(self, _peer, body):
        from telethon import utils
        from telethon.tl.functions.messages import FaveStickerRequest
        await self.client(FaveStickerRequest(id=utils.get_input_document(self._doc(body)), unfave=not flag(body.get("on"))))

    async def _sticker_add(self, _peer, body):
        from telethon.tl.functions.messages import InstallStickerSetRequest
        await self.client(InstallStickerSetRequest(stickerset=self._set_input(body), archived=False))

    async def _sticker_remove(self, _peer, body):
        from telethon.tl.functions.messages import UninstallStickerSetRequest
        await self.client(UninstallStickerSetRequest(stickerset=self._set_input(body)))

    async def _gifs(self, _peer, _body):
        from telethon.tl.functions.messages import GetSavedGifsRequest
        found = await self.client(GetSavedGifsRequest(hash=0))
        return {"items": self._sticker_rows(getattr(found, "gifs", [])[:100])}

    async def _gif_save(self, peer, body):
        from telethon import utils
        from telethon.tl.functions.messages import SaveGifRequest
        message = await self._message(peer, body, shareable=True)
        doc = getattr(message, "document", None)
        if not any(type(a).__name__ == "DocumentAttributeAnimated" for a in getattr(doc, "attributes", None) or []):
            raise ToolError("Bu xabar GIF emas.")
        await self.client(SaveGifRequest(id=utils.get_input_document(doc), unsave=False))

    # ---------- storylar: Telegramga «ko'rildi» yuborilmaydi ----------
    async def _stories(self, _peer, _body):
        from telethon import utils
        from telethon.tl.functions.stories import GetAllStoriesRequest
        found = await self.client(GetAllStoriesRequest())
        known = {utils.get_peer_id(e): e for e in [*getattr(found, "users", []), *getattr(found, "chats", [])]}
        rows = []
        for p in getattr(found, "peer_stories", []):
            peer_id = utils.get_peer_id(p.peer)
            if peer_id in known and p.stories:
                rows.append({**card(known[peer_id]), "count": len(p.stories), "unseen": sum(1 for s in p.stories if s.id > (p.max_read_id or 0)),
                             "date": max((stamp(getattr(s, "date", None)) for s in p.stories), default=0)})
        return {"items": rows}

    async def _story_list(self, peer, _body):
        from telethon.tl.functions.stories import GetPeerStoriesRequest, GetStoriesByIDRequest
        target = await self.client.get_input_entity(peer)
        found = await self.client(GetPeerStoriesRequest(peer=target))
        numbers = [s.id for s in found.stories.stories if type(s).__name__ != "StoryItemDeleted"][:100]
        if not numbers:
            return {"items": []}
        full = await self.client(GetStoriesByIDRequest(peer=target, id=numbers))
        return {"items": [self._story_row(s) for s in full.stories if type(s).__name__ == "StoryItem"]}

    @staticmethod
    def _story_row(s):
        media = type(s.media).__name__
        return {"id": s.id, "date": stamp(s.date), "expires": stamp(s.expire_date), "text": "" if s.noforwards else (s.caption or "")[:1000],
                "video": media == "MessageMediaDocument", "protected": bool(s.noforwards), "views": int(getattr(s.views, "views_count", 0) or 0)}

    async def _story_media(self, peer, body):
        from telethon.tl.functions.stories import GetStoriesByIDRequest
        number = whole(body.get("story"), 1, 2**31 - 1, 0)
        found = await self.client(GetStoriesByIDRequest(peer=await self.client.get_input_entity(peer), id=[number]))
        story = next((s for s in found.stories if type(s).__name__ == "StoryItem"), None)
        if story is None:
            raise ToolError("Story muddati tugagan yoki o'chirilgan.", 404, "story")
        if story.noforwards:
            raise ToolError("Muallif bu storyni himoyalagan. Uni Telegram ilovasida ko'ring.", 403, "privacy")
        doc = getattr(story.media, "document", None)
        declared = int(getattr(doc, "size", 0) or 0) if doc is not None else 0
        if declared > MAX_STORY:
            raise ToolError("Video juda katta. Uni Telegram ilovasida ko'ring.", 413, "file")

        def progress(current, _total):
            if current is not None and int(current) > MAX_STORY:
                raise ToolError("Story limitdan katta.", 413, "file")

        kwargs = {}
        try:
            parameters = inspect.signature(self.client.download_media).parameters
            if "progress_callback" in parameters or any(p.kind == inspect.Parameter.VAR_KEYWORD for p in parameters.values()):
                kwargs["progress_callback"] = progress
        except (TypeError, ValueError):
            kwargs["progress_callback"] = progress
        data = bytes(await self.client.download_media(story.media, file=bytes, **kwargs) or b"")
        if not data:
            raise ToolError("Story yuklanmadi.", 502, "file")
        if len(data) > MAX_STORY:
            raise ToolError("Story limitdan katta.", 413, "file")
        mime = getattr(doc, "mime_type", "") if doc is not None else "image/jpeg"
        if mime not in ("image/jpeg", "image/png", "image/webp", "video/mp4", "video/webm", "video/quicktime"):
            raise ToolError("Bu story turi ilovada ochilmaydi.")
        return {"data": f"data:{mime};base64,{base64.b64encode(data).decode()}", "video": mime.startswith("video/")}
