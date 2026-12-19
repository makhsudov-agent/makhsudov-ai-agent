"""VAD va PCM yordamchilari sinovi (faqat standart kutubxona): python test_vad.py"""
import array
import io
import math
import sys
import wave
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from vad import FRAME_BYTES_OUT, IN_RATE, Utterances, chunks_20ms, pcm_to_wav, rms  # noqa: E402


def tone(ms, amp=6000, rate=IN_RATE, freq=300):
    n = rate * ms // 1000
    return array.array("h", [int(amp * math.sin(2 * math.pi * freq * i / rate)) for i in range(n)]).tobytes()


def silence(ms, rate=IN_RATE, noise=30):
    n = rate * ms // 1000
    return array.array("h", [(noise if i % 2 else -noise) for i in range(n)]).tobytes()


def feed_all(u, pcm, step_ms=20):
    out = []
    step = IN_RATE * 2 * step_ms // 1000
    for off in range(0, len(pcm), step):
        r = u.feed(pcm[off:off + step])
        if r:
            out.append(r)
    return out


def wav_info(b):
    with wave.open(io.BytesIO(b)) as w:
        return w.getnchannels(), w.getsampwidth(), w.getframerate(), w.getnframes() * 1000 // w.getframerate()


def main():
    assert rms(tone(100)) > 3000 and rms(silence(100)) < 100
    assert rms(b"") == 0.0

    # 1) oddiy gap: jimlik + 1.2 s gap + 1 s jimlik -> bitta WAV
    u = Utterances()
    got = feed_all(u, silence(500) + tone(1200) + silence(1200))
    assert len(got) == 1, len(got)
    ch, sw, rate, dur = wav_info(got[0])
    assert (ch, sw, rate) == (1, 2, IN_RATE) and 1200 <= dur <= 2600, (ch, sw, rate, dur)

    # 2) qisqa shovqin (150 ms) tashlanadi
    u = Utterances()
    assert feed_all(u, silence(300) + tone(150) + silence(1500)) == []

    # 3) ikki gap ketma-ket -> ikkita WAV; gap ichidagi qisqa pauza (400 ms) gapni bo'lmaydi
    u = Utterances()
    got = feed_all(u, tone(800) + silence(400) + tone(800) + silence(1100) + tone(900) + silence(1100))
    assert len(got) == 2, len(got)
    assert wav_info(got[0])[3] >= 2000, wav_info(got[0])

    # 4) juda uzun gap majburan kesiladi
    u = Utterances(max_s=3)
    got = feed_all(u, tone(7000))
    assert len(got) >= 2, len(got)

    # 5) adaptiv chegara: doimiy shovqin fonida ham gap topiladi, shovqinning o'zi gap emas
    u = Utterances()
    noisy = silence(2000, noise=250)
    assert feed_all(u, noisy) == []
    assert len(feed_all(u, tone(1000, amp=9000) + silence(1200, noise=250))) == 1

    # 6) 20 ms bo'laklar
    pcm = b"\x01\x02" * 3000
    parts = list(chunks_20ms(pcm))
    assert all(len(p) == FRAME_BYTES_OUT for p in parts) and len(parts) == math.ceil(len(pcm) / FRAME_BYTES_OUT)
    assert pcm_to_wav(b"\x00\x00" * 160)[:4] == b"RIFF"
    print("VAD sinovlari o'tdi")


if __name__ == "__main__":
    main()
