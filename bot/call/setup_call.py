"""
Qo'ng'iroq (agent) akkauntiga bir martalik kirish. Sessiya fayli bot/call/kibriddin_call.session ga yoziladi:
u akkauntga TO'LIQ kirish beradi, hech kimga bermang.

Ikki usul:
  1) QR-kod (tavsiya): telefondagi Telegram (agent akkaunti) -> Sozlamalar -> Qurilmalar -> "Kompyuterni ulash"
     va ekrandagi QR-kodni skanerlang. Kod kiritish shart emas.
  2) Telefon raqami + Telegram yuborgan kod (kod agent akkaunti ochiq turgan ilovaga, "Telegram" chatiga keladi).
Ikki bosqichli parol (2FA) yoqilgan bo'lsa, oxirida uni so'raydi (ekranda ko'rinmaydi).

Ishga tushirish: .venv\\Scripts\\python setup_call.py   (yoki ildizdagi AGENT-AKKAUNTNI-ULASH.bat)
"""
import asyncio
import getpass
import os
import sys
import webbrowser
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from sidecar import API_HASH, API_ID, SESSION  # noqa: E402

QR_FILE = HERE / "debug" / "login-qr.html"


def show_qr(url: str):
    """QR-kodni terminalga (ASCII) chiqaradi va brauzerda katta qilib ochadi."""
    try:
        import qrcode
        import qrcode.image.svg
    except ImportError:
        print("QR kutubxonasi yo'q: .venv\\Scripts\\pip install qrcode   (yoki 2-usulni tanlang)")
        return
    qr = qrcode.QRCode(border=2)
    qr.add_data(url)
    qr.make(fit=True)
    try:
        qr.print_ascii(invert=True)
    except Exception:
        pass
    svg = qrcode.make(url, image_factory=qrcode.image.svg.SvgPathImage).to_string(encoding="unicode")
    QR_FILE.parent.mkdir(parents=True, exist_ok=True)
    QR_FILE.write_text(
        "<!doctype html><meta charset=utf-8><title>Agent akkaunti: QR kirish</title>"
        "<meta http-equiv=refresh content=25>"
        "<body style='margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0d11;color:#e8eaf0;"
        "font:16px Segoe UI,system-ui,sans-serif'><div style='text-align:center'>"
        "<h2 style='margin:0 0 6px'>Agent akkauntini ulash</h2>"
        "<p style='opacity:.75;margin:0 0 18px'>Telefondagi Telegram (agent akkaunti) &rarr; Sozlamalar &rarr; Qurilmalar &rarr; "
        "<b>Kompyuterni ulash</b> &rarr; shu kodni skanerlang</p>"
        f"<div style='background:#fff;padding:18px;border-radius:16px;display:inline-block;width:320px'>{svg}</div>"
        "<p style='opacity:.55;font-size:13px;margin-top:14px'>Kod ~30 soniyada yangilanadi (sahifa o'zi yangilanadi).</p>"
        "</div></body>",
        encoding="utf-8",
    )


async def qr_login(client) -> bool:
    from telethon.errors import SessionPasswordNeededError
    opened = False
    for _ in range(10):  # ~5 daqiqa
        qr = await client.qr_login()
        show_qr(qr.url)
        if not opened:
            webbrowser.open(QR_FILE.as_uri())
            opened = True
        print("\nQR-kodni skanerlang (brauzerda ham ochildi). Kutyapman...")
        try:
            await qr.wait(timeout=30)
            return True
        except asyncio.TimeoutError:
            print("Kod eskirdi, yangisi chiqarilmoqda...")
        except SessionPasswordNeededError:
            pw = getpass.getpass("Ikki bosqichli parol (2FA): ")
            await client.sign_in(password=pw)
            return True
    return False


async def main():
    from telethon import TelegramClient
    if not (API_ID and API_HASH):
        print("TG_API_ID va TG_API_HASH ni bot/.env ga yozing (https://my.telegram.org -> API development tools).")
        return 1
    client = TelegramClient(SESSION, API_ID, API_HASH)
    await client.connect()
    if await client.is_user_authorized():
        me = await client.get_me()
        print(f"Allaqachon ulangan: {me.first_name} (id {me.id}). Qayta kirish shart emas.")
        await client.disconnect()
        return 0

    print("Agent akkauntiga kirish usuli:")
    print("  1 - QR-kod (telefondagi Telegram bilan skanerlash, tavsiya)")
    print("  2 - Telefon raqami + Telegram kodi")
    choice = (os.environ.get("LOGIN_MODE") or input("Tanlang [1/2] (Enter = 1): ").strip() or "1")
    ok = False
    if choice == "1":
        ok = await qr_login(client)
        if not ok:
            print("QR orqali kirilmadi. Telefon raqami usuliga o'tamiz.")
    if not ok:
        await client.start()  # telefon raqami, kod va (bo'lsa) 2FA parolni so'raydi
    try:
        QR_FILE.unlink()
    except OSError:
        pass
    me = await client.get_me()
    print(f"\nKirildi: {me.first_name} (id {me.id}). Sessiya saqlandi.")
    print("Endi sidecar ishga tushadi (QONGIROQ-ISHGA-TUSHIR.bat yoki ilova o'zi yoqadi).")
    await client.disconnect()
    return 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
