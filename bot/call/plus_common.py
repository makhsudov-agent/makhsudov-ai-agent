"""account_plus.py va qismlari uchun umumiy yordamchilar: argument tekshiruvi, suhbat kartasi, xato matnlari."""
from __future__ import annotations

from typing import Any


class ToolError(Exception):
    """Foydalanuvchiga ko'rsatiladigan xato."""

    def __init__(self, message, status=400, kind="tool"):
        super().__init__(message)
        self.message, self.status, self.kind = message, status, kind


def stamp(value):
    return int(value.timestamp()) if value else 0


def whole(value, low, high, default):
    try:
        return max(low, min(high, int(value)))
    except (TypeError, ValueError, OverflowError):
        return default


def flag(value):
    return value is True


def title_of(e):
    name = getattr(e, "title", None) or " ".join(x for x in (getattr(e, "first_name", ""), getattr(e, "last_name", "")) if x)
    return (str(name or "").strip() or getattr(e, "username", "") or "Noma'lum")[:80]


def text_arg(body, key, maximum, label="Matn", required=False, minimum=1):
    value = body.get(key)
    text = str(value).strip() if isinstance(value, (str, int, float)) and not isinstance(value, bool) else ""
    if required and len(text) < minimum:
        raise ToolError(f"{label}: kamida {minimum} ta belgi yozing." if minimum > 1 else f"{label} bo'sh.")
    if len(text) > maximum or "\x00" in text:
        raise ToolError(f"{label} {maximum} belgidan uzun.")
    return text


def ids(body, limit=100):
    raw = body.get("msgIds") if isinstance(body.get("msgIds"), list) else [body.get("msgId")]
    out = [int(x) for x in raw[:limit] if str(x or "").isdigit() and int(x) > 0]
    if not out:
        raise ToolError("Xabar tanlanmagan.")
    return out


def card(e: Any) -> dict:
    """Suhbat haqida qisqa ma'lumot (ID matn ko'rinishida)."""
    from telethon import utils
    kind = type(e).__name__
    out = {"id": str(utils.get_peer_id(e)), "name": title_of(e), "username": getattr(e, "username", None) or "",
           "type": "bot" if getattr(e, "bot", False) else "user" if kind == "User" else "channel" if getattr(e, "broadcast", False) else "group",
           "members": int(getattr(e, "participants_count", 0) or 0), "verified": bool(getattr(e, "verified", False)),
           "scam": bool(getattr(e, "scam", False) or getattr(e, "fake", False)), "has_photo": type(getattr(e, "photo", None)).__name__ in ("ChatPhoto", "UserProfilePhoto")}
    if kind in ("Channel", "Chat"):
        out["joined"] = not getattr(e, "left", False)
        out["forum"] = bool(getattr(e, "forum", False))
        if getattr(e, "join_request", False):
            out["request"] = True
    return out


ERRORS = (
    ("PollVoteRequired", "Natijani ko'rish uchun avval o'zingiz ovoz berishingiz kerak."),
    ("PollQuestionInvalid", "So'rovnoma savoli noto'g'ri."),
    ("PollAnswer", "So'rovnoma variantlari noto'g'ri yoki juda ko'p."),
    ("PollOption", "So'rovnoma varianti noto'g'ri."),
    ("BroadcastPublicVoters", "Kanalda so'rovnoma faqat anonim bo'ladi."),
    ("QuizCorrect", "Viktorinaning to'g'ri javobi noto'g'ri belgilangan."),
    ("QuizMultiple", "Telegram viktorinada bir nechta javobni qabul qilmadi."),
    ("TodoItemDuplicate", "Ro'yxat hozirgina o'zgargan. Yana bir marta urinib ko'ring."),
    ("Todo", "Telegram vazifalar ro'yxatini qabul qilmadi."),
    ("GraphExpired", "Grafik eskirgan. Statistikani qayta oching."),
    ("GraphInvalidReload", "Grafik eskirgan. Statistikani qayta oching."),
    ("ReactionInvalid", "Bu suhbatda bunday reaksiyaga ruxsat yo'q."),
    ("ReactionsTooMany", "Bu xabarda reaksiya turlari chegarasiga yetgan."),
    ("DocumentInvalid", "Bu Premium emoji topilmadi yoki bu suhbatda taqiqlangan."),
    ("Premium", "Bu imkoniyat Telegram Premium talab qiladi."),
    ("ChatAdminRequired", "Buning uchun suhbatda admin huquqi kerak."),
    ("RightForbidden", "Bu hisobda yetarli admin huquqi yo'q."),
    ("ChatWriteForbidden", "Bu suhbatga yozish taqiqlangan."),
    ("ChatForwardsRestricted", "Bu suhbatdan uzatish taqiqlangan."),
    ("ChatSend", "Bu suhbatda shu turdagi xabar taqiqlangan."),
    ("UserBannedInChannel", "Telegram bu hisobga ommaviy guruhlarda yozishni vaqtincha cheklagan."),
    ("SlowModeWait", "Guruhda sekin rejim yoqilgan. Birozdan so'ng yuboring."),
    ("FloodWait", "Telegram qisqa vaqtga cheklov qo'ydi. Bir necha daqiqa kuting."),
    ("PeerFlood", "Telegram bu hisobni begona odamlarga yozishdan vaqtincha cheklagan."),
    ("InviteRequestSent", "So'rov yuborildi. Admin tasdiqlagach qo'shilasiz."),
    ("InviteHashExpired", "Taklif havolasi eskirgan."),
    ("InviteHashInvalid", "Taklif havolasi noto'g'ri."),
    ("UserAlreadyParticipant", "Bu odam (yoki hisob) allaqachon qo'shilgan."),
    ("UserNotParticipant", "Bu odam suhbatda emas."),
    ("UserPrivacyRestricted", "Bu odamning maxfiylik sozlamasi ruxsat bermaydi."),
    ("UserNotMutualContact", "Bu odam o'zaro kontakt emas, qo'shib bo'lmaydi."),
    ("ChannelsTooMuch", "Bu hisob juda ko'p guruh va kanalga qo'shilgan."),
    ("ChannelsAdminPublicTooMuch", "Ommaviy kanal va guruhlar soni chegaraga yetgan."),
    ("ChannelPrivate", "Bu suhbat yopiq yoki hisob undan chiqarilgan."),
    ("ChannelMonoforum", "Bu suhbatda amal qo'llanmaydi."),
    ("ChannelForumMissing", "Bu guruhda mavzular yoqilmagan."),
    ("TopicClosed", "Bu mavzu yopilgan."),
    ("TopicDeleted", "Bu mavzu o'chirilgan."),
    ("UsernameNotOccupied", "Bunday username yo'q."),
    ("UsernameInvalid", "Username noto'g'ri."),
    ("StickersetInvalid", "Stiker to'plami topilmadi."),
    ("FileReference", "Telegram faylga vaqtinchalik ruxsatni yangilagan. Oynani yopib qayta oching."),
    ("BotResponseTimeout", "Bot javob bermadi. U ishlamayotgan bo'lishi mumkin."),
    ("ResultIdInvalid", "Natija eskirgan. Qaytadan qidiring."),
    ("QueryIdInvalid", "Natija eskirgan. Qaytadan qidiring."),
    ("MessageNotModified", "Xabar o'zgarmagan."),
    ("MessageEditTimeExpired", "Tahrirlash muddati o'tgan."),
    ("MessageTooLong", "Xabar juda uzun."),
    ("MsgIdInvalid", "Bu xabar uchun ma'lumot yo'q."),
    ("MessageIdInvalid", "Xabar topilmadi yoki o'chirilgan."),
    ("ChatNotModified", "Sozlama allaqachon shunday."),
    ("ScheduleTooMuch", "Rejadagi xabarlar soni chegaraga yetgan."),
    ("ScheduleDateTooLate", "Reja sanasi juda uzoq."),
    ("ScheduleStatusPrivate", "Bu odamning onlayn holati yashirin, shuning uchun «onlayn bo'lganda» ishlamaydi."),
    ("QuoteTextInvalid", "Iqtibos matni xabarga mos kelmadi. Qaytadan tanlang."),
    ("DialogFilter", "Papka saqlanmadi: Telegram chegarasiga yetgan yoki tarkibi noto'g'ri."),
    ("FilterIncludeEmpty", "Papkaga kamida bitta suhbat yoki tur tanlang."),
    ("TranscriptionFailed", "Telegram bu ovozni matnga aylantira olmadi."),
    ("StoriesNotAvailable", "Story mavjud emas."),
    ("BotInlineDisabled", "Bu bot inline rejimda ishlamaydi."),
    ("ChatDiscussionUnallowed", "Bu kanalda izohlar o'chirilgan."),
)


def friendly(error) -> str | None:
    """Telethon RPC xatosining tushunarli matni. RPC xatosi bo'lmasa None (umumiy tushuntirish ishlaydi)."""
    from telethon.errors import RPCError
    if not isinstance(error, RPCError):
        return None
    name = type(error).__name__
    code = str(getattr(error, "message", "") or "")
    flat = "".join(x.capitalize() for x in code.lower().split("_"))
    for key, text in ERRORS:
        if key.lower() in name.lower() or key.lower() in flat.lower():
            return text
    return f"Telegram amalni qabul qilmadi ({(code or name)[:60]})."
