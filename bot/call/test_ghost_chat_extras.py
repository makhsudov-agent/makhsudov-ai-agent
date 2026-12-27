"""Telegram Akkaunt 2.0: dialogs/avatar/read_chat/thumbnail qo'shimchalari uchun testlar."""
import asyncio
import tempfile
import time
import unittest
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace

from ghost import Ghost
from live_actions import LiveActionError
from test_ghost_media import message


class PhotoSize:
    def __init__(self, kind):
        self.type = kind


class ReactionPaid:
    pass


class ChatPhotoEmpty:
    pass


class FakeClient:
    def __init__(self):
        self.rows = []
        self.dialog_rows = []
        self.iter_kwargs = []
        self.download_kwargs = []
        self.profile_calls = 0
        self.asked = []
        self.profile_payload = b"avatar"

    async def get_entity(self, peer):
        return peer

    async def iter_messages(self, entity, limit=20, offset_id=0, **kwargs):
        self.iter_kwargs.append({"limit": limit, "offset_id": offset_id, **kwargs})
        rows = [row for row in self.rows if not offset_id or row.id < offset_id]
        for row in rows[:limit]:
            yield row

    async def iter_dialogs(self, limit=20):
        for row in self.dialog_rows[:limit]:
            yield row

    async def get_input_entity(self, peer):
        return peer

    async def get_messages(self, entity, ids):
        self.asked.append(ids)
        if isinstance(ids, list):
            return [next((row for row in self.rows if row.id == n), None) for n in ids]
        return next((row for row in self.rows if row.id == ids), None)

    async def download_media(self, row, file=None, thumb=None):
        self.download_kwargs.append({"thumb": thumb})
        return b"thumb-bytes" if thumb is not None else row.payload

    async def download_profile_photo(self, entity, file=None, download_big=True):
        self.profile_calls += 1
        return self.profile_payload

    async def get_sender(self):
        return SimpleNamespace(first_name="Ali", last_name="", username="ali", bot=False)


def dialog(dialog_id, name, *, unread=0, photo=None, muted_for=0, pinned=False, archived=False, last=None):
    entity = SimpleNamespace(first_name=name, last_name="", username=name.lower(), bot=False,
                             verified=False, photo=photo)
    settings = SimpleNamespace(mute_until=int(time.time()) + muted_for if muted_for else None)
    return SimpleNamespace(
        id=dialog_id, entity=entity, message=last, unread_count=unread, is_user=True, is_group=False,
        is_channel=False, pinned=pinned, archived=archived, unread_mentions_count=0,
        dialog=SimpleNamespace(notify_settings=settings),
    )


class GhostChatExtrasTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        data = root / "data"
        data.mkdir()
        self.client = FakeClient()
        self.ghost = Ghost(self.client, {"GHOST_ARCHIVE_DIR": str(root / "archive")}, 10, data, lambda payload: None)

    def tearDown(self):
        self.ghost.db.close()
        self.tmp.cleanup()

    def use(self, *rows):
        self.client.rows = list(rows)
        for row in rows:
            row.get_sender = self.client.get_sender

    async def test_read_chat_before_id_pages_older_messages(self):
        self.use(*(message(i, f"m{i}", media=False) for i in (9, 8, 7, 6, 5)))
        first = await self.ghost.read_chat(123, limit=2)
        self.assertEqual([row["msg_id"] for row in first], [9, 8])
        self.assertEqual(self.client.iter_kwargs[-1]["offset_id"], 0)
        older = await self.ghost.read_chat(123, limit=2, before_id=8)
        self.assertEqual([row["msg_id"] for row in older], [7, 6])
        self.assertEqual(self.client.iter_kwargs[-1]["offset_id"], 8)
        for bad in ("abc", None, -5, 0):
            await self.ghost.read_chat(123, limit=2, before_id=bad)
            self.assertEqual(self.client.iter_kwargs[-1]["offset_id"], 0)

    async def test_read_chat_exposes_reactions_edited_forwarded_and_views(self):
        row = message(4, "salom", media=False)
        row.reactions = SimpleNamespace(results=[
            SimpleNamespace(reaction=SimpleNamespace(emoticon="❤️"), count=2, chosen_order=0),
            SimpleNamespace(reaction=ReactionPaid(), count=1, chosen_order=None),
        ])
        row.edit_date = datetime.now(timezone.utc)
        row.edit_hide = False
        row.fwd_from = SimpleNamespace(from_name="Kanal nomi", post_author=None)
        row.views = 1200
        plain = message(3, "oddiy", media=False)
        self.use(row, plain)
        rows = await self.ghost.read_chat(123, limit=10)
        first, second = rows
        self.assertEqual(first["reactions"], [{"e": "❤️", "n": 2, "mine": True}, {"e": "⭐", "n": 1, "mine": False}])
        self.assertTrue(first["edited"])
        self.assertTrue(first["forwarded"])
        self.assertEqual(first["fwd_name"], "Kanal nomi")
        self.assertEqual(first["views"], 1200)
        for key in ("reactions", "edited", "forwarded", "fwd_name", "views"):
            self.assertNotIn(key, second)

    async def test_read_chat_exposes_safe_poll_dto(self):
        answers = [
            SimpleNamespace(text=SimpleNamespace(text="Ha"), option=b"\x01"),
            SimpleNamespace(text=SimpleNamespace(text="Yo'q"), option=b"\x02"),
        ]
        poll = SimpleNamespace(
            id=44, question=SimpleNamespace(text="Savol"), answers=answers, closed=False,
            multiple_choice=False, quiz=False, creator=True, revoting_disabled=False,
        )
        results = SimpleNamespace(
            results=[SimpleNamespace(option=b"\x01", voters=2, chosen=True, correct=False)],
            total_voters=2, can_view_stats=True,
        )
        media = SimpleNamespace(poll=poll, results=results)
        row = message(6, "Savol", media=False)
        row.poll = media
        row.media = media
        self.use(row)
        rows = await self.ghost.read_chat(123, limit=10)
        dto = rows[0]["poll"]
        self.assertEqual(dto["question"], "Savol")
        self.assertEqual(dto["answers"][0]["text"], "Ha")
        self.assertEqual(dto["answers"][0]["voters"], 2)
        self.assertTrue(dto["answers"][0]["chosen"])
        self.assertNotIn("option", dto["answers"][0])
        row.noforwards = True
        rows = await self.ghost.read_chat(123, limit=10)
        self.assertEqual(rows[0]["poll"], {"protected": True})

    async def test_hidden_edit_is_not_marked_edited(self):
        row = message(5, "bot tugmasi", media=False)
        row.edit_date = datetime.now(timezone.utc)
        row.edit_hide = True
        self.use(row)
        rows = await self.ghost.read_chat(123)
        self.assertNotIn("edited", rows[0])

    async def test_thumbnail_download_uses_preview_size(self):
        row = message(7, "rasm", payload=b"full-image")
        row.photo = SimpleNamespace(sizes=[PhotoSize("s"), PhotoSize("m"), PhotoSize("y")])
        self.use(row)
        result = await self.ghost.download_media(123, 7, thumb=True)
        self.assertEqual(result["name"], "thumb-7.jpg")
        self.assertEqual(result["mime"], "image/jpeg")
        self.assertEqual(result["data"], b"thumb-bytes")
        self.assertEqual(self.client.download_kwargs[-1]["thumb"].type, "m")

    async def test_thumbnails_are_batched_and_kept_on_disk(self):
        rows = [message(n, "rasm", payload=b"x") for n in (21, 22, 23)]
        for row in rows:
            row.photo = SimpleNamespace(sizes=[PhotoSize("m")])
        self.client.rows = rows
        got = await asyncio.gather(*(self.ghost.download_media("123", n, thumb=True) for n in (21, 22, 23)))
        self.assertEqual([x["data"] for x in got], [b"thumb-bytes"] * 3)
        self.assertEqual([sorted(x) for x in self.client.asked], [[21, 22, 23]])
        await self.ghost.download_media("123", 22, thumb=True)
        self.assertEqual((len(self.client.asked), len(self.client.download_kwargs)), (1, 3))

    async def test_thumbnail_refuses_protected_and_missing_preview(self):
        secret = message(8, "maxfiy")
        secret.photo = SimpleNamespace(sizes=[PhotoSize("m")])
        secret.noforwards = True
        self.use(secret)
        with self.assertRaises(LiveActionError) as ctx:
            await self.ghost.download_media(123, 8, thumb=True)
        self.assertEqual(ctx.exception.kind, "privacy")
        self.assertEqual(self.client.download_kwargs, [])
        bare = message(9, "fayl", name="doc.pdf", mime="application/pdf")
        self.use(bare)
        with self.assertRaises(LiveActionError) as ctx:
            await self.ghost.download_media(123, 9, thumb=True)
        self.assertEqual(ctx.exception.kind, "media")
        self.assertEqual(self.client.download_kwargs, [])

    async def test_avatar_is_cached_and_size_limited(self):
        first = await self.ghost.avatar("42")
        second = await self.ghost.avatar(42)
        self.assertEqual(first, b"avatar")
        self.assertEqual(second, b"avatar")
        self.assertEqual(self.client.profile_calls, 1)
        self.client.profile_payload = b"x" * (512 * 1024 + 1)
        self.assertIsNone(await self.ghost.avatar(77))

    async def test_calls_are_described_instead_of_an_empty_bubble(self):
        from telethon.tl import types as t
        rows = [message(3, "", media=False), message(2, "", media=False), message(1, "salom")]
        rows[0].action = t.MessageActionPhoneCall(call_id=1, video=True, duration=18)
        rows[0].out = True
        rows[1].action = t.MessageActionContactSignUp()
        self.client.rows = rows
        items = await self.ghost.read_chat(7, 10)
        self.assertEqual(items[0]["call"], {"video": True, "outcome": "done", "seconds": 18})
        self.assertEqual([i["kind"] for i in items], ["video qo'ng'iroq", "xizmat xabari", "rasm"])
        self.client.dialog_rows = [dialog(7, "Ali", last=rows[0])]
        self.assertEqual((await self.ghost.dialogs())[0]["last_kind"], "video qo'ng'iroq")

    async def test_dialogs_report_photo_mute_pin_and_archive(self):
        last = message(1, "oxirgi xabar", media=False)
        last.out = True
        self.client.dialog_rows = [
            dialog(1, "Ali", unread=3, photo=SimpleNamespace(), muted_for=3600, pinned=True, last=last),
            dialog(2, "Vali", photo=ChatPhotoEmpty(), archived=True),
        ]
        rows = await self.ghost.dialogs(limit=10)
        ali, vali = rows
        self.assertTrue(ali["has_photo"])
        self.assertTrue(ali["muted"])
        self.assertTrue(ali["pinned"])
        self.assertTrue(ali["last_out"])
        self.assertEqual(ali["last"], "oxirgi xabar")
        self.assertEqual(ali["unread"], 3)
        self.assertFalse(vali["has_photo"])
        self.assertFalse(vali["muted"])
        self.assertTrue(vali["archived"])
        self.assertEqual(vali["last"], "")


if __name__ == "__main__":
    unittest.main()
