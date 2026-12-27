"""Boy xabarlar (4.7): haqiqiy Telethon so'rovlari, soxta klient, tarmoqsiz."""
import json
import unittest
from pathlib import Path
from types import SimpleNamespace as NS
from unittest import mock

from telethon.tl import types as t

import account_rich
import photo_text
from account_plus import READ, WRITE
from message_extras import todo_list
from test_account_plus import C, CHANNEL, G, NOW, USER, PlusTest as Base, document, msg

T = account_rich.rich_text
EMOJI = t.DocumentAttributeCustomEmoji("🔥", t.InputStickerSetEmpty(), free=True, text_color=True)


def poll(*texts, **kw):
    return t.Poll(id=5, question=T("Qachon?"), hash=0, answers=[t.PollAnswer(T(x), bytes([i + 1])) for i, x in enumerate(texts)], **kw)


def poll_msg(number, *texts, **kw):
    return msg(number, "", media=t.MessageMediaPoll(poll(*texts, **kw), t.PollResults()))


def todo_msg(number, count=2, out=False, forwarded=False, **kw):
    todo = t.TodoList(T("Uy"), [t.TodoItem(i + 1, T(f"ish {i + 1}")) for i in range(count)], **kw)
    return msg(number, "", out=out, media=t.MessageMediaToDo(todo), fwd_from=t.MessageFwdHeader(date=NOW, from_id=t.PeerUser(9)) if forwarded else None)


def graph(columns, **kw):
    return t.StatsGraph(t.DataJSON(json.dumps({"columns": columns, "types": {"x": "x", "y0": "line"}, "names": {"y0": "Obunachi"}, "colors": {"y0": "BLUE#108BE3"}, **kw})))


class RichTest(Base):
    def reply_id(self, number=77):
        self.client.answers["SendMedia"] = t.Updates([t.UpdateMessageID(id=number, random_id=1)], [], [], NOW, 1)

    # ---------- emoji va reaksiya ----------
    async def test_emoji_files_are_cached(self):
        good, big, odd = document(100, EMOJI, size=15), document(101, EMOJI, size=9_000_000), document(102, EMOJI, mime="text/html", size=15)
        self.client.answers["GetCustomEmojiDocuments"] = [good, big, odd, t.DocumentEmpty(103)]
        loads = []

        async def load(doc, file=None):
            loads.append(doc.id)
            return b"x" * doc.size
        self.client.download_media = load
        for _ in range(2):
            items = (await self.ask("emoji_files", docs=["100", "101", "102", "../x", 100]))["items"]
            self.assertEqual(list(items), ["100"])
        self.assertEqual((items["100"]["e"], items["100"]["mime"], items["100"]["tint"], loads), ("🔥", "image/webp", True, [100]))
        self.assertRegex(items["100"]["key"], r"^[0-9a-f]{32}$")

    async def test_broken_emoji_does_not_stop_the_rest(self):
        self.client.answers["GetCustomEmojiDocuments"] = [document(100, EMOJI, size=15), document(104, EMOJI, size=15)]

        async def load(doc, file=None):
            if doc.id == 100:
                raise OSError("uzildi")
            return b"x" * doc.size
        self.client.download_media = load
        self.assertEqual(list((await self.ask("emoji_files", docs=["100", "104"]))["items"]), ["104"])

    async def test_custom_reaction_keeps_others(self):
        mine = t.ReactionCount(t.ReactionEmoji("👍"), 2, chosen_order=0)
        alien = t.ReactionCount(t.ReactionEmoji("🔥"), 5)
        self.client.rows[5] = msg(5, reactions=t.MessageReactions([mine, alien]))
        await self.ask("react_custom", msgId=5, doc="555", on=True)
        self.assertEqual([getattr(r, "document_id", None) or r.emoticon for r in self.last.reaction], ["👍", 555])
        self.client.rows[5] = msg(5, reactions=t.MessageReactions([mine, t.ReactionCount(t.ReactionCustomEmoji(555), 1, chosen_order=1)]))
        await self.ask("react_custom", msgId=5, doc="555", on=False)
        self.assertEqual([r.emoticon for r in self.last.reaction], ["👍"])
        await self.refused("tanlanmagan", "react_custom", msgId=5, doc="a", on=True)

    # ---------- so'rovnoma ----------
    async def test_poll_send(self):
        self.reply_id()
        out = await self.ask("poll_send", question="Qachon?", options=["Bugun", "Erta", " "], quiz=True, multiple=True, correct=[0, 1], explanation="chunki", closeIn=600, hideResults=True, shuffle=True)
        media = self.last.media
        self.assertEqual((out["msg_id"], out["scheduled"], media.correct_answers, media.solution), (77, False, [0, 1], "chunki"))
        p = media.poll
        self.assertEqual((len(p.answers), p.quiz, p.multiple_choice, p.close_period, p.hide_results_until_close, p.shuffle_answers), (2, True, True, 600, True, True))
        self.assertEqual(len({a.option for a in p.answers}), 2)

    async def test_poll_send_refuses_bad_input(self):
        ok = {"question": "Q", "options": ["a", "b"]}
        for expected, peer, extra in (
            ("2 tadan", 7, {"options": ["a"]}), ("2 tadan", 7, {"options": [str(i) for i in range(13)]}), ("takrorlangan", 7, {"options": ["a", "A"]}),
            ("100 belgi", 7, {"options": ["a", "b" * 101]}), ("to'g'ri javob", 7, {"quiz": True}), ("to'g'ri javob", 7, {"quiz": True, "correct": [5]}),
            ("bir nechta javob", 7, {"quiz": True, "correct": [0, 1]}), ("variant qo'sha", 7, {"quiz": True, "correct": [0], "openAnswers": True}),
            ("Muddat", 7, {"closeIn": 77}), ("muddat tanlang", 7, {"hideResults": True}), ("anonim", C, {"publicVoters": True}),
        ):
            with self.subTest(extra=extra):
                await self.refused(expected, "poll_send", peer, **{**ok, **extra})
        self.assertEqual([r for r in self.client.sent if type(r).__name__ == "SendMediaRequest"], [])

    async def test_poll_votes(self):
        self.client.rows[5] = poll_msg(5, "Bugun", "Erta", public_voters=True)
        self.client.answers["GetPollVotes"] = t.messages.VotesList(2, [t.MessagePeerVote(t.PeerUser(7), b"\x02", NOW), t.MessagePeerVoteMultiple(t.PeerUser(404), [b"\x01"], NOW)], [], [USER], "keyin")
        out = await self.ask("poll_votes", msgId=5, option=1)
        self.assertEqual(self.last.option, b"\x02")
        self.assertEqual((len(out["items"]), out["items"][0]["options"], out["count"], out["after"]), (1, [1], 2, "keyin"))
        self.client.rows[5] = poll_msg(5, "Bugun", "Erta")
        await self.refused("anonim", "poll_votes", msgId=5)
        self.client.rows[5] = msg(5)
        await self.refused("so'rovnoma yo'q", "poll_votes", msgId=5)

    async def test_poll_add(self):
        self.client.rows[5] = poll_msg(5, "Bugun", "Erta", open_answers=True)
        await self.refused("allaqachon", "poll_add", msgId=5, text="bugun")
        await self.ask("poll_add", msgId=5, text="Indin")
        self.assertEqual((type(self.last).__name__, self.last.answer.text.text), ("AddPollAnswerRequest", "Indin"))
        for kw in ({}, {"open_answers": True, "closed": True}):
            self.client.rows[5] = poll_msg(5, "Bugun", "Erta", **kw)
            await self.refused("bo'lmaydi", "poll_add", msgId=5, text="Indin")

    # ---------- vazifalar ----------
    async def test_todo(self):
        self.reply_id(78)
        self.assertEqual((await self.ask("todo_send", title="Uy", items=["non", "sut"], complete=True))["msg_id"], 78)
        todo = self.last.media.todo
        self.assertEqual(([x.id for x in todo.list], todo.others_can_complete, todo.others_can_append), ([1, 2], True, None))
        self.client.rows[5] = todo_msg(5, others_can_complete=True, others_can_append=True)
        await self.ask("todo_mark", msgId=5, items=[2, 99], on=True)
        self.assertEqual((self.last.completed, self.last.incompleted), ([2], []))
        await self.ask("todo_mark", msgId=5, items=[2], on=False)
        self.assertEqual((self.last.completed, self.last.incompleted), ([], [2]))
        await self.ask("todo_add", msgId=5, items=["choy"])
        self.assertEqual([(x.id, x.title.text) for x in self.last.list], [(3, "choy")])

    async def test_todo_rights(self):
        cases = ((msg(5), "ro'yxati emas"), (todo_msg(5), "yopib"), (todo_msg(5, out=True, forwarded=True), "Uzatilgan"))
        for row, expected in cases:
            self.client.rows[5] = row
            await self.refused(expected, "todo_mark", msgId=5, items=[1], on=True)
        self.client.rows[5] = todo_msg(5, out=True)
        await self.refused("topilmadi", "todo_mark", msgId=5, items=[50], on=True)
        self.client.rows[5] = todo_msg(5, count=30, out=True)
        await self.refused("to'lgan", "todo_add", msgId=5, items=["x"])
        self.assertEqual(self.client.sent, [])

    # ---------- statistika ----------
    def stats_ready(self, allowed=True):
        self.client.session = NS(dc_id=2)
        self.client.answers["GetFullChannel"] = NS(full_chat=NS(can_view_stats=allowed, stats_dc=4))
        self.borrowed = []

        async def borrow(dc):
            self.borrowed.append(dc)
            return NS(send=self.client)

        async def give(_sender):
            self.borrowed.append("qaytdi")
        self.client._borrow_exported_sender, self.client._return_exported_sender = borrow, give

    async def test_channel_stats(self):
        self.stats_ready()
        flat = graph([["x", 1000, 2000], ["y0", 5, 9]], title="O'sish")
        value = t.StatsAbsValueAndPrev(9, 5)
        fields = {f"{n}_graph": t.StatsGraphError("yo'q") for n in account_rich.CHANNEL_GRAPHS}
        fields.update(growth_graph=flat, mute_graph=t.StatsGraphAsync("tok"), **{n: value for n in account_rich.CHANNEL_CARDS})
        self.client.rows[5] = msg(5, "yangi post")
        self.client.answers["GetBroadcastStats"] = NS(period=NS(min_date=NOW, max_date=NOW), enabled_notifications=t.StatsPercentValue(1, 4),
                                                      recent_posts_interactions=[t.PostInteractionCountersMessage(5, 100, 3, 2), t.PostInteractionCountersMessage(6, 1, 0, 0)], **fields)
        out = await self.ask("stats", C, dark=True)
        self.assertEqual([g["id"] for g in out["graphs"]], ["growth", "mute"])
        self.assertEqual(out["graphs"][0]["series"], [{"name": "Obunachi", "color": "#108BE3", "type": "line", "values": [5, 9]}])
        self.assertEqual((out["graphs"][1]["token"], out["notify"], out["cards"][0]), ("tok", 25.0, {"id": "followers", "now": 9.0, "was": 5.0}))
        self.assertEqual([(p["msg_id"], p["views"], p["text"]) for p in out["posts"]], [(5, 100, "yangi post")])
        self.assertEqual(self.borrowed, [4, "qaytdi"])
        self.client.answers["LoadAsyncGraph"] = flat
        self.assertEqual((await self.ask("stats_graph", C, token="tok"))["graph"]["x"], [1000, 2000])

    async def test_group_stats(self):
        self.stats_ready()
        value = t.StatsAbsValueAndPrev(3, 1)
        self.client.answers["GetMegagroupStats"] = NS(period=NS(min_date=NOW, max_date=NOW), users=[USER], top_posters=[t.StatsGroupTopPoster(7, 40, 12), t.StatsGroupTopPoster(404, 9, 9)],
                                                      top_admins=[t.StatsGroupTopAdmin(7, 1, 2, 3)], top_inviters=[], **{n: value for n in account_rich.GROUP_CARDS})
        out = await self.ask("stats", G)
        self.assertEqual((out["group"], [p["messages"] for p in out["posters"]], out["admins"][0]["banned"], out["graphs"]), (True, [40], 3, []))

    async def test_post_stats(self):
        self.stats_ready()
        self.client.rows[5] = msg(5, views=10, forwards=2, reactions=t.MessageReactions([t.ReactionCount(t.ReactionEmoji("👍"), 4)]))
        self.client.answers["GetMessageStats"] = NS(views_graph=graph([["x", 1], ["y0", 2]]), reactions_by_emotion_graph=t.StatsGraphError("-"))
        there = t.Message(id=8, peer_id=t.PeerChannel(60), date=NOW, message="", views=6)
        self.client.answers["GetMessagePublicForwards"] = NS(count=1, chats=[CHANNEL], users=[], forwards=[t.PublicForwardMessage(there)])
        out = await self.ask("stats_message", C, msgId=5)
        self.assertEqual((out["views"], out["reactions"], len(out["graphs"]), out["shared_count"], out["shared"][0]["views"]), (10, 4, 1, 1, 6))

        def fail(_request):
            raise ValueError("server")
        self.client.answers["GetMessagePublicForwards"] = fail
        self.assertEqual((await self.ask("stats_message", C, msgId=5))["shared"], [])
        self.assertEqual(self.borrowed.count(4), self.borrowed.count("qaytdi"))

    async def test_stats_need_rights(self):
        self.stats_ready(allowed=False)
        await self.refused("bermayapti", "stats", C)
        await self.refused("kanal va superguruh", "stats", 7)
        await self.refused("kanal admini", "stats_message", C, msgId=5)

    def test_chart_is_tolerant(self):
        chart = account_rich.chart
        for bad in (None, t.StatsGraphError("x"), t.StatsGraph(t.DataJSON("{")), t.StatsGraph(t.DataJSON("[]")), graph([["x"], ["y0"]]), graph([["x", 1, 2], ["y0", 1]])):
            self.assertEqual(chart(bad), {})
        self.assertEqual(chart(graph([["x", 1], ["y0", None]], colors={"y0": "red;}"}))["series"][0], {"name": "Obunachi", "color": "", "type": "line", "values": [0]})

    # ---------- rasmdagi matn ----------
    async def test_photo_text(self):
        photo = t.MessageMediaPhoto(photo=t.Photo(id=1, access_hash=1, file_reference=b"", date=NOW, sizes=[t.PhotoSize("x", 10, 10, 500)], dc_id=2))
        self.client.rows[5], seen = msg(5, media=photo), []

        async def load(_message, file=None):
            Path(file).write_bytes(b"rasm")
            return file

        async def read(file):
            seen.append(file)
            return [{"lang": "uz", "text": "Salom"}]
        self.client.download_media = load
        with mock.patch.object(photo_text, "read", read):
            self.assertEqual((await self.ask("photo_text", msgId=5))["items"][0]["text"], "Salom")
        self.assertFalse(seen[0].parent.exists())

        async def broken(file):
            seen.append(file)
            raise photo_text.OcrError("o'qilmadi")
        with mock.patch.object(photo_text, "read", broken):
            await self.refused("o'qilmadi", "photo_text", msgId=5)
        self.assertFalse(seen[1].parent.exists())
        self.client.rows[5] = msg(5)
        await self.refused("rasm yo'q", "photo_text", msgId=5)
        photo.ttl_seconds = 5
        self.client.rows[5] = msg(5, media=photo)
        with self.assertRaises(account_rich.ToolError):
            await self.ask("photo_text", msgId=5)
        self.client.rows[5] = msg(5, media=t.MessageMediaPhoto(photo=photo.photo), noforwards=True)
        with self.assertRaises(account_rich.ToolError):
            await self.ask("photo_text", msgId=5)
        self.assertEqual(len(seen), 2)

    # ---------- maxfiylik ----------
    async def test_privacy_exceptions(self):
        now = t.account.PrivacyRules([t.PrivacyValueAllowUsers([7]), t.PrivacyValueAllowChatParticipants([50, 60]), t.PrivacyValueAllowPremium(), t.PrivacyValueAllowContacts(), t.PrivacyValueDisallowAll()], [], [USER])
        self.client.answers["GetPrivacy"] = self.client.answers["SetPrivacy"] = now
        out = await self.ask("privacy_people", key="last_seen")
        self.assertEqual(([p["id"] for p in out["allow"]], out["deny"], out["chats"]), (["7"] if isinstance(out["allow"][0]["id"], str) else [7], [], 2))
        await self.ask("privacy_people_set", key="last_seen", deny=[9])
        self.assertEqual([type(r).__name__.removeprefix("InputPrivacyValue") for r in self.last.rules],
                         ["AllowUsers", "DisallowUsers", "AllowChatParticipants", "AllowPremium", "AllowContacts", "DisallowAll"])
        self.assertEqual((self.last.rules[0].users[0].user_id, self.last.rules[1].users[0].user_id, self.last.rules[2].chats), (7, 9, [50, 60]))
        await self.ask("privacy_people_set", key="last_seen", allow=[])
        self.assertNotIn("InputPrivacyValueAllowUsers", [type(r).__name__ for r in self.last.rules])
        await self.refused("Bir odam", "privacy_people_set", key="last_seen", allow=[7], deny=[7])
        await self.refused("berilmagan", "privacy_people_set", key="last_seen")

    # ---------- oynaga boradigan ko'rinish ----------
    def test_poll_and_todo_view(self):
        row = poll_msg(5, "Bugun", "Erta", public_voters=True, open_answers=True, hide_results_until_close=True, close_period=600)
        view = self.ghost._poll(row)
        self.assertEqual((view["public"], view["open"], view["hidden"], view["solution"]), (True, True, True, ""))
        self.assertEqual(view["close_at"], int(NOW.timestamp()) + 600)
        row = todo_msg(6, others_can_complete=True)
        row.media.completions = [t.TodoCompletion(2, t.PeerUser(7), NOW)]
        row._entities = {7: USER}
        view = todo_list(row)
        self.assertEqual((view["complete"], view["append"], view["items"][0]), (True, False, {"id": 1, "text": "ish 1"}))
        self.assertEqual((view["items"][1]["done"], view["items"][1]["by"]), (True, "Ali"))
        row.fwd_from = t.MessageFwdHeader(date=NOW)
        self.assertFalse(todo_list(row)["complete"])
        row.noforwards = True
        self.assertEqual(todo_list(row), {"protected": True})
        self.assertIsNone(todo_list(msg(7)))

    def test_lists_are_joined(self):
        self.assertLessEqual(account_rich.RICH_READ, READ)
        self.assertLessEqual(account_rich.RICH_WRITE, WRITE)


# asosiy sinfdagi sinovlar bu yerda takrorlanmasin
for name in dir(Base):
    if name.startswith("test_") and name not in RichTest.__dict__:
        setattr(RichTest, name, None)
del Base

if __name__ == "__main__":
    unittest.main()
