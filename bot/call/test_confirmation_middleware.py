import json
import tempfile
import unittest
from pathlib import Path

from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer

from confirmation import binding_for_sidecar, confirmation_middleware, make_proof


class ConfirmationMiddlewareTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.key = "s" * 64
        self.calls = []

        async def send(request):
            self.calls.append(await request.json())
            return web.json_response({"ok": True})

        async def live(request):
            self.calls.append(await request.json())
            return web.json_response({"ok": True})

        app = web.Application(middlewares=[confirmation_middleware(
            key=self.key, account_id="primary", data_dir=self.root,
            authed=lambda request: request.headers.get("x-call-secret") == self.key,
        )])
        app.router.add_post("/send", send)
        app.router.add_post("/live", live)
        self.client = TestClient(TestServer(app))
        await self.client.start_server()

    async def asyncTearDown(self):
        await self.client.close()
        self.tmp.cleanup()

    def proof(self, path, body, raw):
        return make_proof(key=self.key, binding=binding_for_sidecar(path, body, "primary"), raw_json=raw)

    async def test_direct_mutation_requires_valid_single_use_proof(self):
        body = {"action": "send", "peer": 7, "text": "salom"}
        raw = json.dumps(body, separators=(",", ":"))
        headers = {"x-call-secret": self.key, "content-type": "application/json"}
        response = await self.client.post("/send", data=raw, headers=headers)
        self.assertEqual(response.status, 403)
        self.assertEqual(self.calls, [])

        proof = self.proof("/send", body, raw)
        response = await self.client.post("/send", data=raw, headers={**headers, "x-sidecar-confirm": proof})
        self.assertEqual(response.status, 200)
        self.assertEqual(len(self.calls), 1)
        response = await self.client.post("/send", data=raw, headers={**headers, "x-sidecar-confirm": proof})
        self.assertEqual(response.status, 403, "replay handler'ga kirmaslik kerak")
        self.assertEqual(len(self.calls), 1)

    async def test_tamper_and_wrong_account_fail_closed(self):
        body = {"action": "send", "peer": 7, "text": "salom"}
        raw = json.dumps(body, separators=(",", ":"))
        proof = self.proof("/send", body, raw)
        changed = dict(body, text="o'zgartirildi")
        changed_raw = json.dumps(changed, separators=(",", ":"))
        response = await self.client.post("/send", data=changed_raw, headers={
            "x-call-secret": self.key, "content-type": "application/json", "x-sidecar-confirm": proof,
        })
        self.assertEqual(response.status, 403)
        self.assertEqual(self.calls, [])

    async def test_read_only_live_does_not_need_sidecar_proof(self):
        response = await self.client.post("/live", json={"action": "stories", "peer": "me"}, headers={"x-call-secret": self.key})
        self.assertEqual(response.status, 200)
        self.assertEqual(len(self.calls), 1)


if __name__ == "__main__":
    unittest.main()
