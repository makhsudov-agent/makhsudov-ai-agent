"""edge-tts doimiy xizmati: Python va kutubxona bir marta yuklanadi (har gapda ~2 soniya tejaydi).

Bot (bot/lib/tts.js) stdin orqali qatorma-qator JSON yuboradi:
    {"id": 1, "text": "...", "voice": "uz-UZ-MadinaNeural", "rate": "-5%", "out": "C:/.../x.mp3"}
va stdout dan javob oladi:
    {"id": 1, "ok": true}   yoki   {"id": 1, "ok": false, "error": "..."}
So'rovlar parallel bajariladi. Bot yopilsa (stdin tugasa) xizmat ham o'zi tugaydi.
"""
import asyncio
import json
import sys
import threading

import edge_tts


def send(obj):
    sys.stdout.write(json.dumps(obj, ensure_ascii=True) + "\n")
    sys.stdout.flush()


async def handle(req):
    rid = req.get("id")
    try:
        comm = edge_tts.Communicate(req["text"], req.get("voice", "uz-UZ-MadinaNeural"), rate=req.get("rate", "+0%"))
        await asyncio.wait_for(comm.save(req["out"]), timeout=45)
        send({"id": rid, "ok": True})
    except Exception as e:  # noqa: BLE001
        send({"id": rid, "ok": False, "error": f"{type(e).__name__}: {e}"[:300]})


async def main():
    loop = asyncio.get_running_loop()
    q = asyncio.Queue()

    def reader():
        for line in sys.stdin:
            line = line.strip()
            if not line:
                continue
            try:
                loop.call_soon_threadsafe(q.put_nowait, json.loads(line))
            except Exception:  # noqa: BLE001
                pass
        loop.call_soon_threadsafe(q.put_nowait, None)

    threading.Thread(target=reader, daemon=True).start()
    send({"ready": True})
    tasks = set()
    while True:
        req = await q.get()
        if req is None:
            break
        t = asyncio.create_task(handle(req))
        tasks.add(t)
        t.add_done_callback(tasks.discard)
    if tasks:
        await asyncio.gather(*tasks, return_exceptions=True)


if __name__ == "__main__":
    try:
        sys.stdin.reconfigure(encoding="utf-8")
    except Exception:  # noqa: BLE001
        pass
    asyncio.run(main())
