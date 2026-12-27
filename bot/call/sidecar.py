"""
Kibriddin qo'ng'iroq sidecar'i (py-tgcalls 3.x + Telethon).

HOLAT: kod o'rnatilgan py-tgcalls 3.0.0 manba kodi bo'yicha yozilgan va `--selftest` bilan API mosligi tekshiriladi,
lekin HAQIQIY Telegram qo'ng'irog'i faqat egasining o'z akkaunti bilan sinaladi.

Vazifasi faqat ovoz tashish:
  siz gapirasiz -> kiruvchi audio (16 kHz) -> VAD gap tugadi -> WAV -> bot ko'prigi /turn
  bot javobi (PCM 48 kHz mono) -> WAV fayl -> calls.play(fayl): ffmpeg to'g'ri tezlik/kanalga o'tkazadi
STT, miya (Gemini) va TTS (o'zbekcha ovoz) Node tomonda. Barge-in: bot gapirayotganda siz gapirsangiz u to'xtaydi.
Diagnostika: bot/call/debug/last_reply.wav (bot nima dedi) va last_heard.wav (siz nima dedingiz).

Ishga tushirish: python sidecar.py            (avval setup_call.py bilan bir marta kirish kerak)
Tekshiruv:       python sidecar.py --selftest
"""
import asyncio
import base64
import json
import os
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from vad import IN_RATE, OUT_RATE, Utterances, pcm_to_wav, rms  # noqa: E402
from frames import Inbox, Playout, SpeechClock, parse_frames  # noqa: E402
from live_actions import LiveActionError, LiveActions  # noqa: E402
from desk import CallDesk, DeskError, TgHooks, merge_history  # noqa: E402
import fast_aes  # noqa: E402
from account_tools import AccountTools, ToolError  # noqa: E402
from confirmation import confirmation_middleware  # noqa: E402
from log_redaction import install_log_redaction, redact_text as redact_log_text  # noqa: E402

def load_env():
    """BOT_ENV_FILE yoki bot/.env dan o'qiydi; muhit o'zgaruvchilari ustun."""
    env = {}
    p = Path(os.environ.get("BOT_ENV_FILE") or (HERE.parent / ".env"))
    if p.exists():
        for line in p.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                env[k.strip()] = v.strip().strip('"').strip("'")
    allowed = set(env) | {
        "TG_API_ID", "TG_API_HASH", "CALL_SECRET", "CALL_PORT", "SIDECAR_PORT", "OWNER_ID",
        "BOT_ENV_FILE", "BOT_DATA_DIR", "BOT_LOG_DIR", "CALL_SESSION", "CALL_PYTHON", "FFMPEG_BIN",
    }
    env.update({k: v for k, v in os.environ.items()
                if k in allowed or k.startswith("GHOST_") or k in ("CALL_LIVE", "CALL_STREAM")})
    return env


ENV = load_env()
DATA_DIR = Path(ENV.get("BOT_DATA_DIR") or (HERE.parent / "data")).resolve()
DEBUG = (DATA_DIR / "call" / "debug") if ENV.get("BOT_DATA_DIR") else (HERE / "debug")
API_ID = int(ENV.get("TG_API_ID", "0") or 0)
API_HASH = ENV.get("TG_API_HASH", "")
SECRET = ENV.get("CALL_SECRET", "")
BRIDGE = f"http://127.0.0.1:{ENV.get('CALL_PORT', '8790')}"
SIDECAR_PORT = int(ENV.get("SIDECAR_PORT", "8791"))
OWNER_ID = int(ENV.get("OWNER_ID", "0") or 0)
SESSION = ENV.get("CALL_SESSION") or (
    str(DATA_DIR / "call" / "kibriddin_call") if ENV.get("BOT_DATA_DIR") else str(HERE / "kibriddin_call")
)  # .session fayli: akkauntga to'liq kirish, sir!
if SESSION.endswith(".session"):
    SESSION = SESSION[:-len(".session")]
BARGE_MS = 450  # bot gapirayotganda shuncha uzluksiz ovoz = gapni bo'lish (oddiy rejim)
LIVE_OUT_RATE = 24000  # Gemini Live chiqish audiosi
LIVE_ENABLED = ENV.get("CALL_LIVE", "1") != "0"
# Uzluksiz ovoz oqimi (10 ms kadrlar). 0 = eski usul: har javob bo'lagi alohida WAV + ffmpeg (bo'laklar orasida uzilish bor edi)
STREAM_OUT = ENV.get("CALL_STREAM", "1") != "0"

# PowerShell redirects this process to sidecar.log. Filter at the stream
# boundary as well as in explain(), so raw Telethon errors cannot leak secrets.
install_log_redaction((API_HASH, SECRET, SESSION))


def precise_timers():
    """Windows soat aniqligini 1 ms ga tushiradi (standart ~15,6 ms): 10 ms li kadrlar bir tekis ketadi."""
    if os.name == "nt":
        try:
            import ctypes
            ctypes.windll.winmm.timeBeginPeriod(1)
        except Exception:  # noqa: BLE001
            pass


def selftest():
    ok = True
    print("Python:", sys.version.split()[0])
    try:
        import pytgcalls
        import telethon
        import aiohttp  # noqa: F401
        print(f"  telethon {telethon.__version__}, py-tgcalls {pytgcalls.__version__}")
        from pytgcalls import PyTgCalls, filters
        from pytgcalls.types import (AudioQuality, CallConfig, ChatUpdate, Device, Direction, ExternalMedia,  # noqa: F401
                                     Frame, MediaStream, RecordStream)
        from pytgcalls.types.raw import AudioParameters  # noqa: F401
        for name in ("play", "record", "send_frame", "leave_call", "start", "on_update", "mute", "unmute"):
            has = hasattr(PyTgCalls, name)
            ok = ok and has
            print(f"  PyTgCalls.{name}: {'bor' if has else 'YO`Q'}")
        import ntgcalls
        for name in ("calls", "stop", "get_emojis_fingerprint", "get_media_devices"):  # desk.py ishlatadigan ichki qism
            has = hasattr(ntgcalls.NTgCalls, name)
            ok = ok and has
            print(f"  NTgCalls.{name}: {'bor' if has else 'YO`Q'}")
        for name in ("stream_frame", "chat_update", "stream_end"):
            has = hasattr(filters, name)
            ok = ok and has
            print(f"  filters.{name}: {'bor' if has else 'YO`Q'}")
        for st in ("LEFT_CALL", "INCOMING_CALL", "DISCARDED_CALL"):
            has = hasattr(ChatUpdate.Status, st)
            ok = ok and has
            print(f"  ChatUpdate.Status.{st}: {'bor' if has else 'YO`Q'}")
    except Exception as e:  # noqa: BLE001
        ok = False
        print("  pytgcalls/telethon importi yiqildi:", e)
    print("TG_API_ID/TG_API_HASH:", "bor" if API_ID and API_HASH else "YO'Q (.env ga yozing)")
    print("CALL_SECRET:", "bor" if SECRET else "YO'Q (bot ishga tushganda o'zi yaratadi)")
    print("OWNER_ID:", OWNER_ID or "YO'Q")
    print("Sessiya fayli:", "bor" if Path(SESSION + ".session").exists() else "YO'Q (python setup_call.py)")
    try:
        urllib.request.urlopen(urllib.request.Request(BRIDGE + "/health", headers={"x-call-secret": SECRET}), timeout=3)
        print("Bot ko'prigi:", BRIDGE, "javob beryapti")
    except Exception as e:  # noqa: BLE001
        print("Bot ko'prigi: javob yo'q (bot ishlamayotgan yoki CALL_ENABLED=1 emas):", e)
    print("NATIJA:", "API mos" if ok else "API MOS EMAS")
    return 0 if ok else 1


def explain(e):
    """Xom Python/Telegram xatosini (tur, o'zbekcha tushuntirish) ga aylantiradi: foydalanuvchiga xom xato chiqmasin."""
    n = type(e).__name__
    m = redact_log_text(str(e), (API_HASH, SECRET, ENV.get("BRIDGE_SECRET", ""), SESSION))
    if "UserPrivacyRestricted" in n or "USER_PRIVACY_RESTRICTED" in m or "privacy settings" in m:
        return "privacy", ("Telegram maxfiylik sozlamangiz bu akkauntdan qo'ng'iroqqa ruxsat bermayapti. "
                           "Telegram → Settings → Privacy and Security → Calls → «Always allow» ga qo'ng'iroq akkauntini qo'shing "
                           "(yoki uni kontaktlarga saqlang), so'ng qaytadan urinib ko'ring.")
    if "UserIsBlocked" in n or "USER_IS_BLOCKED" in m:
        return "blocked", "Qo'ng'iroq akkaunti sizni yoki siz uni bloklagansiz. Blokdan chiqaring."
    if "TimedOutAnswer" in n:
        return "unanswered", "Qo'ng'iroqqa javob berilmadi."
    if "DH_G_A" in m or "DH_G_A_HASH_INVALID" in m:
        return "dh", ("Telegram qo'ng'iroq kalit almashinuvini rad etdi (kutubxona/Telegram protokoli nomuvofiqligi). "
                      "Bu sizning xatongiz emas. Bot matn/ovozli xabar bilan ishlashda davom etadi; tashxis: bot/call/debug/call-diag.txt.")
    if "TelegramServerError" in n:
        return "server", ("Qo'ng'iroq ulanmadi: chaqiruv ulanishdan oldin rad etildi/uzildi yoki tarmoq ulanishi (UDP) o'rnatilmadi. "
                          "Qo'ng'iroqni oxirigacha qabul qilib turing; muammo takrorlansa Firewall/VPN ni tekshiring.")
    if "FloodWait" in n or "FLOOD" in m:
        return "flood", "Telegram qisqa vaqtga cheklov qo'ydi (juda ko'p urinish). Bir necha daqiqa kuting."
    lowered = m.lower()
    if (isinstance(e, (ConnectionError, TimeoutError)) or "disconnected" in lowered
            or "network" in lowered or "connection" in lowered or "timed out" in lowered):
        return "offline", ("Telegram ulanishi uzildi yoki sidecar qayta ulanmoqda. "
                           "Internet/VPN ni tekshiring; sidecar avtomatik qayta ulanib, outbox xabarlarni tiklaydi.")
    return "other", f"{n}: {m}"[:200]


def ring_seconds(data_dir=None):
    """Ruxsatli odam qo'ng'iroq qilganda agent javob berishidan oldin necha soniya kutadi (siz ilovada o'zingiz olishga ulgurasiz)."""
    try:
        return max(0, min(40, int(_json_object((DATA_DIR if data_dir is None else Path(data_dir)) / "ghost.json").get("call_ring_s") or 0)))
    except (TypeError, ValueError):
        return 0


def flood_wait_seconds(error):
    """Telethon FloodWaitError.seconds qiymatini xavfsiz o'qiydi."""
    try:
        value = getattr(error, "seconds", None)
        return max(0, int(value)) if value is not None else 0
    except (TypeError, ValueError):
        return 0


async def ensure_client_connected(client):
    """Telethon klientini talab qilinganda qayta ulaydi; test obyektlarida metod bo'lmasa o'tkazib yuboradi."""
    check = getattr(client, "is_connected", None)
    if callable(check) and not check():
        await client.connect()


def http_post(path, data=b"", headers=None, timeout=60):
    req = urllib.request.Request(BRIDGE + path, data=data, method="POST")
    req.add_header("x-call-secret", SECRET)
    for k, v in (headers or {}).items():
        req.add_header(k, v)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.status, dict(r.headers), r.read()


def _json_object(path):
    try:
        value = json.loads(Path(path).read_text(encoding="utf-8"))
        return value if isinstance(value, dict) else {}
    except Exception:  # noqa: BLE001  (buzilgan sozlama xavfsizlik uchun o'chiq)
        return {}


def _env_bool(value, default=False):
    if value is None or value == "":
        return default
    return str(value).strip().lower() not in ("0", "false", "off", "no", "yoq")


def telegram_call_allowed(user_id, env=None, data_dir=None, owner_id=None):
    """Qo'ng'iroq ruxsatini sidecar va Node bir xil qoidada tekshiring.

    Egasi (OWNER_ID) har doim ruxsatli. Boshqalar uchun GHOST_AUTO_CALL va
    GHOST_CALL_MODE/telegram-automation.json qoida qilib ishlaydi; sozlama
    bo'lmasa ruxsat bermaymiz (fail-closed).
    """
    env = ENV if env is None else env
    data_dir = DATA_DIR if data_dir is None else Path(data_dir)
    owner_id = OWNER_ID if owner_id is None else int(owner_id)
    try:
        uid = int(user_id)
    except (TypeError, ValueError):
        return False, "Telegram kullanıcı ID noto'g'ri."
    if uid <= 0:
        return False, "Telegram kullanıcı ID topilmadi."
    if owner_id and uid == owner_id:
        return True, ""
    over = _json_object(data_dir / "ghost.json")
    auto_call = _env_bool(over.get("auto_call", env.get("GHOST_AUTO_CALL")), False)
    if not auto_call:
        return False, "Avtomatik qo'ng'iroq o'chirilgan. Egasi /kuzatuv bo'limida auto_call ni yoqishi kerak."
    mode = str(over.get("call_mode", env.get("GHOST_CALL_MODE") or "known")).strip().lower()
    if mode != "all":
        allowed = _json_object(data_dir / "telegram-automation.json").get("allowedCallers") or []
        try:
            known = {int(x) for x in allowed}
        except (TypeError, ValueError):
            known = set()
        if uid not in known:
            return False, "Bu kontakt avtomatik qo'ng'iroq ro'yxatida yo'q. /kuzatuv -> call_mode = known yoki kontaktni saqlang."
    return True, ""


async def main():
    from aiohttp import web
    from telethon import TelegramClient
    from pytgcalls import PyTgCalls, filters
    from pytgcalls.types import (AudioQuality, ChatUpdate, Device, Direction, ExternalMedia, MediaStream, RecordStream)  # noqa: F401
    from pytgcalls.types.raw import AudioParameters

    # Internet uzilsa (uyqu, Wi-Fi) standart 5 urinishdan keyin mijoz butunlay o'chib qolardi: cheksiz qayta ulanamiz
    print("shifrlash:", fast_aes.install())
    client = TelegramClient(SESSION, API_ID, API_HASH, connection_retries=None, retry_delay=5, auto_reconnect=True)
    await client.connect()
    if not await client.is_user_authorized():
        # Avval client.start() bu yerda telefon raqamini so'rab, yashirin oynada abadiy qotib qolar edi
        msg = "Agent Telegram akkaunti ulanmagan (sessiya chiqib ketgan). AGENT-AKKAUNTNI-ULASH.bat bilan qayta ulang."
        print(msg)
        try:
            http_post("/event", json.dumps({"event": "error", "detail": msg, "kind": "auth"}).encode(), {"content-type": "application/json"}, timeout=10)
        except Exception:  # noqa: BLE001
            pass
        await client.disconnect()
        sys.exit(4)
    me = await client.get_me()
    print(f"Sidecar akkaunti: {me.first_name} (id {me.id}). OWNER_ID={OWNER_ID}; boshqa kontaktlar auto_call qoidasi bilan.")
    print("Egasi shu akkauntga qo'ng'iroq qilsa avtomatik javob beriladi; ruxsatsiz qo'ng'iroqlar egasiga xabarlanadi.")

    from telethon import events
    from telethon.tl.types import PhoneCallDiscarded, PhoneCallDiscardReasonDisconnect, PhoneCallRequested, UpdatePhoneCall
    # Kutubxona kiruvchi qo'ng'iroqning video belgisini bermaydi: o'zimiz, undan oldin o'qiymiz (desk pastda yaratiladi)

    @client.on(events.Raw(UpdatePhoneCall))
    async def on_phone_call(update):
        if isinstance(update.phone_call, PhoneCallRequested):
            desk.set_ring_video(update.phone_call.admin_id, update.phone_call.video)
        elif isinstance(update.phone_call, PhoneCallDiscarded) and isinstance(update.phone_call.reason, PhoneCallDiscardReasonDisconnect) and desk.c:
            desk.mark_dropped(desk.c["peer"])  # suhbatdosh tomonda aloqa uzilgan

    calls = PyTgCalls(client)
    loop = asyncio.get_running_loop()

    S = {"user": None, "speaking": False, "barge": False, "busy": False, "loud_ms": 0, "n": 0,
         "ended": asyncio.Event(), "rx_bytes": 0, "rx_frames": 0, "rx_t0": 0.0, "rx_logged": False,
         "live": None, "http": None, "live_tasks": [], "txbuf": bytearray(),
         "txq": asyncio.Queue(), "segq": asyncio.Queue(),
         "clock": SpeechClock(base_threshold=380), "resp_first": True,
         "utt": Utterances(silence_ms=750, base_threshold=380),
         "out": Playout(rate=OUT_RATE), "ext": False, "gen": 0, "ctx": {}}
    out_params = AudioParameters(OUT_RATE, 1)
    in_params = AudioParameters(IN_RATE, 1)
    DEBUG.mkdir(parents=True, exist_ok=True)
    silence_path = DEBUG / "silence.wav"
    silence_path.write_bytes(pcm_to_wav(b"\x00\x00" * (OUT_RATE // 2), OUT_RATE))  # 0,5 s jimlik

    def media(path):
        """Fayl ffmpeg orqali 48 kHz mono ga o'tkaziladi: tezlik/kanal xatosi bo'lmaydi."""
        return MediaStream(str(path), audio_parameters=out_params, video_flags=MediaStream.Flags.IGNORE)

    def notify(event, detail="", kind="", **fields):
        payload = {"event": event, "detail": str(detail)[:400], "kind": kind}
        payload.update(fields)
        body = json.dumps(payload).encode()

        def send():
            try:
                http_post("/event", body, {"content-type": "application/json"}, timeout=10)
            except Exception as e:  # noqa: BLE001
                print("event yuborilmadi:", e)

        try:  # async event-loop'ni 10 soniyalik HTTP so'rov bilan muzlatmaymiz
            asyncio.get_running_loop().run_in_executor(None, send)
        except RuntimeError:
            send()

    def notify_error(e, prefix=""):
        kind, text = explain(e)
        print(f"{prefix}{type(e).__name__}: {e}")
        notify("error", text, kind)

    async def bridge(path, body=b"", headers=None, timeout=90):
        return await loop.run_in_executor(None, lambda: http_post(path, body, headers, timeout))

    def report_ttfa(mode):
        """Egasi gapini tugatgandan (oxirgi baland ovoz) javobning birinchi ovozi chalina boshlaguncha o'tgan vaqt (TTFA): botga yuboriladi."""
        ms = S["clock"].take_ttfa_ms()
        if ms is None:
            return
        print(f"[tezlik] TTFA ({mode}): {ms:.0f} ms")
        payload = json.dumps({"event": "metric", "mode": mode, "ttfa_ms": round(ms)}).encode()

        def send():
            try:
                http_post("/event", payload, {"content-type": "application/json"}, timeout=5)
            except Exception:  # noqa: BLE001  (metrika muhim emas: suhbatni to'xtatmaymiz)
                pass

        loop.run_in_executor(None, send)

    async def speak(pcm: bytes, rate: int = OUT_RATE, on_started=None):
        """Javob ovozini (PCM, standart 48 kHz mono; Live uchun 24 kHz) WAV faylga yozib, qo'ng'iroqqa ffmpeg orqali uzatadi.

        Avvalgi usul (send_frame bilan xom PCM) ovozni juda tez va shovqinli qilgan edi, fayl esa kutubxonaning o'zi
        to'g'ri tezlik va kanalga o'tkazadi. Barge-in: egasi gapirsa, jimlik fayliga o'tib to'xtatiladi.
        on_started: ovoz chalina boshlagan zahoti chaqiriladi (TTFA o'lchash uchun).
        """
        uid = S["user"]
        if uid is None or len(pcm) < 960:
            return
        if S["ext"]:  # uzluksiz oqim: navbatga qo'shamiz va chalinib bo'lishini kutamiz
            out = S["out"]
            S["barge"] = False
            if on_started is not None and out.on_start is None:
                out.on_start = on_started
            out.push(pcm, rate)
            out.end()
            target, gen = out.pushed, out.gen
            while S["user"] == uid and not S["barge"] and out.gen == gen and out.played < target:
                await asyncio.sleep(0.02)
            if S["barge"]:
                out.flush()
            return
        S["n"] += 1
        path = DEBUG / f"reply_{S['n'] % 3}.wav"
        wav = pcm_to_wav(pcm, rate)
        path.write_bytes(wav)
        (DEBUG / "last_reply.wav").write_bytes(wav)  # tinglab ko'rish uchun: ovoz sifati muammosini aniqlash
        dur = len(pcm) / (rate * 2)
        S["speaking"], S["barge"] = True, False
        S["ended"].clear()
        t0 = time.monotonic()
        try:
            await calls.play(uid, media(path))
            if on_started is not None:
                try:
                    on_started()
                except Exception:  # noqa: BLE001
                    pass
            while S["user"] is not None and not S["barge"]:
                el = time.monotonic() - t0
                if el >= dur + 3.0 or (S["ended"].is_set() and el >= dur - 0.4):
                    break
                await asyncio.sleep(0.05)
            if S["barge"] and S["user"] is not None:
                await calls.play(uid, media(silence_path))
        except Exception as e:  # noqa: BLE001
            print("speak xatosi:", e)
            notify("error", f"ovoz yuborilmadi: {e}")
        finally:
            S["speaking"] = False

    # ---------------- Gemini Live (oqimli suhbat) ----------------
    # Bot ko'prigi (lib/live.js) Gemini Live bilan WebSocket orqali gaplashadi; sidecar faqat audioni oqim qilib tashiydi:
    #   yuqoriga: 100 ms li 16 kHz PCM bo'laklari (POST /live/audio); pastga: uzoq so'rov (GET /live/events) bilan audio bo'laklari.
    # Ishlamasa (kvota, ulanish) oddiy rejimga (VAD -> STT -> miya -> TTS) o'tiladi.
    import aiohttp

    def live_headers():
        return {"x-call-secret": SECRET, "x-call-user": str(S["user"] or 0)}

    def drain(q):
        while not q.empty():
            try:
                q.get_nowait()
            except Exception:  # noqa: BLE001
                break

    def talking():
        """Bot hozir gapiryaptimi (aks-sado TTFA'ga va barge-in hisobiga kirmasin)."""
        return S["speaking"] or (S["ext"] and S["out"].active())

    async def pacer(uid):
        """Har 10 ms da bitta kadr: ovoz bo'lsa ovoz, bo'lmasa jimlik. Oqim hech qachon to'xtamaydi, shuning uchun
        javob bo'laklari orasida uzilish bo'lmaydi. Soatga qarab yuboriladi (asyncio uyg'onishi kechiksa ham tezlik to'g'ri)."""
        from pytgcalls.exceptions import NotInCallError
        period = 0.01
        lead = 3  # 30 ms oldinda: soat titrashi qabul qiluvchining jitter buferida yutiladi
        t0 = time.perf_counter()
        sent = 0
        errors = 0
        while S["user"] == uid and S["ext"]:
            due = int((time.perf_counter() - t0) / period) + lead
            if due - sent > 50:  # 0,5 s dan ortiq orqada (kompyuter qotdi): to'planganini birdan yubormaymiz
                sent = due - lead
            while sent < due and S["user"] == uid:
                try:
                    await calls.send_frame(uid, Device.MICROPHONE, S["out"].pop())
                    errors = 0
                except NotInCallError:
                    return
                except Exception as e:  # noqa: BLE001
                    errors += 1
                    if errors in (1, 100):
                        print("kadr yuborilmadi:", repr(e))
                    if errors >= 500:  # 5 s davomida yuborib bo'lmadi: qo'ng'iroq amalda uzilgan
                        return
                sent += 1
            await asyncio.sleep(0.004)

    def flush_playback():
        S["out"].flush()
        drain(S["segq"])
        S["resp_first"] = True  # barge-in: keyingi ovoz yangi javobning boshi (TTFA shu bo'yicha o'lchanadi)
        if S["speaking"]:
            S["barge"] = True  # speak() jimlik fayliga o'tib, gapni darhol to'xtatadi

    async def live_stop(tell_bridge=True):
        lid, S["live"] = S["live"], None
        for t in S["live_tasks"]:
            t.cancel()
        S["live_tasks"] = []
        if lid and tell_bridge and S["http"] is not None:
            try:
                async with S["http"].post(f"{BRIDGE}/live/stop?id={lid}", headers=live_headers(), timeout=aiohttp.ClientTimeout(total=3)):
                    pass
            except Exception:  # noqa: BLE001
                pass
        if S["http"] is not None:
            try:
                await S["http"].close()
            except Exception:  # noqa: BLE001
                pass
            S["http"] = None
        drain(S["txq"])
        drain(S["segq"])
        S["txbuf"] = bytearray()

    async def live_failed(reason):
        """Live uzildi: oddiy rejimga o'tamiz (egasi gapirsa VAD -> STT -> miya -> TTS ishlaydi)."""
        if S["live"] is None:
            return
        print(f"Live uzildi, oddiy rejimga o'tildi: {reason}")
        await live_stop(tell_bridge=False)
        S["utt"].reset()
        notify("error", "Jonli (Live) rejim uzildi: suhbat oddiy rejimda davom etadi (biroz sekinroq).", "live")

    async def live_sender():
        lid = S["live"]
        while S["live"] == lid and S["http"] is not None:
            chunk = await S["txq"].get()
            # tarmoq sekinlashib navbat to'plansa, bo'laklarni TASHLAMAYMIZ (egasining gapi uzilib eshitilardi):
            # bitta so'rovda birlashtirib yuboramiz. Faqat 3 s dan ortiq orqada qolsak eng eskisi tashlanadi.
            parts = [chunk]
            while not S["txq"].empty():
                try:
                    parts.append(S["txq"].get_nowait())
                except Exception:  # noqa: BLE001
                    break
            if len(parts) > 30:
                parts = parts[-30:]
            chunk = b"".join(parts)
            try:
                async with S["http"].post(f"{BRIDGE}/live/audio?id={lid}", data=chunk, headers=live_headers(), timeout=aiohttp.ClientTimeout(total=5)) as r:
                    if r.status == 410:
                        asyncio.create_task(live_failed("sessiya yopilgan"))
                        return
            except asyncio.CancelledError:
                raise
            except Exception:  # noqa: BLE001
                await asyncio.sleep(0.2)

    async def live_hangup_after_drain():
        for _ in range(300):  # eng ko'pi 15 s: xayrlashuv gapi tugasin
            if S["segq"].empty() and not talking():
                break
            await asyncio.sleep(0.05)
        await asyncio.sleep(0.4)
        await hangup()

    async def live_receiver():
        lid = S["live"]
        while S["live"] == lid and S["user"] is not None and S["http"] is not None:
            try:
                async with S["http"].get(f"{BRIDGE}/live/events?id={lid}&wait=900", headers=live_headers(), timeout=aiohttp.ClientTimeout(total=15)) as r:
                    if r.status == 410:
                        asyncio.create_task(live_failed("sessiya yopilgan"))
                        return
                    data = await r.read()
            except asyncio.CancelledError:
                raise
            except Exception:  # noqa: BLE001
                await asyncio.sleep(0.3)
                continue
            o = 0
            while o + 5 <= len(data):
                typ = data[o]
                n = int.from_bytes(data[o + 1:o + 5], "big")
                p = data[o + 5:o + 5 + n]
                o += 5 + n
                if typ == 1:
                    if S["ext"]:
                        out = S["out"]
                        if S["resp_first"] and out.on_start is None:
                            out.on_start = lambda: report_ttfa("live")
                        S["resp_first"] = False
                        out.push(p, LIVE_OUT_RATE)
                    else:
                        S["segq"].put_nowait(p)
                elif typ == 2:
                    flush_playback()
                elif typ == 3:
                    if S["ext"]:
                        S["out"].end()
                        S["resp_first"] = True
                    else:
                        S["segq"].put_nowait(None)  # javob tugadi: navbatdagi keyingi ovoz yangi javobning boshi bo'ladi
                elif typ == 4:
                    asyncio.create_task(live_hangup_after_drain())
                elif typ == 5:
                    asyncio.create_task(live_failed(p.decode("utf-8", "ignore")))
                    return

    async def live_player():
        lid = S["live"]
        while S["live"] == lid:
            seg = await S["segq"].get()
            if S["live"] != lid or S["user"] is None:
                break
            if seg is None:  # javob chegarasi (tartib saqlanadi: oldingi bo'laklar chalinib bo'lgan)
                S["resp_first"] = True
                continue
            first, S["resp_first"] = S["resp_first"], False
            await speak(seg, rate=LIVE_OUT_RATE, on_started=(lambda: report_ttfa("live")) if first else None)

    async def live_start() -> bool:
        if not LIVE_ENABLED:
            return False
        S["http"] = aiohttp.ClientSession()
        try:
            # stream=1: ko'prik Gemini ovozini yig'masdan darhol beradi (bufer endi shu yerda, Playout'da)
            url = f"{BRIDGE}/live/start" + ("?stream=1" if S["ext"] else "")
            async with S["http"].post(url, headers=live_headers(), json=S["ctx"], timeout=aiohttp.ClientTimeout(total=25)) as r:
                if r.status != 200:
                    print("Live mavjud emas, oddiy rejim:", r.status, (await r.text())[:120])
                    await S["http"].close()
                    S["http"] = None
                    return False
                j = await r.json()
        except Exception as e:  # noqa: BLE001
            print("Live boshlanmadi, oddiy rejim:", repr(e))
            if S["http"] is not None:
                await S["http"].close()
                S["http"] = None
            return False
        S["live"] = j["id"]
        S["txbuf"] = bytearray()
        S["resp_first"] = True
        drain(S["txq"])
        drain(S["segq"])
        S["live_tasks"] = [asyncio.create_task(live_sender()), asyncio.create_task(live_receiver()), asyncio.create_task(live_player())]
        print(f"Live suhbat boshlandi: {j.get('model')}")
        return True

    async def hangup():
        await desk.hangup()

    async def legacy_turn(wav: bytes):
        """Eski bot (oqimli /turn/stream yo'q): hamma ovoz tayyor bo'lgach bitta javob."""
        status, headers, body = await bridge("/turn", wav, {"content-type": "audio/wav"})
        if status == 200 and body:
            await speak(body, on_started=lambda: report_ttfa("classic"))
            if headers.get("x-bye") == "1":
                await asyncio.sleep(0.4)
                await hangup()

    async def stream_turn(wav: bytes):
        """/turn/stream: javob gap-gap keladi. Birinchi gap tayyor bo'lishi bilan aytiladi, qolganlari shu paytda ovozlanadi;
        kelib bo'lgan ketma-ket bo'laklar bitta ovoz bo'lib chalinadi (oraliqda uzilish bo'lmasin)."""
        inbox = Inbox()

        async def reader():
            try:
                async with aiohttp.ClientSession() as sess:
                    async with sess.post(f"{BRIDGE}/turn/stream", data=wav, headers={**live_headers(), "content-type": "audio/wav"},
                                         timeout=aiohttp.ClientTimeout(total=90)) as r:
                        if r.status != 200:
                            inbox.put(("status", r.status))
                            return
                        buf = b""
                        async for chunk in r.content.iter_any():
                            buf += chunk
                            frames, buf = parse_frames(buf)
                            for f in frames:
                                inbox.put(f)
            except asyncio.CancelledError:
                raise
            except Exception as e:  # noqa: BLE001
                inbox.put(("err", repr(e)))
            finally:
                inbox.put(("end", None))

        task = asyncio.create_task(reader())
        meta, first = {}, True
        try:
            while True:
                pcm, finished = b"", False
                for typ, payload in await inbox.get_all():
                    if typ == 1:
                        pcm += payload
                    elif typ == 3:
                        try:
                            meta = json.loads(payload.decode("utf-8", "ignore") or "{}")
                        except ValueError:
                            meta = {}
                    elif typ == "status":
                        if payload == 404:
                            await legacy_turn(wav)
                        elif payload != 204:  # 204 = jimlik/shovqin: javob yo'q
                            print("oqimli gap: HTTP", payload)
                        return
                    elif typ == "err":
                        print("oqimli gap xatosi:", payload)
                    elif typ == "end":
                        finished = True
                if pcm and S["user"] is not None:
                    await speak(pcm, on_started=(lambda: report_ttfa("classic")) if first else None)
                    first = False
                    if S["barge"]:  # egasi gapni bo'ldi: qolgan bo'laklar tashlanadi
                        return
                if finished:
                    break
        finally:
            if not task.done():
                task.cancel()
        if meta.get("bye") and S["user"] is not None:
            await asyncio.sleep(0.4)
            await hangup()

    async def on_utterance(wav: bytes):
        if S["busy"] or S["user"] is None:
            return
        S["busy"] = True
        try:
            await stream_turn(wav)
        except Exception as e:  # noqa: BLE001
            print("gap xatosi:", e)
        finally:
            S["busy"] = False

    @calls.on_update(filters.stream_frame(Direction.INCOMING, Device.MICROPHONE))
    async def on_frames(_, update):
        if S["user"] is None or update.chat_id != S["user"]:
            return
        for fr in update.frames:
            pcm = fr.frame
            # diagnostika: kiruvchi audio haqiqatan IN_RATE da kelyaptimi? (3 soniyadan keyin bir marta chop etiladi)
            now = time.monotonic()
            if not S["rx_t0"]:
                S["rx_t0"] = now
            S["rx_bytes"] += len(pcm)
            S["rx_frames"] += 1
            if not S["rx_logged"] and now - S["rx_t0"] >= 3.0:
                S["rx_logged"] = True
                rate = S["rx_bytes"] / 2 / (now - S["rx_t0"])
                print(f"[diagnostika] kiruvchi audio: ~{rate:.0f} Hz (kutilgan {IN_RATE}), kadr hajmi ~{S['rx_bytes'] // max(1, S['rx_frames'])} bayt")
            if not talking():
                S["clock"].observe(pcm)  # TTFA uchun: egasining oxirgi baland ovozi vaqti (bot gapirayotganda aks-sado hisobga olinmaydi)
            if S["live"]:
                # Live: hamma audio (jimlik ham) Gemini'ga oqadi; gap tugashi va gapni bo'lishni Gemini o'zi aniqlaydi
                S["txbuf"] += pcm
                if len(S["txbuf"]) >= 3200:  # 100 ms
                    S["txq"].put_nowait(bytes(S["txbuf"]))
                    S["txbuf"] = bytearray()
                continue
            if talking():
                # barge-in: egasi bot gapirayotganda uzluksiz gapirsa, bot to'xtaydi
                ms = len(pcm) * 1000 // (IN_RATE * 2)
                S["loud_ms"] = S["loud_ms"] + ms if rms(pcm) > S["utt"].threshold() * 1.4 else 0
                if S["loud_ms"] >= BARGE_MS:
                    S["barge"] = True
                    S["loud_ms"] = 0
                    if S["ext"]:
                        S["out"].flush()
                continue
            if S["busy"]:
                continue
            wav = S["utt"].feed(pcm)
            if wav:
                (DEBUG / "last_heard.wav").write_bytes(wav)  # egasidan eshitilgan oxirgi gap (diagnostika)
                asyncio.create_task(on_utterance(wav))

    @calls.on_update(filters.stream_end())
    async def on_stream_end(_, update):
        if S["user"] is not None and update.chat_id == S["user"]:
            S["ended"].set()

    @calls.on_update(filters.stream_frame(Direction.INCOMING, Device.CAMERA | Device.SCREEN))
    async def on_video(_, update):
        fr = update.frames[-1]  # ulgurmasak oraliq kadrlar kerak emas: oxirgisi ko'rsatiladi
        await desk.on_remote_frame(update.chat_id, fr.frame, fr.info.width, fr.info.height, fr.info.rotation)

    @calls.on_update(filters.chat_update(ChatUpdate.Status.LEFT_CALL))
    async def on_left(_, update):
        await desk.on_left(update.chat_id)

    # ---- agent (sun'iy intellekt) ovozini qo'ng'iroqqa ulash: desk.py shu uchtasini chaqiradi ----
    def ai_stream():
        """Uzluksiz oqim: tashqi manba, kadrlarni pacer() beradi. CALL_STREAM=0 da eski usul (WAV + ffmpeg)."""
        if STREAM_OUT:
            return MediaStream(ExternalMedia.AUDIO, audio_parameters=out_params, video_flags=MediaStream.Flags.IGNORE)
        return media(silence_path)

    async def ai_stop():
        S["gen"] += 1
        S["user"], S["ext"] = None, False
        S["utt"].reset()
        await live_stop()

    async def ai_attach(c):
        uid = c["peer"]
        S["gen"] += 1
        gen = S["gen"]
        S["utt"].reset()
        S["clock"].reset()
        S["resp_first"] = True
        S["loud_ms"], S["barge"], S["busy"] = 0, False, False
        S["rx_bytes"] = S["rx_frames"] = 0
        S["rx_t0"], S["rx_logged"] = 0.0, False
        S["out"] = Playout(rate=OUT_RATE)
        S["ext"], S["user"] = STREAM_OUT, uid
        incoming = c["direction"] == "in"
        # Egadan boshqa hamma «mehmon»: agent unga egasining xotirasi va vositalarini ochmaydi (bot/lib/brain.js)
        S["ctx"] = {"user_id": uid, "name": c["name"], "incoming": incoming, "guest": not OWNER_ID or uid != OWNER_ID, "purpose": c["purpose"], "handover": bool(c.get("handover"))}
        if S["ext"]:
            asyncio.create_task(pacer(uid))
            print("Ovoz chiqishi: uzluksiz oqim (10 ms kadrlar, jitter bufer)")
        await calls.record(uid, RecordStream(audio=True, audio_parameters=in_params))
        started = json.dumps({"event": "started", "kind": "incoming" if incoming else "outgoing", "mode": "ai", **S["ctx"]}).encode()
        try:  # bot kim bilan gaplashayotganini suhbat boshlanishidan OLDIN bilishi shart
            await bridge("/event", started, {"content-type": "application/json"}, 10)
        except Exception as e:  # noqa: BLE001
            print("event yuborilmadi:", e)
        if S["gen"] != gen:
            return
        ok = await live_start()  # Gemini Live: model o'zi salomlashadi va suhbatni olib boradi
        if S["gen"] != gen:  # shu orada qo'ng'iroq tugadi yoki egasi suhbatni o'ziga oldi
            await live_stop()
            return
        if ok:
            return
        try:  # oddiy rejim: salomlashish
            status, _, body = await bridge("/greet", json.dumps(S["ctx"]).encode(), {"content-type": "application/json"}, 30)
            if status == 200 and body and S["gen"] == gen:
                await speak(body)
        except Exception as e:  # noqa: BLE001
            print("salomlashish olinmadi:", e)

    hooks = TgHooks(calls, notify, explain, ai_stream, ai_attach, ai_stop)
    desk = CallDesk(calls, hooks, DATA_DIR, ffmpeg=ENV.get("FFMPEG_BIN") or "ffmpeg")
    hooks.on_drop, hooks.on_dropped = desk.mark_dropped, desk.link_lost

    async def person_name(uid):
        try:
            e = await client.get_entity(int(uid))
            return " ".join(x for x in [getattr(e, "first_name", ""), getattr(e, "last_name", "")] if x).strip() or getattr(e, "username", "") or str(uid)
        except Exception:  # noqa: BLE001
            return str(uid)

    @calls.on_update(filters.chat_update(ChatUpdate.Status.INCOMING_CALL))
    async def on_incoming(_, update):
        # Har bir kiruvchi qo'ng'iroq ilovada ko'rinadi. Agent o'zi faqat egasiga va auto_call qoidasidagilarga javob beradi.
        uid = int(update.chat_id or 0)
        if desk.busy():
            if uid != desk.c["peer"]:
                notify("call_blocked", "Boshqa qo'ng'iroq hozircha davom etmoqda.", "busy", user_id=uid, incoming=True)
            return
        c = desk.ring(uid)
        if c is None:
            return
        asyncio.create_task(ring_flow(c, uid))

    async def ring_flow(c, uid):
        name = c["name"] = await person_name(uid)
        allowed, why = telegram_call_allowed(uid, ENV, DATA_DIR, OWNER_ID)
        wait = ring_seconds() if allowed else 0
        if not allowed or wait:
            notify("ringing", "" if allowed else why, "auto" if allowed else "permission", user_id=uid, name=name, incoming=True,
                   video=desk._ring_video(uid), auto_in=wait)
        if not allowed:
            return
        if wait:
            await asyncio.sleep(wait)
        if desk.c is c and c["phase"] == "incoming":
            try:
                await desk.answer("ai")
            except DeskError as e:
                notify("error", e.message, e.kind)

    # ---- agent akkauntining arvoh kuzatuvi: kim yozsa, nima yozsa, o'chirsa, tahrirlasa -> egasiga (lokal) ----
    from ghost import Ghost

    def ghost_post(payload):
        http_post("/event", json.dumps(payload).encode(), {"content-type": "application/json"}, timeout=120)

    ghost = Ghost(client, ENV, OWNER_ID, DATA_DIR, ghost_post)
    ghost.install()

    # ---- lokal boshqaruv (bot -> sidecar) ----
    def authed(request):
        return bool(SECRET) and request.headers.get("x-call-secret") == SECRET

    async def http_call(request):
        if not authed(request):
            return web.Response(status=401)
        body = await request.json()
        if desk.busy():
            return web.Response(status=409, text="qo'ng'iroq allaqachon davom etmoqda")
        uid = int(body.get("user_id", 0) or 0)
        allowed, why = telegram_call_allowed(uid, ENV, DATA_DIR, OWNER_ID)
        if not allowed:
            return web.json_response({"ok": False, "reason": "permission", "error": why}, status=403)
        try:
            await ensure_client_connected(client)
            await desk.start(uid, await person_name(uid), "ai", purpose=str(body.get("purpose") or ""))
        except DeskError as e:
            return web.json_response({"ok": False, "reason": e.kind, "error": e.message}, status=e.status)
        except Exception as e:  # noqa: BLE001
            notify_error(e, "qo'ng'iroq xatosi: ")
        return web.Response(text="ok")

    async def http_hangup(request):
        if not authed(request):
            return web.Response(status=401)
        await hangup()
        return web.Response(text="ok")

    # ---- egasi botda javob yozsa: agent akkaunti NOMIDAN yuborish (bot/lib -> /send, /edit) ----
    RELAY_DIR = (DATA_DIR / "tmp" / "relay").resolve()

    async def resolve_peer(peer):
        await ensure_client_connected(client)
        if isinstance(peer, str) and peer.lstrip("-").isdigit():
            peer = int(peer)
        try:
            return await client.get_input_entity(peer)
        except Exception:  # noqa: BLE001  (keshda yo'q: to'liq so'rov)
            return await client.get_entity(peer)

    async def stay_offline():
        try:
            from telethon.tl.functions.account import UpdateStatusRequest
            await client(UpdateStatusRequest(offline=True))
        except Exception:  # noqa: BLE001
            pass

    tools = AccountTools(client, ghost, resolve_peer=resolve_peer, stay_offline=stay_offline, data_dir=DATA_DIR)

    async def desk_start(b):
        """Ilovadagi «Qo'ng'iroq» tugmasi: egasi o'zi bosgani uchun auto_call qoidasi tekshirilmaydi, lekin odam ekani tekshiriladi."""
        await ensure_client_connected(client)
        person = await tools.callable_person(b.get("peer"), bool(b.get("source")))
        if person["id"] == me.id:
            raise DeskError("O'zingizga qo'ng'iroq qilib bo'lmaydi.")
        await desk.start(person["id"], person["name"], str(b.get("mode") or "human"), **desk_options(b))

    def desk_options(b):
        return {k: b.get(k) for k in ("source", "quality", "mic", "speaker", "purpose") if b.get(k) is not None}

    async def desk_history(b):
        rows, next_id = await tools.call_history(b.get("peer") or None, int(b.get("limit") or 50), int(b.get("offset_id") or 0), bool(b.get("missed")))
        return {"ok": True, "calls": merge_history(rows, desk.read_log()), "next": next_id}

    async def desk_act(b):
        act = str(b.get("action") or "state")
        if act == "state":
            return desk.snapshot()
        if act == "frame":
            return await desk.frame(int(b.get("remote") or 0), int(b.get("local") or 0), float(b.get("wait") or 0))
        if act == "devices":
            return desk.devices()
        if act == "history":
            return await desk_history(b)
        if act == "start":
            await desk_start(b)
        elif act == "answer":
            await desk.answer(str(b.get("mode") or "human"), **desk_options(b))
        elif act == "hangup":
            await desk.hangup()
        elif act == "mute":
            await desk.mute(b.get("on") is True)
        elif act == "deafen":
            await desk.deafen(b.get("on") is True)
        elif act == "video":
            await desk.set_video(b.get("source") or None, b.get("quality"))
        elif act == "set_devices":
            await desk.set_devices(b.get("mic"), b.get("speaker"))
        elif act == "switch":
            await desk.switch(str(b.get("mode") or ""), str(b.get("purpose") or ""))
        elif act == "note":
            desk.note(str(b.get("id") or ""), b.get("text"))
        elif act == "preview":
            await desk.start_preview(b.get("source") or None, str(b.get("mic") or ""), str(b.get("quality") or "sd"))
        elif act == "preview_stop":
            await desk.stop_preview()
        else:
            raise DeskError("Noma'lum amal.")
        return desk.snapshot()

    async def guarded(request, run):
        """Umumiy qobiq: maxfiy kalit, JSON va tushunarli xato."""
        if not authed(request):
            return web.Response(status=401)
        try:
            body = await request.json()
            if not isinstance(body, dict):
                raise ValueError
        except Exception:  # noqa: BLE001
            return web.json_response({"ok": False, "error": "JSON so'rov noto'g'ri"}, status=400)
        try:
            return web.json_response(await run(body))
        except (DeskError, ToolError) as e:
            return web.json_response({"ok": False, "error": e.message, "kind": e.kind}, status=e.status)
        except (TypeError, ValueError):
            return web.json_response({"ok": False, "error": "So'rovdagi qiymat noto'g'ri"}, status=400)
        except Exception as e:  # noqa: BLE001
            kind, friendly = explain(e)
            print("so'rov xatosi:", repr(e))
            return web.json_response({"ok": False, "error": friendly[:300], "kind": kind},
                                     status=503 if kind in ("flood", "privacy", "blocked", "offline", "server") else 500)

    async def http_desk(request):
        return await guarded(request, desk_act)

    async def http_tools(request):
        return await guarded(request, tools.dispatch)

    live_actions = LiveActions(
        client, RELAY_DIR, resolve_peer=resolve_peer,
        stay_offline=stay_offline, explain=explain,
    )

    async def http_live(request):
        if not authed(request):
            return web.Response(status=401)
        try:
            body = await request.json()
        except Exception:  # noqa: BLE001
            return web.json_response({"ok": False, "error": "JSON so'rov noto'g'ri"}, status=400)
        try:
            return web.json_response(await live_actions.dispatch(body))
        except LiveActionError as e:
            return web.json_response(
                {"ok": False, "error": e.message, "kind": e.kind}, status=e.status,
            )

    async def http_send(request):
        if not authed(request):
            return web.Response(status=401)
        b = await request.json()
        text = str(b.get("text") or "")[:4096]
        kind = str(b.get("kind") or "")
        reply_to = int(b.get("reply_to") or 0) or None
        file = str(b.get("file") or "")
        if file:
            fp = Path(file).resolve()
            if RELAY_DIR not in fp.parents or not fp.is_file():
                return web.json_response({"ok": False, "error": "fayl yo'li ruxsat etilmagan"}, status=400)
            file = str(fp)
        if not text and not file:
            return web.json_response({"ok": False, "error": "bo'sh xabar"}, status=400)
        try:
            entity = await resolve_peer(b.get("peer"))
        except Exception as e:  # noqa: BLE001
            kind, friendly = explain(e)
            status = 503 if kind in ("offline", "server", "flood") else 404
            return web.json_response({"ok": False, "error": friendly[:300], "kind": kind}, status=status)

        async def do(rt):
            if file:
                return await client.send_file(entity, file, caption=text or None, reply_to=rt,
                                              voice_note=kind == "voice", video_note=kind == "video_note",
                                              force_document=kind == "document")
            return await client.send_message(entity, text, reply_to=rt, link_preview=False)

        async def do_with_retry(rt):
            for attempt in range(2):
                try:
                    return await do(rt)
                except Exception as e:  # noqa: BLE001
                    wait = flood_wait_seconds(e)
                    if not wait or attempt:
                        raise
                    await asyncio.sleep(min(wait, 30))  # Telegram retry_afterni hurmat qilamiz

        try:
            try:
                sent = await do_with_retry(reply_to)
            except Exception as e:  # noqa: BLE001  (asl xabar o'chirilgan bo'lsa: javobsiz oddiy xabar)
                if not reply_to or flood_wait_seconds(e):
                    raise
                sent = await do_with_retry(None)
            await stay_offline()
            sid = sent[0].id if isinstance(sent, list) else sent.id
            return web.json_response({"ok": True, "id": sid})
        except Exception as e:  # noqa: BLE001
            kind, friendly = explain(e)
            status = 503 if kind in ("flood", "privacy", "blocked", "offline", "server") else 500
            return web.json_response({"ok": False, "error": friendly[:300], "kind": kind}, status=status)

    async def http_edit(request):
        if not authed(request):
            return web.Response(status=401)
        b = await request.json()
        try:
            entity = await resolve_peer(b.get("peer"))
            await client.edit_message(entity, int(b.get("id")), str(b.get("text") or "")[:4096])
            await stay_offline()
            return web.json_response({"ok": True})
        except Exception as e:  # noqa: BLE001
            kind, friendly = explain(e)
            return web.json_response({"ok": False, "error": friendly[:300], "kind": kind}, status=503 if kind in ("flood", "privacy", "blocked", "offline", "server") else 500)

    async def http_inbox(request):
        if not authed(request):
            return web.Response(status=401)
        b = await request.json() if request.can_read_body else {}
        try:
            rows = ghost.recent(since=int(b.get("since") or 0), limit=int(b.get("limit") or 50), include_deleted=bool(b.get("deleted")))
            return web.json_response({"ok": True, "messages": rows, "count": len(rows)})
        except Exception as e:  # noqa: BLE001
            return web.json_response({"ok": False, "error": str(e)[:300]}, status=500)

    async def http_dialogs(request):
        if not authed(request):
            return web.Response(status=401)
        b = await request.json() if request.can_read_body else {}
        try:
            return web.json_response({"ok": True, "dialogs": await ghost.dialogs(limit=int(b.get("limit") or 20))})
        except Exception as e:  # noqa: BLE001
            kind, friendly = explain(e)
            return web.json_response({"ok": False, "error": friendly[:300], "kind": kind},
                                     status=503 if kind in ("flood", "privacy", "blocked", "offline", "server") else 500)

    async def http_read_chat(request):
        if not authed(request):
            return web.Response(status=401)
        try:
            b = await request.json()
        except Exception:  # noqa: BLE001
            return web.json_response({"ok": False, "error": "JSON so'rov noto'g'ri"}, status=400)
        if not isinstance(b, dict):
            return web.json_response({"ok": False, "error": "JSON obyekt kutildi"}, status=400)
        try:
            query = str(b.get("query") or "").strip()[:100]
            return web.json_response({"ok": True, "messages": await ghost.read_chat(
                b.get("peer"), limit=int(b.get("limit") or 20), query=query,
                before_id=int(b.get("beforeId") or 0),
            )})
        except Exception as e:  # noqa: BLE001
            kind, friendly = explain(e)
            return web.json_response({"ok": False, "error": friendly[:300], "kind": kind},
                                     status=503 if kind in ("flood", "privacy", "blocked", "offline", "server") else 500)

    async def http_media(request):
        if not authed(request):
            return web.Response(status=401)
        try:
            body = await request.json()
        except Exception:  # noqa: BLE001
            return web.json_response({"ok": False, "error": "JSON so'rov noto'g'ri"}, status=400)
        if not isinstance(body, dict):
            return web.json_response({"ok": False, "error": "JSON obyekt kutildi"}, status=400)
        try:
            result = await ghost.download_media(body.get("peer"), body.get("msgId", body.get("msg_id")), thumb=body.get("thumb") is True)
            encoded = base64.b64encode(result["data"]).decode("ascii")
            return web.json_response({
                "ok": True, "dataUrl": f"data:{result['mime']};base64,{encoded}",
                "name": result["name"], "mime": result["mime"], "size": len(result["data"]),
            })
        except LiveActionError as e:
            return web.json_response({"ok": False, "error": e.message, "kind": e.kind}, status=e.status)
        except Exception as e:  # noqa: BLE001
            kind, friendly = explain(e)
            return web.json_response({"ok": False, "error": friendly[:300], "kind": kind},
                                     status=503 if kind in ("flood", "privacy", "blocked", "offline", "server") else 500)

    async def http_avatar(request):
        if not authed(request):
            return web.Response(status=401)
        try:
            body = await request.json()
        except Exception:  # noqa: BLE001
            return web.json_response({"ok": False, "error": "JSON so'rov noto'g'ri"}, status=400)
        if not isinstance(body, dict) or body.get("peer") in (None, ""):
            return web.json_response({"ok": False, "error": "peer kerak"}, status=400)
        try:
            data = await ghost.avatar(body.get("peer"))
            if not data:
                return web.json_response({"ok": True, "dataUrl": ""})
            encoded = base64.b64encode(data).decode("ascii")
            return web.json_response({"ok": True, "dataUrl": f"data:image/jpeg;base64,{encoded}"})
        except Exception as e:  # noqa: BLE001
            kind, friendly = explain(e)
            return web.json_response({"ok": False, "error": friendly[:300], "kind": kind},
                                     status=503 if kind in ("flood", "privacy", "blocked", "offline", "server") else 500)

    async def http_health(request):
        if not authed(request):
            return web.Response(status=401)
        name = " ".join(x for x in [me.first_name, me.last_name] if x).strip()
        return web.json_response({"ok": client.is_connected(), "in_call": desk.busy(),
                                  "name": name, "username": me.username or ""})

    precise_timers()
    app = web.Application(middlewares=[confirmation_middleware(key=SECRET, account_id="primary", data_dir=DATA_DIR, authed=authed)])
    app.add_routes([web.post("/call", http_call), web.post("/hangup", http_hangup), web.get("/health", http_health),
                    web.post("/send", http_send), web.post("/edit", http_edit),
                    web.post("/live", http_live), web.post("/desk", http_desk), web.post("/tools", http_tools),
                    web.post("/inbox", http_inbox), web.post("/dialogs", http_dialogs), web.post("/read", http_read_chat),
                    web.post("/media", http_media), web.post("/avatar", http_avatar)])
    runner = web.AppRunner(app)
    await runner.setup()
    await web.TCPSite(runner, "127.0.0.1", SIDECAR_PORT).start()

    await calls.start()
    print(f"Sidecar tayyor: 127.0.0.1:{SIDECAR_PORT}. Telegramda botdagi 📞 Qo'ng'iroq tugmasini bosing. To'xtatish: Ctrl+C")
    # Qo'riqchi: ulanish 3 daqiqa tiklanmasa jarayondan chiqamiz, run-sidecar.ps1 toza holatda qayta yoqadi
    down = 0
    while True:
        await asyncio.sleep(15)
        down = 0 if client.is_connected() else down + 15
        if down >= 180:
            print("Telegram ulanishi 3 daqiqa tiklanmadi, sidecar qayta ishga tushadi.")
            os._exit(1)


if __name__ == "__main__":
    if "--selftest" in sys.argv:
        sys.exit(selftest())
    if not (API_ID and API_HASH and SECRET):
        print("TG_API_ID, TG_API_HASH va CALL_SECRET kerak. SOZLASH-QONGIROQ.bat ni ishga tushiring.")
        sys.exit(1)
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        pass
