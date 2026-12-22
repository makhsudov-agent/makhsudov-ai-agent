"""AccountTools: haqiqiy Telethon so'rov turlari, soxta klient (tarmoqsiz)."""
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace as NS

from telethon.tl import types as t

from account_tools import WRITE_ACTIONS, AccountTools, ToolError, call_outcome, presence
from ghost import Ghost

NOW = datetime(2026, 7, 1, 12, 0, tzinfo=timezone.utc)
PEER = t.InputPeerUser(7, 1)


def user(uid=7, **kw):
    return t.User(id=uid, first_name=kw.pop("first_name", "Ali"), access_hash=1, **kw)


def full_user(**kw):
    base = dict(id=7, settings=t.PeerSettings(), notify_settings=t.PeerNotifySettings(), common_chats_count=0,
                phone_calls_available=True, video_calls_available=True, about="Salom")
    return NS(full_user=t.UserFull(**{**base, **kw}))


def message(mid, text="", **kw):
    return NS(**{**dict(id=mid, date=NOW, out=False, raw_text=text, file=None, media=None, noforwards=False, ttl_period=0, sender_id=7,
                        sender=user(), chat=user(), chat_id=7, action=None, get_entities_text=lambda: []), **kw})


class Client:
    def __init__(self):
        self.entity, self.full, self.rows, self.sent, self.asked = user(), full_user(), [], [], None

    async def get_entity(self, peer):
        return self.entity

    async def get_input_entity(self, peer):
        return PEER

    async def __call__(self, request):
        self.sent.append(request)
        name = type(request).__name__
        if name == "GetFullUserRequest":
            return self.full
        if name == "GetSearchCountersRequest":
            return [t.messages.SearchCounter(filter=f, count=i) for i, f in enumerate(request.filters, 1)]
        if name == "GetScheduledHistoryRequest":
            return NS(messages=[NS(id=2, date=NOW, message="keyin", media=None), NS(id=1, date=datetime(2026, 6, 1, tzinfo=timezone.utc), message="avval", media=None)])
        if name == "SearchRequest":
            return NS(messages=self.rows[:request.limit], users=[user()])
        if name == "GetCommonChatsRequest":
            return NS(chats=[t.Chat(id=5, title="Oila", photo=t.ChatPhotoEmpty(), participants_count=3, date=NOW, version=1)])
        return True

    async def iter_messages(self, peer, **kw):
        self.asked = (peer, kw)
        for m in self.rows[:kw.get("limit") or 100]:
            yield m

    async def edit_folder(self, peer, folder):
        self.sent.append(("folder", folder))

    async def send_read_acknowledge(self, peer, **kw):
        self.sent.append(("read", kw))


class AccountToolsTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.client = Client()
        self.ghost = Ghost(self.client, {"GHOST_ARCHIVE_DIR": str(Path(self.tmp.name) / "a")}, 10, Path(self.tmp.name), lambda p: None)
        self.offline = 0

        async def resolve(peer):
            if peer == "yoq":
                raise ValueError("no")
            return PEER

        async def offline():
            self.offline += 1
        self.tools = AccountTools(self.client, self.ghost, resolve_peer=resolve, stay_offline=offline)

    def tearDown(self):
        self.ghost.db.close()
        self.tmp.cleanup()

    async def fails(self, body, status):
        with self.assertRaises(ToolError) as c:
            await self.tools.dispatch(body)
        self.assertEqual(c.exception.status, status)
        return c.exception

    async def test_every_write_needs_confirmation(self):
        for action in WRITE_ACTIONS:
            await self.fails({"action": action, "peer": 7, "msgId": 1}, 403)
            await self.fails({"action": action, "peer": 7, "msgId": 1, "confirm": "true"}, 403)
        self.assertEqual(self.client.sent, [])

    async def test_every_write_builds_a_valid_request(self):
        for action in WRITE_ACTIONS:
            self.client.sent.clear()
            self.assertTrue((await self.tools.dispatch({"action": action, "peer": 7, "msgId": 3, "confirm": True, "phone": "+998901234567", "firstName": "Ali", "note": "test"}))["ok"], action)
            self.assertTrue(self.client.sent, action)
            for request in self.client.sent:
                if not isinstance(request, tuple):
                    self.assertTrue(bytes(request), action)
        self.assertEqual(self.offline, len(WRITE_ACTIONS))

    async def test_mute_and_unmute_times(self):
        await self.tools.dispatch({"action": "mute", "peer": 7, "hours": 8, "confirm": True})
        left = self.client.sent[-1].settings.mute_until - datetime.now(timezone.utc)
        self.assertAlmostEqual(left.total_seconds(), 8 * 3600, delta=30)
        await self.tools.dispatch({"action": "unmute", "peer": 7, "confirm": True})
        self.assertEqual(self.client.sent[-1].settings.mute_until.timestamp(), 0)

    async def test_owner_and_groups_cannot_be_blocked(self):
        self.client.entity = user(10)
        await self.fails({"action": "block", "peer": 10, "confirm": True}, 400)
        self.client.entity = t.Chat(id=5, title="G", photo=t.ChatPhotoEmpty(), participants_count=3, date=NOW, version=1)
        await self.fails({"action": "block", "peer": 5, "confirm": True}, 400)

    async def test_unknown_action_and_peer(self):
        await self.fails({"action": "rm", "peer": 7}, 400)
        await self.fails({"action": "profile"}, 400)
        await self.fails({"action": "profile", "peer": "yoq"}, 404)

    async def test_profile(self):
        self.client.entity = user(username="ali", premium=True, status=t.UserStatusOffline(was_online=NOW))
        self.client.full = full_user(common_chats_count=1, birthday=t.Birthday(day=4, month=3))
        p = (await self.tools.dispatch({"action": "profile", "peer": 7}))["profile"]
        self.assertEqual((p["name"], p["status"], p["last_seen"], p["birthday"], p["can_video"]), ("Ali", "offline", int(NOW.timestamp()), "04.03", True))
        self.assertEqual(p["common"][0]["name"], "Oila")
        self.assertEqual(p["counters"]["photo"], 1)
        self.assertEqual(p["archive"], {"deleted": 0, "edited": 0, "saved": 0})

    async def test_deleted_archive_and_edit_history(self):
        db = self.ghost.db
        for mid, deleted, edits in ((1, 100, 0), (2, None, 1), (3, 200, 0)):
            db.execute("INSERT INTO msg (chat_id,id,sender_id,sender_name,date,text,kind,media_path,edits,deleted_at,private) VALUES (7,?,7,'Ali',50,?,'', '/x',?,?,1)", (mid, f"m{mid}", edits, deleted))
        db.execute("INSERT INTO msg (chat_id,id,date,text,deleted_at) VALUES (8,9,50,'boshqa chat',5)")
        db.execute("INSERT INTO edit VALUES (7,2,60,'eski','yangi')")
        r = await self.tools.dispatch({"action": "archive", "peer": 7, "limit": 1})
        self.assertEqual(([x["msg_id"] for x in r["items"]], r["next"], r["counts"]), ([3], 1, {"deleted": 2, "edited": 1, "saved": 3}))
        self.assertNotIn("media_path", r["items"][0])
        self.assertEqual([x["msg_id"] for x in (await self.tools.dispatch({"action": "archive", "peer": 7, "kind": "edited"}))["items"]], [2])
        self.assertEqual((await self.tools.dispatch({"action": "edits", "peer": 7, "msgId": 2}))["items"], [{"at": 60, "old": "eski", "new": "yangi"}])

    async def test_shared_links_only_http_and_protected_hidden(self):
        found = [(t.MessageEntityUrl(0, 1), "misol.uz"), (t.MessageEntityTextUrl(0, 1, "javascript:alert(1)"), "x"), (t.MessageEntityTextUrl(0, 1, "https://a.uz"), "a")]
        self.client.rows = [message(5, "misol.uz", get_entities_text=lambda: found), message(4, "sir", noforwards=True)]
        r = await self.tools.dispatch({"action": "shared", "peer": 7, "kind": "link", "limit": 2})
        self.assertEqual(r["items"][0]["links"], ["https://misol.uz", "https://a.uz"])
        self.assertEqual((r["items"][1]["text"], r["items"][1]["links"], r["next"]), ("", [], 4))

    async def test_scheduled_sorted(self):
        r = await self.tools.dispatch({"action": "scheduled", "peer": 7})
        self.assertEqual([x["msg_id"] for x in r["items"]], [1, 2])

    async def test_export_oldest_first_and_hides_protected(self):
        self.client.rows = [message(2, "yangi"), message(1, "sir", ttl_period=60)]
        r = await self.tools.dispatch({"action": "export", "peer": 7, "limit": 50})
        self.assertEqual([x["text"] for x in r["items"]], ["[himoyalangan xabar]", "yangi"])
        self.assertFalse(r["truncated"])

    async def test_search(self):
        await self.fails({"action": "search", "query": "a"}, 400)
        self.client.rows = [message(2, "narx qancha")]
        self.assertEqual((await self.tools.dispatch({"action": "search", "query": "narx"}))["items"][0]["chat"], "Ali")

    async def test_search_filters_pagination_and_protected_text(self):
        self.client.rows = [message(2, "visible"), message(1, "secret", noforwards=True)]
        result = await self.tools.dispatch({
            "action": "search", "query": "narx", "kind": "photo", "days": 7,
            "from": "7", "chat": "7", "offset_id": 4, "limit": 2,
        })
        request = self.client.sent[-1]
        self.assertIsInstance(request.filter, t.InputMessagesFilterPhotos)
        self.assertIsNotNone(request.min_date)
        self.assertIsNotNone(request.from_id)
        self.assertEqual(request.offset_id, 4)
        self.assertEqual(result["filters"]["kind"], "photo")
        self.assertEqual(result["items"][1]["text"], "")
        self.assertTrue(result["items"][1]["protected"])

    async def test_who_can_be_called(self):
        self.assertEqual(await self.tools.callable_person(7, True), {"id": 7, "name": "Ali"})
        for entity, full, video in ((user(bot=True), full_user(), False), (user(deleted=True), full_user(), False), (user(), full_user(blocked=True), False),
                                    (user(), full_user(phone_calls_private=True), False), (user(), full_user(phone_calls_available=False), False),
                                    (user(), full_user(video_calls_available=False), True),
                                    (t.Chat(id=5, title="G", photo=t.ChatPhotoEmpty(), participants_count=3, date=NOW, version=1), full_user(), False)):
            self.client.entity, self.client.full = entity, full
            with self.assertRaises(ToolError):
                await self.tools.callable_person(7, video)

    async def test_call_history(self):
        call = lambda **kw: t.MessageActionPhoneCall(call_id=1, **kw)  # noqa: E731
        self.client.rows = [message(9, action=call(duration=65, video=True), out=True, peer_id=t.PeerUser(7)), message(8, peer_id=t.PeerUser(7), action=call(reason=t.PhoneCallDiscardReasonMissed()))]
        rows, next_id = await self.tools.call_history(None, 2, 0, False)
        self.assertEqual([(r["outcome"], r["seconds"], r["video"]) for r in rows], [("done", 65, True), ("missed", 0, False)])
        self.assertEqual(next_id, 8)
        self.assertEqual({(r["peer"], r["name"]) for r in rows}, {(7, "Ali")})
        self.assertIsInstance(self.client.sent[-1].peer, t.InputPeerEmpty)
        self.assertIsNone(self.client.asked)  # SearchGlobal bu filtrni rad etadi

    def test_small_helpers(self):
        self.assertEqual(presence(t.UserStatusRecently()), ("recently", 0))
        self.assertEqual(presence(None), ("hidden", 0))
        self.assertEqual(call_outcome(NS(reason=t.PhoneCallDiscardReasonBusy(), duration=0), True), ("busy", 0))
        self.assertEqual(call_outcome(NS(reason=None, duration=None), True), ("cancelled", 0))


if __name__ == "__main__":
    unittest.main()
