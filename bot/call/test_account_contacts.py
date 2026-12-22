import unittest
from types import SimpleNamespace as NS

from telethon.tl import types as t
from telethon.tl.functions import contacts

from account_tools import AccountTools, ToolError


PEER = t.InputPeerUser(7, 1)
INPUT_USER = t.InputUser(7, 1)


def user(uid=7, **kwargs):
    return t.User(id=uid, first_name=kwargs.pop("first_name", "Ali"), access_hash=1, **kwargs)


class Client:
    def __init__(self):
        self.entity = user()
        self.requests = []

    async def get_entity(self, peer):
        return self.entity

    async def get_input_entity(self, peer):
        return INPUT_USER

    async def __call__(self, request):
        self.requests.append(request)
        name = type(request).__name__
        if name == "GetContactsRequest":
            return NS(contacts=[NS(user_id=7, mutual=True)], users=[user(phone="998901234567")])
        if name == "ImportContactsRequest":
            contact = request.contacts[0]
            return NS(
                imported=[NS(user_id=7, client_id=contact.client_id)],
                users=[user(phone=contact.phone)], retry_contacts=[],
            )
        return NS()


class AccountContactsTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.client = Client()
        self.offline = 0

        async def resolve(peer):
            return PEER

        async def offline():
            self.offline += 1

        self.tools = AccountTools(self.client, NS(owner_id=10), resolve_peer=resolve, stay_offline=offline)

    async def test_contacts_read_is_safe_and_sorted(self):
        result = await self.tools.dispatch({"action": "contacts"})
        self.assertTrue(result["ok"])
        self.assertEqual(result["count"], 1)
        self.assertEqual(result["items"][0]["id"], 7)
        self.assertEqual(result["items"][0]["phone"], "998901234567")
        self.assertIsInstance(self.client.requests[-1], contacts.GetContactsRequest)

    async def test_contact_add_requires_confirmation_and_valid_phone(self):
        with self.assertRaises(ToolError) as ctx:
            await self.tools.dispatch({"action": "contact_add", "phone": "+998901234567", "firstName": "Ali"})
        self.assertEqual(ctx.exception.status, 403)
        self.assertFalse(self.client.requests)
        with self.assertRaises(ToolError):
            await self.tools.dispatch({"action": "contact_add", "confirm": True, "phone": "abc", "firstName": "Ali"})
        result = await self.tools.dispatch({
            "action": "contact_add", "confirm": True, "phone": "+998 (90) 123-45-67",
            "firstName": "Ali", "lastName": "Valiyev", "note": "do'st",
        })
        self.assertEqual(result["imported"][0]["id"], 7)
        request = self.client.requests[-1]
        self.assertIsInstance(request, contacts.ImportContactsRequest)
        self.assertEqual(request.contacts[0].phone, "+998901234567")
        self.assertEqual(request.contacts[0].first_name, "Ali")
        bytes(request)
        # invalid confirmed write ham finally/offline yo'lidan o'tadi
        self.assertEqual(self.offline, 2)

    async def test_contact_delete_and_note_are_confirmed_writes(self):
        for action in ("contact_delete", "contact_note"):
            with self.assertRaises(ToolError) as ctx:
                await self.tools.dispatch({"action": action, "peer": 7, "note": "yangi"})
            self.assertEqual(ctx.exception.status, 403)
        await self.tools.dispatch({"action": "contact_note", "peer": 7, "confirm": True, "note": "yangi"})
        self.assertIsInstance(self.client.requests[-1], contacts.UpdateContactNoteRequest)
        self.assertEqual(self.client.requests[-1].note.text, "yangi")
        await self.tools.dispatch({"action": "contact_delete", "peer": 7, "confirm": True})
        self.assertIsInstance(self.client.requests[-1], contacts.DeleteContactsRequest)
        bytes(self.client.requests[-1])
        self.client.entity = user(10, is_self=True)
        with self.assertRaises(ToolError):
            await self.tools.dispatch({"action": "contact_delete", "peer": 10, "confirm": True})


if __name__ == "__main__":
    unittest.main()
