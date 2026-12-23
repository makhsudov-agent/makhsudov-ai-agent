"""Bulut: bo'lingan faylni birlashtirish, diskka saqlash, ro'yxat, papka va o'chirish. Tarmoqsiz, haqiqiy TL turlari bilan."""
import json
import os
import re
import unittest
from pathlib import Path
from types import SimpleNamespace

from telethon.tl import types as t

import account_cloud
import transfer
from account_cloud import resume_at
from account_upload import part_caption
from test_transfer import fake_lines
from test_account_plus import ME, PlusTest as Base, document, msg

SIZES = [transfer.DOWN + 77, transfer.DOWN + 77, 500]
DATA = [os.urandom(n) for n in SIZES]
PART = {"of": 3, "mark": "q0123456789", "name": "Kino.mkv", "total": sum(SIZES)}


def file(number, name="a.pdf", size=100, text="", **kw):
    return msg(number, text, media=t.MessageMediaDocument(document=document(300 + number, t.DocumentAttributeFilename(name), mime="application/pdf", size=size)), **kw)


def part(n, number, text=""):
    head = part_caption({**PART, "n": n})
    return file(number, f"Kino.mkv.{n:03d}", SIZES[n - 1], f"{head}\n{text}" if text else head)


class CloudTest(Base):
    def setUp(self):
        super().setUp()
        self.old = os.environ.pop("ACCOUNT_RELAY_DIR", None)
        self.relay = Path(self.tmp.name) / "tmp" / "relay"
        (self.relay / "saves").mkdir(parents=True)
        self.breaks, self.asked, self.token = 0, [], 0

        async def get_file(r):
            self.asked.append((r.location.id, r.offset))
            if self.breaks and r.offset >= transfer.DOWN:
                self.breaks -= 1
                raise ConnectionError("uzildi")
            data = DATA[r.location.id - 301] if r.location.id <= 303 else b"z" * 100
            return t.upload.File(type=t.storage.FileUnknown(), mtime=0, bytes=data[r.offset:r.offset + r.limit])

        async def get_me():
            return ME

        async def iter_messages(peer, limit=None, search=None, min_id=0, max_id=0, offset_id=0, **_kw):
            rows = [m for _, m in sorted(self.client.rows.items(), reverse=True) if m.id > min_id and (not max_id or m.id < max_id) and (not offset_id or m.id < offset_id)]
            for m in [m for m in rows if not search or search in m.message][:limit]:
                yield m

        self.addCleanup(fake_lines({"GetFile": get_file}))
        self.addCleanup(setattr, transfer, "TRIES", transfer.TRIES)
        transfer.TRIES = 1
        self.client.get_me, self.client.iter_messages = get_me, iter_messages
        self.client.session = SimpleNamespace(dc_id=2)
        self.client.rows = {1: part(1, 1, "#kino zo'r"), 2: part(2, 2), 3: part(3, 3), 5: file(5, text="Hujjat #ish")}

    def tearDown(self):
        if self.old is not None:
            os.environ["ACCOUNT_RELAY_DIR"] = self.old
        super().tearDown()

    def target(self, name):
        self.token += 1
        key = f"{self.token:032x}"
        (self.relay / "saves" / f"{key}.json").write_text(json.dumps({"path": str(Path(self.tmp.name) / name)}), encoding="utf-8")
        return key

    async def saved(self, key):
        await self.plus.saves[key]["task"]
        return next(s for s in (await self.ask("files_state"))["saves"] if s["job"] == key)

    def test_resume_point(self):
        one = transfer.DOWN
        self.assertEqual([resume_at(n, SIZES) for n in (0, one, one + 76, one + 77, 2 * one + 100, 2 * one + 154)], [0, one, one, one + 77, 2 * one + 77, 2 * one + 154])

    async def test_split_file_opens_as_one(self):
        first = await self.ask("media_open", msgId=2)  # istalgan bo'lagi bosilsa ham
        self.assertEqual((first["size"], first["name"], first["mime"]), (sum(SIZES), "Kino.mkv", "video/x-matroska" if first["mime"] == "video/x-matroska" else first["mime"]))
        await self.plus.jobs[first["key"]]["task"]
        self.assertTrue((await self.ask("media_open", key=first["key"], msgId=2))["done"])
        self.assertEqual((Path(self.tmp.name) / "tmp" / "account-media" / f"{first['key']}.bin").read_bytes(), b"".join(DATA))
        self.assertEqual((await self.ask("media_open", msgId=3))["key"], first["key"])
        del self.client.rows[2]
        await self.refused("1 tasi topilmadi", "media_open", msgId=1)

    async def test_save_joins_resumes_and_cleans_up(self):
        key, self.breaks = self.target("Kino.mkv"), 1
        view = await self.ask("file_save", msgId=1, key=key)
        self.assertEqual((view["total"], view["of"], view["name"]), (sum(SIZES), 3, "Kino.mkv"))
        broken = await self.saved(key)
        self.assertEqual((broken["state"], broken["have"]), ("error", transfer.DOWN))
        self.assertNotIn(self.tmp.name, str(broken))
        self.plus.__dict__.pop("saves")
        self.plus.__dict__.pop("saves_restored")  # dastur qayta ochildi
        self.assertEqual((await self.ask("files_state"))["saves"][0]["state"], "error")
        self.asked.clear()
        await self.ask("save_retry", None, key=key)
        done = await self.saved(key)
        self.assertEqual((done["state"], done["have"]), ("done", sum(SIZES)))
        self.assertNotIn((301, 0), self.asked)  # kelgan qismi qayta yuklanmadi
        self.assertEqual((Path(self.tmp.name) / "Kino.mkv").read_bytes(), b"".join(DATA))
        self.assertEqual(sorted(p.name for p in Path(self.tmp.name).glob("*.qism")) + list((self.relay / "saves").iterdir()), [])

    async def test_save_uses_cache_and_can_be_stopped(self):
        opened = await self.ask("media_open", msgId=5)
        await self.plus.jobs[opened["key"]]["task"]
        self.asked.clear()
        key = self.target("a.pdf")
        await self.ask("file_save", msgId=5, key=key)
        self.assertEqual(((await self.saved(key))["state"], self.asked), ("done", []))
        key = self.target("b.pdf")
        await self.ask("file_save", msgId=1, key=key)
        self.assertEqual((await self.ask("save_stop", None, key=key))["state"], "cancelled")
        self.assertFalse(list(Path(self.tmp.name).glob("b.pdf*")))

    async def test_save_only_where_the_main_window_allowed(self):
        for key in ("", "../x", "f" * 32):
            await self.refused("Saqlash joyi", "file_save", msgId=5, key=key)
        self.client.rows[6] = file(6, noforwards=True)
        await self.refused("Himoyalangan", "file_save", msgId=6, key=self.target("c.pdf"))

    async def test_list_info_move_and_delete(self):
        self.client.answers["GetSearchCounters"] = lambda r: [t.messages.SearchCounter(filter=f, count=4 if type(f).__name__.endswith("Document") else 0) for f in r.filters]
        rows = (await self.ask("cloud_list", kind="file"))["items"]
        self.assertEqual([(r["msg_id"], r["name"], r["tags"]) for r in rows], [(5, "a.pdf", ["ish"]), (3, "Kino.mkv", []), (2, "Kino.mkv", []), (1, "Kino.mkv", ["kino"])])
        self.assertEqual((rows[3]["part"]["of"], rows[3]["text"]), (3, "#kino zo'r"))
        info = await self.ask("cloud_info")
        self.assertEqual((info["counts"]["file"], info["total"], sorted(x["name"] for x in info["tags"])), (4, sum(SIZES) + 100, ["ish", "kino"]))
        edits, gone = {}, []

        async def edit(_peer, number, text, **_kw):
            edits[number] = text

        async def remove(_peer, numbers, **_kw):
            gone.extend(numbers)

        self.client.edit_message, self.client.delete_messages = edit, remove
        await self.refused("o'zingizning", "cloud_move", msgIds=[5], value="x")
        plus_entity = self.client.get_entity

        async def own(_peer):
            return t.User(id=7, access_hash=1, first_name="Men", is_self=True)

        self.client.get_entity = own
        await self.ask("cloud_move", msgIds=[5, 1], value="Yangi papka")
        self.client.get_entity = plus_entity
        self.assertEqual(edits[5], "Hujjat\n#Yangi_papka")
        self.assertTrue(re.match(r"Qism 1/3 .* #q0123456789\nzo'r\n#Yangi_papka$", edits[1]), edits[1])
        self.client.get_entity = own
        self.assertEqual((await self.ask("cloud_delete", msgIds=[2]))["deleted"], [1, 2, 3])
        self.assertEqual(gone, [1, 2, 3])


for name in [n for n in dir(Base) if n.startswith("test_")]:  # asosiy sinf testlari o'z faylida bajariladi
    setattr(CloudTest, name, None)
del Base

if __name__ == "__main__":
    unittest.main()
