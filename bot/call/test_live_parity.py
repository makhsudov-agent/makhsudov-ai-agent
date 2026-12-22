import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace as NS

from telethon.tl import types as t
from telethon.tl.functions import channels, messages

from live_actions import LiveActionError, LiveActions


PEER = t.InputPeerUser(7, 1)


def poll_message(*, out=True, closed=False, multiple=False, creator=True):
    poll = t.Poll(
        id=91, question=t.TextWithEntities(text="Ha yoki yo'q?", entities=[]),
        answers=[
            t.PollAnswer(text=t.TextWithEntities(text="Ha", entities=[]), option=b"\x01"),
            t.PollAnswer(text=t.TextWithEntities(text="Yo'q", entities=[]), option=b"\x02"),
        ],
        hash=123456, closed=closed, multiple_choice=multiple, creator=creator,
    )
    results = t.PollResults(
        results=[t.PollAnswerVoters(option=b"\x01", chosen=True, voters=2)],
        total_voters=2, can_view_stats=True,
    )
    media = t.MessageMediaPoll(poll=poll, results=results)
    return NS(id=7, out=out, poll=media, media=media, noforwards=False, ttl_period=0)


class Client:
    def __init__(self, message):
        self.message = message
        self.requests = []

    async def get_input_entity(self, peer):
        return PEER

    async def get_messages(self, entity, ids):
        return self.message if ids == self.message.id else None

    async def __call__(self, request):
        self.requests.append(request)
        if isinstance(request, messages.ExportChatInviteRequest):
            return NS(link="https://t.me/+exampleInvite")
        return NS()


class Channel:
    def __init__(self, channel_id=9):
        self.id = channel_id


class ChatClient(Client):
    def __init__(self):
        super().__init__(poll_message())
        self.entity = Channel()
        self.admin_calls = []
        self.permission_calls = []

    async def get_input_entity(self, peer):
        if str(peer) == "99":
            return t.InputChannel(9, 1)
        return t.InputUser(7, 1)

    async def get_entity(self, peer):
        return self.entity

    async def edit_admin(self, entity, user, **kwargs):
        self.admin_calls.append((entity, user, kwargs))

    async def edit_permissions(self, entity, user, **kwargs):
        self.permission_calls.append((entity, user, kwargs))


class LiveParityTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.relay = Path(self.tmp.name) / "relay"
        self.relay.mkdir()
        self.message = poll_message()
        self.client = Client(self.message)
        self.actions = LiveActions(self.client, self.relay)

    def tearDown(self):
        self.tmp.cleanup()

    async def test_poll_vote_uses_real_answer_option(self):
        result = await self.actions.dispatch({"action": "poll_vote", "peer": 7, "msgId": 7, "options": [1]})
        self.assertEqual(result["options"], [1])
        request = self.client.requests[-1]
        self.assertIsInstance(request, messages.SendVoteRequest)
        self.assertEqual(request.options, [b"\x02"])
        bytes(request)

    async def test_poll_vote_rejects_invalid_or_multiple_single_choice(self):
        for options in ([4], [0, 1], [0, 0]):
            with self.assertRaises(LiveActionError):
                await self.actions.dispatch({"action": "poll_vote", "peer": 7, "msgId": 7, "options": options})
        self.assertFalse(self.client.requests)
        self.message.poll.poll.closed = True
        with self.assertRaises(LiveActionError) as ctx:
            await self.actions.dispatch({"action": "poll_vote", "peer": 7, "msgId": 7, "options": [0]})
        self.assertEqual(ctx.exception.kind, "poll_closed")

    async def test_poll_stop_closes_a_copy_and_requires_ownership(self):
        original = self.message.poll.poll
        result = await self.actions.dispatch({"action": "poll_stop", "peer": 7, "msgId": 7})
        self.assertTrue(result["closed"])
        request = self.client.requests[-1]
        self.assertIsInstance(request, messages.EditMessageRequest)
        self.assertTrue(request.media.poll.closed)
        self.assertFalse(original.closed, "original poll object o'zgarmasligi kerak")
        bytes(request)
        self.message.out = False
        with self.assertRaises(LiveActionError) as ctx:
            await self.actions.dispatch({"action": "poll_stop", "peer": 7, "msgId": 7})
        self.assertEqual(ctx.exception.kind, "ownership")

    async def test_invite_link_and_revoke_requests(self):
        result = await self.actions.dispatch({
            "action": "invite_link", "peer": 7, "expireDays": 7,
            "usageLimit": 5, "requestNeeded": True, "title": "Test",
        })
        self.assertEqual(result["link"], "https://t.me/+exampleInvite")
        request = self.client.requests[-1]
        self.assertIsInstance(request, messages.ExportChatInviteRequest)
        self.assertEqual(request.usage_limit, 5)
        self.assertTrue(request.request_needed)
        self.assertIsNotNone(request.expire_date)
        bytes(request)
        with self.assertRaises(LiveActionError):
            await self.actions.dispatch({"action": "invite_revoke", "peer": 7, "link": "https://evil.example/x"})
        await self.actions.dispatch({"action": "invite_revoke", "peer": 7, "link": "https://t.me/+exampleInvite"})
        revoke = self.client.requests[-1]
        self.assertIsInstance(revoke, messages.EditExportedChatInviteRequest)
        self.assertTrue(revoke.revoked)
        bytes(revoke)

    async def test_chat_invite_admin_ban_and_unban(self):
        client = ChatClient()
        actions = LiveActions(client, self.relay)
        await actions.dispatch({"action": "chat_invite", "peer": 99, "user": 7})
        invite = client.requests[-1]
        self.assertIsInstance(invite, channels.InviteToChannelRequest)
        bytes(invite)
        await actions.dispatch({"action": "chat_admin", "peer": 99, "user": 7, "adminRights": "change_info,ban_users", "rank": "Moderator"})
        _entity, _user, kwargs = client.admin_calls[-1]
        self.assertTrue(kwargs["change_info"])
        self.assertTrue(kwargs["ban_users"])
        self.assertEqual(kwargs["title"], "Moderator")
        await actions.dispatch({"action": "chat_admin", "peer": 99, "user": 7, "revoke": True})
        self.assertFalse(client.admin_calls[-1][2]["is_admin"])
        with self.assertRaises(LiveActionError):
            await actions.dispatch({"action": "chat_admin", "peer": 99, "user": 7, "adminRights": "not_a_right"})
        await actions.dispatch({"action": "chat_ban", "peer": 99, "user": 7, "banDays": 2})
        self.assertFalse(client.permission_calls[-1][2]["view_messages"])
        self.assertIsNotNone(client.permission_calls[-1][2]["until_date"])
        await actions.dispatch({"action": "chat_unban", "peer": 99, "user": 7})
        self.assertIsNone(client.permission_calls[-1][2]["until_date"])


if __name__ == "__main__":
    unittest.main()
