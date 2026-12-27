import json
import tempfile
import unittest
from pathlib import Path

from confirmation import ReplayStore, binding_for_sidecar, make_proof, requires_confirmation, verify_proof


class ConfirmationTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.key = "s" * 64
        self.body = {"action": "send", "peer": 7, "text": "salom"}
        self.raw = json.dumps(self.body, ensure_ascii=False, separators=(",", ":"))
        self.binding = binding_for_sidecar("/send", self.body, "acc-1")

    def tearDown(self):
        self.tmp.cleanup()

    def token(self, **kwargs):
        return make_proof(key=self.key, binding=self.binding, raw_json=self.raw,
                          now_ms=1000, nonce="b" * 48, **kwargs)

    def verify(self, token, *, raw=None, body=None, account="acc-1", now=2000, name="case"):
        return verify_proof(token, key=self.key, pathname="/send", body=body or self.body,
                            raw_json=self.raw if raw is None else raw, account_id=account,
                            data_dir=self.root / name, now_ms=now)

    def test_valid_and_replay(self):
        token = self.token()
        self.assertTrue(self.verify(token))
        self.assertFalse(self.verify(token), "bir marta ishlatilgan proof tekrar qabul qilinmasin")

    def test_tamper_binding_and_raw_json(self):
        token = self.token()
        self.assertFalse(self.verify(token, raw=self.raw + " ", name="raw"))
        changed = dict(self.body, text="boshqa")
        self.assertFalse(self.verify(token, body=changed, raw=json.dumps(changed, separators=(",", ":")), name="body"))
        self.assertFalse(self.verify(token, account="other", name="account"))

    def test_expiry_and_missing_proof(self):
        token = self.token()
        self.assertFalse(self.verify(token, now=121001, name="expiry"))
        self.assertFalse(self.verify("", name="missing"))
        self.assertFalse(self.verify(self.key, name="persistent-key"))

    def test_read_and_mutation_classification(self):
        self.assertFalse(requires_confirmation("/live", {"action": "stories"}))
        self.assertTrue(requires_confirmation("/live", {"action": "send"}))
        self.assertTrue(requires_confirmation("/tools", {"action": "profile"}))
        self.assertFalse(requires_confirmation("/desk", {"action": "state"}))
        self.assertTrue(requires_confirmation("/desk", {"action": "hangup"}))

    def test_replay_store_persists(self):
        store = ReplayStore(self.root / "persistent")
        self.assertTrue(store.consume("c" * 48, 5000, 1000))
        self.assertFalse(ReplayStore(self.root / "persistent").consume("c" * 48, 5000, 1001))


if __name__ == "__main__":
    unittest.main()
