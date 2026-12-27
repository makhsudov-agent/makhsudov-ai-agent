# AI bo’limlar tizimi

AI bo’limlar — agentlarning texnik kaliti emas, ularning mas’uliyat sohalari. Tizim mavjud agentlar va xavfsizlik rejimlarini saqlaydi; yangi ruxsat bermaydi.

## Bo’limlar

| ID | Asosiy agent | Mas’uliyat |
|---|---|---|
| `core` | JARVIS | Strategiya, xotira, avtonom nazorat |
| `management` | Sardor | Reja, muvofiqlashtirish, yakuniy hisobot |
| `reception` | Zilola | Tezkor aloqa va so’rovni yo’naltirish |
| `architecture` | Peter | SPEC, API, qabul mezonlari |
| `design` | Mark | UI/UX, dizayn tokenlari, maket |
| `engineering` | Jackson | Kod, fayllar, backend/frontend, integratsiyalar |
| `quality` | Tester | Mustaqil test, xavfsizlik, VERDICT |
| `media` | Abbos Marketing | Taqdimot va media materiallari |
| `cognitive` | Gemini Core | Chuqur tahlil va optimizatsiya |
| `account` | Akkaunt | Telegram hisobi va xavfsiz avtomatika |

Registry: `bot/lib/departments.js`. Har bir bo’lim `description` va `acceptance` maydoniga ega; bu ma’lumotlar agent prompti va ish rejasi orqali ishlatiladi.

## Marshrut tartibi

1. Aniq target: bo’lim IDsi (`design`) yoki agent kaliti (`mark`) — whitelist’dan o’tgan qiymat.
2. `presentation: true` — `media` bo’limi yetakchi.
3. Hisob ishi — `account` bo’limi.
4. Ish turi bo’yicha standart: kod/media/hujjat/kompyuter → `engineering`, tahlil → `cognitive`, hisob → `account`, qolgani → `management`.

Reja so‘rov turi, hajmi, ish uslubi va agentlar mavjudligidan tuziladi. Tanlangan mutaxassis kichik yoki o‘rta vazifada bevosita rejalashtiriladi. Katta dasturlash vazifasi Peter, Mark, Jackson va Tester bosqichlari bo‘yicha yuradi. Taqdimot uchun Abbos, Telegram hisobi vazifasi uchun Akkaunt yo‘nalishi ishlatiladi. Belgilangan ijrochi dam olayotgan yoki dvigatelda mavjud bo‘lmagan holatda boshqaruvchi shu bosqichni bajaradi.

## Ish oqimi

`workflow.plan()` → `jobs` rejasiga `department`/`departments` yozadi → `flowBlock()` boshqaruvchi promptiga `AI BO'LIMLARI` blokini qo'shadi → agent snapshotida bo’lim ma’lumoti panelga uzatiladi.

Virtual ofisdagi «Rejani ko‘rish» amali yuborish bilan bir xil rejalashtirgichdan foydalanadi. Ish yuborilgach, navbat va faol bosqichlar server holatidan, yakuniy hisobot esa saqlangan natijadan olinadi. Yakuniy `FAIL` xato sifatida qayd etiladi. `UNVERIFIED` tekshiruv tasdiqlanmaganini bildiradi. Telegram hisobi ichidagi AI Agent suhbati ham vazifa raqami, navbat va yakuniy javobni ko‘rsatadi.

Panel chatida «Kimga yuboriladi» ro’yxatida AI bo’limlari ham bor. Masalan:

- `target: "design"` → Mark / Dizayn bo’limi;
- `target: "quality"` → Tester / Sifat va xavfsizlik bo’limi;
- `target: "account"` → Akkaunt / Hisob va avtomatika bo’limi.

Noma’lum target whitelist'dan o'tmaydi va eski «barcha jamoa» xatti-harakati saqlanadi.

## UI

- Agentlar dossier kartasida bo’lim nomi ko'rinadi; qidiruv bo’lim nomlari bo'yicha ham ishlaydi.
- Sozlamalar → AI jamoada agent roli yonida bo’lim nomi ko'rinadi.
- Ish rejasi snapshotida `plan.department`, `plan.departmentName` va `plan.departments` mavjud.

## Sinov

```bash
node bot/test/departments-test.js
node bot/test/workflow-test.js
node app/agents-dossier.test.js
node app/chat-departments.test.js
```
