"""Autentifikatsiyalan gan lokal Telegram Live amallari.

Bu modul sidecar ichidagi Telethon client'ga bog'langan. U Telegram'ga
xabar/media yuborish, forward/copy, tahrirlash, o'chirish, reaksiya, poll,
kontakt, joylashuv va pin/unpin amallarini allowlist bilan bajaradi.

Xavfsizlik qoidalari:
* har bir amal explicitly allowlist'da bo'ladi;
* lokal fayl faqat sidecar'ning `tmp/relay` papkasidan olinadi;
* noforwards yoki view-once media copy/forward qilinmaydi;
* FloodWait/privacy/blocked xatolari qayta avtomatik yuborilmaydi (duplikat
  xabarning oldini olish uchun);
* bu modul admin'ga hech narsa yubormaydi; faqat localhost sidecar'ga
  autentifikatsiyalan gan so'rov orqali ishlaydi.
"""
from __future__ import annotations

import asyncio
import copy
import os
import random
import re
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import voice_note


ACTIONS = frozenset({
    "send", "media", "schedule", "reply", "forward", "copy", "edit", "delete", "reaction",
    "poll", "poll_vote", "poll_stop", "contact", "location", "invite_link", "invite_revoke",
    "chat_invite", "chat_ban", "chat_unban", "chat_admin", "pin", "unpin",
    "stories", "story_views", "story_send", "story_edit", "story_delete",
    "story_repost", "story_reaction",
})
READ_ACTIONS = frozenset({"stories", "story_views"})
OWN_STORY_ACTIONS = frozenset({"story_views", "story_send", "story_edit", "story_delete", "story_repost"})
ALIASES = {
    "yubor": "send",
    "javob": "reply",
    "qayta_yubor": "forward",
    "nusxa": "copy",
    "tahrirla": "edit",
    "ochir": "delete",
    "o'chir": "delete",
    "reaksiya": "reaction",
    "so'rovnoma": "poll",
    "so'rovnoma_ovoz": "poll_vote",
    "so'rovnoma_to'xtatish": "poll_stop",
    "kontakt": "contact",
    "joylashuv": "location",
    "invit_link": "invite_link",
    "invit_ochir": "invite_revoke",
    "azo_qoshish": "chat_invite",
    "ban": "chat_ban",
    "ban_ochish": "chat_unban",
    "admin": "chat_admin",
    "tepish": "pin",
    "tepishni_ochish": "unpin",
    "istoriyalar": "stories",
    "istoriya_ko'rish": "story_views",
    "istoriya_yubor": "story_send",
    "istoriya_tahrirla": "story_edit",
    "istoriya_ochir": "story_delete",
    "istoriya_repost": "story_repost",
}
MAX_FILE_BYTES = 50 * 1024 * 1024


VIEW_ONCE = 0x7FFFFFFF  # Telegram: bir marta ochiladigan media


def is_person(entity: Any) -> bool:
    """Shaxsiy chat (bot, guruh, kanal va «Saqlangan xabarlar» emas)."""
    return type(entity).__name__ in {"User", "InputPeerUser", "InputPeerUserFromMessage"} and not (getattr(entity, "bot", False) or getattr(entity, "is_self", False))


class LiveActionError(Exception):
    """Foydalanuvchiga ko'rsatilishi mumkin bo'lgan xavfsiz xato."""

    def __init__(self, message: str, status: int = 400, kind: str = "validation"):
        super().__init__(message)
        self.message = str(message)[:300]
        self.status = int(status)
        self.kind = str(kind)[:40]


def _bool(value: Any, default: bool = False) -> bool:
    if value is None or value == "":
        return default
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        return value != 0
    return str(value).strip().lower() not in {"0", "false", "off", "no", "yoq"}


def _integer(value: Any, name: str, *, minimum: int = 1, maximum: int = 2**63 - 1) -> int:
    if isinstance(value, bool) or value is None:
        raise LiveActionError(f"{name} butun son bo'lishi kerak")
    if isinstance(value, float) and not value.is_integer():
        raise LiveActionError(f"{name} butun son bo'lishi kerak")
    try:
        number = int(value)
    except (TypeError, ValueError, OverflowError):
        raise LiveActionError(f"{name} butun son bo'lishi kerak") from None
    if number < minimum or number > maximum:
        raise LiveActionError(f"{name} ruxsat etilgan oralig'da emas")
    return number


def _text(value: Any, name: str, *, maximum: int, required: bool = False) -> str:
    if value is None:
        value = ""
    if not isinstance(value, (str, int, float)):
        raise LiveActionError(f"{name} matn shaklida bo'lishi kerak")
    result = str(value)
    if "\x00" in result:
        raise LiveActionError(f"{name} ichida taqiqlangan belgi bor")
    if len(result) > maximum:
        raise LiveActionError(f"{name} {maximum} belgidan oshmasligi kerak")
    if required and not result.strip():
        raise LiveActionError(f"{name} bo'sh qoldirilmasligi kerak")
    return result


def _peer(value: Any) -> Any:
    if isinstance(value, bool) or value is None:
        raise LiveActionError("peer (suhbat) kerak")
    if isinstance(value, int):
        if value == 0:
            raise LiveActionError("peer (suhbat) noto'g'ri")
        return value
    raw = str(value).strip()
    if not raw or len(raw) > 128 or any(ord(c) < 32 for c in raw):
        raise LiveActionError("peer (suhbat) noto'g'ri")
    if raw.lstrip("-").isdigit():
        number = _integer(raw, "peer", minimum=-(2**63 - 1), maximum=2**63 - 1)
        if number == 0:
            raise LiveActionError("peer (suhbat) noto'g'ri")
        return number
    # username yoki @username: Telethon o'zi Entity resolution qiladi.
    return raw


def _message_ids(value: Any) -> list[int]:
    values = value if isinstance(value, (list, tuple)) else [value]
    if not values or len(values) > 100:
        raise LiveActionError("Xabar ID'lar 1–100 ta bo'lishi kerak")
    return [_integer(v, "xabar ID") for v in values]


def _protected_message(message: Any) -> bool:
    """Noforwards/view-once media'ni copy yo'llari bilan aylanib o'tamaslik."""
    if (
        getattr(message, "noforwards", False)
        or getattr(message, "view_once", False)
        or int(getattr(message, "ttl_period", 0) or 0) > 0
    ):
        return True
    media = getattr(message, "media", None)
    if media is not None and (
        type(media).__name__ == "MessageMediaStory"
        or getattr(media, "ttl_seconds", None) or getattr(media, "ttl", None)
    ):
        return True
    return False


def _poll_media(message: Any) -> Any:
    """MessageMediaPoll ni custom Message.poll va oddiy media orqali topadi."""
    candidate = getattr(message, "poll", None)
    if candidate is not None and (hasattr(candidate, "poll") or hasattr(candidate, "answers")):
        return candidate
    media = getattr(message, "media", None)
    if media is not None and hasattr(media, "poll") and type(media).__name__ == "MessageMediaPoll":
        return media
    return None


def _poll_text(value: Any) -> str:
    return str(getattr(value, "text", value) or "")


def _sent_result(sent: Any, scheduled: bool = False) -> dict[str, Any]:
    rows = sent if isinstance(sent, (list, tuple)) else [sent]
    ids = [int(getattr(row, "id", 0) or 0) for row in rows]
    ids = [value for value in ids if value > 0]
    result: dict[str, Any] = {"ok": True, "scheduled": bool(scheduled)}
    if ids:
        result["id"] = ids[0]
        result["ids"] = ids
    return result


class LiveActions:
    """Telethon client uchun ruxsat etilgan Live action dispatcher."""

    def __init__(self, client: Any, relay_dir: Path, *, resolve_peer=None,
                 stay_offline=None, explain=None, now=None):
        self.client = client
        self.relay_dir = Path(relay_dir).resolve()
        self._resolve_peer = resolve_peer
        self._stay_offline = stay_offline
        self._explain = explain
        self._now = now or (lambda: datetime.now(timezone.utc))

    async def _resolve(self, value: Any) -> Any:
        peer = _peer(value)
        try:
            if self._resolve_peer:
                return await self._resolve_peer(peer)
            return await self.client.get_input_entity(peer)
        except Exception as exc:  # noqa: BLE001 - Telethon entity xatolari
            if self._explain:
                kind, friendly = self._explain(exc)
                if kind in {"offline", "server", "flood"}:
                    raise LiveActionError(friendly, status=503, kind=kind) from None
            raise LiveActionError(f"Suhbat topilmadi ({type(exc).__name__})", status=404, kind="peer") from None

    def _file(self, value: Any) -> str:
        if not isinstance(value, (str, Path)) or not str(value).strip():
            raise LiveActionError("Fayl yo'li kerak")
        try:
            # resolve() oldin symlink'ni kuzatadi; har bir komponentni lstat
            # bilan tekshirib, relay'ning bevosita ichidagi regular faylni olamiz.
            path = Path(os.path.abspath(str(Path(value).expanduser())))
            relay = self.relay_dir.resolve()
            current = Path(path.anchor)
            for part in path.parts[1:]:
                current = current / part
                if current.is_symlink():
                    raise LiveActionError("Fayl yo'lida symlink ruxsat etilmaydi", kind="file")
            real = path.resolve(strict=True)
            if real.parent != relay or not real.is_file():
                raise LiveActionError("Fayl faqat tmp/relay papkasining bevosita ichidan olinishi mumkin", kind="file")
            if real.stat().st_size > MAX_FILE_BYTES:
                raise LiveActionError("Fayl 50 MB dan oshmasligi kerak", kind="file")
            return str(real)
        except LiveActionError:
            raise
        except (OSError, ValueError):
            raise LiveActionError("Fayl o'qib bo'lmadi", kind="file") from None

    def _files(self, body: dict[str, Any]) -> list[str]:
        raw = body.get("files")
        if raw is None:
            raw = [body.get("file")] if body.get("file") else []
        if not isinstance(raw, (list, tuple)):
            raise LiveActionError("files ro'yxat shaklida bo'lishi kerak")
        if len(raw) > 10:
            raise LiveActionError("Bitta albumda eng ko'pi bilan 10 ta fayl bo'lishi mumkin")
        return [self._file(value) for value in raw]

    def _schedule(self, body: dict[str, Any]) -> datetime | None:
        value = body.get("scheduleAt", body.get("schedule_at"))
        if value is None or value == "" or value == 0:
            return None
        try:
            if isinstance(value, (int, float)) and not isinstance(value, bool):
                seconds = float(value) / 1000 if float(value) > 1e12 else float(value)
                result = datetime.fromtimestamp(seconds, timezone.utc)
            else:
                raw = str(value).strip().replace("Z", "+00:00")
                result = datetime.fromisoformat(raw)
                if result.tzinfo is None:
                    result = result.replace(tzinfo=timezone.utc)
                result = result.astimezone(timezone.utc)
        except (TypeError, ValueError, OverflowError, OSError):
            raise LiveActionError("Keyingi vaqt noto'g'ri formatda") from None
        now = self._now()
        if now.tzinfo is None:
            now = now.replace(tzinfo=timezone.utc)
        if result <= now:
            raise LiveActionError("Keyingi vaqt hozirgi vaqtdan oldinga bo'lishi kerak")
        if (result - now).total_seconds() > 366 * 86400:
            raise LiveActionError("Keyingi vaqt bir yildan uzoq bo'lmasligi kerak")
        return result

    def _common(self, body: dict[str, Any]) -> dict[str, Any]:
        reply = body.get("replyTo", body.get("reply_to"))
        return {
            "reply_to": _integer(reply, "replyTo") if reply not in (None, "", 0) else None,
            "silent": _bool(body.get("silent"), False),
            "schedule": self._schedule(body),
        }

    async def dispatch(self, body: dict[str, Any]) -> dict[str, Any]:
        if not isinstance(body, dict):
            raise LiveActionError("So'rov JSON obyekti bo'lishi kerak")
        raw_action = str(body.get("action") or "").strip().lower()
        action = ALIASES.get(raw_action, raw_action)
        if action not in ACTIONS:
            raise LiveActionError("Bu Telegram Live amali ruxsat etilmagan", kind="allowlist")
        try:
            if action in READ_ACTIONS:
                result = await getattr(self, f"_do_{action}")(body)
            else:
                peer = "me" if action in OWN_STORY_ACTIONS else body.get("peer")
                entity = await self._resolve(peer)
                result = await getattr(self, f"_do_{action}")(body, entity)
            if action not in READ_ACTIONS and self._stay_offline:
                try:
                    await self._stay_offline()
                except Exception:  # noqa: BLE001 - offline status asosiy amal emas
                    pass
            return result
        except LiveActionError:
            raise
        except Exception as exc:  # noqa: BLE001 - Telethon xatosini xavfsiz qilamiz
            if self._explain:
                kind, friendly = self._explain(exc)
            else:
                kind, friendly = "other", str(exc)[:200]
            status = 503 if kind in {"flood", "privacy", "blocked", "offline", "server"} else 500
            raise LiveActionError(friendly, status=status, kind=kind) from None

    async def _do_send(self, body: dict[str, Any], entity: Any) -> dict[str, Any]:
        return await self._send(body, entity, reply_required=False)

    async def _do_media(self, body: dict[str, Any], entity: Any) -> dict[str, Any]:
        if not self._files(body):
            raise LiveActionError("Media amalida kamida bitta fayl kerak")
        return await self._send(body, entity, reply_required=False)

    async def _do_schedule(self, body: dict[str, Any], entity: Any) -> dict[str, Any]:
        if self._schedule(body) is None:
            raise LiveActionError("Schedule amali uchun scheduleAt kerak")
        return await self._send(body, entity, reply_required=False)

    async def _do_reply(self, body: dict[str, Any], entity: Any) -> dict[str, Any]:
        return await self._send(body, entity, reply_required=True)

    async def _prepare_voice(self, files: list[str], trim: Any = None) -> tuple[list[str], Path | None]:
        """Telegram voice uchun OGG/Opus yaratadi; vaqtinchalik fayl cleanup qilinadi."""
        if len(files) != 1:
            raise LiveActionError("Voice message uchun bittagina audio fayl kerak", kind="media")
        source = files[0]
        if Path(source).suffix.lower() == ".ogg" and not trim:
            return files, None
        output = await self._cut(voice_note.to_opus, source, trim)
        if output is None:
            raise LiveActionError("Ovoz OGG/Opusga aylantirilmadi: FFmpeg topilmadi yoki yozuv buzilgan", kind="media")
        return [str(output)], output

    async def _cut(self, convert: Any, source: str, trim: Any) -> Path | None:
        try:
            return await convert(source, self.relay_dir, trim)
        except ValueError as exc:
            raise LiveActionError(str(exc), kind="media") from None

    async def _prepare_round(self, files: list[str], trim: Any = None) -> tuple[list[str], Path]:
        """Dumaloq video: 384x384 H.264. Telegram boshqa o'lchamni oddiy video qilib ko'rsatadi."""
        if len(files) != 1:
            raise LiveActionError("Dumaloq video uchun bittagina fayl kerak", kind="media")
        output = await self._cut(voice_note.to_round, files[0], trim)
        if output is None:
            raise LiveActionError("Dumaloq video tayyorlanmadi: FFmpeg topilmadi yoki yozuv buzilgan", kind="media")
        return [str(output)], output

    async def _send(self, body: dict[str, Any], entity: Any, *, reply_required: bool) -> dict[str, Any]:
        common = self._common(body)
        if reply_required and not common["reply_to"]:
            raise LiveActionError("Reply qilish uchun replyTo kerak")
        text = _text(body.get("text", ""), "Xabar", maximum=4096)
        files = self._files(body)
        if not text.strip() and not files:
            raise LiveActionError("Xabar matni yoki fayli kerak")
        noforwards = _bool(body.get("noforwards"), False)
        if files and noforwards:
            raise LiveActionError("Media uchun noforwards hozir qo'llanilmaydi; matn/forward'da ishlatiladi", kind="privacy")
        kind = str(body.get("kind") or "").strip().lower()
        if kind not in {"", "photo", "video", "voice", "video_note", "audio", "document", "file", "sticker", "gif"}:
            raise LiveActionError("Fayl turi noto'g'ri")
        if kind in {"voice", "video_note"} and not files:
            raise LiveActionError("Ovozli yoki dumaloq xabar uchun yozuv fayli kerak", kind="media")
        scheduled = common["schedule"] is not None
        once = _bool(body.get("viewOnce"), False)
        if once and (kind not in {"voice", "video_note"} or scheduled or not is_person(entity)):
            raise LiveActionError("Bir martalik yuborish faqat shaxsiy chatdagi ovozli va dumaloq xabar uchun, vaqt belgilanmagan holda ishlaydi", kind="media")
        kwargs = {
            "reply_to": common["reply_to"], "silent": common["silent"],
            "schedule": common["schedule"],
        }
        if files:
            temporary = None
            if kind == "voice":
                files, temporary = await self._prepare_voice(files, body.get("trim"))
            elif kind == "video_note":
                files, temporary = await self._prepare_round(files, body.get("trim"))
            try:
                attributes = (await voice_note.voice_attributes(files[0]) if kind == "voice"
                              else await voice_note.round_attributes(files[0]) if kind == "video_note" else [])
                if attributes:
                    kwargs["attributes"] = attributes
                if once:
                    kwargs["ttl"] = VIEW_ONCE
                sent = await self.client.send_file(
                    entity, files if len(files) > 1 else files[0], caption=text or None,
                    voice_note=kind == "voice", video_note=kind == "video_note",
                    force_document=kind in {"document", "file"},
                    supports_streaming=kind in {"video", "audio", "voice"}, **kwargs,
                )
            finally:
                if temporary is not None:
                    temporary.unlink(missing_ok=True)
        else:
            sent = await self.client.send_message(
                entity, text, link_preview=_bool(body.get("link_preview"), False),
                noforwards=noforwards, **kwargs,
            )
        return _sent_result(sent, scheduled)

    async def _source_and_message(self, body: dict[str, Any], entity: Any) -> tuple[Any, list[int], Any]:
        source_value = body.get("fromPeer", body.get("from_peer")) or body.get("peer")
        source = await self._resolve(source_value)
        message_ids = _message_ids(body.get("msgIds", body.get("msgId", body.get("messageId", body.get("id")))))
        return source, message_ids, entity

    async def _do_forward(self, body: dict[str, Any], entity: Any) -> dict[str, Any]:
        return await self._forward(body, entity, copy=False)

    async def _do_copy(self, body: dict[str, Any], entity: Any) -> dict[str, Any]:
        return await self._forward(body, entity, copy=True)

    async def _forward(self, body: dict[str, Any], entity: Any, *, copy: bool) -> dict[str, Any]:
        source, message_ids, _ = await self._source_and_message(body, entity)
        originals = []
        # Hamma manba xabari tekshirilguncha hech narsa yuborilmaydi: partial privacy leak bo‘lmasin.
        for message_id in message_ids:
            original = await self.client.get_messages(source, ids=message_id)
            if original is None:
                raise LiveActionError("Manba xabari topilmadi", status=404, kind="message")
            if _protected_message(original):
                raise LiveActionError("Noforwards/view-once xabari forward yoki copy qilinmaydi", kind="privacy")
            originals.append(original)
        common = self._common(body)
        scheduled = common["schedule"] is not None
        if copy:
            # Telethon send_message bir Message obyektini qabul qiladi; ko'p nusxa uchun har biriga separately yuboramiz.
            sent_rows = []
            for original in originals:
                sent = await self.client.send_message(entity, original, **common)
                sent_rows.extend(sent if isinstance(sent, (list, tuple)) else [sent])
            sent = sent_rows
        else:
            sent = await self.client.forward_messages(
                entity, message_ids if len(message_ids) > 1 else message_ids[0], from_peer=source,
                noforwards=_bool(body.get("noforwards"), False), **common,
            )
        return _sent_result(sent, scheduled)

    async def _do_edit(self, body: dict[str, Any], entity: Any) -> dict[str, Any]:
        message_id = _message_ids(body.get("msgId", body.get("messageId", body.get("id"))))[0]
        text = _text(body.get("text"), "Xabar", maximum=4096)
        await self.client.edit_message(entity, message_id, text)
        return {"ok": True, "id": message_id}

    async def _do_delete(self, body: dict[str, Any], entity: Any) -> dict[str, Any]:
        ids = _message_ids(body.get("msgIds", body.get("msgId", body.get("messageId", body.get("id")))))
        revoke = _bool(body.get("revoke"), False)
        expected_peer = await self.client.get_peer_id(entity) if hasattr(self.client, "get_peer_id") else None
        messages = []
        # Hammasi tekshirilguncha delete chaqirilmaydi: cross-chat/partial delete yo'q.
        for message_id in ids:
            message = await self.client.get_messages(entity, ids=message_id)
            if message is None:
                raise LiveActionError(f"Xabar #{message_id} topilmadi", status=404, kind="message")
            if expected_peer is not None:
                actual_peer = getattr(message, "chat_id", None)
                if actual_peer is None and getattr(message, "peer_id", None) is not None:
                    from telethon import utils
                    actual_peer = utils.get_peer_id(message.peer_id)
                if actual_peer is None or int(actual_peer) != int(expected_peer):
                    raise LiveActionError("Xabar boshqa chatga tegishli; delete rad etildi", status=403, kind="chat_binding")
            if revoke and not bool(getattr(message, "out", False)):
                raise LiveActionError("Faqat o'z xabaringizni hamma uchun o'chirasiz", status=403, kind="ownership")
            # Telethon docs: revoke=False kanal/megagroup'da ham hamma uchun o'chiradi.
            if bool(getattr(message, "is_channel", False)) and not revoke:
                raise LiveActionError("Kanal/megagroup'da revoke:false lokal-only emas. Hamma uchun o'chirishni explicitly tanlang.", status=403, kind="revoke")
            messages.append(message)
        await self.client.delete_messages(entity, ids if len(ids) > 1 else ids[0], revoke=revoke)
        return {"ok": True, "ids": ids, "revoke": revoke}

    async def _do_reaction(self, body: dict[str, Any], entity: Any) -> dict[str, Any]:
        from telethon import functions, types

        message_id = _message_ids(body.get("msgId", body.get("messageId", body.get("id"))))[0]
        emoji = _text(body.get("reaction", body.get("emoji", "")), "Reaksiya", maximum=64)
        reactions = [types.ReactionEmoji(emoticon=emoji)] if emoji else []
        request = functions.messages.SendReactionRequest(
            peer=entity, msg_id=message_id, reaction=reactions,
            big=_bool(body.get("big"), False), add_to_recent=_bool(body.get("add_to_recent"), True),
        )
        await self.client(request)
        return {"ok": True, "id": message_id, "reaction": emoji}

    async def _do_poll(self, body: dict[str, Any], entity: Any) -> dict[str, Any]:
        from telethon import types

        question = _text(body.get("question"), "So'rovnoma savoli", maximum=300, required=True)
        raw_answers = body.get("options", body.get("answers", []))
        if isinstance(raw_answers, str):
            raw_answers = [line.strip() for line in raw_answers.splitlines() if line.strip()]
        if not isinstance(raw_answers, (list, tuple)) or not 2 <= len(raw_answers) <= 10:
            raise LiveActionError("So'rovnoma uchun 2–10 ta variant kerak")
        answers = [
            _text(value, "So'rovnoma varianti", maximum=100, required=True)
            for value in raw_answers
        ]
        rng = random.SystemRandom()
        poll_id = rng.randint(1, 2**31 - 1)
        poll_hash = rng.randint(1, 2**31 - 1)
        poll = types.Poll(
            id=poll_id,
            question=types.TextWithEntities(text=question, entities=[]),
            answers=[
                types.PollAnswer(
                    text=types.TextWithEntities(text=answer, entities=[]),
                    option=bytes([index + 1]),
                )
                for index, answer in enumerate(answers)
            ],
            hash=poll_hash,
            multiple_choice=_bool(body.get("multiple_choice"), False),
            quiz=_bool(body.get("quiz"), False),
            public_voters=_bool(body.get("public_voters"), False),
        )
        correct = body.get("correctAnswers", body.get("correct_answers"))
        correct_answers = None
        if correct not in (None, ""):
            if not isinstance(correct, (list, tuple)):
                raise LiveActionError("correctAnswers indekslar ro'yxati bo'lishi kerak")
            correct_answers = [_integer(v, "to'g'ri javob indeksi", minimum=0, maximum=len(answers) - 1) for v in correct]
            if len(set(correct_answers)) != len(correct_answers):
                raise LiveActionError("To'g'ri javob indekslari takrorlanmasligi kerak")
        if correct_answers == []:
            correct_answers = None
        if poll.quiz and not correct_answers:
            raise LiveActionError("Quiz rejimida to'g'ri javob indekslari kerak")
        media = types.InputMediaPoll(poll=poll, correct_answers=correct_answers)
        common = self._common(body)
        sent = await self.client.send_file(
            entity, media, caption=_text(body.get("text", ""), "Izoh", maximum=1024) or None,
            **common,
        )
        return _sent_result(sent, common["schedule"] is not None)

    async def _poll_for_action(self, body: dict[str, Any], entity: Any) -> tuple[int, Any, Any, Any]:
        message_id = _message_ids(body.get("msgId", body.get("messageId", body.get("id"))))[0]
        message = await self.client.get_messages(entity, ids=message_id)
        if message is None:
            raise LiveActionError("Xabar topilmadi", status=404, kind="message")
        media = _poll_media(message)
        poll = getattr(media, "poll", media) if media is not None else None
        if poll is None or not hasattr(poll, "answers"):
            raise LiveActionError("Bu xabarda so'rovnoma topilmadi", status=404, kind="poll")
        return message_id, message, media, poll

    async def _do_poll_vote(self, body: dict[str, Any], entity: Any) -> dict[str, Any]:
        from telethon import functions

        message_id, _message, _media, poll = await self._poll_for_action(body, entity)
        if bool(getattr(poll, "closed", False)):
            raise LiveActionError("Bu so'rovnoma yopilgan", kind="poll_closed")
        answers = list(getattr(poll, "answers", None) or [])
        if not answers:
            raise LiveActionError("So'rovnoma variantlari topilmadi", kind="poll")
        raw = body.get("options", body.get("option", body.get("answers", [])))
        if raw in (None, ""):
            raw = []
        if not isinstance(raw, (list, tuple)):
            raw = [raw]
        if len(raw) > len(answers):
            raise LiveActionError("Tanlangan variantlar soni noto'g'ri")
        indexes: list[int] = []
        for value in raw:
            index = _integer(value, "variant indeksi", minimum=0, maximum=len(answers) - 1)
            if index in indexes:
                raise LiveActionError("Bir variant bir necha marta tanlanmasligi kerak")
            indexes.append(index)
        if not bool(getattr(poll, "multiple_choice", False)) and len(indexes) > 1:
            raise LiveActionError("Bu so'rovnomada bitta variantni tanlash mumkin")
        if bool(getattr(poll, "revoting_disabled", False)):
            results_object = getattr(_media, "results", None)
            results = list(getattr(results_object, "results", None) or [])
            if any(bool(getattr(row, "chosen", False)) for row in results):
                raise LiveActionError("Bu so'rovnomada ovozni o'zgartirish taqiqlangan", kind="poll_closed")
        selected = [answers[index].option for index in indexes]
        await self.client(functions.messages.SendVoteRequest(peer=entity, msg_id=message_id, options=selected))
        return {"ok": True, "id": message_id, "options": indexes}

    async def _do_poll_stop(self, body: dict[str, Any], entity: Any) -> dict[str, Any]:
        from telethon import functions, types, utils

        message_id, message, media, poll = await self._poll_for_action(body, entity)
        if not bool(getattr(message, "out", False)) or not bool(getattr(poll, "creator", True)):
            raise LiveActionError("Faqat o'zingiz yaratgan so'rovnomani to'xtatishingiz mumkin", status=403, kind="ownership")
        if bool(getattr(poll, "closed", False)):
            return {"ok": True, "id": message_id, "closed": True}
        closed_poll = copy.copy(poll)
        closed_poll.closed = True
        closed_poll.close_date = None
        closed_poll.close_period = None
        try:
            input_media = utils.get_input_media(media)
        except (TypeError, ValueError):
            raise LiveActionError("Bu poll mediani xavfsiz rekonstrukcija qilib bo'lmaydi; quiz javobi/kontenti tekshiring", kind="poll") from None
        if not isinstance(input_media, types.InputMediaPoll):
            raise LiveActionError("Bu xabarda poll media topilmadi", kind="poll")
        input_media.poll = closed_poll
        request = functions.messages.EditMessageRequest(peer=entity, id=message_id, media=input_media)
        await self.client(request)
        return {"ok": True, "id": message_id, "closed": True}

    @staticmethod
    def _invite_date(body: dict[str, Any]) -> datetime | None:
        days = body.get("expireDays", body.get("expire_days"))
        raw = body.get("expireDate", body.get("expire_date"))
        if days in (None, "") and raw in (None, ""):
            return None
        try:
            if days not in (None, ""):
                amount = _integer(days, "expireDays", minimum=1, maximum=365)
                return datetime.now(timezone.utc) + timedelta(days=amount)
            if isinstance(raw, (int, float)) and not isinstance(raw, bool):
                seconds = float(raw) / 1000 if float(raw) > 1e12 else float(raw)
                result = datetime.fromtimestamp(seconds, timezone.utc)
            else:
                result = datetime.fromisoformat(str(raw).strip().replace("Z", "+00:00"))
                if result.tzinfo is None:
                    result = result.replace(tzinfo=timezone.utc)
                result = result.astimezone(timezone.utc)
        except (TypeError, ValueError, OverflowError, OSError):
            raise LiveActionError("Invite-link muddati noto'g'ri") from None
        if result <= datetime.now(timezone.utc):
            raise LiveActionError("Invite-link muddati kelajakda bo'lishi kerak")
        return result

    async def _do_invite_link(self, body: dict[str, Any], entity: Any) -> dict[str, Any]:
        from telethon import functions

        usage = body.get("usageLimit", body.get("usage_limit"))
        request = functions.messages.ExportChatInviteRequest(
            peer=entity,
            request_needed=_bool(body.get("requestNeeded", body.get("request_needed")), False),
            expire_date=self._invite_date(body),
            usage_limit=_integer(usage, "usageLimit", minimum=1, maximum=1000000) if usage not in (None, "") else None,
            title=_text(body.get("title"), "Invite nomi", maximum=255) or None,
        )
        result = await self.client(request)
        link = str(getattr(result, "link", "") or "").strip()
        if not link:
            raise LiveActionError("Telegram invite-link qaytarmadi; guruh/admin huquqini tekshiring", status=403, kind="invite")
        return {"ok": True, "link": link, "revoked": False}

    async def _do_invite_revoke(self, body: dict[str, Any], entity: Any) -> dict[str, Any]:
        from telethon import functions

        link = _text(body.get("link"), "Invite link", maximum=300, required=True).strip()
        if not re.fullmatch(r"https://t\.me/(?:\+|joinchat/)[A-Za-z0-9_-]+", link):
            raise LiveActionError("Faqat https://t.me/+... yoki /joinchat/... link qabul qilinadi")
        await self.client(functions.messages.EditExportedChatInviteRequest(peer=entity, link=link, revoked=True))
        return {"ok": True, "link": link, "revoked": True}

    async def _do_contact(self, body: dict[str, Any], entity: Any) -> dict[str, Any]:
        from telethon import types

        phone = _text(body.get("phone"), "Telefon raqami", maximum=32, required=True)
        first = _text(body.get("firstName", body.get("first_name")), "Ism", maximum=64, required=True)
        last = _text(body.get("lastName", body.get("last_name", "")), "Familiya", maximum=64)
        media = types.InputMediaContact(phone_number=phone, first_name=first, last_name=last, vcard="")
        common = self._common(body)
        sent = await self.client.send_file(entity, media, caption=None, **common)
        return _sent_result(sent, common["schedule"] is not None)

    async def _do_location(self, body: dict[str, Any], entity: Any) -> dict[str, Any]:
        from telethon import types

        try:
            lat = float(body.get("lat", body.get("latitude")))
            lon = float(body.get("lon", body.get("longitude")))
        except (TypeError, ValueError):
            raise LiveActionError("lat va lon son ko'rinishida bo'lishi kerak") from None
        if not (-90 <= lat <= 90 and -180 <= lon <= 180):
            raise LiveActionError("Joylashuv koordinatalari noto'g'ri")
        accuracy = body.get("accuracy")
        media = types.InputMediaGeoPoint(geo_point=types.InputGeoPoint(
            lat=lat, long=lon,
            accuracy_radius=_integer(accuracy, "accuracy", minimum=0) if accuracy not in (None, "") else None,
        ))
        common = self._common(body)
        sent = await self.client.send_file(entity, media, caption=None, **common)
        return _sent_result(sent, common["schedule"] is not None)

    async def _chat_target(self, body: dict[str, Any]) -> Any:
        value = body.get("user", body.get("userId", body.get("user_id")))
        if value in (None, ""):
            raise LiveActionError("Foydalanuvchi (user yoki @username) kerak")
        user = await self._resolve(value)
        if type(user).__name__ == "InputPeerSelf":
            raise LiveActionError("O'z akkauningiz ustidan bu amalni bajarib bo'lmaydi", status=403, kind="ownership")
        return user

    async def _chat_kind(self, entity: Any) -> tuple[str, Any]:
        actual = await self.client.get_entity(entity)
        return type(actual).__name__, actual

    async def _do_chat_invite(self, body: dict[str, Any], entity: Any) -> dict[str, Any]:
        from telethon import functions

        kind, actual = await self._chat_kind(entity)
        user = await self._chat_target(body)
        if kind == "Channel":
            request = functions.channels.InviteToChannelRequest(channel=entity, users=[user])
        elif kind == "Chat":
            request = functions.messages.AddChatUserRequest(chat_id=actual.id, user_id=user, fwd_limit=100)
        else:
            raise LiveActionError("Faqat guruh yoki kanalga a'zo qo'shish mumkin", kind="chat")
        await self.client(request)
        return {"ok": True, "user": str(body.get("user", body.get("userId", body.get("user_id"))))[:80], "invited": True}

    async def _do_chat_admin(self, body: dict[str, Any], entity: Any) -> dict[str, Any]:
        kind, _actual = await self._chat_kind(entity)
        if kind not in {"Channel", "Chat"}:
            raise LiveActionError("Faqat guruh yoki kanal admin huquqlarini o'zgartirish mumkin", kind="chat")
        user = await self._chat_target(body)
        allowed = {"change_info", "post_messages", "edit_messages", "delete_messages", "ban_users", "invite_users", "pin_messages", "add_admins", "manage_call", "anonymous"}
        raw = body.get("adminRights", body.get("admin_rights", body.get("rights")))
        revoke = _bool(body.get("revoke"), False)
        if isinstance(raw, str):
            value = raw.strip().lower()
            if value in {"all", "admin"}:
                rights: dict[str, bool] = {}
                is_admin = not revoke
            elif value in {"none", "revoke"}:
                rights = {}
                is_admin = False
                revoke = True
            else:
                names = [part.strip() for part in value.split(",") if part.strip()]
                if not names or any(name not in allowed for name in names):
                    raise LiveActionError("Admin huquqlari noto'g'ri")
                rights = {name: True for name in names}
                is_admin = False if revoke else None
        elif isinstance(raw, (list, tuple)):
            if not raw or any(name not in allowed for name in raw):
                raise LiveActionError("Admin huquqlari noto'g'ri")
            rights = {str(name): True for name in raw}
            is_admin = False if revoke else None
        elif isinstance(raw, dict):
            if any(name not in allowed or not isinstance(value, bool) for name, value in raw.items()):
                raise LiveActionError("Admin huquqlari noto'g'ri")
            rights = dict(raw)
            is_admin = False if revoke else None
        elif revoke:
            rights = {}
            is_admin = False
        else:
            raise LiveActionError("adminRights: all, none yoki huquqlar ro'yxatini kiriting")
        rank = _text(body.get("rank"), "Admin unvoni", maximum=32) or None
        await self.client.edit_admin(entity, user, is_admin=is_admin, title=rank, **rights)
        return {"ok": True, "user": str(body.get("user", body.get("userId", body.get("user_id"))))[:80], "admin": not revoke}

    async def _do_chat_ban(self, body: dict[str, Any], entity: Any) -> dict[str, Any]:
        kind, _actual = await self._chat_kind(entity)
        if kind != "Channel":
            raise LiveActionError("Ban/unban faqat kanal yoki megagroup uchun; basic group'da kick alohida amal", kind="chat")
        user = await self._chat_target(body)
        until = self._invite_date({
            "expireDays": body.get("banDays", body.get("ban_days")),
            "expireDate": body.get("untilDate", body.get("until_date")),
        })
        await self.client.edit_permissions(entity, user, until_date=until, view_messages=False)
        return {"ok": True, "user": str(body.get("user", body.get("userId", body.get("user_id"))))[:80], "banned": True}

    async def _do_chat_unban(self, body: dict[str, Any], entity: Any) -> dict[str, Any]:
        kind, _actual = await self._chat_kind(entity)
        if kind != "Channel":
            raise LiveActionError("Ban/unban faqat kanal yoki megagroup uchun", kind="chat")
        user = await self._chat_target(body)
        await self.client.edit_permissions(entity, user, until_date=None)
        return {"ok": True, "user": str(body.get("user", body.get("userId", body.get("user_id"))))[:80], "banned": False}

    async def _do_pin(self, body: dict[str, Any], entity: Any) -> dict[str, Any]:
        message_id = _message_ids(body.get("msgId", body.get("messageId", body.get("id"))))[0]
        await self.client.pin_message(
            entity, message_id, notify=_bool(body.get("notify"), False),
            pm_oneside=_bool(body.get("pm_oneside"), True),
        )
        return {"ok": True, "id": message_id, "pinned": True}

    async def _do_unpin(self, body: dict[str, Any], entity: Any) -> dict[str, Any]:
        message_id = _message_ids(body.get("msgId", body.get("messageId", body.get("id"))))[0]
        await self.client.unpin_message(entity, message_id, notify=_bool(body.get("notify"), False))
        return {"ok": True, "id": message_id, "pinned": False}

    @staticmethod
    def _story_row(story: Any) -> dict[str, Any]:
        def timestamp(value: Any) -> int:
            return int(value.timestamp()) if hasattr(value, "timestamp") else int(value or 0)
        media = getattr(story, "media", None)
        views = getattr(story, "views", None)
        return {
            "id": int(getattr(story, "id", 0) or 0),
            "caption": str(getattr(story, "caption", "") or "")[:2048],
            "date": timestamp(getattr(story, "date", None)),
            "expire_date": timestamp(getattr(story, "expire_date", None)),
            "out": bool(getattr(story, "out", False)),
            "pinned": bool(getattr(story, "pinned", False)),
            "noforwards": bool(getattr(story, "noforwards", False)),
            "media_kind": type(media).__name__.replace("MessageMedia", "").lower() if media is not None else "",
            "views_count": int(getattr(views, "views_count", 0) or 0),
        }

    def _story_privacy(self, body: dict[str, Any]) -> list[Any]:
        from telethon import types
        value = str(body.get("privacy", "contacts") or "contacts").strip().lower()
        if value in {"contacts", "contact"}:
            return [types.InputPrivacyValueAllowContacts()]
        if value in {"all", "public", "everyone"}:
            return [types.InputPrivacyValueAllowAll()]
        if value in {"close_friends", "close"}:
            return [types.InputPrivacyValueAllowCloseFriends()]
        raise LiveActionError("Story privacy: contacts, all yoki close_friends")

    def _repost_privacy(self, body: dict[str, Any], original: Any) -> list[Any]:
        rules = getattr(original, "privacy", None) or []
        if len(rules) != 1:
            raise LiveActionError("Manba story privacy noma'lum/checklanmagan; repost rad etildi", kind="privacy")
        name = type(rules[0]).__name__
        audiences = {
            "PrivacyValueAllowCloseFriends": ("close_friends", 1),
            "PrivacyValueAllowContacts": ("contacts", 2),
            "PrivacyValueAllowAll": ("all", 3),
        }
        if name not in audiences:
            raise LiveActionError("Manba story selected/restricted audience'da; repost rad etildi", kind="privacy")
        original_name, original_rank = audiences[name]
        requested = str(body.get("privacy") or original_name).strip().lower()
        requested_ranks = {"close_friends": 1, "contacts": 2, "all": 3}
        if requested not in requested_ranks:
            raise LiveActionError("Repost privacy noto'g'ri")
        if requested_ranks[requested] > original_rank:
            raise LiveActionError("Repost manba story'dan bredere audience'ta bo'lmaydi", kind="privacy")
        return self._story_privacy({"privacy": requested})

    async def _story_media(self, body: dict[str, Any]) -> Any:
        files = self._files(body)
        if len(files) != 1:
            raise LiveActionError("Story uchun bittagina rasm/video fayl kerak")
        from telethon import utils
        path = files[0]
        uploaded = await self.client.upload_file(path)
        extension = Path(path).suffix.lower()
        is_photo = extension in {".jpg", ".jpeg", ".png", ".webp"}
        return utils.get_input_media(uploaded, is_photo=is_photo, supports_streaming=True)

    async def _do_stories(self, body: dict[str, Any]) -> dict[str, Any]:
        from telethon import functions
        entity = await self._resolve(body.get("peer") or "me")
        result = await self.client(functions.stories.GetPeerStoriesRequest(peer=entity))
        rows = result if isinstance(result, (list, tuple)) else getattr(result, "stories", None) or []
        return {"ok": True, "stories": [self._story_row(row) for row in rows]}

    async def _do_story_views(self, body: dict[str, Any]) -> dict[str, Any]:
        from telethon import functions
        entity = await self._resolve("me")
        ids = _message_ids(body.get("storyIds", body.get("msgIds", body.get("storyId", body.get("msgId")))))
        result = await self.client(functions.stories.GetStoriesViewsRequest(peer=entity, id=ids))
        rows = result if isinstance(result, (list, tuple)) else getattr(result, "stories", None) or getattr(result, "views", None) or []
        views = []
        for row in rows:
            reaction = getattr(row, "reaction", None)
            views.append({
                "user_id": int(getattr(row, "user_id", 0) or 0),
                "date": int(getattr(row, "date").timestamp()) if hasattr(getattr(row, "date", None), "timestamp") else int(getattr(row, "date", 0) or 0),
                "blocked": bool(getattr(row, "blocked", False)),
                "reaction": getattr(reaction, "emoticon", "") if reaction is not None else "",
            })
        return {"ok": True, "views": views, "count": len(views)}

    async def _do_story_send(self, body: dict[str, Any], entity: Any) -> dict[str, Any]:
        from telethon import functions
        media = await self._story_media(body)
        caption = _text(body.get("caption", body.get("text", "")), "Story izohi", maximum=2048)
        request = functions.stories.SendStoryRequest(
            peer=entity, media=media, privacy_rules=self._story_privacy(body),
            caption=caption or None, pinned=_bool(body.get("pinned"), False),
            noforwards=_bool(body.get("noforwards"), False),
        )
        await self.client(request)
        return {"ok": True, "story": "sent"}

    async def _do_story_edit(self, body: dict[str, Any], entity: Any) -> dict[str, Any]:
        from telethon import functions
        story_id = _message_ids(body.get("storyId", body.get("msgId", body.get("id"))))[0]
        has_file = bool(body.get("file") or body.get("files"))
        has_caption = "caption" in body or "text" in body
        has_privacy = "privacy" in body
        if not has_file and not has_caption and not has_privacy:
            raise LiveActionError("Story tahrirlash uchun caption, privacy yoki yangi media kerak")
        request = functions.stories.EditStoryRequest(
            peer=entity, id=story_id,
            media=await self._story_media(body) if has_file else None,
            caption=_text(body.get("caption", body.get("text", "")), "Story izohi", maximum=2048) if has_caption else None,
            privacy_rules=self._story_privacy(body) if has_privacy else None,
        )
        await self.client(request)
        return {"ok": True, "id": story_id}

    async def _do_story_delete(self, body: dict[str, Any], entity: Any) -> dict[str, Any]:
        from telethon import functions
        ids = _message_ids(body.get("storyIds", body.get("msgIds", body.get("storyId", body.get("msgId")))))
        await self.client(functions.stories.DeleteStoriesRequest(peer=entity, id=ids))
        return {"ok": True, "ids": ids}

    async def _do_story_repost(self, body: dict[str, Any], entity: Any) -> dict[str, Any]:
        from telethon import functions, types
        source_value = body.get("fromPeer", body.get("from_peer"))
        if not source_value:
            raise LiveActionError("Repost uchun fromPeer (manba akun) kerak")
        source = await self._resolve(source_value)
        story_id = _message_ids(body.get("storyId", body.get("msgId", body.get("id"))))[0]
        result = await self.client(functions.stories.GetPeerStoriesRequest(peer=source))
        rows = result if isinstance(result, (list, tuple)) else getattr(result, "stories", None) or []
        original = next((row for row in rows if int(getattr(row, "id", 0) or 0) == story_id), None)
        if original is None:
            raise LiveActionError("Manba story topilmadi", status=404, kind="story")
        if getattr(original, "noforwards", False):
            raise LiveActionError("Noforwards story repost qilinmaydi", kind="privacy")
        request = functions.stories.SendStoryRequest(
            peer=entity, media=types.InputMediaStory(peer=source, id=story_id),
            privacy_rules=self._repost_privacy(body, original), fwd_from_id=source, fwd_from_story=story_id,
            caption=_text(body.get("caption", ""), "Story izohi", maximum=2048) or None,
            noforwards=_bool(body.get("noforwards"), False),
        )
        await self.client(request)
        return {"ok": True, "repost": True, "id": story_id}

    async def _do_story_reaction(self, body: dict[str, Any], entity: Any) -> dict[str, Any]:
        from telethon import functions, types
        story_id = _message_ids(body.get("storyId", body.get("msgId", body.get("id"))))[0]
        emoji = _text(body.get("reaction", body.get("emoji", "")), "Reaksiya", maximum=64)
        reaction = types.ReactionEmoji(emoticon=emoji) if emoji else types.ReactionEmpty()
        request = functions.stories.SendReactionRequest(
            peer=entity, story_id=story_id, reaction=reaction,
            add_to_recent=_bool(body.get("add_to_recent"), True),
        )
        await self.client(request)
        return {"ok": True, "id": story_id, "reaction": emoji}


__all__ = ["ACTIONS", "ALIASES", "READ_ACTIONS", "LiveActionError", "LiveActions", "MAX_FILE_BYTES"]
