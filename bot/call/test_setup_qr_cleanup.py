import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from test_setup_call import fake_telethon, load_setup


class SetupQrCleanupTest(unittest.IsolatedAsyncioTestCase):
    async def test_qr_file_removed_on_noninteractive_failure_and_exception(self):
        for exceptional in (False, True):
            with self.subTest(exceptional=exceptional), tempfile.TemporaryDirectory() as tmp:
                module = load_setup()
                qr_file = Path(tmp) / "login-qr.html"
                qr_file.write_text("credential-like-url", encoding="utf-8")

                class Client:
                    def __init__(self, *args):
                        pass

                    async def connect(self):
                        return None

                    async def is_user_authorized(self):
                        return False

                    async def disconnect(self):
                        return None

                    async def qr_login(self):
                        if exceptional:
                            raise RuntimeError("fake login failure")
                        return False

                modules, _ = fake_telethon(Client)
                with patch.dict(os.environ, {"LOGIN_QR_ONLY": "1", "LOGIN_MODE": "1"}), \
                        patch.dict(sys.modules, modules), \
                        patch.object(module, "QR_FILE", qr_file), \
                        patch.object(module, "show_qr", lambda url: qr_file.write_text(url, encoding="utf-8")), \
                        patch.object(module.webbrowser, "open", lambda url: None):
                    if exceptional:
                        with self.assertRaises(RuntimeError):
                            await module.main()
                    else:
                        # False QR object would loop; force the noninteractive failure path directly.
                        async def failed_qr(_client):
                            return False
                        with patch.object(module, "qr_login", failed_qr):
                            self.assertEqual(await module.main(), 1)
                self.assertFalse(qr_file.exists(), "QR URL file must not remain after login exits")


if __name__ == "__main__":
    unittest.main()
