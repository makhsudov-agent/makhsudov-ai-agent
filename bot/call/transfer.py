"""Telegram bilan tez fayl almashish: bir necha parallel ulanish, o'zini moslaydigan navbat va davom ettirish.

Telethon bitta ulanishda bittadan bo'lak so'raydi, shuning uchun tezlik internetga emas, javob kutishga bog'liq bo'lib qoladi.
Bu yerda har bir ma'lumot markazi (DC) uchun alohida ulanishlar ochiladi, bo'laklar parallel keladi, lekin diskka TARTIB bilan
yoziladi: chala fayl doim boshidan uzluksiz, ko'rish ham, uzilgandan keyin davom ettirish ham shunga tayanadi.
Telegram «sekinroq» desa (FLOOD_WAIT), kutiladi va navbat qisqaradi.
"""
from __future__ import annotations

import asyncio
import hashlib
import random
import threading
import time

DOWN = 1024 * 1024  # Telegram bir so'rovda beradigan eng katta bo'lak
UP = 512 * 1024
BIG = 10 * 1024 * 1024
LINES_DOWN, LINES_UP = 6, 4
IDLE = 90
TRIES = 8
LOST = (ConnectionError, asyncio.TimeoutError, TimeoutError, OSError, asyncio.IncompleteReadError)


class NoUpdates:
    """Yordamchi ulanishlarga kelgan yangiliklar asosiy ulanishda ham bor: bu yerda tashlab yuboriladi."""

    def put_nowait(self, _update):
        return None


class Pace:
    """Bir vaqtda nechta so'rov yurishi: tez javobda ko'payadi, sekinlashsa yoki Telegram to'xtatsa kamayadi."""

    def __init__(self, low=2, start=4, high=16):
        self.low, self.limit, self.high, self.until = low, float(start), high, 0.0
        self.waits, self.waited, self.lost, self.began = 0, 0.0, 0, time.monotonic()

    @property
    def room(self) -> int:
        return max(self.low, int(self.limit))

    def ok(self, seconds: float):
        if seconds < 5:
            self.limit = min(self.high, self.limit + 0.5)
        elif seconds > 20:
            self.limit = max(self.low, self.limit - 1)

    def slow(self, seconds: float):
        now = time.monotonic()
        if now >= self.until:  # yo'ldagi bir necha so'rov birdan rad etilsa, bu bitta sekinlashish hisoblanadi
            self.limit = max(self.low, self.limit * 0.6)
            self.waits += 1
        until = max(self.until, now + seconds)
        self.waited += until - max(self.until, now)
        self.until = until

    def report(self, what: str, size: int):
        """Jurnalga tezlik va sekinlik sababi yoziladi (fayl nomi va chat yozilmaydi)."""
        seconds = max(0.001, time.monotonic() - self.began)
        if size >= BIG:
            print(f"{what}: {size / 1e6:.0f} MB, {size / 1e6 / seconds:.1f} MB/s, Telegram kuttirdi {self.waits} marta ({self.waited:.0f} s), uzilish {self.lost}", flush=True)

    async def clear(self):
        wait = self.until - time.monotonic()
        if wait > 0:
            await asyncio.sleep(wait)


class Lines:
    """Bitta DC ga ochilgan ulanishlar to'plami. Kalit umumiy, sessiyalar alohida."""

    def __init__(self, client, dc_id: int, home: bool):
        self.client, self.dc_id, self.home = client, dc_id, home
        self.senders: list = []
        self.load: dict = {}
        self.key = None
        self.lock = asyncio.Lock()
        self.used = time.monotonic()

    async def _open(self):
        from telethon.network import MTProtoSender
        from telethon.tl import functions as f
        from telethon.tl.alltlobjects import LAYER
        c = self.client
        dc = await c._get_dc(self.dc_id)
        key = c._sender.auth_key if self.home else self.key
        sender = MTProtoSender(key, loggers=c._log, retries=3, delay=1, connect_timeout=15, updates_queue=NoUpdates())
        await sender.connect(c._connection(dc.ip_address, dc.port, dc.id, loggers=c._log, proxy=c._proxy, local_addr=c._local_addr))
        try:
            if key is None:
                auth = await c(f.auth.ExportAuthorizationRequest(self.dc_id))
                query = f.auth.ImportAuthorizationRequest(id=auth.id, bytes=auth.bytes)
            else:
                query = f.help.GetNearestDcRequest()
            seed = c._init_request
            hello = f.InitConnectionRequest(
                api_id=seed.api_id, device_model=seed.device_model, system_version=seed.system_version, app_version=seed.app_version,
                lang_code=seed.lang_code, system_lang_code=seed.system_lang_code, lang_pack=seed.lang_pack, proxy=seed.proxy, params=seed.params, query=f.InvokeWithoutUpdatesRequest(query))
            await asyncio.wait_for(sender.send(f.InvokeWithLayerRequest(LAYER, hello)), 30)
        except BaseException:
            await sender.disconnect()
            raise
        self.key = sender.auth_key
        return sender

    async def pick(self, count: int):
        self.used = time.monotonic()
        free = min(self.senders, key=lambda s: self.load.get(s, 0), default=None)
        if free is not None and (self.load.get(free, 0) == 0 or len(self.senders) >= count or self.lock.locked()):
            return free
        async with self.lock:
            if len(self.senders) < count:
                try:
                    self.senders.append(await self._open())
                except LOST:
                    if not self.senders:
                        raise
        return min(self.senders, key=lambda s: self.load.get(s, 0))

    async def call(self, request, count: int, pace: Pace):
        """So'rovni eng bo'sh ulanishdan yuboradi. Uzilish va kutishlarni o'zi hal qiladi, boshqa xatolar tashqariga chiqadi."""
        from telethon.errors import AuthKeyError, FloodPremiumWaitError, FloodWaitError, ServerError
        wait, attempt, floods = None, 0, 0
        while attempt < TRIES and floods < 200:  # kutish xato emas: Telegram ruxsat berguncha sabr qilinadi
            sender = None
            await pace.clear()
            try:
                sender = await self.pick(count)
                self.load[sender] = self.load.get(sender, 0) + 1
                began = time.monotonic()
                try:
                    result = await asyncio.wait_for(sender.send(request), 120)
                finally:
                    self.load[sender] = self.load.get(sender, 1) - 1
                pace.ok(time.monotonic() - began)
                return result
            except (FloodWaitError, FloodPremiumWaitError) as e:
                wait = e
                floods += 1
                pace.slow(min(int(getattr(e, "seconds", 0) or 1), 600))
            except (*LOST, ServerError, AuthKeyError) as e:
                wait = e
                await self.drop(sender, forget=isinstance(e, AuthKeyError))
                pace.limit = max(pace.low, pace.limit - 1)
                pace.lost += 1
                attempt += 1
                if attempt < TRIES:
                    await asyncio.sleep(min(15, 0.25 * 2 ** attempt))
        raise ConnectionError(f"Telegram javob bermadi: {type(wait).__name__}")

    async def drop(self, sender, forget=False):
        if forget:
            self.key = None
        if sender in self.senders:
            self.senders.remove(sender)
            self.load.pop(sender, None)
            await self._close(sender)

    @staticmethod
    async def _close(sender):
        try:
            await asyncio.wait_for(sender.disconnect(), 5)
        except Exception:  # noqa: BLE001  (uzilgan ulanishni yopish xatosi muhim emas)
            pass

    async def close(self):
        senders, self.senders, self.load = self.senders, [], {}
        await asyncio.gather(*(self._close(s) for s in senders))


class Transfer:
    """Yuklab olish va yuborish. Ulanishlar bir daqiqadan ko'proq bo'sh tursa yopiladi."""

    def __init__(self, client):
        self.client, self.lines, self.sweeper, self.busy = client, {}, None, 0

    def _lines(self, dc_id: int) -> Lines:
        home = int(getattr(self.client.session, "dc_id", 0) or 0)
        dc_id = int(dc_id or home)
        if dc_id not in self.lines:
            self.lines[dc_id] = Lines(self.client, dc_id, dc_id == home)
        if self.sweeper is None or self.sweeper.done():
            self.sweeper = asyncio.ensure_future(self._sweep())
        return self.lines[dc_id]

    async def _sweep(self):
        while self.lines:
            await asyncio.sleep(20)
            for dc_id, line in list(self.lines.items()):
                if not self.busy and time.monotonic() - line.used > IDLE:
                    self.lines.pop(dc_id, None)
                    await line.close()

    async def close(self):
        if self.sweeper:
            self.sweeper.cancel()
        lines, self.lines = list(self.lines.values()), {}
        await asyncio.gather(*(line.close() for line in lines))

    @staticmethod
    async def _cancel(tasks):
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)

    async def download(self, media, size: int, start: int, write, refresh=None):
        """`start` dan oxirigacha yuklaydi (1 MB ga karrali bo'lishi shart). `write(bytes)` tartib bilan, alohida oqimda chaqiriladi."""
        from telethon import utils
        from telethon.errors import FileMigrateError, FileReferenceExpiredError
        from telethon.tl.functions.upload import GetFileRequest
        if start % DOWN:
            raise ValueError("boshlanish 1 MB ga karrali emas")
        place, epoch, lock = utils.get_input_location(media), 0, asyncio.Lock()
        pace, ready, running = Pace(3, 6, 16), {}, {}
        ahead, done = start, start

        async def piece(offset):
            nonlocal place, epoch
            for _ in range(4):
                dc_id, location, seen = place[0], place[1], epoch
                try:
                    got = await self._lines(dc_id).call(GetFileRequest(location, offset=offset, limit=DOWN), LINES_DOWN, pace)
                    data = getattr(got, "bytes", None)
                    if data is not None and len(data) > min(DOWN, size - offset):
                        from plus_common import ToolError
                        raise ToolError("Fayl declared size chegarasidan oshdi.", 413, "file")
                    if data is None or len(data) != min(DOWN, size - offset):
                        raise ConnectionError("bo'lak to'liq kelmadi")
                    return data
                except FileMigrateError as e:
                    place = (e.new_dc, location)
                except FileReferenceExpiredError:
                    if refresh is None:
                        raise
                    async with lock:
                        if epoch == seen:
                            place, epoch = utils.get_input_location(await refresh()), epoch + 1
            raise ConnectionError("fayl manzili topilmadi")

        self.busy += 1
        try:
            broken = None
            while done < size:
                while not broken and ahead < size and len(running) < pace.room and ahead < done + 48 * DOWN:
                    running[asyncio.ensure_future(piece(ahead))] = ahead
                    ahead += DOWN
                if not running:
                    raise broken
                finished, _ = await asyncio.wait(running, timeout=15 if broken else None, return_when=asyncio.FIRST_COMPLETED)
                if not finished:
                    raise broken
                for task in finished:
                    offset = running.pop(task)
                    if task.exception():  # yo'ldagi bo'laklar kutib olinadi: kelgani diskda qoladi
                        broken = broken or task.exception()
                    else:
                        ready[offset] = task.result()
                batch = []
                while done in ready:
                    data = ready.pop(done)
                    batch.append(data)
                    done += len(data)
                if batch:
                    await asyncio.to_thread(write, batch[0] if len(batch) == 1 else b"".join(batch))
        finally:
            self.busy -= 1
            await self._cancel(running)
            pace.report("Yuklab olindi", done - start)

    async def upload(self, source, start: int, length: int, name: str, state: dict, moved=None):
        """Faylning [start, start+length) qismini yuboradi. `state` da ketgan bo'laklar qoladi: qayta chaqirilsa davom etadi."""
        from telethon.tl.functions.upload import SaveBigFilePartRequest, SaveFilePartRequest
        from telethon.tl.types import InputFile, InputFileBig
        big, count = length > BIG, -(-length // UP)
        if state.get("count") != count or not state.get("number"):
            state.update(number=random.randrange(1, 2 ** 62), count=count, done=set())
        number, sent = state["number"], state["done"]
        have = sum(min(UP, length - i * UP) for i in sent)
        pace, lock, running = Pace(3, 6, 16), threading.Lock(), {}
        digest = hashlib.md5()
        lines = self._lines(0)

        with open(source, "rb") as f:
            def read(index):
                with lock:
                    f.seek(start + index * UP)
                    data = f.read(min(UP, length - index * UP))
                if len(data) != min(UP, length - index * UP):
                    raise ValueError("fayl yuborish paytida o'zgardi")
                return data

            async def piece(index):
                data = await asyncio.to_thread(read, index)
                request = SaveBigFilePartRequest(number, index, count, data) if big else SaveFilePartRequest(number, index, data)
                if not await lines.call(request, LINES_UP, pace):
                    raise ConnectionError("bo'lak qabul qilinmadi")
                return len(data)

            if not big:
                for index in range(count):
                    digest.update(read(index))
            queue = iter([i for i in range(count) if i not in sent])
            index = next(queue, None)
            self.busy += 1
            try:
                if moved:
                    moved(have)
                broken = None
                while index is not None or running:
                    while not broken and index is not None and len(running) < pace.room:
                        running[asyncio.ensure_future(piece(index))] = index
                        index = next(queue, None)
                    finished = (await asyncio.wait(running, timeout=15 if broken else None, return_when=asyncio.FIRST_COMPLETED))[0] if running else ()
                    if not finished:
                        break
                    for task in finished:
                        which = running.pop(task)
                        if task.exception():
                            broken = broken or task.exception()
                            continue
                        have += task.result()
                        sent.add(which)
                    if moved:
                        moved(have)
                if broken:
                    raise broken
            finally:
                self.busy -= 1
                await self._cancel(running)
                pace.report("Yuborildi", have)
        return InputFileBig(number, count, name) if big else InputFile(number, count, name, digest.hexdigest())
