"""AccountPlus: haqiqiy Telethon so'rovlari (har biri baytga aylantirib tekshiriladi), soxta klient, tarmoqsiz."""
import tempfile
import time
import unittest
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace as NS

from telethon import errors, utils
from telethon.tl import types as t

import account_plus
import account_media
from unittest.mock import patch
from account_plus import NO_PEER, READ, WRITE, parse_markup
from account_tools import AccountTools, ToolError
from ghost import Ghost
from message_extras import dialog_extras, message_extras

NOW = datetime(2026, 7, 1, 12, 0, tzinfo=timezone.utc)
RIGHTS = t.ChatBannedRights(until_date=NOW, send_stickers=True, send_reactions=True)
USER = t.User(id=7, first_name="Ali", access_hash=1, status=t.UserStatusOffline(NOW))
ME = t.User(id=1, first_name="Men", access_hash=1, is_self=True)
BOT = t.User(id=9, first_name="Bot", username="gifbot", access_hash=1, bot=True, bot_inline_placeholder="?")
GROUP = t.Channel(id=50, title="Guruh", photo=t.ChatPhotoEmpty(), date=NOW, access_hash=2, megagroup=True, creator=True, default_banned_rights=RIGHTS)
CHANNEL = t.Channel(id=60, title="Kanal", photo=t.ChatPhotoEmpty(), date=NOW, access_hash=3, broadcast=True, username="kanal")
SMALL = t.Chat(id=70, title="Oila", photo=t.ChatPhotoEmpty(), participants_count=3, date=NOW, version=1, default_banned_rights=RIGHTS)
PEOPLE = {7: USER, 1: ME, 9: BOT, "gifbot": BOT, "kanal": CHANNEL, "me": ME, **{utils.get_peer_id(c): c for c in (GROUP, CHANNEL, SMALL)}}
G, C, S = (utils.get_peer_id(c) for c in (GROUP, CHANNEL, SMALL))


def document(number=100, *attributes, thumbs=None, mime="image/webp", size=50):
    return t.Document(id=number, access_hash=1, file_reference=b"r", date=NOW, mime_type=mime, size=size, dc_id=2, attributes=list(attributes), thumbs=thumbs)


STICKER = document(100, t.DocumentAttributeSticker("🙂", t.InputStickerSetShortName("toplam")))
SET = t.StickerSet(id=1, access_hash=1, title="To'plam", short_name="toplam", count=1, hash=0, installed_date=NOW)


def msg(number, text="salom", **kw):
    m = t.Message(id=number, peer_id=t.PeerUser(7), date=NOW, message=text, **kw)
    m._sender = USER
    return m


def inline(*buttons):
    return t.ReplyInlineMarkup([t.KeyboardInlineButtonRow(list(buttons))]) if hasattr(t, "KeyboardInlineButtonRow") else t.ReplyInlineMarkup([NS(buttons=list(buttons))])


class Client:
    def __init__(self):
        self.sent, self.answers, self.rows, self.error, self.handlers, self._self_id, self.asked, self.done = [], {}, {}, None, [], 1, {}, []

    async def get_entity(self, peer):
        if peer == 1 or type(peer).__name__ == "InputPeerSelf":
            return ME
        key = peer if isinstance(peer, (int, str)) else utils.get_peer_id(peer)
        if key not in PEOPLE:
            raise ValueError("yo'q")
        return PEOPLE[key]

    async def get_input_entity(self, peer):
        if type(peer).__name__ in ("InputUserEmpty", "InputPeerEmpty"):
            return t.InputPeerEmpty()
        return utils.get_input_peer(await self.get_entity(peer))

    async def __call__(self, request):
        if self.error:
            raise self.error
        await request.resolve(self, utils)
        self.sent.append(request)
        bytes(request)  # noto'g'ri tur yoki yetishmagan maydon shu yerda chiqadi
        answer = self.answers.get(type(request).__name__.removesuffix("Request"), True)
        return answer(request) if callable(answer) else answer

    async def get_messages(self, peer, ids):
        return [self.rows.get(i) for i in ids] if isinstance(ids, list) else self.rows.get(ids)

    async def iter_messages(self, peer, **kw):
        self.asked = kw
        for m in list(self.rows.values())[:kw.get("limit") or 99]:
            yield m

    async def iter_participants(self, entity, **kw):
        self.asked = kw
        for u in self.people:
            yield u

    async def iter_admin_log(self, entity, **kw):
        yield NS(date=NOW, user=USER, action=t.ChannelAdminLogEventActionChangeTitle("eski", "yangi"))

    async def download_media(self, media, file=None, thumb=None):
        return b"RIFF0000WEBPdata"

    def add_event_handler(self, fn, event):
        self.handlers.append(fn)

    def __getattr__(self, name):
        if name not in ("forward_messages", "delete_dialog", "kick_participant", "edit_permissions", "edit_admin"):
            raise AttributeError(name)

        async def call(*args, **kw):
            self.done.append((name, args, kw))
        return call


class PlusTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.client, self.offline = Client(), 0
        self.ghost = Ghost(self.client, {"GHOST_ARCHIVE_DIR": str(Path(self.tmp.name) / "a")}, 10, Path(self.tmp.name), lambda p: None)

        async def off():
            self.offline += 1

        async def resolve(peer):
            return await self.client.get_input_entity(int(peer) if str(peer).lstrip("-").isdigit() else peer)

        self.tools = AccountTools(self.client, self.ghost, resolve_peer=resolve, stay_offline=off, data_dir=Path(self.tmp.name))
        self.plus = self.tools.plus

    def tearDown(self):
        self.ghost.db.close()
        self.tmp.cleanup()

    async def ask(self, action, peer=7, **body):
        return await self.tools.dispatch({"action": action, "peer": peer, **({"confirm": True} if action in WRITE else {}), **body})

    @property
    def last(self):
        return self.client.sent[-1]

    async def refused(self, expected, action, peer=7, **body):
        with self.assertRaises(ToolError) as caught:
            await self.ask(action, peer, **body)
        self.assertIn(expected, caught.exception.message)

    async def test_every_action_exists_and_writes_need_confirmation(self):
        self.assertFalse(READ & WRITE)
        self.assertLessEqual(NO_PEER, READ | WRITE)
        for action in READ | WRITE:
            self.assertTrue(callable(getattr(self.plus, f"_{action}", None)), action)
        for action in WRITE:
            with self.assertRaises(ToolError) as caught:
                await self.tools.dispatch({"action": action, "peer": 7, "confirm": "true"})
            self.assertEqual(caught.exception.kind, "confirm")
        self.assertEqual((self.client.sent, self.offline), ([], 0))

    # ---------- matn bezagi ----------
    def test_markup(self):
        text, found = parse_markup("**qalin** ^^chiziq^^ ||sir|| 😀 [bu](https://t.me)")
        self.assertEqual(text, "qalin chiziq sir 😀 bu")
        self.assertEqual([(type(e).__name__[13:], e.offset, e.length) for e in found], [("Bold", 0, 5), ("Underline", 6, 6), ("Spoiler", 13, 3), ("TextUrl", 20, 2)])
        text, found = parse_markup("kirish\n> bir\n> **ikki**\ntugadi")
        self.assertEqual(text, "kirish\nbir\nikki\ntugadi")
        self.assertEqual([(type(e).__name__[13:], e.offset, e.length) for e in found], [("Blockquote", 7, 8), ("Bold", 11, 4)])
        text, found = parse_markup("```\n> kod\n```")
        self.assertIn("> kod", text)
        self.assertEqual([type(e).__name__ for e in found], ["MessageEntityPre"])
        self.assertEqual(parse_markup("C++ va 2 > 1")[1], [])

    # ---------- xabar va suhbat maydonlari ----------
    def test_extras(self):
        m = msg(5, "salom dunyo", entities=[t.MessageEntityBold(0, 5), t.MessageEntityTextUrl(6, 5, "https://a.uz")],
                replies=t.MessageReplies(replies=3, replies_pts=0, comments=True), forwards=4, grouped_id=2**60, post_author="Vali",
                reply_to=t.MessageReplyHeader(reply_to_msg_id=2, quote_text="dun", forum_topic=True, reply_to_top_id=1),
                fwd_from=t.MessageFwdHeader(date=NOW, from_id=t.PeerChannel(60), channel_post=8),
                reply_markup=inline(t.KeyboardInlineButton("Bos", t.InlineButtonTypeCallback(b"maxfiy")), t.KeyboardInlineButton("Och", t.InlineButtonTypeUrl("https://b.uz"))))
        out = message_extras(m)
        self.assertEqual(out["entities"], [{"t": "bold", "o": 0, "l": 5}, {"t": "link", "o": 6, "l": 5, "u": "https://a.uz"}])
        self.assertEqual(out["buttons"], [[{"text": "Bos", "k": "callback"}, {"text": "Och", "k": "url", "u": "https://b.uz"}]])
        self.assertNotIn("maxfiy", str(out))
        self.assertEqual((out["replies"], out["forwards"], out["grouped"], out["author"], out["quote"], out["topic"]), ({"n": 3, "comments": True}, 4, str(2**60), "Vali", "dun", 1))
        self.assertEqual(out["origin"], {"peer": str(C), "msg": 8})
        self.assertEqual(message_extras(msg(6)), {})
        raw = t.Dialog(peer=t.PeerUser(7), top_message=1, read_inbox_max_id=1, read_outbox_max_id=44, unread_count=0, unread_mentions_count=0, unread_reactions_count=0,
                       unread_poll_votes_count=0, notify_settings=t.PeerNotifySettings(), draft=t.DraftMessage("qoralama", NOW))
        extra = dialog_extras(NS(dialog=raw, entity=USER))
        self.assertEqual((extra["read_out"], extra["draft"], extra["status"]), (44, "qoralama", "offline"))
        self.assertFalse(dialog_extras(NS(dialog=raw, entity=CHANNEL))["can_post"])

    # ---------- papkalar ----------
    async def test_folders(self):
        mine = t.DialogFilter(id=2, title=t.TextWithEntities("Ish", []), pinned_peers=[], include_peers=[t.InputPeerUser(7, 1)], exclude_peers=[])
        self.client.answers["GetDialogFilters"] = lambda r: t.messages.DialogFilters([t.DialogFilterDefault(), mine])
        rows = (await self.ask("folders", None))["items"]
        self.assertEqual((rows[0]["id"], rows[0]["title"], rows[0]["include"]), (2, "Ish", [7]))
        await self.ask("folder_save", None, title="Yangi", flags={"groups": True, "bots": "true"}, peers=[7])
        self.assertEqual((self.last.id, self.last.filter.groups, self.last.filter.bots, len(self.last.filter.include_peers)), (3, True, None, 1))
        await self.refused("kamida bitta", "folder_save", None, title="Bo'sh")
        await self.refused("oxirgi suhbat", "folder_remove", 7, folder=2)
        mine.include_peers = [t.InputPeerUser(7, 1)]
        await self.ask("folder_add", G, folder=2)
        self.assertEqual(len(self.last.filter.include_peers), 2)
        await self.ask("folder_remove", G, folder=2)
        self.assertEqual(len(self.last.filter.include_peers), 1)
        await self.ask("folder_order", None, order=[3, 2])
        self.assertEqual(self.last.order, [0, 3, 2])
        await self.ask("folder_delete", None, folder=2)
        self.assertIsNone(self.last.filter)

    # ---------- yuborish ----------
    async def test_send_rich(self):
        await self.ask("send_rich", G, text="**salom** dunyo", markup=True, replyTo=5, thread=3, quote="dun", quoteOffset=6, silent=True, noPreview=True)
        r = self.last
        self.assertEqual((r.message, len(r.entities), r.silent, r.no_webpage), ("salom dunyo", 1, True, True))
        self.assertEqual((r.reply_to.reply_to_msg_id, r.reply_to.top_msg_id, r.reply_to.quote_text, r.reply_to.quote_offset), (5, 3, "dun", 6))
        await self.ask("send_rich", G, text="**aynan**", thread=3)
        self.assertEqual((self.last.message, self.last.entities, self.last.reply_to.reply_to_msg_id), ("**aynan**", None, 3))
        await self.ask("send_rich", 7, text="keyin", whenOnline=True)
        self.assertEqual(self.last.schedule_date, account_plus.WHEN_ONLINE)
        await self.refused("shaxsiy", "send_rich", G, text="x", whenOnline=True)
        await self.refused("kelajakda", "send_rich", 7, text="x", schedule=int(time.time()) - 5)
        await self.refused("belgidan uzun", "send_rich", 7, text="x" * 4097)
        await self.refused("bo'sh", "send_rich", 7, text="  ")
        self.assertGreaterEqual(self.offline, 3)
        self.client.rows = {5: msg(5, out=True), 6: msg(6)}
        await self.ask("edit_rich", msgId=5, text="__yangi__", markup=True)
        self.assertEqual((self.last.message, len(self.last.entities)), ("yangi", 1))
        await self.refused("o'zingizning", "edit_rich", msgId=6, text="x")
        await self.ask("dice", emoji="🎯")
        await self.refused("Noma'lum", "dice", emoji="x")
        await self.ask("draft_save", text="yarim")
        await self.ask("autodelete", period=86400)
        await self.refused("Muddat", "autodelete", period=5)

    async def test_protected_content_never_leaves(self):
        self.client.rows = {5: msg(5, noforwards=True, media=t.MessageMediaDocument(document=document(1, t.DocumentAttributeAnimated())))}
        for action in ("save_message", "gif_save", "transcribe"):
            await self.refused("Himoyalangan", action, msgId=5)
        story = t.StoryItem(id=3, date=NOW, expire_date=NOW, media=t.MessageMediaPhoto(), noforwards=True, caption="sir")
        self.client.answers["GetStoriesByID"] = t.stories.Stories(count=1, stories=[story], chats=[], users=[])
        await self.refused("himoyalagan", "story_media", story=3)
        self.assertEqual(self.plus._story_row(story)["text"], "")
        self.assertEqual(self.client.done, [])

    async def test_clear_history(self):
        self.client.answers["DeleteHistory"] = t.messages.AffectedHistory(1, 1, 0)
        await self.ask("clear_history", 7)
        self.assertEqual((self.last.just_clear, self.last.revoke), (True, None))
        await self.ask("clear_history", 7, revoke=True, remove=True)
        self.assertEqual((self.last.just_clear, self.last.revoke), (None, True))
        await self.ask("clear_history", G, revoke=True)
        self.assertIsNone(self.last.for_everyone)
        await self.refused("Ikki tomonda", "clear_history", S, revoke=True)
        await self.refused("Kanal tarixini", "clear_history", C)

    # ---------- botlar ----------
    async def test_buttons_and_inline(self):
        self.client.rows = {5: msg(5, reply_markup=inline(t.KeyboardInlineButton("Bos", t.InlineButtonTypeCallback(b"x")), t.KeyboardInlineButton("Sotib ol", t.InlineButtonTypeBuy()),
                                                          t.KeyboardInlineButton("Parol", t.InlineButtonTypeCallback(b"y", requires_password=True))))}
        self.client.answers["GetBotCallbackAnswer"] = t.messages.BotCallbackAnswer(cache_time=0, message="Bajarildi", alert=True)
        self.assertEqual((await self.ask("button_press", msgId=5, row=0, col=0, label="Bos"))["message"], "Bajarildi")
        self.assertEqual(self.last.data, b"x")
        await self.refused("o'zgargan", "button_press", msgId=5, row=0, col=0, label="Boshqa")
        await self.refused("faqat Telegram", "button_press", msgId=5, row=0, col=1, label="Sotib ol")
        await self.refused("parolni", "button_press", msgId=5, row=0, col=2, label="Parol")
        await self.refused("topilmadi", "button_press", msgId=5, row=4, col=2, label="Bos")
        result = t.BotInlineMediaResult(id="r1", type="gif", send_message=t.BotInlineMessageMediaAuto(message=""), document=STICKER, title="Kulgi")
        self.client.answers["GetInlineBotResults"] = t.messages.BotResults(query_id=-5, results=[result], cache_time=0, users=[])
        out = await self.ask("inline_query", bot="@gifbot", query="hi")
        self.assertEqual((out["query_id"], out["items"][0]["doc"]), ("-5", "100"))
        await self.ask("inline_send", queryId="-5", resultId="r1")
        self.assertEqual((self.last.query_id, self.last.id), (-5, "r1"))
        await self.refused("tanlanmagan", "inline_send", queryId="abc", resultId="r1")

    # ---------- havola va qidiruv ----------
    async def test_links(self):
        self.client.answers["GetFullChannel"] = NS(full_chat=NS(about="Haqida", participants_count=12))
        for link in ("https://t.me/kanal/15", "@kanal", "t.me/s/kanal", "tg://resolve?domain=kanal&post=15"):
            out = await self.ask("resolve_link", None, link=link)
            self.assertEqual((out["type"], out["chat"]["id"], out["chat"]["members"]), ("chat", str(C), 12))
            self.assertEqual(out["msg_id"], 15 if "15" in link else 0)
        out = await self.ask("resolve_link", None, link="https://t.me/c/50/3/9")
        self.assertEqual((out["msg_id"], out["thread"]), (9, 3))
        self.assertEqual((await self.ask("resolve_link", None, link="t.me/addstickers/toplam"))["set"], "toplam")
        self.client.answers["CheckChatInvite"] = t.ChatInvite(title="Yopiq", photo=t.PhotoEmpty(1), participants_count=4, color=1, request_needed=True)
        out = await self.ask("resolve_link", None, link="https://t.me/+AbCdEf123456")
        self.assertEqual((out["type"], out["title"], out["request"]), ("invite", "Yopiq", True))
        await self.refused("ochilmaydi", "resolve_link", None, link="https://example.com/a/b/c")
        self.client.answers["Search"] = t.contacts.Found(my_results=[t.PeerUser(7)], results=[t.PeerChannel(60), t.PeerUser(7)], chats=[CHANNEL], users=[USER])
        self.assertEqual([(r["id"], r["mine"]) for r in (await self.ask("find_public", None, query="ali"))["items"]], [("7", True), (str(C), False)])
        await self.ask("join", C)
        await self.ask("join_invite", None, invite="AbCdEf123456")
        self.assertEqual(self.last.hash, "AbCdEf123456")

    async def test_errors_are_readable(self):
        for error, text in ((errors.ChatAdminRequiredError(None), "admin huquqi"), (errors.InviteRequestSentError(None), "So'rov yuborildi"),
                            (errors.FloodWaitError(None, 30), "cheklov"), (errors.RPCError(None, "PREMIUM_ACCOUNT_REQUIRED", 400), "Premium"),
                            (errors.RPCError(None, "NIMADIR_YANGI", 400), "NIMADIR_YANGI")):
            self.client.error = error
            await self.refused(text, "join", C)
        self.client.error = ConnectionError("uzildi")
        with self.assertRaises(ConnectionError):
            await self.ask("join", C)

    # ---------- mavzular ----------
    async def test_topics_and_threads(self):
        topic = t.ForumTopic(id=3, date=NOW, peer=t.PeerChannel(50), title="Umumiy", icon_color=1, top_message=9, read_inbox_max_id=0, read_outbox_max_id=0, unread_count=2,
                             unread_mentions_count=0, unread_reactions_count=0, unread_poll_votes_count=0, from_id=t.PeerUser(7), notify_settings=t.PeerNotifySettings())
        self.client.answers["GetForumTopics"] = NS(topics=[topic], messages=[msg(9, "oxirgi")], count=1)
        row = (await self.ask("topics", G))["items"][0]
        self.assertEqual((row["id"], row["last"], row["unread"]), (3, "oxirgi", 2))
        await self.ask("topic_create", G, title="Yangi")
        await self.ask("topic_edit", G, thread=3, closed=True)
        self.assertEqual((self.last.closed, self.last.title), (True, None))
        self.client.rows = {5: msg(5)}
        self.assertEqual((await self.ask("thread_read", G, thread=3, beforeId=40))["messages"][0]["msg_id"], 5)
        self.assertEqual((self.client.asked["reply_to"], self.client.asked["offset_id"]), (3, 40))
        await self.ask("thread_read", G, around=100, limit=40)
        self.assertEqual((self.client.asked["offset_id"], self.client.asked["add_offset"]), (100, -20))
        root = msg(77)
        root.peer_id = t.PeerChannel(50)
        self.client.answers["GetDiscussionMessage"] = NS(messages=[root], chats=[GROUP])
        out = await self.ask("comments", C, msgId=5)
        self.assertEqual((out["chat"]["id"], out["thread"]), (str(G), 77))
        self.assertEqual((await self.ask("at_date", G, date=1780000000))["msg_id"], 5)
        self.client.answers["GetUnreadMentions"] = NS(messages=[msg(5)])
        self.assertEqual(len((await self.ask("mentions", G))["messages"]), 1)
        self.assertEqual(len((await self.ask("pinned", G))["messages"]), 1)
        await self.ask("unpin_all", G)

    # ---------- guruh boshqaruvi ----------
    async def test_groups(self):
        self.client.answers["GetFullChannel"] = NS(full_chat=NS(about="A", participants_count=9, admins_count=2, kicked_count=0, requests_pending=1, slowmode_seconds=30, ttl_period=0,
                                                                exported_invite=None, hidden_prehistory=True))
        info = await self.ask("group_info", G)
        self.assertEqual((info["creator"], info["can"]["stickers"], info["can"]["text"], info["toggles"]["history_hidden"], info["requests"]), (True, False, True, True, 1))
        await self.ask("chat_rights", G, can={"text": False, "stickers": True})
        r = self.last.banned_rights
        self.assertEqual((r.send_messages, r.send_plain, r.send_stickers, r.send_reactions), (True, True, False, True))
        for key in ("noforwards", "history_hidden", "join_request", "forum", "signatures"):
            await self.ask("group_toggle", G, key=key, on=True)
        await self.refused("Noma'lum", "group_toggle", G, key="x")
        await self.ask("slowmode", G, seconds=60)
        await self.refused("Sekin", "slowmode", G, seconds=7)
        await self.ask("edit_chat", G, title="Yangi nom", about="", aboutChanged=True)
        await self.refused("O'zgarish", "edit_chat", G, title="Guruh")
        await self.refused("mos kelmadi", "delete_chat", G, title="guruh")
        await self.ask("delete_chat", G, title="Guruh")
        self.assertEqual(type(self.last).__name__, "DeleteChannelRequest")
        await self.refused("egasi", "delete_chat", C, title="Kanal")
        await self.refused("guruh va kanalda", "leave_chat", 7)
        self.client.answers["InviteToChannel"] = NS(missing_invitees=[1])
        self.assertEqual((await self.ask("members_add", G, users=[7, 9]))["added"], 1)
        self.assertEqual((await self.ask("admin_log", G))["items"][0], {"date": int(NOW.timestamp()), "who": "Ali", "text": "nomni o'zgartirdi", "detail": "yangi"})
        self.client.answers["GetChatInviteImporters"] = NS(importers=[t.ChatInviteImporter(7, NOW)], users=[USER], count=1)
        self.assertEqual((await self.ask("join_requests", G))["items"][0]["name"], "Ali")
        await self.ask("request_answer", G, user="7", on=True)
        invite = t.ChatInviteExported("https://t.me/+x", 1, NOW)
        self.client.answers["ExportChatInvite"] = invite
        self.client.answers["GetExportedChatInvites"] = NS(invites=[invite])
        await self.ask("invite_create", G, hours=24, uses=5)
        self.assertEqual(len((await self.ask("invites", G))["items"]), 1)
        await self.ask("invite_revoke", G, link="https://t.me/+x")
        self.client.answers["CreateChannel"] = NS(chats=[GROUP])
        self.assertEqual((await self.ask("create_group", None, title="Yangi", peers=[7]))["missing"], 1)
        await self.ask("create_channel", None, title="Yangi", about="x")

    async def test_members(self):
        owner, admin = t.User(id=11, first_name="Ega"), t.User(id=12, first_name="Admin")
        owner.participant, admin.participant = t.ChannelParticipantCreator(11, t.ChatAdminRights()), t.ChannelParticipantAdmin(12, 11, NOW, t.ChatAdminRights())
        muted = t.User(id=13, first_name="Jim")
        muted.participant = t.ChannelParticipantBanned(t.PeerUser(13), 11, NOW, t.ChatBannedRights(NOW, send_messages=True))
        self.client.people = [muted, admin, owner]
        self.assertEqual([r["role"] for r in (await self.ask("members", G))["items"]], ["owner", "admin", "muted"])
        for action, extra in (("member_kick", {}), ("member_ban", {}), ("member_mute", {"hours": 1}), ("member_free", {}), ("member_promote", {"rights": {"ban_users": True}}), ("member_demote", {})):
            await self.ask(action, G, user="7", **extra)
        self.assertEqual([x[0] for x in self.client.done], ["kick_participant", "edit_permissions", "edit_permissions", "edit_permissions", "edit_admin", "edit_admin"])
        self.assertEqual({k for k, v in self.client.done[4][2].items() if v is True}, {"ban_users"})
        await self.refused("Kamida bitta huquq", "member_promote", G, user="7", rights={"ban_users": "true"})
        await self.refused("o'ziga", "member_kick", G, user="1")

    # ---------- stikerlar va storylar ----------
    async def test_stickers(self):
        self.client.answers.update(GetAllStickers=NS(sets=[SET]), GetRecentStickers=NS(stickers=[STICKER]), GetFavedStickers=NS(stickers=[]), GetSavedGifs=NS(gifs=[STICKER]),
                                   GetStickerSet=NS(set=SET, documents=[STICKER]), SearchStickerSets=NS(sets=[t.StickerSetCovered(set=SET, cover=STICKER)]))
        out = await self.ask("stickers", None)
        self.assertEqual((out["sets"][0]["set"], out["recent"][0]["doc"], out["recent"][0]["e"]), ("toplam", "100", "🙂"))
        self.assertTrue((await self.ask("sticker_thumbs", None, docs=["100", "5", "x"]))["items"]["100"].startswith("data:image/webp;base64,"))
        await self.ask("sticker_send", doc="100")
        self.assertEqual(self.last.media.id.id, 100)
        await self.refused("eskirgan", "sticker_send", doc="5")
        await self.ask("sticker_fave", None, doc="100", on=True)
        self.assertFalse(self.last.unfave)
        self.assertEqual(len((await self.ask("sticker_set", None, set="toplam"))["items"]), 1)
        self.assertEqual(len((await self.ask("sticker_search", None, query="mushuk"))["sets"][0]["items"]), 1)
        await self.ask("sticker_add", None, set="toplam")
        await self.ask("sticker_remove", None, set="toplam")
        await self.ask("gifs", None)
        self.client.rows = {5: msg(5, media=t.MessageMediaDocument(document=STICKER)), 6: msg(6)}
        self.assertEqual((await self.ask("sticker_from", msgId=5))["set"], "toplam")
        await self.refused("stiker emas", "sticker_from", msgId=6)

    async def test_stories_do_not_mark_seen(self):
        story = t.StoryItem(id=3, date=NOW, expire_date=NOW, media=t.MessageMediaPhoto(), caption="Salom")
        self.client.answers.update(GetAllStories=NS(users=[USER], chats=[], peer_stories=[t.PeerStories(t.PeerUser(7), [story], 2)]),
                                   GetPeerStories=NS(stories=t.PeerStories(t.PeerUser(7), [story])), GetStoriesByID=NS(stories=[story]))
        self.assertEqual((await self.ask("stories", None))["items"][0]["unseen"], 1)
        self.assertEqual((await self.ask("story_list", 7))["items"][0]["text"], "Salom")
        self.assertTrue((await self.ask("story_media", 7, story=3))["data"].startswith("data:image/jpeg"))
        self.assertFalse([r for r in self.client.sent if "Read" in type(r).__name__ or "Increment" in type(r).__name__])

    async def test_story_actual_size_cap_even_without_document(self):
        story = t.StoryItem(id=3, date=NOW, expire_date=NOW, media=t.MessageMediaPhoto(), caption="Salom")
        self.client.answers["GetStoriesByID"] = t.stories.Stories(count=1, stories=[story], chats=[], users=[])

        async def oversized(_media, file=None, **_kwargs):
            return b"x" * 20

        self.client.download_media = oversized
        with patch.object(account_media, "MAX_STORY", 10):
            with self.assertRaises(ToolError) as ctx:
                await self.plus._story_media(7, {"story": 3})
        self.assertEqual(ctx.exception.status, 413)

    # ---------- xabar ma'lumoti va jonli holat ----------
    async def test_info(self):
        self.client.rows = {5: msg(5, out=True), 6: msg(6, media=t.MessageMediaDocument(document=STICKER))}
        self.client.answers.update(GetOutboxReadDate=t.OutboxReadDate(NOW), GetMessageReadParticipants=[t.ReadParticipantDate(7, NOW)],
                                   TranscribeAudio=t.messages.TranscribedAudio(1, "matn"), ExportMessageLink=NS(link="https://t.me/c/50/5"))
        self.assertEqual((await self.ask("msg_info", 7, msgId=5))["read_at"], int(NOW.timestamp()))
        self.assertEqual((await self.ask("msg_info", G, msgId=5))["readers"][0]["name"], "Ali")
        self.assertEqual((await self.ask("transcribe", 7, msgId=6))["text"], "matn")
        self.assertIn("t.me", (await self.ask("msg_link", G, msgId=5))["link"])
        self.client.answers["GetFullUser"] = NS(full_user=NS(bot_info=t.BotInfo(description="Bot", commands=[t.BotCommand("start", "Boshlash")])))
        self.assertEqual((await self.ask("bot_info", 9))["commands"], [{"command": "start", "text": "Boshlash"}])
        self.client.answers["GetChannelRecommendations"] = NS(chats=[CHANNEL])
        self.assertEqual(len((await self.ask("similar", C))["items"]), 1)

    async def test_pulse_only_listens(self):
        first = await self.ask("pulse", None, since=-1)
        await self.ask("pulse", None, since=0)
        self.assertEqual((len(self.client.handlers), first["changed"], self.client.sent), (1, [], []))
        on = self.client.handlers[0]
        await on(t.UpdateUserTyping(7, t.SendMessageTypingAction()))
        await on(t.UpdateChannelUserTyping(50, t.PeerUser(7), t.SendMessageRecordAudioAction()))
        await on(t.UpdateUserStatus(7, t.UserStatusOnline(NOW)))
        await on(t.UpdateNewMessage(msg(5), 1, 1))
        await on(t.UpdateReadHistoryOutbox(t.PeerUser(9), 5, 1, 1))
        await on(t.UpdateConfig())
        out = await self.ask("pulse", None, since=first["seq"], peers=["7", "x"])
        self.assertEqual((sorted(out["changed"]), out["online"]["7"]["on"]), (["7", "9"], True))
        self.assertEqual({(x["peer"], x["name"], x["label"]) for x in out["typing"]}, {("7", "", "yozmoqda"), (str(G), "Ali", "ovoz yozmoqda")})
        await on(t.UpdateUserTyping(7, t.SendMessageCancelAction()))
        out = await self.ask("pulse", None, since=out["seq"])
        self.assertEqual((out["changed"], [x["peer"] for x in out["typing"]]), ([], [str(G)]))
        self.assertTrue((await self.ask("pulse", None, since=99))["restart"])


if __name__ == "__main__":
    unittest.main()
