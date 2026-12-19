"""Kadr ajratgich, Inbox va SpeechClock (TTFA) sinovi (faqat standart kutubxona): python test_frames.py"""
import array
import asyncio
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from frames import Inbox, Playout, SpeechClock, parse_frames, resample  # noqa: E402


def tone(ms, amp=6000, rate=16000, freq=300):
    n = rate * ms // 1000
    return array.array("h", [int(amp * math.sin(2 * math.pi * freq * i / rate)) for i in range(n)]).tobytes()


def silence(ms, rate=16000, noise=30):
    n = rate * ms // 1000
    return array.array("h", [(noise if i % 2 else -noise) for i in range(n)]).tobytes()


def frame(typ, payload=b""):
    return bytes([typ]) + len(payload).to_bytes(4, "big") + payload


class Clock:
    """Qo'lda boshqariladigan soat."""

    def __init__(self):
        self.t = 100.0

    def __call__(self):
        return self.t


def test_parse_frames():
    data = frame(1, b"\x01\x02" * 100) + frame(3, b'{"bye":false}') + frame(4)
    frames, rest = parse_frames(data)
    assert [t for t, _ in frames] == [1, 3, 4] and rest == b"", (frames, rest)
    assert frames[0][1] == b"\x01\x02" * 100 and frames[1][1] == b'{"bye":false}' and frames[2][1] == b""
    # bo'lib-bo'lib kelgan oqim: to'liq bo'lmagan kadr qoldiqda kutadi
    cut = len(frame(1, b"abcdef")) - 3
    buf = frame(1, b"abcdef")[:cut]
    frames, rest = parse_frames(buf)
    assert frames == [] and rest == buf
    frames, rest = parse_frames(rest + frame(1, b"abcdef")[cut:] + frame(3, b"{}")[:4])
    assert [t for t, _ in frames] == [1] and frames[0][1] == b"abcdef" and len(rest) == 4
    # sarlavhaning o'zi to'liq kelmasa
    assert parse_frames(b"\x01\x00\x00") == ([], b"\x01\x00\x00")
    assert parse_frames(b"") == ([], b"")


def test_inbox():
    async def go():
        ib = Inbox()

        async def producer():
            await asyncio.sleep(0.02)
            ib.put(("a", 1))
            ib.put(("b", 2))
            await asyncio.sleep(0.05)
            ib.put(("c", 3))

        task = asyncio.create_task(producer())
        first = await asyncio.wait_for(ib.get_all(), 1)
        assert first == [("a", 1), ("b", 2)], first  # kelib bo'lganlar birdan olinadi
        second = await asyncio.wait_for(ib.get_all(), 1)
        assert second == [("c", 3)], second
        await task
        # elementlar allaqachon bo'lsa, kutmaydi
        ib.put(("d", 4))
        assert await asyncio.wait_for(ib.get_all(), 1) == [("d", 4)]

    asyncio.run(go())


def test_speech_clock():
    clk = Clock()
    c = SpeechClock(now=clk)
    assert c.take_ttfa_ms() is None  # hali gapirilmagan
    # jimlik: baland emas, o'lchov yo'q
    assert c.observe(silence(100)) is False and c.take_ttfa_ms() is None
    # egasi gapirdi (baland), 1.3 s o'tgach javob boshlandi -> TTFA ~1300 ms
    clk.t = 200.0
    assert c.observe(tone(100)) is True
    clk.t = 201.3
    assert abs(c.take_ttfa_ms() - 1300) < 1, "1300 ms bo'lishi kerak"
    assert c.take_ttfa_ms() is None  # bir o'lchov bir marta
    # oxirgi baland ovoz hisoblanadi (gap davomida bir necha kadr)
    clk.t = 300.0
    c.observe(tone(100))
    clk.t = 300.5
    c.observe(tone(100))
    clk.t = 301.0
    assert abs(c.take_ttfa_ms() - 500) < 1
    # juda eski ovoz (30 s dan ortiq) ishonchsiz: o'lchov tashlanadi
    clk.t = 400.0
    c.observe(tone(100))
    clk.t = 450.0
    assert c.take_ttfa_ms() is None
    # reset
    clk.t = 500.0
    c.observe(tone(100))
    c.reset()
    clk.t = 501.0
    assert c.take_ttfa_ms() is None
    # doimiy shovqin fonida chegara ko'tariladi: shovqin gap emas
    c2 = SpeechClock(now=clk)
    for _ in range(100):
        c2.observe(silence(20, noise=250))
    clk.t = 600.0
    assert c2.observe(silence(20, noise=250)) is False
    assert c2.observe(tone(100, amp=9000)) is True


def test_playout():
    clk = Clock()
    po = Playout(rate=48000, prebuffer_ms=180, rebuffer_ms=120, max_wait_ms=350, now=clk)
    fb = 960
    assert po.pop() == b"\x00" * fb and not po.active()  # bo'sh: jimlik
    started = []
    po.on_start = lambda: started.append(clk.t)
    # Gemini 24 kHz: 100 ms -> 48 kHz da 9600 bayt; 180 ms yig'ilmaguncha jimlik (jitter bufer)
    po.push(tone(100, rate=24000), 24000)
    assert abs(len(po.buf) - 9600) <= 4, len(po.buf)
    assert po.pop() == b"\x00" * fb and not started
    po.push(tone(100, rate=24000), 24000)
    fr = po.pop()
    assert fr != b"\x00" * fb and len(fr) == fb and started == [clk.t]  # TTFA bir marta
    # uzluksizlik: bo'laklar orasida jimlik kadri yo'q
    n = 1
    while po.buf:
        assert po.pop() != b"\x00" * fb
        n += 1
    assert 19 <= n <= 21, n
    # tarmoq sekinlashdi (javob tugamagan): 120 ms yig'ilguncha kutadi, max_wait o'tsa baribir chaladi
    assert po.underruns == 1
    po.push(tone(50, rate=24000), 24000)
    assert po.pop() == b"\x00" * fb
    clk.t += 0.9  # moslashuvchan bufer: uzilishdan keyin kutish 0,45 s gacha oshgan
    assert po.pop() != b"\x00" * fb
    # javob tugadi: qolgan oz audio kutmasdan chalinadi; keyingisi yangi javob
    while po.buf:
        po.pop()
    po.end()
    po.on_start = lambda: started.append("ikkinchi")
    po.push(tone(30, rate=48000), 48000)
    po.end()
    assert po.pop() != b"\x00" * fb and started[-1] == "ikkinchi"
    # barge-in: flush hammasini darhol tashlaydi, played >= pushed (speak() kutishdan chiqadi)
    po.push(tone(500, rate=24000), 24000)
    po.flush()
    assert not po.active() and po.pop() == b"\x00" * fb and po.played >= po.pushed
    # qayta namunalash: 24k -> 48k uzunlik ikki baravar, holat bilan chok yo'q
    out, st = resample(tone(10, rate=24000), 24000, 48000)
    assert abs(len(out) - 960) <= 4


def main():
    test_parse_frames()
    test_inbox()
    test_speech_clock()
    test_playout()
    print("Kadr, TTFA va uzluksiz ovoz sinovlari o'tdi")


if __name__ == "__main__":
    main()
