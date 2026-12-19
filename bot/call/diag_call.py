"""Qo'ng'iroq tashxisi: nima uchun p2p qo'ng'iroq ulanmayotganini aniqlaydi.

Ishlatish (sidecar to'xtatilgan bo'lsin: ikki jarayon bir sessiyani bir vaqtda ishlatmasin!):
    .venv\\Scripts\\python diag_call.py            # xavfsiz: qo'ng'iroq QILMAYDI, faqat DH/protokol ma'lumotlarini tekshiradi
    .venv\\Scripts\\python diag_call.py --ring     # egasiga haqiqiy qo'ng'iroq so'rovini yuboradi (telefon jiringlaydi!) va xatoni chiqaradi

Natija bot/call/debug/call-diag.txt ga ham yoziladi (sirlarsiz: kalit va hash'lar yozilmaydi).
"""
import asyncio
import hashlib
import os
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import sidecar  # noqa: E402  (ENV, SESSION, OWNER_ID ni qayta ishlatamiz)

OUT = []


def say(*a):
    line = " ".join(str(x) for x in a)
    print(line, flush=True)
    OUT.append(line)


async def main(ring: bool):
    from telethon import TelegramClient, functions
    from pytgcalls import PyTgCalls
    from ntgcalls import DhConfig

    client = TelegramClient(sidecar.SESSION, sidecar.API_ID, sidecar.API_HASH)
    await client.start()
    me = await client.get_me()
    say(f"Akkaunt: {me.first_name} (id {me.id}); egasi OWNER_ID={sidecar.OWNER_ID}")
    calls = PyTgCalls(client)
    app = calls._app  # pytgcalls MTProto o'rami

    dhc = await app.get_dhc()
    say(f"GetDhConfig: g={dhc.g}, p={len(dhc.p)} bayt, random={len(dhc.random)} bayt, version={getattr(dhc, 'version', '?')}")
    dh = DhConfig(dhc.g, dhc.p, dhc.random)

    binding = calls._binding
    uid = sidecar.OWNER_ID
    await binding.create_p2p_call(uid)
    g_a_hash = await binding.init_exchange(uid, dh, None)
    say(f"init_exchange: {type(g_a_hash).__name__}, {len(g_a_hash)} bayt (kutilgan 32)")
    proto = binding.get_protocol()
    say("Protokol:", {k: getattr(proto, k) for k in dir(proto) if not k.startswith("_") and not callable(getattr(proto, k))})
    say("Telethon:", __import__("telethon").__version__, "layer", __import__("telethon.tl.alltlobjects", fromlist=["LAYER"]).LAYER)
    say("py-tgcalls:", __import__("pytgcalls").__version__, "ntgcalls:", __import__("ntgcalls").__version__ if hasattr(__import__("ntgcalls"), "__version__") else "?")

    def save():
        (HERE / "debug").mkdir(exist_ok=True)
        (HERE / "debug" / "call-diag.txt").write_text("\n".join(OUT), encoding="utf-8")

    if ring:
        say("--- haqiqiy RequestCall variantlari (telefon jiringlashi mumkin) ---")
        variants = [
            ("kutubxona standarti", None, None, None),
            ("faqat 9.0.0", ["9.0.0"], None, None),
            ("8.0.0 + 9.0.0", ["8.0.0", "9.0.0"], None, None),
            ("udp_reflector=False", None, None, False),
            ("udp_p2p=False", None, False, None),
        ]
        for name, versions, p2p, refl in variants:
            try:
                pr = binding.get_protocol()
                if versions is not None:
                    pr.library_versions = versions
                if p2p is not None:
                    pr.udp_p2p = p2p
                if refl is not None:
                    pr.udp_reflector = refl
                await binding.create_p2p_call(uid) if name != "kutubxona standarti" else None
                h = g_a_hash if name == "kutubxona standarti" else await binding.init_exchange(uid, dh, None)
                await app.request_call(uid, h, pr, False)
                say(f"[{name}] RequestCall QABUL QILINDI (xato yo'q). Bekor qilinmoqda...")
                try:
                    await app.discard_call(uid, True)
                except Exception as e:  # noqa: BLE001
                    say("discard_call:", repr(e))
                try:
                    await binding.stop(uid)
                except Exception:  # noqa: BLE001
                    pass
                await asyncio.sleep(3)
            except Exception as e:  # noqa: BLE001
                say(f"[{name}] XATO:", type(e).__name__, str(e)[:200])
                try:
                    await binding.stop(uid)
                except Exception:  # noqa: BLE001
                    pass
            save()
    save()


if __name__ == "__main__":
    try:
        asyncio.run(main("--ring" in sys.argv))
    except BaseException as e:  # noqa: BLE001
        say("TASHXIS YIQILDI:", type(e).__name__, str(e)[:300])
    finally:
        sys.stdout.flush()
        os._exit(0)
