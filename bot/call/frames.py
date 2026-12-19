"""Sidecar uchun sof Python yordamchilar (faqat standart kutubxona: osongina sinaladi).

- parse_frames: bot ko'prigi kadrlari [tur(1) | uzunlik(4, big-endian) | ma'lumot] ni ajratadi (/turn/stream va /live/events).
- Inbox: bitta ishlab chiqaruvchi (tarmoq o'quvchisi) va bitta iste'molchi (ovoz chaluvchi) uchun oddiy asyncio navbati:
  iste'molchi kelib bo'lgan HAMMA kadrni birdan oladi (ketma-ket bo'laklar bitta ovoz bo'lib chalinadi, oraliq uzilmaydi).
- SpeechClock: egasining oxirgi "baland" ovozi vaqtini kuzatadi; javobning birinchi ovozi chalina boshlagach
  `take_ttfa_ms()` egasi gapini tugatgandan beri o'tgan vaqtni beradi (TTFA = time to first audio).
"""
import asyncio
import time

from vad import rms


def parse_frames(buf: bytes):
    """(kadrlar, qoldiq): kadr = (tur, ma'lumot). To'liq kelmagan oxirgi kadr qoldiqda qoladi."""
    out = []
    o = 0
    n_buf = len(buf)
    while o + 5 <= n_buf:
        typ = buf[o]
        n = int.from_bytes(buf[o + 1:o + 5], "big")
        if o + 5 + n > n_buf:
            break
        out.append((typ, bytes(buf[o + 5:o + 5 + n])))
        o += 5 + n
    return out, bytes(buf[o:])


class Inbox:
    def __init__(self):
        self.items = []
        self.ev = asyncio.Event()

    def put(self, item):
        self.items.append(item)
        self.ev.set()

    async def get_all(self):
        while not self.items:
            self.ev.clear()
            await self.ev.wait()
        out, self.items = self.items, []
        return out


class SpeechClock:
    """Energiya bo'yicha oxirgi baland ovoz vaqti. Chegara jimlikdagi shovqinga moslashadi (Utterances bilan bir xil formula)."""

    def __init__(self, base_threshold=380, now=time.monotonic):
        self.base = base_threshold
        self.noise = 120.0
        self.last_loud = None
        self._now = now

    def threshold(self):
        return max(self.base, self.noise * 3.2)

    def observe(self, pcm: bytes) -> bool:
        """Kadrni ko'rib chiqadi; baland bo'lsa True."""
        level = rms(pcm)
        if level > self.threshold():
            self.last_loud = self._now()
            return True
        self.noise = 0.95 * self.noise + 0.05 * level
        return False

    def take_ttfa_ms(self, max_ms=30000):
        """So'nggi baland ovozdan hozirgacha (ms) yoki None; bir o'lchov faqat bir marta beriladi."""
        if self.last_loud is None:
            return None
        ms = (self._now() - self.last_loud) * 1000.0
        self.last_loud = None
        return ms if 0 <= ms <= max_ms else None

    def reset(self):
        self.last_loud = None


# ---------------- Uzluksiz ovoz chiqishi (jitter bufer) ----------------
try:  # Python 3.12 gacha C da tez; 3.13 da olib tashlangan, shunda sof Python zaxira ishlaydi
    import warnings
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", DeprecationWarning)
        import audioop  # type: ignore
except ImportError:  # pragma: no cover
    audioop = None


def resample(pcm: bytes, src: int, dst: int, state=None):
    """16-bit mono PCM ni src -> dst Hz ga o'tkazadi. (natija, holat); holat ketma-ket bo'laklar orasida chok qoldirmaydi."""
    if src == dst or not pcm:
        return pcm, state
    if audioop is not None:
        return audioop.ratecv(pcm, 2, 1, src, dst, state)
    import array
    a = array.array("h", pcm)
    n_out = len(a) * dst // src
    step = src / dst
    out = array.array("h", bytes(2 * n_out))
    last = len(a) - 1
    for i in range(n_out):
        x = i * step
        j = int(x)
        k = j + 1 if j < last else last
        f = x - j
        out[i] = int(a[j] * (1 - f) + a[k] * f)
    return out.tobytes(), None


class Playout:
    """Qo'ng'iroqqa uzluksiz 10 ms li kadrlar beradi (har 10 ms da bitta `pop()`).

    Avval har bir javob bo'lagi alohida WAV + ffmpeg bilan chalinardi: bo'laklar orasida bo'shliq qolib, ovoz
    "antenna yo'qdek" uzilib eshitilardi. Endi oqim bitta va hech qachon to'xtamaydi; ovoz bo'lmasa jimlik ketadi.
    - push(pcm, rate): javob audiosi (istalgan tezlikda) navbat oxiriga qo'shiladi;
    - end(): javob tugadi (qolgani kutmasdan chalinadi);
    - flush(): barge-in, hammasi darhol tashlanadi.
    Jitter bufer: javob boshida `prebuffer_ms` yig'ilguncha (yoki `max_wait_ms` o'tguncha) kutiladi; tarmoq sekinlashib
    navbat bo'shab qolsa, ovoz bo'lak-bo'lak "duduqlanmasin" deb `rebuffer_ms` yig'ilguncha jimlik beriladi.
    """

    def __init__(self, rate=48000, prebuffer_ms=180, rebuffer_ms=120, max_wait_ms=350, now=time.monotonic):
        self.rate = rate
        self.fb = rate // 100 * 2  # 10 ms kadr baytlarda
        self.silence = b"\x00" * self.fb
        self.pre = self._ms_bytes(prebuffer_ms)
        self.re = self._ms_bytes(rebuffer_ms)
        self.max_wait = max_wait_ms / 1000.0
        self._now = now
        self.buf = bytearray()
        self.state = {}         # manba tezligi -> ratecv holati
        self.playing = False    # hozir haqiqiy ovoz chiqyapti
        self.open = False       # javob davom etmoqda (yana audio kutilmoqda)
        self.fresh = True       # navbatdagi ovoz yangi javobning boshi
        self.wait_since = None
        self.on_start = None    # yangi javobning birinchi kadri chiqqanda bir marta chaqiriladi (TTFA)
        self.pushed = 0         # jami qo'shilgan bayt (speak() kutishi uchun)
        self.played = 0         # jami chalingan bayt
        self.gen = 0            # flush() sanog'i
        self.underruns = 0

    def _ms_bytes(self, ms):
        return self.rate * ms // 1000 * 2

    def push(self, pcm: bytes, rate: int = None):
        rate = rate or self.rate
        out, self.state[rate] = resample(pcm, rate, self.rate, self.state.get(rate))
        if len(out) % 2:
            out = out[:-1]
        if not out:
            return
        if not self.buf and not self.playing:
            self.wait_since = self._now()
        self.buf += out
        self.pushed += len(out)
        self.open = True

    def end(self):
        """Javob tugadi: navbat oxirigacha kutmasdan chalinadi, keyingi ovoz yangi javob hisoblanadi."""
        self.open = False
        self.fresh = True
        self.state = {}

    def flush(self):
        dropped = len(self.buf)
        self.buf = bytearray()
        self.played += dropped  # speak() kutayotgan bo'lsa, bo'shatildi deb hisoblaydi
        self.state = {}
        self.playing = self.open = False
        self.fresh = True
        self.wait_since = None
        self.gen += 1

    def active(self) -> bool:
        """Ovoz chiqyapti yoki chalinishni kutmoqda (aks-sado/barge-in hisobi uchun)."""
        return self.playing or bool(self.buf)

    def pending_ms(self) -> float:
        return len(self.buf) / 2 / self.rate * 1000

    def pop(self) -> bytes:
        if not self.playing:
            if not self.buf:
                return self.silence
            need = self.pre if self.fresh else self.re
            waited = self._now() - (self.wait_since or self._now())
            if self.open and len(self.buf) < need and waited < self.max_wait:
                return self.silence  # hali yetarli yig'ilmadi: biroz kutamiz (duduqlanishdan yaxshi)
            self.playing = True
            if self.fresh:
                self.fresh = False
                cb, self.on_start = self.on_start, None
                if cb is not None:
                    try:
                        cb()
                    except Exception:  # noqa: BLE001
                        pass
        take = min(self.fb, len(self.buf))
        fr = bytes(self.buf[:take]) + self.silence[take:]
        del self.buf[:take]
        self.played += take
        if not self.buf:
            self.playing = False
            if self.open:  # javob hali tugamagan, lekin audio kelmay qoldi: qayta yig'amiz
                self.underruns += 1
                self.wait_since = self._now()
                # moslashuvchan bufer: tarmoq beqaror bo'lsa, keyingi safar ko'proq yig'amiz (eng ko'pi 450 ms)
                self.re = min(self.re + self._ms_bytes(80), self._ms_bytes(450))
                self.pre = max(self.pre, self.re)
                self.max_wait = min(self.max_wait + 0.1, 0.8)
        return fr
