"""Qo'ng'iroq audiosi uchun sof Python yordamchilar (faqat standart kutubxona: osongina sinaladi).

PCM formati: 16-bit signed little-endian, mono. Kiruvchi audio 16 kHz, javob (chiquvchi) audio 48 kHz.
"""
import array
import io
import wave

IN_RATE = 16000          # kiruvchi audio (STT uchun)
OUT_RATE = 48000         # chiquvchi audio (Telegram uchun)
FRAME_BYTES_OUT = OUT_RATE * 2 * 20 // 1000   # 20 ms = 1920 bayt


def rms(pcm: bytes) -> float:
    a = array.array("h")
    a.frombytes(pcm[: len(pcm) - len(pcm) % 2])
    if not a:
        return 0.0
    return (sum(x * x for x in a) / len(a)) ** 0.5


def pcm_to_wav(pcm: bytes, rate: int = IN_RATE) -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(pcm)
    return buf.getvalue()


def chunks_20ms(pcm: bytes):
    """Chiquvchi PCM ni 20 ms bo'laklarga bo'ladi (oxirgisi jimlik bilan to'ldiriladi)."""
    for off in range(0, len(pcm), FRAME_BYTES_OUT):
        yield pcm[off:off + FRAME_BYTES_OUT].ljust(FRAME_BYTES_OUT, b"\x00")


class Utterances:
    """Energiya asosidagi VAD (adaptiv shovqin chegarasi). feed() gap tugaganda WAV qaytaradi, aks holda None.

    - min_speech_ms dan qisqa tovushlar (chertish, shovqin) tashlab yuboriladi;
    - silence_ms jimlikdan keyin gap tugagan hisoblanadi;
    - max_s dan uzun gap majburan kesiladi.
    """

    def __init__(self, silence_ms=900, min_speech_ms=350, max_s=25, base_threshold=380, rate=IN_RATE):
        self.silence_ms = silence_ms
        self.min_speech_ms = min_speech_ms
        self.max_bytes = rate * 2 * max_s
        self.base = base_threshold
        self.rate = rate
        self.noise = 120.0
        self.reset()

    def reset(self):
        self.buf = bytearray()
        self.speech_ms = 0
        self.silence = 0
        self.active = False

    def threshold(self):
        return max(self.base, self.noise * 3.2)

    def feed(self, pcm: bytes):
        if not pcm:
            return None
        ms = len(pcm) * 1000 // (self.rate * 2)
        level = rms(pcm)
        loud = level > self.threshold()
        if not loud and not self.active:
            self.noise = 0.95 * self.noise + 0.05 * level   # jimlikda shovqin darajasini kuzatish
        if loud:
            self.active = True
            self.silence = 0
            self.speech_ms += ms
            self.buf += pcm
        elif self.active:
            self.silence += ms
            self.buf += pcm
            if self.silence >= self.silence_ms:
                return self.flush()
        if self.active and len(self.buf) > self.max_bytes:
            return self.flush()
        return None

    def flush(self):
        out = pcm_to_wav(bytes(self.buf), self.rate) if self.active and self.speech_ms >= self.min_speech_ms else None
        self.reset()
        return out
