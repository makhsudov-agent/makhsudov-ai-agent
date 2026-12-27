"""Media keshi, umumiy qidiruv, ko'p suhbatga forward va Telegram sozlamalari: tarmoqsiz, haqiqiy TL turlari bilan."""
import asyncio
import os
import unittest
from datetime import timedelta
from pathlib import Path
from types import SimpleNamespace

from telethon.tl import types as t

import account_viewer
import transfer
from account_settings import hide_phone, privacy_value
from message_extras import message_extras, waveform
from test_transfer import fake_lines
from test_account_plus import C, CHANNEL, G, GROUP, ME, NOW, USER, PlusTest as Base, document, msg

DATA = bytes(range(256)) * 8192  # 2 MB


def media(number=5, mime="video/mp4", size=len(DATA), **kw):
    video = t.DocumentAttributeVideo(duration=3.5, w=640, h=360)
    return msg(number, media=t.MessageMediaDocument(document=document(300 + number, video, t.DocumentAttributeFilename("a.mp4"), mime=mime, size=size)), **kw)


class ViewerTest(Base):
    def setUp(self):
        super().setUp()
        self.old = os.environ.pop("ACCOUNT_RELAY_DIR", None)
        self.offsets, self.breaks = [], 0

        async def get_file(r):
            self.offsets.append(r.offset)
            if self.breaks and r.offset >= transfer.DOWN:
                self.breaks -= 1
                raise ConnectionError("uzildi")
            return t.upload.File(type=t.storage.FileUnknown(), mtime=0, bytes=DATA[r.offset:r.offset + r.limit])

        self.files = {"GetFile": get_file}
        self.addCleanup(fake_lines(self.files))
        self.addCleanup(setattr, transfer, "TRIES", transfer.TRIES)
        transfer.TRIES = 1

        async def get_me():
            return ME

        async def notify(peer):
            return peer

        self.client._get_input_notify = notify
        self.client.get_me = get_me
        self.client.session = SimpleNamespace(dc_id=2)
        self.sleep, account_viewer.asyncio.sleep = asyncio.sleep, self._fast

    async def _fast(self, _seconds):
        await self.sleep(0)

    def tearDown(self):
        account_viewer.asyncio.sleep = self.sleep
        if self.old is not None:
            os.environ["ACCOUNT_RELAY_DIR"] = self.old
        super().tearDown()

    async def wait(self, key):
        await self.plus.jobs[key]["task"]
        return await self.ask("media_open", key=key, msgId=5)

    async def test_media_download_resume_and_cache(self):
        self.client.rows = {5: media()}
        self.breaks = 1
        first = await self.ask("media_open", msgId=5)
        self.assertEqual((first["size"], first["done"], first["mime"]), (len(DATA), False, "video/mp4"))
        done = await self.wait(first["key"])
        self.assertTrue(done["done"])
        self.assertEqual(sorted(self.offsets), [0, 1048576, 1048576])  # uzilgan joyidan davom etdi
        file = Path(self.tmp.name) / "tmp" / "account-media" / f"{first['key']}.bin"
        self.assertEqual(file.read_bytes(), DATA)
        again = await self.ask("media_open", msgId=5)
        self.assertEqual((again["done"], len(self.offsets)), (True, 3))  # keshdan
        info = await self.ask("cache_info")
        self.assertEqual((info["kinds"]["video"], info["count"]), (len(DATA), 1))
        self.assertEqual((await self.ask("cache_clear"))["freed"], len(DATA))
        self.assertFalse(file.exists())
        self.assertNotIn(self.tmp.name, str(done))  # yo'l UI ga chiqmaydi

    async def test_media_error_is_reported_and_stop_cancels(self):
        self.client.rows = {5: media()}
        self.breaks = 9
        key = (await self.ask("media_open", msgId=5))["key"]
        failed = await self.wait(key)
        self.assertIn("Yuklab", failed["error"])
        self.breaks = 0
        self.assertTrue((await self.ask("media_open", msgId=5))["active"])
        self.assertTrue((await self.ask("media_stop", key=key))["stopped"])
        self.assertFalse((await self.ask("media_stop", key="../x"))["stopped"])

    async def test_stream_cannot_exceed_declared_size(self):
        self.client.rows = {5: media(size=10)}
        first = await self.ask("media_open", msgId=5)
        key = first["key"]
        await self.plus.jobs[key]["task"]
        self.assertIn("declared size", self.plus.jobs[key]["error"])
        folder = Path(self.tmp.name) / "tmp" / "account-media"
        self.assertFalse((folder / f"{key}.bin").exists(), "oversized partial cache removed")

    async def test_protected_media_never_reaches_the_cache(self):
        secret = media()
        secret.media.ttl_seconds = 10
        self.client.rows = {5: secret, 6: media(6, noforwards=True), 7: msg(7)}
        await self.refused("Himoyalangan", "media_open", msgId=5)
        await self.refused("Himoyalangan", "media_open", msgId=6)
        await self.refused("media yo'q", "media_open", msgId=7)
        self.assertFalse(list((Path(self.tmp.name) / "tmp").rglob("*.bin")))

    def test_metadata(self):
        self.assertEqual(message_extras(media())["av"], {"kind": "video", "dur": 3.5, "w": 640, "h": 360})
        values = [i % 32 for i in range(100)]
        packed = sum(v << (i * 5) for i, v in enumerate(values)).to_bytes(63, "little")
        self.assertEqual(waveform(packed), values)
        voice = msg(1, media=t.MessageMediaDocument(document=document(1, t.DocumentAttributeAudio(4, voice=True, waveform=packed), mime="audio/ogg")))
        self.assertEqual((message_extras(voice)["av"]["kind"], message_extras(voice)["av"]["wave"]), ("voice", values))
        song = msg(1, media=t.MessageMediaDocument(document=document(1, t.DocumentAttributeAudio(200, title="Qo'shiq", performer="Kim"), mime="audio/mpeg")))
        self.assertEqual(message_extras(song)["av"], {"kind": "music", "dur": 200.0, "title": "Qo'shiq", "performer": "Kim"})

    async def test_forward_to_many(self):
        self.client.rows = {5: msg(5), 6: msg(6), 8: msg(8, noforwards=True)}
        out = await self.ask("forward_to", msgIds=[5, 6], peers=[str(G), str(C), str(G), "999"], dropAuthor=True, dropCaptions=True, silent=True)
        self.assertEqual((out["sent"], [f["peer"] for f in out["failed"]]), ([str(G), str(C)], ["999"]))
        self.assertEqual((self.last.id, self.last.drop_author, self.last.drop_media_captions, self.last.silent), ([5, 6], True, True, True))
        await self.refused("Himoyalangan", "forward_to", msgIds=[8], peers=[str(G)])
        await self.refused("topilmadi", "forward_to", msgIds=[5, 77], peers=[str(G)])
        await self.refused("suhbat tanlang", "forward_to", msgIds=[5], peers=[])
        await self.refused("10 tagacha", "forward_to", msgIds=[5], peers=[str(i) for i in range(1, 12)])

    async def test_search_everywhere(self):
        row = t.Message(id=3, peer_id=t.PeerChannel(60), date=NOW, message="narx 5", from_id=t.PeerUser(7))
        hidden = t.Message(id=4, peer_id=t.PeerChannel(60), date=NOW, message="sir", noforwards=True)
        self.client.answers["SearchGlobal"] = t.messages.MessagesSlice(count=9, messages=[row, hidden], topics=[], chats=[CHANNEL], users=[USER])
        out = await self.ask("search_all", None, query="narx")
        self.assertEqual((out["count"], out["items"][0]["peer"], out["items"][0]["chat"]["name"], out["items"][0]["from"]), (9, str(C), "Kanal", "Ali"))
        self.assertEqual(out["items"][1]["text"], "")
        await self.refused("kamida", "search_all", None, query="a")

    # ---------- sozlamalar ----------
    async def test_settings_overview(self):
        full = t.UserFull(id=1, settings=t.PeerSettings(), notify_settings=t.PeerNotifySettings(), common_chats_count=0, about="salom", birthday=t.Birthday(5, 6))
        me = t.User(id=1, first_name="Men", access_hash=1, is_self=True, phone="998901234567")
        self.client.answers.update({
            "GetFullUser": t.users.UserFull(full, [], [me]), "GetAccountTTL": t.AccountDaysTTL(180), "GetDefaultHistoryTTL": t.DefaultHistoryTTL(86400),
            "GetPassword": lambda r: 1 / 0, "GetNotifySettings": t.PeerNotifySettings(mute_until=NOW + timedelta(days=9999), show_previews=False),
            "GetAuthorizations": t.account.Authorizations(180, [])})
        out = await self.ask("settings_get", None)
        self.assertEqual((out["profile"]["phone"], out["profile"]["birthday"], out["account_days"], out["default_ttl"]), ("+998 ••• •• 67", {"d": 5, "m": 6, "y": 0}, 180, 86400))
        self.assertIsNone(out["password"])  # bitta bo'lim xatosi qolganini to'xtatmaydi
        self.assertEqual(out["notify"]["users"], {"on": False, "preview": False})
        self.assertEqual(hide_phone(None), "")

    async def test_privacy_keeps_exceptions(self):
        rules = t.account.PrivacyRules([t.PrivacyValueAllowUsers([7]), t.PrivacyValueAllowAll()], [], [USER])
        self.client.answers.update({"GetPrivacy": rules, "SetPrivacy": rules})
        got = await self.ask("privacy_get", None)
        self.assertEqual((len(got["rules"]), got["rules"]["calls"]), (11, {"value": "everybody", "allow": 1, "deny": 0}))
        await self.ask("privacy_set", None, key="last_seen", value="contacts")
        self.assertEqual([type(r).__name__ for r in self.last.rules], ["InputPrivacyValueAllowUsers", "InputPrivacyValueAllowContacts", "InputPrivacyValueDisallowAll"])
        await self.refused("Kontaktlar", "privacy_set", None, key="phone_find", value="nobody")
        await self.refused("noto'g'ri", "privacy_set", None, key="x", value="nobody")
        self.assertEqual(privacy_value([])["value"], "nobody")

    async def test_sessions_never_end_the_current_one(self):
        def auth(number, current=False):
            return t.Authorization(hash=number, device_model="PC", platform="Windows", system_version="11", api_id=1, app_name="App", app_version="1",
                                   date_created=NOW, date_active=NOW, ip="1.1.1.1", country="UZ", region="", current=current)
        self.client.answers["GetAuthorizations"] = t.account.Authorizations(180, [auth(55), auth(0, True)])
        out = await self.ask("sessions", None)
        self.assertEqual([(r["id"], r["current"]) for r in out["items"]], [("0", True), ("55", False)])
        self.assertNotIn("1.1.1.1", str(out))
        await self.refused("o'z seansini", "session_end", None, session="0")
        await self.refused("ro'yxatda yo'q", "session_end", None, session="9")
        await self.ask("session_end", None, session="55")
        self.assertEqual((type(self.last).__name__, self.last.hash), ("ResetAuthorizationRequest", 55))

    async def test_profile_photo_only_from_the_relay_folder(self):
        relay = Path(self.tmp.name) / "tmp" / "relay"
        relay.mkdir(parents=True, exist_ok=True)
        good, text, outside = relay / "a.jpg", relay / "b.jpg", Path(self.tmp.name) / "c.jpg"
        for path in (good, outside):
            path.write_bytes(b"\xff\xd8\xff" + b"0" * 64)
        text.write_bytes(b"salom")
        sent = []

        async def upload_file(path):
            sent.append(path)
            return t.InputFile(1, 1, "a.jpg", "")

        self.client.upload_file = upload_file
        self.plus.ghost._avatar_cache = {str(ME.id): (1, b"x"), "7": (1, b"y")}
        for bad in (text, outside, relay / "yoq.jpg", relay, ""):
            await self.refused("Rasm yaroqsiz", "profile_photo", None, file=str(bad))
        self.assertEqual(sent, [])
        self.assertTrue((await self.ask("profile_photo", None, file=str(good)))["saved"])
        self.assertEqual((type(self.last).__name__, sent), ("UploadProfilePhotoRequest", [str(good.resolve())]))
        self.assertEqual(list(self.plus.ghost._avatar_cache), ["7"])
        await self.ask("profile_photo_delete", None)
        self.assertEqual((type(self.last).__name__, type(self.last.id).__name__), ("UpdateProfilePhotoRequest", "InputPhotoEmpty"))

    async def test_setting_writes(self):
        await self.ask("profile_save", None, first="Yangi", last="", about="men", birthdayChanged=True, day=31, month=1)
        self.assertEqual((type(self.last).__name__, self.last.birthday.day), ("UpdateBirthdayRequest", 31))
        await self.refused("sana", "profile_save", None, first="A", birthdayChanged=True, day=31, month=2)
        await self.refused("Ism", "profile_save", None, first="  ")
        self.assertTrue((await self.ask("username_check", None, username="@yangi_nom"))["free"])
        await self.refused("Username", "username_save", None, username="1ab")
        await self.ask("notify_set", None, key="groups", on=False)
        self.assertEqual((type(self.last.peer).__name__, self.last.settings.mute_until > NOW if hasattr(self.last.settings.mute_until, "year") else self.last.settings.mute_until), ("InputNotifyChats", 0x7FFFFFFF))
        for action, value, bad in (("sessions_ttl", 180, 1), ("account_ttl", 365, 5), ("default_ttl", 604800, 9)):
            await self.ask(action, None, value=value)
            await self.refused("Muddat", action, None, value=bad)
        await self.ask("unblock", 7)
        self.client.answers["GetBlocked"] = t.contacts.Blocked([t.PeerBlocked(t.PeerUser(7), NOW)], [], [USER])
        self.assertEqual((await self.ask("blocked", None))["items"][0]["name"], "Ali")


for name in [n for n in dir(Base) if n.startswith("test_")]:  # asosiy sinf testlari o'z faylida bajariladi
    setattr(ViewerTest, name, None)
del Base

if __name__ == "__main__":
    unittest.main()
