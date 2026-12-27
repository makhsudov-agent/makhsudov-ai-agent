import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace

from ghost import Ghost, MAX_CHAT_MEDIA_BYTES
from live_actions import LiveActionError


def message(message_id=1, text="hello", *, media=True, name="photo.jpg", mime="image/jpeg", size=123, payload=b"image"):
    media_value = SimpleNamespace(ttl_seconds=None) if media else None
    file = SimpleNamespace(name=name, mime_type=mime, size=size) if media else None
    return SimpleNamespace(
        id=message_id, out=False, sender_id=55, date=datetime.now(timezone.utc), raw_text=text,
        media=media_value, file=file, photo=media_value if mime.startswith("image/") else None,
        voice=media_value if mime.startswith("audio/") else None,
        video_note=None, video=media_value if mime.startswith("video/") else None,
        audio=media_value if mime.startswith("audio/") else None,
        document=media_value if not (mime.startswith("image/") or mime.startswith("video/") or mime.startswith("audio/")) else None,
        gif=None, sticker=None, geo=None, contact=None, poll=None,
        ttl_period=0, noforwards=False, pinned=False, from_scheduled=False,
        reply_to=None, reply_to_msg_id=None, payload=payload,
    )


class FakeClient:
    def __init__(self, rows):
        self.rows = rows
        self.download_calls = 0
        self.read_calls = 0

    async def get_entity(self, peer):
        return peer

    async def iter_messages(self, entity, limit=20):
        for row in self.rows[:limit]:
            yield row

    async def get_messages(self, entity, ids):
        return next((row for row in self.rows if row.id == ids), None)

    async def download_media(self, row, file=None):
        self.download_calls += 1
        return row.payload

    async def get_sender(self):
        return SimpleNamespace(first_name="Ali", last_name="", username="ali", bot=False)


class GhostMediaTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        self.data = root / "data"
        self.data.mkdir()
        self.client = FakeClient([])
        self.ghost = Ghost(self.client, {"GHOST_ARCHIVE_DIR": str(root / "archive")}, 10, self.data, lambda payload: None)

    def tearDown(self):
        self.ghost.db.close()
        self.tmp.cleanup()

    def use(self, *rows):
        self.client.rows = list(rows)
        for row in rows:
            row.get_sender = self.client.get_sender

    async def test_read_chat_exposes_safe_media_reply_metadata_and_query(self):
        first = message(1, "hello", media=False)
        second = message(2, "photo caption", name="photo.jpg", mime="image/jpeg")
        second.reply_to = first
        second.reply_to_msg_id = 1
        self.use(first, second)
        rows = await self.ghost.read_chat(123, limit=60)
        self.assertEqual(len(rows), 2)
        media_row = rows[1]
        self.assertTrue(media_row["has_media"])
        self.assertEqual(media_row["mime"], "image/jpeg")
        self.assertEqual(media_row["file_name"], "photo.jpg")
        self.assertEqual(media_row["reply_to"], 1)
        self.assertEqual(media_row["reply_text"], "hello")
        self.assertNotIn("file", media_row)
        self.assertNotIn("media_path", media_row)
        filtered = await self.ghost.read_chat(123, query="photo")
        self.assertEqual([row["msg_id"] for row in filtered], [2])

    async def test_download_media_returns_bytes_and_does_not_mark_read(self):
        row = message(2, "voice", name="voice.ogg", mime="audio/ogg", payload=b"ogg-data")
        self.use(row)
        result = await self.ghost.download_media(123, 2)
        self.assertEqual(result["data"], b"ogg-data")
        self.assertEqual(result["name"], "voice.ogg")
        self.assertEqual(result["mime"], "audio/ogg")
        self.assertEqual(self.client.download_calls, 1)
        self.assertEqual(self.client.read_calls, 0)

    async def test_download_media_refuses_protected_media(self):
        for mutate in (
            lambda row: setattr(row, "noforwards", True),
            lambda row: setattr(row, "view_once", True),
            lambda row: setattr(row, "ttl_period", 30),
            lambda row: setattr(row, "media", type("MessageMediaStory", (), {})()),
        ):
            row = message(2, "secret")
            mutate(row)
            self.use(row)
            with self.assertRaises(LiveActionError) as ctx:
                await self.ghost.download_media(123, 2)
            self.assertEqual(ctx.exception.kind, "privacy")
            self.assertEqual(self.client.download_calls, 0)

    async def test_download_media_validates_size_and_media_presence(self):
        large = message(2, "large", size=MAX_CHAT_MEDIA_BYTES + 1)
        self.use(large)
        with self.assertRaises(LiveActionError) as ctx:
            await self.ghost.download_media(123, 2)
        self.assertEqual(ctx.exception.kind, "file")
        self.assertEqual(self.client.download_calls, 0)
        text = message(3, "text only", media=False)
        self.use(text)
        with self.assertRaises(LiveActionError) as ctx:
            await self.ghost.download_media(123, 3)
        self.assertEqual(ctx.exception.kind, "media")

    async def test_automatic_download_never_persists_protected_media(self):
        for mutate in (
            lambda row: setattr(row, "noforwards", True),
            lambda row: setattr(row, "view_once", True),
            lambda row: setattr(row, "ttl_period", 30),
            lambda row: setattr(row, "media", type("MessageMediaStory", (), {})()),
        ):
            row = message(9, "secret")
            row.chat_id = 123
            mutate(row)
            self.use(row)
            self.client.download_calls = 0
            self.assertEqual(await self.ghost._download(row, self.ghost.cfg(), 30), "")
            self.assertEqual(self.client.download_calls, 0)

    async def test_automatic_download_enforces_actual_size_for_unknown_declared_size(self):
        row = message(10, "unknown", size=0, payload=b"x" * (1024 * 1024 + 1))
        row.chat_id = 123
        self.use(row)
        cfg = dict(self.ghost.cfg(), max_mb=1)
        self.assertEqual(await self.ghost._download(row, cfg, 0), "")
        files = [p for p in (Path(self.tmp.name) / "archive" / "media").rglob("*") if p.is_file()]
        self.assertEqual(files, [], "oversized partial automatic download cleaned")


if __name__ == "__main__":
    unittest.main()
