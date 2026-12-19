---
name: voice-and-telephony
description: Ovozli xabarlar (STT), nutq sintezi (TTS), jonli mikrofon muloqoti va Telegram telefoniya sidecar ko'prigi protokoli.
---

# Voice and Telephony Operations Skill

Ushbu skill ovozli buyruqlarni qabul qilish, tahlil qilish, nutqqa aylantirish va telefon orqali muloqot qilish tizimini belgilaydi.

## 1. Ovozdan Matnga (STT - Speech-to-Text)
- Provayderlar zanjiri: `gemini` (standart, aniq va bepul), `whisper` (lokal/OpenAI), `groq`.
- Kiruvchi audio: WebM, OGG, WAV (16 kHz / 48 kHz).
- Ilova ichidagi mikrofon: `navigator.mediaDevices.getUserMedia({ audio: true })`.
- Transkripsiya yakunida matn avtomatik topshiriq zanjiriga uzatiladi.

## 2. Matndan Ovozga (TTS - Text-to-Speech)
- Provayderlar:
  * `edge` (bepul Microsoft Speech: `uz-UZ-MadinaNeural` ayol, `uz-UZ-SardorNeural` erkak).
  * `gemini` (`Aoede` - yuqori darajadagi tabiiy intonatsiya).
  * `aisha` (`Gulnoza` - milliy o'zbek modeli).
- Jonli ijro: HTML5 Audio orqali Base64 oqimli ijro etiladi.

## 3. Jonli Telefoniya & Qo'ng'iroq
- **In-App Call**: Mikrofon orqali real-vaqtda suhbatlashish:
  * Foydalanuvchi gapiradi -> WebM chunk -> `/api/call-turn` -> STT -> Brain (LLM) -> TTS -> audio javob eshittiriladi.
- **Telegram Userbot Sidecar**:
  * Telegram Bot API qo'ng'iroq qila olmagani uchun PyTgCalls asosidagi `bot/call/sidecar.py` ishlatiladi.
  * Agent ruxsat so'raganda yoki muhim xabarlarda foydalanuvchining shaxsiy Telegramiga telefon qiladi.
