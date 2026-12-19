# Makhsudov Studio: Executive Quality & Architecture Rules

## 1. Visual & Desktop Architecture
- Ilovalar va interfeyslar Windows 11 Fluent Design / Mica estetikasida, anti-slop mezonlari asosida yaratilishi shart.
- Generic, arzon yoki oddiy ko'rinishlar qat'iyan taqiqlanadi.
- Double-bezel kontur, fluid animatsiyalar (`cubic-bezier(0.16, 1, 0.3, 1)`), to'yingan ranglar va yuqori kontrast ta'minlanishi shart.

## 2. Server & Process Integrity
- Fon serverlari CMD/PowerShell qora darchalarisiz, toza fonda (`windowsHide: true`) ishlashi shart.
- Loglar xotirani to'ldirib yubormasligi uchun doimiy aylanma buferda (`MAX_LOG_BUFFER`) saqlanishi va ilova ichki terminaliga real vaqtda uzatilishi kerak.
- Aloqa faqat lokal interfeysda (`127.0.0.1`) va token autentifikatsiyasi bilan cheklangan bo'lishi shart.

## 3. Audio & Hardware Resources
- Mikrofon olingach, yozish yoki qo'ng'iroq yakunlanganda barcha audio treklari darhol `track.stop()` orqali apparat darajasida to'xtatilishi shart.
- `AudioContext` ob'ektlari qayta ishlatilishi va ortiqcha xotira sarflanishining oldi olinishi zarur.
