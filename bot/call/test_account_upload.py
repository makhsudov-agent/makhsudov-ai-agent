"""Fayl yuborish: nom, albom, foiz, bekor qilish, qayta boshlash. Tarmoqsiz, haqiqiy TL turlari bilan."""
import asyncio
import json
import os
import shutil
import subprocess
import unittest
from pathlib import Path
from types import SimpleNamespace

from telethon.tl import types as t

import account_upload
import transfer
from account_upload import clean_name, parse_probe, split
from test_transfer import fake_lines
from test_account_plus import ME, NOW, PlusTest as Base, document

MP4 = """  Duration: 00:01:02.50, start: 0.000000, bitrate: 900 kb/s
  Stream #0:0[0x1](und): Video: h264 (High) (avc1 / 0x31637661), yuv420p, 1920x1080, 800 kb/s, 30 fps
    Side data:
      displaymatrix: rotation of -90.00 degrees
  Stream #0:1[0x2](und): Audio: aac (LC), 48000 Hz, stereo"""
MP3 = """  Metadata:
    title           : Tong nafasi
    artist          : Namuna
  Duration: 00:03:20.10, bitrate: 192 kb/s
  Stream #0:0: Audio: mp3, 44100 Hz, stereo
  Stream #0:1: Video: mjpeg, yuvj420p, 600x600, 90k tbr (attached pic)"""


class UploadTest(Base):
    def setUp(self):
        super().setUp()
        self.old = os.environ.pop("ACCOUNT_RELAY_DIR", None)
        self.relay = Path(self.tmp.name) / "tmp" / "relay"
        self.relay.mkdir(parents=True)
        self.names, self.gate = [], None

        async def upload_file(path, *, file_name=None, progress_callback=None):
            if self.gate and not str(path).endswith("-t.jpg"):
                await self.gate.wait()
            size = Path(path).stat().st_size
            if progress_callback:
                progress_callback(size, size)
            self.names.append(file_name)
            return t.InputFile(len(self.names), 1, file_name, "")

        async def get_me():
            return ME

        async def probe(path):
            return parse_probe(MP4 if path.suffix == ".mp4" else MP3 if path.suffix == ".mp3" else "")

        async def picture(source, target, side, quality=4):
            target.write_bytes(b"\xff\xd8\xff")
            return True

        async def save_part(_request):
            if self.gate:
                await self.gate.wait()
            return True

        self.parts = {"SaveFilePart": save_part, "SaveBigFilePart": save_part}
        self.addCleanup(fake_lines(self.parts))
        self.client.upload_file, self.client.get_me = upload_file, get_me
        self.client.session = SimpleNamespace(dc_id=2)
        self.client.answers["UploadMedia"] = lambda r: (t.MessageMediaPhoto(photo=t.Photo(id=5, access_hash=1, file_reference=b"", date=NOW, sizes=[], dc_id=1))
                                                        if isinstance(r.media, t.InputMediaUploadedPhoto) else t.MessageMediaDocument(document=document(9)))
        self.saved = account_upload.probe, account_upload.picture
        account_upload.probe, account_upload.picture = probe, picture

    def tearDown(self):
        account_upload.probe, account_upload.picture = self.saved
        if self.old is not None:
            os.environ["ACCOUNT_RELAY_DIR"] = self.old
        super().tearDown()

    def stage(self, *names, data=b"x" * 100):
        out = []
        for i, name in enumerate(names):
            path = self.relay / f"desktop-{len(list(self.relay.iterdir()))}{i}{Path(name).suffix}"
            path.write_bytes(data)
            out.append(str(path))
        return out

    async def send(self, *names, **body):
        files = self.stage(*names)
        job = (await self.ask("files_send", files=files, names=list(names), **body))["job"]
        await self.plus.uploads[job]["task"]
        return files, (await self.ask("files_state"))["jobs"][-1]

    def test_helpers(self):
        source = Path("desktop-1-a.PDF")
        self.assertEqual(clean_name("Shartnoma 2026.pdf", source), "Shartnoma 2026.PDF")
        self.assertEqual(clean_name("C:\\Users\\men\\sir.pdf", source), "sir.PDF")
        self.assertEqual(clean_name("../../rasm\u202efdp.exe", source), "rasmfdp.exe.PDF")  # kengaytma haqiqiy faylniki
        self.assertEqual(clean_name("", source), "fayl.PDF")
        info = parse_probe(MP4)
        self.assertEqual((info["seconds"], info["w"], info["h"], info["audio"]), (62.5, 1080, 1920, True))  # burilgan video
        song = parse_probe(MP3)
        self.assertEqual((song["title"], song["performer"], song["w"]), ("Tong nafasi", "Namuna", 0))
        kinds = ["photo"] * 11 + ["video", "file", "file", "gif", "gif", "music"]
        self.assertEqual([len(g) for g in split([{"kind": k} for k in kinds])], [10, 2, 2, 1, 1, 1])

    async def test_document_keeps_its_name_and_copy_is_removed(self):
        files, state = await self.send("Shartnoma.pdf", text="**muhim**", markup=True, silent=True)
        media = self.last.media
        self.assertEqual((media.attributes[0].file_name, media.mime_type, media.force_file), ("Shartnoma.pdf", "application/pdf", True))
        self.assertEqual((self.last.message, type(self.last.entities[0]).__name__, self.last.silent), ("muhim", "MessageEntityBold", True))
        self.assertEqual((state["state"], state["have"], state["sent"]), ("done", state["total"], 1))
        self.assertFalse(Path(files[0]).exists())
        self.assertNotIn(self.tmp.name, str(state))  # yo'l UI ga chiqmaydi

    async def test_video_has_real_size_and_music_has_tags(self):
        await self.send("a.mp4", "b.mp3")
        video, music = [r.media for r in self.client.sent if type(r).__name__ == "SendMediaRequest"]
        self.assertEqual((video.attributes[1].duration, video.attributes[1].w, video.attributes[1].h, video.attributes[1].supports_streaming), (62.5, 1080, 1920, True))
        self.assertIsNotNone(video.thumb)
        self.assertEqual((music.attributes[1].title, music.attributes[1].duration), ("Tong nafasi", 200))

    async def test_album_order_caption_reply_and_spoiler(self):
        _, state = await self.send("a.jpg", "b.mp4", "c.pdf", text="Izoh", replyTo=5, spoiler=True)
        album = next(r for r in self.client.sent if type(r).__name__ == "SendMultiMediaRequest")
        self.assertEqual([type(m.media).__name__ for m in album.multi_media], ["InputMediaPhoto", "InputMediaDocument"])
        self.assertEqual([m.message for m in album.multi_media], ["Izoh", ""])
        self.assertTrue(album.multi_media[0].media.spoiler)
        self.assertEqual(album.reply_to.reply_to_msg_id, 5)
        self.assertEqual((self.last.message, self.last.reply_to), ("", None))  # izoh va javob takrorlanmaydi
        self.assertEqual((state["count"], state["sent"]), (3, 3))

    async def test_as_file(self):
        await self.send("a.jpg", asFile=True)
        self.assertEqual((type(self.last.media).__name__, self.last.media.force_file), ("InputMediaUploadedDocument", True))

    async def test_only_relay_files(self):
        outside = Path(self.tmp.name) / "sir.txt"
        outside.write_text("x")
        await self.refused("Fayl topilmadi", "files_send", files=[str(outside)])
        await self.refused("Fayl tanlanmagan", "files_send", files=[])
        one = self.stage("a.pdf")
        await self.refused("Izoh 1024", "files_send", files=one, text="a" * 1025)
        await self.refused("ikki marta", "files_send", files=one * 2)
        await self.refused("Bo'sh fayl", "files_send", files=self.stage("b.pdf", data=b""))
        self.assertEqual(self.client.sent, [])

    async def test_repeated_request_is_one_job(self):
        files = self.stage("a.pdf")
        one, two = await self.ask("files_send", files=files), await self.ask("files_send", files=files)
        self.assertEqual(one["job"], two["job"])
        await self.plus.uploads[one["job"]]["task"]
        self.assertEqual((await self.ask("files_send", files=files))["state"], "done")  # javob kech qolib takrorlansa ham
        self.assertEqual(len(self.client.sent), 1)

    async def test_cancel_sends_nothing(self):
        self.gate = asyncio.Event()
        files = self.stage("a.pdf")
        job = (await self.ask("files_send", files=files))["job"]
        await asyncio.sleep(0.05)
        self.assertEqual((await self.ask("files_cancel", job=job))["state"], "cancelled")
        self.assertEqual(self.client.sent, [])
        self.assertFalse(Path(files[0]).exists())

    async def test_error_keeps_files_and_retry_does_not_repeat_sent(self):
        answers, seen = self.client.answers, []

        def flaky(request):
            seen.append(request.random_id)
            if len(seen) == 2:
                raise ConnectionError("uzildi")
            return True

        answers["SendMedia"] = flaky
        files, state = await self.send("a.pdf", "b.gif")
        self.assertEqual((state["state"], state["sent"]), ("error", 1))
        self.assertIn("Internet uzildi", state["error"])
        self.assertTrue(Path(files[1]).exists())
        await self.ask("files_retry", job=state["job"])
        await self.plus.uploads[state["job"]]["task"]
        self.assertEqual((await self.ask("files_state"))["jobs"][-1]["state"], "done")
        self.assertEqual((len(seen), seen[1] == seen[2], seen[0] != seen[1]), (3, True, True))  # bir xil random_id: nusxa ko'paymaydi

    def shrink(self, **values):
        """Chegaralarni kichraytiradi: katta fayl yo'llarini tez sinash uchun."""
        for name, value in values.items():
            place = transfer if hasattr(transfer, name) else account_upload
            self.addCleanup(setattr, place, name, getattr(place, name))
            setattr(place, name, value)

    def collect(self):
        got = {}

        async def save(r):
            got.setdefault(r.file_id, {})[r.file_part] = r.bytes
            return True

        self.parts["SaveBigFilePart"] = save
        return got

    def ref(self, source):
        note = self.relay / f"desktop-{len(list(self.relay.iterdir()))}.tgref"
        info = source.stat()
        note.write_text(json.dumps({"path": str(source), "size": info.st_size, "mtime": info.st_mtime * 1000}), encoding="utf-8")
        return note

    async def test_big_file_goes_in_parallel_parts(self):
        self.shrink(BIG=1000)
        got, data = self.collect(), os.urandom(transfer.UP * 5 + 77)
        files = self.stage("a.zip", data=data)
        job = (await self.ask("files_send", files=files, names=["Arxiv.zip"]))["job"]
        await self.plus.uploads[job]["task"]
        parts = next(iter(got.values()))
        self.assertEqual(b"".join(parts[i] for i in range(6)), data)
        self.assertEqual((self.last.media.file.parts, self.last.media.file.name), (6, "Arxiv.zip"))

    async def test_file_over_the_telegram_limit_is_split_and_original_is_untouched(self):
        self.shrink(BIG=1000, PIECE=1_200_000)
        got, data = self.collect(), os.urandom(3_000_000)
        source = Path(self.tmp.name) / "Kino 2026.mkv"
        source.write_bytes(data)
        note = self.ref(source)
        view = await self.ask("files_send", files=[str(note)], names=["Kino 2026.mkv"], text="**zo'r**", markup=True)
        self.assertEqual((view["count"], view["part"], view["name"], view["total"]), (1, {"n": 1, "of": 3}, "Kino 2026.mkv", 3_000_000))
        await self.plus.uploads[view["job"]]["task"]
        sent = [r for r in self.client.sent if type(r).__name__ == "SendMediaRequest"]
        self.assertEqual([r.media.attributes[0].file_name for r in sent], ["Kino 2026.mkv.001", "Kino 2026.mkv.002", "Kino 2026.mkv.003"])
        self.assertEqual(b"".join(b"".join(got[r.media.file.id][i] for i in range(r.media.file.parts)) for r in sent), data)
        head = sent[0].message.split("\n")[0]
        self.assertRegex(head, r"^Qism 1/3 · Kino 2026\.mkv · 2\.9 MB · #q[0-9a-f]{10}$")
        self.assertEqual((sent[0].message.split("\n")[1], sent[0].entities[0].offset), ("zo'r", len(head) + 1))
        self.assertEqual(sent[1].message, head.replace("1/3", "2/3"))
        done = (await self.ask("files_state"))["jobs"][-1]
        self.assertEqual((done["state"], done["sent"], done["have"]), ("done", 1, 3_000_000))
        self.assertTrue(source.exists())
        self.assertFalse(note.exists())

    async def test_reference_must_match_the_chosen_file(self):
        source = Path(self.tmp.name) / "a.bin"
        source.write_bytes(b"x" * 50)
        note = self.ref(source)
        source.write_bytes(b"y" * 60)
        await self.refused("o'zgargan", "files_send", files=[str(note)])
        note.write_text("{}", encoding="utf-8")
        await self.refused("Fayl topilmadi", "files_send", files=[str(note)])

    async def test_restart_continues_from_the_same_place(self):
        self.shrink(BIG=1000, PIECE=1_200_000, TRIES=1)
        got, data = self.collect(), os.urandom(3_000_000)
        save, count = self.parts["SaveBigFilePart"], 0

        async def broken(r):
            nonlocal count
            count += 1
            if count > 4:
                raise ConnectionError("uzildi")
            return await save(r)

        self.parts["SaveBigFilePart"] = broken
        source = Path(self.tmp.name) / "b.iso"
        source.write_bytes(data)
        note = self.ref(source)
        job = (await self.ask("files_send", files=[str(note)], names=["b.iso"], confirm=True))["job"]
        await self.plus.uploads[job]["task"]
        self.assertEqual(self.plus.uploads[job]["state"], "error")
        self.plus.__dict__.pop("uploads")
        self.plus.__dict__.pop("restored", None)  # dastur qayta ochildi
        self.parts["SaveBigFilePart"] = save
        again = (await self.ask("files_state"))["jobs"]
        self.assertEqual((len(again), again[0]["job"], again[0]["state"]), (1, job, "error"))
        self.assertIn("davom", again[0]["error"])
        ids = [i for i in got]
        await self.ask("files_retry", job=job)
        await self.plus.uploads[job]["task"]
        self.assertEqual(self.plus.uploads[job]["state"], "done")
        sent = [r for r in self.client.sent if type(r).__name__ == "SendMediaRequest"]
        self.assertEqual(len(sent), 3)
        self.assertEqual(b"".join(b"".join(got[r.media.file.id][i] for i in range(r.media.file.parts)) for r in sent), data)
        self.assertTrue(set(ids) <= {r.media.file.id for r in sent})  # ketgan bo'laklar tashlab yuborilmadi
        self.assertFalse((Path(self.tmp.name) / "account-uploads.json").exists())

    @unittest.skipUnless(shutil.which(os.environ.get("FFMPEG_BIN") or "ffmpeg"), "ffmpeg yo'q")
    async def test_real_ffmpeg_measures_video(self):
        account_upload.probe, account_upload.picture = self.saved
        source = Path(self.tmp.name) / "v.mp4"
        subprocess.run([os.environ.get("FFMPEG_BIN") or "ffmpeg", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc=s=640x360:d=2", "-pix_fmt", "yuv420p", str(source)], check=True, timeout=60)
        info = await account_upload.probe(source)
        self.assertEqual((round(info["seconds"]), info["w"], info["h"], info["audio"]), (2, 640, 360, False))
        small = Path(self.tmp.name) / "t.jpg"
        self.assertTrue(await account_upload.picture(source, small, 320))
        self.assertTrue(small.read_bytes().startswith(b"\xff\xd8\xff"))


for _name in [n for n in dir(Base) if n.startswith("test_")]:
    setattr(UploadTest, _name, None)  # asosiy sinflar o'z faylida ishlaydi
del Base

if __name__ == "__main__":
    unittest.main()
