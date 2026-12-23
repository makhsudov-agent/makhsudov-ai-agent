"""Tez fayl almashish: tartib, davom ettirish, kutish (flood), eskirgan manzil va ulanish almashishi. Tarmoqsiz."""
import asyncio
import hashlib
import os
import tempfile
import types as py
import unittest
from pathlib import Path

from telethon.errors import FileMigrateError, FileReferenceExpiredError, FloodWaitError
from telethon.tl import types as t

import transfer


def fake_lines(answers):
    """Haqiqiy ulanish o'rniga: javobni `answers[So'rov nomi]` beradi. Tiklaydigan funksiyani qaytaradi."""
    old = transfer.Lines._open

    class Sender:
        async def send(self, request):
            result = answers[type(request).__name__.removesuffix("Request")](request)
            return await result if asyncio.iscoroutine(result) else result

        async def disconnect(self):
            return None

    async def _open(self):
        self.opened = getattr(self, "opened", 0) + 1
        return Sender()

    transfer.Lines._open = _open
    return lambda: setattr(transfer.Lines, "_open", old)


def doc(size, ref=b"1", dc=2):
    return t.Document(id=7, access_hash=8, file_reference=ref, date=None, mime_type="a/b", size=size, dc_id=dc, attributes=[])


class TransferTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.answers = {}
        self.addCleanup(fake_lines(self.answers))
        self.fast = transfer.Transfer(py.SimpleNamespace(session=py.SimpleNamespace(dc_id=2)))
        self.data = os.urandom(transfer.DOWN * 20 + 123)
        self.out = bytearray()
        self.saved = transfer.asyncio.sleep
        self.waits = []

        async def nap(seconds):
            self.waits.append(seconds)
            await self.saved(0)

        self.nap = nap

    async def asyncTearDown(self):
        await self.fast.close()

    def piece(self, r):
        return t.upload.File(type=t.storage.FileUnknown(), mtime=0, bytes=self.data[r.offset:r.offset + r.limit])

    async def test_parallel_but_written_in_order(self):
        now = top = 0

        async def get(r):
            nonlocal now, top
            now += 1
            top = max(top, now)
            await asyncio.sleep(0.02 if r.offset // transfer.DOWN % 3 == 0 else 0.002)  # javoblar aralash keladi
            now -= 1
            return self.piece(r)

        self.answers["GetFile"] = get
        await self.fast.download(doc(len(self.data)), len(self.data), 0, self.out.extend)
        self.assertEqual(bytes(self.out), self.data)
        self.assertGreaterEqual(top, 6)
        self.assertEqual(self.fast.lines[2].opened, transfer.LINES_DOWN)

    async def test_resume_and_bad_offset(self):
        seen = []
        self.answers["GetFile"] = lambda r: seen.append(r.offset) or self.piece(r)
        await self.fast.download(doc(len(self.data)), len(self.data), 18 * transfer.DOWN, self.out.extend)
        self.assertEqual((sorted(seen), bytes(self.out)), ([18 * transfer.DOWN, 19 * transfer.DOWN, 20 * transfer.DOWN], self.data[18 * transfer.DOWN:]))
        with self.assertRaises(ValueError):
            await self.fast.download(doc(5), 5, 3, self.out.extend)

    async def test_flood_expired_reference_other_dc_and_lost_line(self):
        trouble = [FloodWaitError(None, 0), ConnectionError("uzildi"), FileMigrateError(None, 4)]
        refreshed = []

        def get(r):
            if trouble:
                raise trouble.pop()
            if r.location.file_reference != b"2":
                raise FileReferenceExpiredError(None)
            return self.piece(r)

        async def refresh():
            refreshed.append(1)
            return doc(len(self.data), b"2", 4)

        self.answers["GetFile"] = get
        await self.fast.download(doc(len(self.data)), len(self.data), 0, self.out.extend, refresh)
        self.assertEqual((bytes(self.out), len(refreshed), sorted(self.fast.lines)), (self.data, 1, [2, 4]))

    async def test_long_flood_is_waited_not_failed(self):
        pace, left = transfer.Pace(3, 6, 16), [15]

        def get(r):
            if left[0]:
                left[0] -= 1
                raise FloodWaitError(None, 0)
            return self.piece(r)

        self.answers["GetFile"] = get
        transfer.asyncio.sleep = self.nap
        self.addCleanup(setattr, transfer.asyncio, "sleep", self.saved)
        await self.fast.download(doc(len(self.data)), len(self.data), 0, self.out.extend)
        self.assertEqual(bytes(self.out), self.data)
        pace.slow(0)
        self.assertEqual(pace.room, 3)

    async def test_upload_small_and_big_resume(self):
        parts, fail = {}, [3]

        def save(r):
            if len(parts) == fail[0]:
                raise ValueError("to'xtadi")
            parts[r.file_part] = bytes(r.bytes)
            return True

        self.answers.update(SaveBigFilePart=save, SaveFilePart=save)
        with tempfile.TemporaryDirectory() as folder:
            source, state, moves = Path(folder) / "a.bin", {}, []
            source.write_bytes(self.data)
            length = 11 * transfer.DOWN
            with self.assertRaises(ValueError):
                await self.fast.upload(source, 1000, length, "a.bin", state)
            fail[0], kept, number = -1, set(state["done"]), state["number"]
            before = dict(parts)
            parts.clear()
            got = await self.fast.upload(source, 1000, length, "a.bin", state, moves.append)
            self.assertEqual((type(got).__name__, got.id, got.parts, moves[-1]), ("InputFileBig", number, 22, length))
            self.assertFalse(kept & set(parts))  # ketganlari qayta yuborilmadi
            self.assertEqual(b"".join({**before, **parts}[i] for i in range(22)), self.data[1000:1000 + length])
            parts.clear()
            source.write_bytes(self.data[:700_000])
            small = await self.fast.upload(source, 0, 700_000, "b.bin", {})
            self.assertEqual((small.parts, small.md5_checksum), (2, hashlib.md5(self.data[:700_000]).hexdigest()))
            source.write_bytes(b"x")
            with self.assertRaises(ValueError):
                await self.fast.upload(source, 0, 700_000, "b.bin", {})

    async def test_idle_lines_are_closed(self):
        self.answers["GetFile"] = self.piece
        self.fast._lines(2).used -= transfer.IDLE + 1
        transfer.asyncio.sleep = self.nap
        try:
            await asyncio.wait_for(self.fast._sweep(), 2)
        finally:
            transfer.asyncio.sleep = self.saved
        self.assertEqual(self.fast.lines, {})


class PaceTests(unittest.TestCase):
    def test_burst_of_refusals_is_one_slowdown(self):
        pace = transfer.Pace(3, 12, 16)
        for _ in range(8):
            pace.slow(5)
        self.assertAlmostEqual(pace.limit, 7.2)
        self.assertEqual(pace.waits, 1)
        self.assertAlmostEqual(pace.waited, 5, delta=0.2)


if __name__ == "__main__":
    unittest.main()
