---
name: desktop-app-operations
description: Windows Electron desktop ilovasi lifecycle, fon serverlarini CMD darchalarsiz yurgazish, loglarni oqimli uzatish va .exe / MSIX paketlash amaliyoti.
---

# Desktop App Operations Skill (Makhsudov Studio)

Ushbu skill Windows uchun Electron desktop ilovasini yurgazish, xavfsiz boshqarish va paketlash qoidalarini belgilaydi.

## 1. Arxitektura & Fon Jarayonlari
- **Fonda Ishlash**: Barcha backend serverlar (`bot.js`, HTTP/SSE server, sidecar) Electron asosiy jarayoni (`app/main.js`) orqali `windowsHide: true` parametri bilan yurgaziladi.
- **Tashqi Terminallar**: Foydalanuvchi ekranida alohida qora CMD yoki PowerShell oynalari ochilishi taqiqlanadi.
- **Ichki Terminal**: Barcha chiqishlar (`stdout`, `stderr`) xotira buferiga (`MAX_LOG_BUFFER = 2000`) olinadi va renderer UI ga IPC orqali uzatiladi.

## 2. Ishga Tushirish
- Tezkor ishga tushirish: `npm start` yoki `MAKHSDUVOV-AGENTS-APP.bat`
- Yashirin ishga tushirish: `MAKHSDUVOV-AGENTS-SILENT.vbs`

## 3. Paketlash & Qadoqlash (.exe)
- Unpacked katalog: `npx electron-builder --dir`
- To'liq o'rnatuvchi (NSIS Setup): `npm run build:win` -> `dist/Makhsudov Agents Setup 1.0.0.exe`
- Bitta faylli Portable .exe: `npm run build:portable` -> `dist/Makhsudov Agents 1.0.0.exe`
- Microsoft Store (MSIX / AppX): `npm run build:msix` -> `dist/MakhsudovAgents.appx`

## 4. Xavfsizlik & Foydalanuvchi Ma'lumotlari
- Qadoqlangan rejimda (`app.isPackaged`) foydalanuvchi sozlamalari (`.env`) va ma'lumotlar papkasi `app.getPath('userData')` da saqlanadi.
- `app.asar` arxiviga hech qachon shaxsiy kalitlar yoki `.env` kiritilmaydi.
