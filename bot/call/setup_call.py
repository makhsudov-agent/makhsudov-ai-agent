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

DATA_DIR = Path(os.environ.get("BOT_DATA_DIR") or (HERE.parent / "data")).resolve()
QR_FILE = (DATA_DIR / "call" / "debug" / "login-qr.html") if os.environ.get("BOT_DATA_DIR") else (HERE / "debug" / "login-qr.html")

# Electron'ga faqat shu ommaviy marker yuboriladi. Parol, QR URL, sessiya
# yoki API hash hech qachon marker sifatida chiqarilmaydi.
BROKER_2FA_SIGNAL = "__MAKHSUDOV_TELEGRAM_2FA_REQUIRED__"


def broker_login_enabled() -> bool:
    return os.environ.get("LOGIN_BROKER") == "1"


def read_broker_2fa_password():
    """O'qilgan parolni stdout/log/faylga yozmasdan stdin'dan bir marta o'qiydi."""
    if not broker_login_enabled():
        return None
    print(BROKER_2FA_SIGNAL, flush=True)
    try:
        line = sys.stdin.readline()
    except (OSError, ValueError):
        return None
    if not line:
        return None
    password = line.rstrip("\r\n")
    return password or None


async def broker_password_login(client) -> bool:
    """Electron paroli bilan 2FAni amalga oshiradi; parolni hech joyda saqlamaydi."""
    from telethon.errors import PasswordHashInvalidError

    for _ in range(3):
        password = read_broker_2fa_password()
        if password is None:
            print("2FA paroli kutilmadi. Ulanish bekor qilindi.", flush=True)
            return False
        try:
            await client.sign_in(password=password)
            return True
        except PasswordHashInvalidError:
            print("2FA paroli noto'g'ri. Qayta urinib ko'ring.", flush=True)
        except Exception:
            # Telethon xatosini chiqarish parol yoki sessiya sirini oshkor qilishi mumkin.
            print("2FA orqali kirish amalga oshmadi.", flush=True)
            return False
        finally:
            del password
    return False


def show_qr(url: str):
    """QRni faqat lokal HTMLga yozadi; login url/stdout/log'ga chiqarmaydi."""
    try:
        import qrcode
        import qrcode.image.svg
    except ImportError:
        print("QR kutubxonasi yo'q: .venv\\Scripts\\pip install qrcode   (yoki 2-usulni tanlang)")
        return
    qr = qrcode.QRCode(border=2)
    qr.add_data(url)
    qr.make(fit=True)
    svg = qrcode.make(url, image_factory=qrcode.image.svg.SvgPathImage).to_string(encoding="unicode")
    QR_FILE.parent.mkdir(parents=True, exist_ok=True)
    html = (
        "<!doctype html><meta charset=utf-8><title>Agent akkaunti: QR kirish</title>"
        "<meta http-equiv=refresh content=25>"
        "<body style='margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0d11;color:#e8eaf0;"
        "font:16px Segoe UI,system-ui,sans-serif'><div style='text-align:center'>"
        "<h2 style='margin:0 0 6px'>Agent akkauntini ulash</h2>"
        "<p style='opacity:.75;margin:0 0 18px'>Telefondagi Telegram (agent akkaunti) &rarr; Sozlamalar &rarr; Qurilmalar &rarr; "
        "<b>Kompyuterni ulash</b> &rarr; shu kodni skanerlang</p>"
        f"<div style='background:#fff;padding:18px;border-radius:16px;display:inline-block;width:320px'>{svg}</div>"
        "<p style='opacity:.55;font-size:13px;margin-top:14px'>Kod ~30 soniyada yangilanadi (sahifa o'zi yangilanadi).</p>"
        "</div></body>"
    )
    fd = os.open(QR_FILE, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as handle:
        handle.write(html)
    try:
        os.chmod(QR_FILE, 0o600)
    except OSError:
        pass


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
            if broker_login_enabled():
                return await broker_password_login(client)
            if os.environ.get("LOGIN_QR_ONLY") == "1" or os.environ.get("LOGIN_MODE") == "1":
                print("2FA parolni fon setup'da so'rab bo'lmaydi. Terminal setup'ini boshqaring yoki 2FA'ni vaqtincha o'chiring.")
                return False
            pw = getpass.getpass("Ikki bosqichli parol (2FA): ")
            await client.sign_in(password=pw)
            return True
    return False


async def _main():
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
    if os.environ.get("LOGIN_QR_ONLY") == "1":
        choice = "1"  # fon/Electron režimi: hech qachon input() chaqirilmaydi
    else:
        choice = (os.environ.get("LOGIN_MODE") or input("Tanlang [1/2] (Enter = 1): ").strip() or "1")
    ok = False
    noninteractive = os.environ.get("LOGIN_QR_ONLY") == "1" or os.environ.get("LOGIN_MODE") == "1"
    if choice == "1":
        ok = await qr_login(client)
        if not ok and not noninteractive:
            print("QR orqali kirilmadi. Telefon raqami usuliga o'tamiz.")
    if not ok and noninteractive:
        print("QR orqali kirilmadi. Fon/setup režimida telefon kodi so'ralmaydi; terminal setup'ini boshqaring.")
        await client.disconnect()
        return 1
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


async def main():
    """QR login materialini har bir chiqish yo'lida toza saqlaydi."""
    try:
        return await _main()
    finally:
        try:
            QR_FILE.unlink(missing_ok=True)
        except OSError:
            pass


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
