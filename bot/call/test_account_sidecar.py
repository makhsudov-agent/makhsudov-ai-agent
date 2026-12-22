import base64
import unittest
from types import SimpleNamespace as NS

from account_sidecar import ChatAccountService
from account_tools import ToolError


class Client:
    def __init__(self, connected=True):
        self.connected = connected

    def is_connected(self):
        return self.connected


class Ghost:
    def __init__(self):
        self.calls = []

    async def dialogs(self, limit=20):
        self.calls.append(("dialogs", limit))
        return [{"id": 7, "name": "Ali"}]

    async def read_chat(self, peer, limit=20, query="", before_id=0):
        self.calls.append(("read", peer, limit, query, before_id))
        return [{"msg_id": 9, "text": "salom"}]

    def recent(self, since=0, limit=50, include_deleted=False):
        self.calls.append(("recent", since, limit, include_deleted))
        return [{"msg_id": 10}]

    async def download_media(self, peer, msg_id, thumb=False):
        self.calls.append(("media", peer, msg_id, thumb))
        return {"data": b"image", "mime": "image/jpeg", "name": "a.jpg"}

    async def avatar(self, peer):
        self.calls.append(("avatar", peer))
        return b"avatar"


class Live:
    def __init__(self):
        self.bodies = []

    async def dispatch(self, body):
        self.bodies.append(body)
        return {"ok": True, "action": body.get("action")}


class Tools:
    def __init__(self):
        self.bodies = []

    async def dispatch(self, body):
        self.bodies.append(body)
        return {"ok": True, "action": body.get("action")}


class AccountSidecarServiceTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.ghost = Ghost()
        self.live = Live()
        self.tools = Tools()
        self.service = ChatAccountService(
            Client(), self.ghost, self.tools, self.live,
            account_id="acc-test", me=NS(first_name="Ali", last_name="Vali", username="ali"), authorized=True,
        )

    async def test_identity_health_and_isolation(self):
        health = await self.service.health()
        self.assertTrue(health["ok"])
        self.assertEqual(health["account"]["id"], "acc-test")
        self.assertEqual(health["account"]["name"], "Ali Vali")
        self.assertFalse(health["in_call"])

    async def test_dispatch_routes_account_scoped_chat_operations(self):
        dialogs = await self.service.dispatch("/dialogs", {"limit": 3})
        self.assertEqual(dialogs["dialogs"][0]["id"], 7)
        read = await self.service.dispatch("/read", {"peer": 7, "limit": 4, "query": "salom", "beforeId": 12})
        self.assertEqual(read["messages"][0]["msg_id"], 9)
        inbox = await self.service.dispatch("/inbox", {"since": 2, "limit": 5})
        self.assertEqual(inbox["count"], 1)
        await self.service.dispatch("/send", {"peer": 7, "text": "salom", "replyTo": 9})
        self.assertEqual(self.live.bodies[-1]["replyTo"], 9)
        await self.service.dispatch("/edit", {"peer": 7, "id": 9, "text": "yangi"})
        self.assertEqual(self.live.bodies[-1]["action"], "edit")
        await self.service.dispatch("/tools", {"action": "profile", "peer": 7})
        self.assertEqual(self.tools.bodies[-1]["action"], "profile")

    async def test_media_is_returned_as_data_url_not_archive_path(self):
        media = await self.service.dispatch("/media", {"peer": 7, "msgId": 9})
        self.assertEqual(base64.b64decode(media["dataUrl"].split(",", 1)[1]), b"image")
        self.assertNotIn("media_path", media)
        avatar = await self.service.dispatch("/avatar", {"peer": 7})
        self.assertTrue(avatar["dataUrl"].startswith("data:image/jpeg;base64,"))

    async def test_unknown_route_fails_closed(self):
        with self.assertRaises(ToolError):
            await self.service.dispatch("/call", {"user_id": 7})


if __name__ == "__main__":
    unittest.main()
