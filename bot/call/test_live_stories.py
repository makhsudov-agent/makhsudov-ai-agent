import importlib.util
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace

from live_actions import LiveActionError, LiveActions


TELETHON = importlib.util.find_spec("telethon") is not None
if TELETHON:
    from telethon.tl import types


class StoryClient:
    def __init__(self):
        self.calls = []
        self.story = SimpleNamespace(
            id=7, caption="salom", date=datetime.now(timezone.utc),
            expire_date=datetime.now(timezone.utc), out=True, pinned=False,
            noforwards=False, media=SimpleNamespace(), views=types.StoryViews(views_count=3),
            privacy=[types.PrivacyValueAllowAll()],
        ) if TELETHON else SimpleNamespace()

    async def get_input_entity(self, peer):
        return peer

    async def upload_file(self, path):
        return types.InputFile(id=1, parts=1, name=Path(path).name, md5_checksum="")

    async def __call__(self, request):
        self.calls.append(request)
        name = type(request).__name__
        if name == "GetPeerStoriesRequest":
            return SimpleNamespace(stories=[self.story])
        if name == "GetStoriesViewsRequest":
            return [SimpleNamespace(user_id=42, date=datetime.now(timezone.utc), blocked=False, reaction=types.ReactionEmoji(emoticon="👍"))]
        return SimpleNamespace()


@unittest.skipUnless(TELETHON, "Telethon optional sidecar dependency")
class LiveStoriesTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.relay = Path(self.tmp.name)
        self.file = self.relay / "story.jpg"
        self.file.write_bytes(b"image")
        self.client = StoryClient()
        self.actions = LiveActions(self.client, self.relay)

    def tearDown(self):
        self.tmp.cleanup()

    async def test_story_crud_views_and_reaction(self):
        listed = await self.actions.dispatch({"action": "stories", "peer": "me"})
        self.assertEqual(listed["stories"][0]["id"], 7)
        views = await self.actions.dispatch({"action": "story_views", "storyId": 7})
        self.assertEqual(views["views"][0]["user_id"], 42)
        await self.actions.dispatch({"action": "story_send", "file": str(self.file), "caption": "yangi"})
        await self.actions.dispatch({"action": "story_edit", "storyId": 7, "caption": "tahrir"})
        await self.actions.dispatch({"action": "story_delete", "storyId": 7})
        await self.actions.dispatch({"action": "story_reaction", "peer": 42, "storyId": 7, "reaction": "👍"})
        names = [type(call).__name__ for call in self.client.calls]
        for expected in ["SendStoryRequest", "EditStoryRequest", "DeleteStoriesRequest", "SendReactionRequest"]:
            self.assertIn(expected, names)

    async def test_repost_and_noforwards_guard(self):
        result = await self.actions.dispatch({"action": "story_repost", "fromPeer": 42, "storyId": 7})
        self.assertTrue(result["repost"])
        self.client.story.privacy = [types.PrivacyValueAllowContacts()]
        with self.assertRaises(LiveActionError) as ctx:
            await self.actions.dispatch({"action": "story_repost", "fromPeer": 42, "storyId": 7, "privacy": "all"})
        self.assertEqual(ctx.exception.kind, "privacy")
        self.client.story.privacy = [types.PrivacyValueAllowAll()]
        self.client.story.noforwards = True
        with self.assertRaises(LiveActionError) as ctx:
            await self.actions.dispatch({"action": "story_repost", "fromPeer": 42, "storyId": 7})
        self.assertEqual(ctx.exception.kind, "privacy")


if __name__ == "__main__":
    unittest.main()
