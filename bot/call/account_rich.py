"""Boy xabarlar (4.7): harakatli Premium emoji, to'liq so'rovnoma, vazifalar ro'yxati, kanal statistikasi,
rasmdagi matn va maxfiylik istisnolari.

O'qish amallari hech narsani belgilamaydi va yubormaydi; himoyalangan xabarning mazmuni berilmaydi.
Rasmdagi matn shu kompyuterda o'qiladi: rasm hech qayerga yuborilmaydi.
"""
from __future__ import annotations

import asyncio
import hashlib
import json
import os
import random
import re
import tempfile
import time
from pathlib import Path

import photo_text
from live_actions import _poll_media, _protected_message
from plus_common import ToolError, card, flag, ids, stamp, text_arg, whole

RICH_READ = frozenset({"emoji_files", "poll_votes", "stats", "stats_graph", "stats_message", "photo_text", "privacy_people"})
RICH_WRITE = frozenset({"react_custom", "poll_send", "poll_add", "todo_send", "todo_mark", "todo_add", "privacy_people_set"})
EMOJI_BYTES = 1024 * 1024
EMOJI_TYPES = {"application/x-tgsticker", "video/webm", "image/webp"}
MAX_OPTIONS, MAX_TASKS = 12, 30
CLOSE_IN = {0, 30, 60, 300, 600, 3600, 86400, 604800, 2592000}
PHOTO_BYTES = 20 * 1024 * 1024
KEEP_RULES = ("PrivacyValueAllowCloseFriends", "PrivacyValueAllowPremium", "PrivacyValueAllowBots", "PrivacyValueDisallowBots")
COLOR = re.compile(r"#[0-9A-Fa-f]{6}$")


def rich_text(value):
    from telethon.tl.types import TextWithEntities
    return TextWithEntities(text=value, entities=[])


def lines(body, key, maximum, low, high, label):
    """Bo'sh bo'lmagan, takrorlanmaydigan qatorlar."""
    raw = body.get(key) if isinstance(body.get(key), list) else []
    out = [str(x).strip() for x in raw if isinstance(x, (str, int, float)) and not isinstance(x, bool) and str(x).strip()]
    if not low <= len(out) <= high:
        raise ToolError(f"{label}: {low} tadan {high} tagacha yozing.")
    if any(len(x) > maximum for x in out):
        raise ToolError(f"{label}: har biri {maximum} belgidan oshmasin.")
    if len({x.casefold() for x in out}) != len(out):
        raise ToolError(f"{label}: bir xil yozuv takrorlangan.")
    return out


def numbers(body, key, high):
    raw = body.get(key) if isinstance(body.get(key), list) else []
    return list(dict.fromkeys(int(x) for x in raw[:200] if str(x).isdigit() and int(x) <= high))


def chart(graph) -> dict:
    """Telegram grafigi → {title, x, series}. Asinxron bo'lsa {token}, bo'sh bo'lsa {}."""
    name = type(graph).__name__
    if name == "StatsGraphAsync":
        return {"token": str(graph.token)[:2000]}
    if name != "StatsGraph":
        return {}
    try:
        data = json.loads(graph.json.data)
        types, names, colors = data.get("types") or {}, data.get("names") or {}, data.get("colors") or {}
        x, series = [], []
        for column in data["columns"]:
            key, values = str(column[0]), [int(v or 0) for v in column[1:][-400:]]
            if types.get(key) == "x" or key == "x":
                x = values
                continue
            color = COLOR.search(str(colors.get(key) or ""))
            series.append({"name": str(names.get(key) or key)[:60], "color": color.group(0) if color else "", "type": str(types.get(key) or "line")[:8], "values": values})
    except (AttributeError, KeyError, IndexError, TypeError, ValueError):
        return {}
    size = len(x)
    series = [s for s in series if len(s["values"]) == size][:16]
    if not size or not series:
        return {}
    return {"title": str(data.get("title") or "")[:80], "x": x, "series": series, "stacked": bool(data.get("stacked")), "percentage": bool(data.get("percentage"))}


def change(value) -> dict:
    return {"now": round(float(getattr(value, "current", 0) or 0), 1), "was": round(float(getattr(value, "previous", 0) or 0), 1)}


CHANNEL_CARDS = ("followers", "views_per_post", "shares_per_post", "reactions_per_post", "views_per_story", "shares_per_story", "reactions_per_story")
GROUP_CARDS = ("members", "messages", "viewers", "posters")
CHANNEL_GRAPHS = ("growth", "followers", "interactions", "views_by_source", "new_followers_by_source", "top_hours", "mute", "languages", "reactions_by_emotion",
                  "story_interactions", "story_reactions_by_emotion", "iv_interactions")
GROUP_GRAPHS = ("growth", "members", "messages", "actions", "new_members_by_source", "top_hours", "weekdays", "languages")


def privacy_rules(now, value=None, allow=None, deny=None):
    """Joriy qoidalardan yangisini tuzadi: berilmagan qism o'zgarmaydi. allow/deny: InputUser ro'yxati."""
    from telethon import utils
    from telethon.tl import types as t
    people = {x.id: x for x in now.users}
    base, users, rest = "nobody", {"Allow": [], "Disallow": []}, []
    for rule in now.rules:
        kind = type(rule).__name__
        if kind in ("PrivacyValueAllowUsers", "PrivacyValueDisallowUsers"):
            users["Allow" if "ValueAllow" in kind else "Disallow"] += [utils.get_input_user(people[i]) for i in rule.users if i in people]
        elif kind in ("PrivacyValueAllowChatParticipants", "PrivacyValueDisallowChatParticipants"):
            rest.append(getattr(t, f"Input{kind}")(chats=list(rule.chats)))
        elif kind in KEEP_RULES:
            rest.append(getattr(t, f"Input{kind}")())
        elif kind == "PrivacyValueAllowAll":
            base = "everybody"
        elif kind == "PrivacyValueAllowContacts":
            base = "contacts"
    value = value or base
    users = {"Allow": users["Allow"] if allow is None else allow, "Disallow": users["Disallow"] if deny is None else deny}
    # «Hamma» bo'lsa ruxsat istisnosi, «Hech kim» bo'lsa taqiq istisnosi ma'nosiz: ular ham saqlanadi (qiymat qaytsa kerak bo'ladi)
    rules = [getattr(t, f"InputPrivacyValue{side}Users")(users=rows) for side, rows in users.items() if rows]
    tail = {"everybody": [t.InputPrivacyValueAllowAll()], "contacts": [t.InputPrivacyValueAllowContacts(), t.InputPrivacyValueDisallowAll()],
            "nobody": [t.InputPrivacyValueDisallowAll()]}[value]
    return [*rules, *rest, *tail]


class RichMixin:
    # ---------- Premium emoji ----------
    async def _emoji_files(self, _peer, body):
        """Emoji fayllarini keshga oladi va kalitini beradi (kichik fayllar, bir martada 60 tagacha)."""
        from telethon.tl.functions.messages import GetCustomEmojiDocumentsRequest
        wanted = list(dict.fromkeys(int(x) for x in (body.get("docs") or [])[:60] if re.fullmatch(r"-?\d{1,20}", str(x))))
        missing = [n for n in wanted if n not in self.emoji]
        if missing:
            for doc in await self.client(GetCustomEmojiDocumentsRequest(document_id=missing)):
                if type(doc).__name__ == "Document":
                    self.emoji[doc.id] = doc
            while len(self.emoji) > 3000:
                self.emoji.pop(next(iter(self.emoji)))
        folder, gate = self._cache(), asyncio.Semaphore(6)

        async def one(number):
            doc = self.emoji.get(number)
            if doc is None or doc.mime_type not in EMOJI_TYPES or not 0 < doc.size <= EMOJI_BYTES:
                return None
            key = hashlib.sha256(f"emoji:{doc.id}:{doc.size}".encode()).hexdigest()[:32]
            file = folder / f"{key}.bin"
            if not file.is_file() or file.stat().st_size != doc.size:
                async with gate:
                    try:
                        data = bytes(await self.client.download_media(doc, file=bytes) or b"")
                    except Exception:  # noqa: BLE001  (bitta emoji qolganini to'xtatmasin: o'rnida oddiy emoji turadi)
                        return None
                if len(data) != doc.size:
                    return None
                part = folder / f"{key}.{random.getrandbits(32):08x}.part"
                part.write_bytes(data)
                (folder / f"{key}.json").write_text(json.dumps({"size": doc.size, "mime": doc.mime_type, "name": "emoji"}), encoding="utf-8")
                os.replace(part, file)
            else:
                os.utime(file)
            attr = next((a for a in doc.attributes if type(a).__name__ == "DocumentAttributeCustomEmoji"), None)
            return str(number), {"key": key, "mime": doc.mime_type, "e": str(getattr(attr, "alt", "") or "")[:16], **({"tint": True} if getattr(attr, "text_color", False) else {})}

        rows = await asyncio.gather(*(one(n) for n in wanted))
        return {"items": dict(r for r in rows if r)}

    async def _react_custom(self, peer, body):
        """Xabardagi Premium emoji reaksiyasiga qo'shilish yoki undan chiqish. Boshqa reaksiyalar saqlanadi."""
        from telethon.tl.functions.messages import SendReactionRequest
        from telethon.tl.types import ReactionCustomEmoji
        raw = str(body.get("doc") or "")
        if not re.fullmatch(r"\d{1,20}", raw):
            raise ToolError("Reaksiya tanlanmagan.")
        message = await self._message(peer, body)
        mine = [r.reaction for r in getattr(message.reactions, "results", None) or [] if r.chosen_order is not None and type(r.reaction).__name__ != "ReactionPaid"]
        rest = [r for r in mine if getattr(r, "document_id", None) != int(raw)]
        wanted = [*rest, ReactionCustomEmoji(document_id=int(raw))] if flag(body.get("on")) else rest
        await self.client(SendReactionRequest(peer=await self.client.get_input_entity(peer), msg_id=message.id, reaction=wanted[-3:]))

    # ---------- so'rovnoma ----------
    async def _poll_message(self, peer, body):
        message = await self._message(peer, body, shareable=True)
        media = _poll_media(message)
        poll = getattr(media, "poll", None)
        if poll is None:
            raise ToolError("Bu xabarda so'rovnoma yo'q.", 404, "poll")
        return message, media, poll

    async def _poll_votes(self, peer, body):
        """Ochiq so'rovnomada kim qaysi variantni tanlagani."""
        from telethon import utils
        from telethon.tl.functions.messages import GetPollVotesRequest
        message, _media, poll = await self._poll_message(peer, body)
        if not poll.public_voters:
            raise ToolError("Bu so'rovnoma anonim: ovoz berganlar ko'rinmaydi.")
        answers, option = list(poll.answers), None
        if body.get("option") is not None:
            option = answers[whole(body.get("option"), 0, len(answers) - 1, 0)].option
        found = await self.client(GetPollVotesRequest(peer=await self.client.get_input_entity(peer), id=message.id, limit=whole(body.get("limit"), 1, 50, 50),
                                                      option=option, offset=text_arg(body, "after", 200) or None))
        known = {utils.get_peer_id(e): e for e in [*found.users, *found.chats]}
        order = {a.option: i for i, a in enumerate(answers)}
        rows = []
        for v in found.votes:
            who = known.get(utils.get_peer_id(v.peer))
            if who is not None:
                picked = list(getattr(v, "options", None) or [getattr(v, "option", None) or option])
                rows.append({**card(who), "date": stamp(v.date), "options": [order[o] for o in picked if o in order]})
        return {"items": rows, "count": int(found.count or 0), "after": found.next_offset or ""}

    async def _media_send(self, peer, body, media):
        from telethon.tl.functions.messages import SendMediaRequest
        done = await self.client(SendMediaRequest(peer=await self.client.get_input_entity(peer), media=media, message="", reply_to=await self._reply(body),
                                                  **await self._delivery(peer, body)))
        return {"msg_id": self._sent_id(done), "scheduled": bool(body.get("schedule") or body.get("whenOnline"))}

    async def _poll_send(self, peer, body):
        from telethon.tl import types as t
        question = text_arg(body, "question", 255, "Savol", True)
        options = lines(body, "options", 100, 2, MAX_OPTIONS, "Variantlar")
        quiz, multiple = flag(body.get("quiz")), flag(body.get("multiple"))
        correct = numbers(body, "correct", len(options) - 1)
        if quiz and not correct:
            raise ToolError("Viktorinada to'g'ri javobni belgilang.")
        if quiz and len(correct) > 1 and not multiple:
            raise ToolError("Bir nechta to'g'ri javob uchun «bir nechta javob» ni yoqing.")
        if quiz and flag(body.get("openAnswers")):
            raise ToolError("Viktorinaga boshqalar variant qo'sha olmaydi.")
        close_in = whole(body.get("closeIn"), 0, 2592000, 0)
        if close_in not in CLOSE_IN:
            raise ToolError("Muddat noto'g'ri.")
        entity = await self.client.get_entity(peer)
        public = flag(body.get("publicVoters"))
        if public and getattr(entity, "broadcast", False):
            raise ToolError("Kanalda so'rovnoma faqat anonim bo'ladi.")
        hide = flag(body.get("hideResults"))
        if hide and not close_in:
            raise ToolError("Natijani oxirigacha yashirish uchun muddat tanlang.")
        solution = text_arg(body, "explanation", 200, "Izoh") if quiz else ""
        rng = random.SystemRandom()
        poll = t.Poll(id=rng.randint(1, 2**31 - 1), question=rich_text(question), hash=0,
                      answers=[t.PollAnswer(text=rich_text(x), option=bytes([i + 1])) for i, x in enumerate(options)],
                      public_voters=public or None, multiple_choice=multiple or None, quiz=quiz or None, open_answers=flag(body.get("openAnswers")) or None,
                      revoting_disabled=flag(body.get("noRevote")) or None, shuffle_answers=flag(body.get("shuffle")) or None,
                      hide_results_until_close=hide or None, close_period=close_in or None)
        return await self._media_send(peer, body, t.InputMediaPoll(poll=poll, correct_answers=correct if quiz else None, solution=solution or None,
                                                                   solution_entities=[] if solution else None))

    async def _poll_add(self, peer, body):
        from telethon.tl.functions.messages import AddPollAnswerRequest
        from telethon.tl.types import InputPollAnswer
        message, _media, poll = await self._poll_message(peer, body)
        if poll.closed or not poll.open_answers:
            raise ToolError("Bu so'rovnomaga variant qo'shib bo'lmaydi.")
        text = text_arg(body, "text", 100, "Variant", True)
        if any(str(getattr(a.text, "text", a.text)).casefold() == text.casefold() for a in poll.answers):
            raise ToolError("Bunday variant allaqachon bor.")
        await self.client(AddPollAnswerRequest(peer=await self.client.get_input_entity(peer), msg_id=message.id, answer=InputPollAnswer(text=rich_text(text))))

    # ---------- vazifalar ro'yxati ----------
    async def _todo_message(self, peer, body, right):
        message = await self._message(peer, body, shareable=True)
        media = getattr(message, "media", None)
        if type(media).__name__ != "MessageMediaToDo":
            raise ToolError("Bu xabar vazifalar ro'yxati emas.", 404, "todo")
        if message.fwd_from:
            raise ToolError("Uzatilgan ro'yxatni o'zgartirib bo'lmaydi: asl xabarni oching.")
        if not message.out and not getattr(media.todo, right):
            raise ToolError("Ro'yxat egasi buni boshqalarga yopib qo'ygan.", 403, "todo")
        return message, media

    async def _todo_send(self, peer, body):
        from telethon.tl import types as t
        tasks = lines(body, "items", 200, 1, MAX_TASKS, "Vazifalar")
        todo = t.TodoList(title=rich_text(text_arg(body, "title", 255, "Ro'yxat nomi", True)), list=[t.TodoItem(id=i + 1, title=rich_text(x)) for i, x in enumerate(tasks)],
                          others_can_append=flag(body.get("append")) or None, others_can_complete=flag(body.get("complete")) or None)
        return await self._media_send(peer, body, t.InputMediaTodo(todo=todo))

    async def _todo_mark(self, peer, body):
        from telethon.tl.functions.messages import ToggleTodoCompletedRequest
        message, media = await self._todo_message(peer, body, "others_can_complete")
        known, on = {x.id for x in media.todo.list}, flag(body.get("on"))
        wanted = [n for n in numbers(body, "items", 2**31 - 1) if n in known]
        if not wanted:
            raise ToolError("Vazifa topilmadi: ro'yxat o'zgargan bo'lishi mumkin.", 404, "todo")
        await self.client(ToggleTodoCompletedRequest(peer=await self.client.get_input_entity(peer), msg_id=message.id, completed=wanted if on else [], incompleted=[] if on else wanted))

    async def _todo_add(self, peer, body):
        from telethon.tl.functions.messages import AppendTodoListRequest
        from telethon.tl.types import TodoItem
        message, media = await self._todo_message(peer, body, "others_can_append")
        free = MAX_TASKS - len(media.todo.list)
        if free < 1:
            raise ToolError(f"Ro'yxat to'lgan: ko'pi bilan {MAX_TASKS} ta vazifa.")
        tasks, first = lines(body, "items", 200, 1, free, "Vazifalar"), max((x.id for x in media.todo.list), default=0) + 1
        await self.client(AppendTodoListRequest(peer=await self.client.get_input_entity(peer), msg_id=message.id,
                                                list=[TodoItem(id=first + i, title=rich_text(x)) for i, x in enumerate(tasks)]))

    # ---------- statistika ----------
    async def _stats_entity(self, peer):
        """Kanal/superguruh va statistika serveri raqami (Telegram so'rovni aynan o'sha serverga talab qiladi)."""
        from telethon.tl.functions.channels import GetFullChannelRequest
        entity = await self._entity(peer, ("Channel",), "Telegram statistikasi faqat kanal va superguruhda bor.")
        channel = await self.client.get_input_entity(entity)
        hit = self.stats_dc.get(entity.id)
        if not hit or time.time() - hit[2] > 600:
            full = (await self.client(GetFullChannelRequest(entity))).full_chat
            hit = self.stats_dc[entity.id] = (bool(full.can_view_stats), int(full.stats_dc or 0), time.time())
        return entity, channel, hit

    async def _stats_call(self, dc, request):
        from telethon.errors import StatsMigrateError
        if not dc or dc == self.client.session.dc_id:
            try:
                return await self.client(request)
            except StatsMigrateError as e:
                dc = e.dc
        sender = await self.client._borrow_exported_sender(dc)
        try:
            return await asyncio.wait_for(sender.send(request), 40)
        finally:
            await self.client._return_exported_sender(sender)

    async def _stats(self, peer, body):
        from telethon.tl.functions import stats as s
        entity, channel, (allowed, dc, _) = await self._stats_entity(peer)
        if not allowed:
            raise ToolError("Telegram bu suhbat uchun statistika bermayapti: siz admin emassiz yoki kanal hali kichik.", 403, "stats")
        group = not getattr(entity, "broadcast", False)
        dark = flag(body.get("dark")) or None
        data = await self._stats_call(dc, (s.GetMegagroupStatsRequest if group else s.GetBroadcastStatsRequest)(channel, dark=dark))
        graphs = [{"id": name, **chart(getattr(data, f"{name}_graph", None))} for name in (GROUP_GRAPHS if group else CHANNEL_GRAPHS)]
        out = {"group": group, "from": stamp(data.period.min_date), "to": stamp(data.period.max_date), "graphs": [g for g in graphs if len(g) > 1],
               "cards": [{"id": name, **change(getattr(data, name, None))} for name in (GROUP_CARDS if group else CHANNEL_CARDS)]}
        if group:
            known = {u.id: card(u) for u in data.users}
            out["posters"] = [{**known[x.user_id], "messages": x.messages, "chars": x.avg_chars} for x in data.top_posters[:10] if x.user_id in known]
            out["admins"] = [{**known[x.user_id], "deleted": x.deleted, "kicked": x.kicked, "banned": x.banned} for x in data.top_admins[:10] if x.user_id in known]
            out["inviters"] = [{**known[x.user_id], "invited": x.invitations} for x in data.top_inviters[:10] if x.user_id in known]
            return out
        note = data.enabled_notifications
        out["notify"] = round(note.part / note.total * 100, 1) if getattr(note, "total", 0) else 0
        posts = [x for x in data.recent_posts_interactions if type(x).__name__ == "PostInteractionCountersMessage"][:20]
        found = {m.id: m for m in await self.client.get_messages(peer, ids=[x.msg_id for x in posts]) if m is not None} if posts else {}
        out["posts"] = [{"msg_id": x.msg_id, "views": x.views, "forwards": x.forwards, "reactions": x.reactions, "date": stamp(found[x.msg_id].date),
                         "text": "" if _protected_message(found[x.msg_id]) else (found[x.msg_id].message or "")[:160], "kind": self._kind_of(found[x.msg_id])}
                        for x in posts if x.msg_id in found]
        return out

    async def _stats_graph(self, peer, body):
        from telethon.tl.functions.stats import LoadAsyncGraphRequest
        _entity, _channel, (_allowed, dc, _) = await self._stats_entity(peer)
        return {"graph": chart(await self._stats_call(dc, LoadAsyncGraphRequest(token=text_arg(body, "token", 2000, "Grafik", True))))}

    async def _stats_message(self, peer, body):
        """Bitta post: ko'rishlar grafigi va uni ochiq kanallarda kim ulashgani."""
        from telethon import utils
        from telethon.tl.functions.stats import GetMessagePublicForwardsRequest, GetMessageStatsRequest
        entity, channel, (allowed, dc, _) = await self._stats_entity(peer)
        if not allowed or not getattr(entity, "broadcast", False):
            raise ToolError("Post statistikasini faqat kanal admini ko'ra oladi va kanal yetarlicha katta bo'lishi kerak.", 403, "stats")
        message = await self._message(peer, body)
        data = await self._stats_call(dc, GetMessageStatsRequest(channel, message.id, dark=flag(body.get("dark")) or None))
        graphs = [{"id": name, **chart(getattr(data, f"{name}_graph", None))} for name in ("views", "reactions_by_emotion")]
        reactions = sum(r.count for r in getattr(message.reactions, "results", None) or [])
        out = {"views": message.views or 0, "forwards": message.forwards or 0, "reactions": reactions, "graphs": [g for g in graphs if len(g) > 1], "shared": [], "shared_count": 0}
        try:
            found = await self._stats_call(dc, GetMessagePublicForwardsRequest(channel=channel, msg_id=message.id, offset="", limit=50))
            known = {utils.get_peer_id(e): e for e in [*found.chats, *found.users]}
            for x in found.forwards:
                m = getattr(x, "message", None)
                where = known.get(utils.get_peer_id(m.peer_id if m is not None else x.peer))
                if where is not None:
                    out["shared"].append({"chat": card(where), "msg_id": getattr(m, "id", 0), "views": getattr(m, "views", 0) or 0, "date": stamp(getattr(m, "date", None))})
            out["shared_count"] = int(found.count or 0)
        except Exception as e:  # noqa: BLE001  (grafik asosiy, ulashganlar ro'yxati qo'shimcha)
            print("ulashganlar olinmadi:", type(e).__name__)
        return out

    # ---------- rasmdagi matn ----------
    async def _photo_text(self, peer, body):
        message = await self._message(peer, body, shareable=True)
        size = int(getattr(getattr(message, "file", None), "size", 0) or 0)
        mime = str(getattr(getattr(message, "file", None), "mime_type", "") or "")
        if not message.photo and not mime.startswith("image/"):
            raise ToolError("Bu xabarda rasm yo'q.", 404, "media")
        if size > PHOTO_BYTES:
            raise ToolError("Rasm 20 MB dan katta.", 413, "file")
        folder = Path(tempfile.mkdtemp(prefix="makhsudov-ocr-"))
        file = folder / "photo.img"
        try:
            if not await self.client.download_media(message, file=str(file)) or not file.is_file():
                raise ToolError("Rasm yuklanmadi.", 502, "media")
            return {"items": await photo_text.read(file)}
        except photo_text.OcrError as e:
            raise ToolError(str(e), 502, "ocr") from None
        finally:
            for f in folder.glob("*"):
                f.unlink(missing_ok=True)
            folder.rmdir()

    # ---------- maxfiylik istisnolari ----------
    async def _privacy_people(self, _peer, body):
        from telethon.tl.functions.account import GetPrivacyRequest
        now = await self.client(GetPrivacyRequest(self._privacy_key(body)))
        known, out = {u.id: card(u) for u in now.users}, {"allow": [], "deny": [], "chats": 0}
        for rule in now.rules:
            kind = type(rule).__name__
            if kind in ("PrivacyValueAllowUsers", "PrivacyValueDisallowUsers"):
                out["allow" if "ValueAllow" in kind else "deny"] += [known[i] for i in rule.users if i in known]
            elif kind.endswith("ChatParticipants"):
                out["chats"] += len(rule.chats)
        return out

    async def _privacy_people_set(self, _peer, body):
        from telethon import utils
        from telethon.tl.functions.account import GetPrivacyRequest, SetPrivacyRequest
        key, sides = self._privacy_key(body), {}
        now = await self.client(GetPrivacyRequest(key))
        for side in ("allow", "deny"):
            if isinstance(body.get(side), list):
                sides[side] = [utils.get_input_user(await self.client.get_input_entity(await self.base._peer(x))) for x in body[side][:100]]
        if not sides:
            raise ToolError("O'zgarish berilmagan.")
        same = {str(getattr(u, "user_id", 0)) for u in sides.get("allow", [])} & {str(getattr(u, "user_id", 0)) for u in sides.get("deny", [])}
        if same:
            raise ToolError("Bir odam ham ruxsat, ham taqiq ro'yxatida bo'la olmaydi.")
        done = await self.client(SetPrivacyRequest(key=key, rules=privacy_rules(now, None, sides.get("allow"), sides.get("deny"))))
        return {"rule": self._privacy_row(done.rules)}
