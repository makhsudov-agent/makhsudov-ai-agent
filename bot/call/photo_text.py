"""Rasmdagi matnni Windowsning o'z OCR xizmati bilan o'qish. Rasm shu kompyuterdan chiqmaydi, internet kerak emas."""
from __future__ import annotations

import asyncio
import json
import os
import subprocess
import tempfile
from pathlib import Path

SCRIPT = Path(__file__).with_name("photo_text.ps1")
WAIT = 45


class OcrError(Exception):
    """Foydalanuvchiga ko'rsatiladigan sabab."""


def _shell() -> Path:
    return Path(os.environ.get("SystemRoot") or r"C:\Windows") / "System32" / "WindowsPowerShell" / "v1.0" / "powershell.exe"


def score(text: str, lang: str) -> int:
    """Qaysi til natijasi ishonchliroq: yozuv o'sha alifboda bo'lgan harflar soni, aralash so'zlar esa jarima."""
    cyrillic = lambda c: "\u0400" <= c <= "\u04ff"  # noqa: E731
    own = mixed = 0
    for word in text.split():
        letters = [c for c in word if c.isalpha()]
        a = sum(cyrillic(c) for c in letters)
        b = len(letters) - a
        if a and b:
            mixed += len(letters)
        elif lang == "cyrl":
            own += a
        else:
            own += b
    return own - mixed * 2


def pick(rows: list[dict]) -> list[dict]:
    """Eng ishonchlisi birinchi; bo'sh va takror natija tashlanadi."""
    out, seen = [], set()
    for row in rows:
        text = "\n".join(line.strip() for line in str(row.get("text") or "").splitlines() if line.strip())[:20000]
        if text and text not in seen:
            seen.add(text)
            script = "cyrl" if str(row.get("lang") or "").split("-")[0] in ("ru", "uk", "be", "bg", "kk", "ky", "tg", "sr", "mk") else "latn"
            out.append({"lang": str(row.get("lang") or "")[:20], "script": script, "text": text})
    return sorted(out, key=lambda r: -score(r["text"], r["script"]))


async def read(file: Path) -> list[dict]:
    if os.name != "nt" or not _shell().is_file():
        raise OcrError("Rasmdagi matnni o'qish faqat Windowsda ishlaydi.")
    handle, name = tempfile.mkstemp(prefix="ocr-", suffix=".json", dir=str(file.parent))
    os.close(handle)
    out = Path(name)
    process = await asyncio.create_subprocess_exec(
        str(_shell()), "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", str(SCRIPT), "-Path", str(file), "-Out", str(out),
        stdin=asyncio.subprocess.DEVNULL, stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.DEVNULL, creationflags=subprocess.CREATE_NO_WINDOW)
    try:
        code = await asyncio.wait_for(process.wait(), WAIT)
    except asyncio.TimeoutError:
        process.kill()
        await process.wait()
        raise OcrError("Rasm juda uzoq o'qildi. Kichikroq rasmda urinib ko'ring.") from None
    except asyncio.CancelledError:
        process.kill()
        raise
    if code == 3:
        raise OcrError("Windowsda matn o'qish tili o'rnatilmagan: Sozlamalar → Til bo'limidan ingliz yoki rus tilini qo'shing.")
    try:
        found = json.loads(out.read_text(encoding="utf-8-sig") or "[]")
    except (OSError, ValueError):
        found = None
    if code or not isinstance(found, list):
        raise OcrError("Rasm o'qilmadi: fayl buzilgan yoki bu turdagi rasmni Windows ochmaydi.")
    return pick([r for r in found if isinstance(r, dict)])
