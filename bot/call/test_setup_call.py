import asyncio
import contextlib
import importlib.util
import io
import os
import sys
import types
import unittest
from pathlib import Path
from unittest.mock import patch


HERE = Path(__file__).resolve().parent


def load_setup():
    """setup_call ni og'ir sidecar dependencies'siz, faqat konstantalari bilan yuklaydi."""
    sidecar = types.ModuleType("sidecar")
    sidecar.API_ID = 12345
    sidecar.API_HASH = "test-api-hash"
    sidecar.SESSION = str(HERE / "test-session")
    spec = importlib.util.spec_from_file_location("setup_call_under_test", HERE / "setup_call.py")
    module = importlib.util.module_from_spec(spec)
    with patch.dict(sys.modules, {"sidecar": sidecar}):
        spec.loader.exec_module(module)
    return module


def fake_telethon(client_class=None):
    telethon = types.ModuleType("telethon")
    errors = types.ModuleType("telethon.errors")

    class SessionPasswordNeededError(Exception):
        pass

    class PasswordHashInvalidError(Exception):
        pass

    errors.SessionPasswordNeededError = SessionPasswordNeededError
    errors.PasswordHashInvalidError = PasswordHashInvalidError
    telethon.errors = errors
    if client_class is not None:
        telethon.TelegramClient = client_class
    return {"telethon": telethon, "telethon.errors": errors}, SessionPasswordNeededError


class SetupCallTest(unittest.IsolatedAsyncioTestCase):
    async def test_qr_url_and_2fa_prompt_never_reach_stdout_in_background_mode(self):
        module = load_setup()
        modules, password_error = fake_telethon()
        secret_url = "https://login.telegram.org/?secret=MAXFIY-QR-URL-7731"

        class QR:
            url = secret_url

            async def wait(self, timeout):
                raise password_error()

        class Client:
            async def qr_login(self):
                return QR()

        output = io.StringIO()
        with patch.dict(sys.modules, modules), patch.dict(os.environ, {"LOGIN_QR_ONLY": "1", "LOGIN_MODE": "1"}), \
                patch.object(module, "show_qr", lambda url: None), patch.object(module.webbrowser, "open", lambda url: None), \
                patch.object(module.getpass, "getpass", side_effect=AssertionError("2FA input fon rejimida chaqirilmasligi kerak")), \
                contextlib.redirect_stdout(output):
            result = await module.qr_login(Client())
        self.assertFalse(result)
        self.assertNotIn(secret_url, output.getvalue())
        self.assertIn("2FA", output.getvalue())

    async def test_login_mode_one_never_falls_back_to_interactive_phone_input(self):
        module = load_setup()
        started = []

        class Client:
            def __init__(self, *args):
                pass

            async def connect(self):
                return None

            async def is_user_authorized(self):
                return False

            async def disconnect(self):
                return None

            async def start(self):
                started.append("interactive")
                raise AssertionError("fon rejimida client.start() chaqirilmasligi kerak")

        modules, _ = fake_telethon(Client)

        async def failed_qr(client):
            return False

        with patch.dict(sys.modules, modules), patch.dict(os.environ, {"LOGIN_QR_ONLY": "0", "LOGIN_MODE": "1"}), \
                patch.object(module, "qr_login", failed_qr), patch("builtins.input", side_effect=AssertionError("input fon rejimida chaqirilmasligi kerak")), \
                contextlib.redirect_stdout(io.StringIO()):
            result = await module.main()
        self.assertEqual(result, 1)
        self.assertEqual(started, [])

    async def test_broker_2fa_reads_stdin_without_echoing_secret(self):
        module = load_setup()
        modules, password_error = fake_telethon()
        secret_url = "https://login.telegram.org/?secret=MAXFIY-QR-URL-7731"
        secret_password = "MAXFIY-2FA-PASSWORD-9182"

        class QR:
            url = secret_url

            async def wait(self, timeout):
                raise password_error()

        class Client:
            def __init__(self):
                self.passwords = []

            async def qr_login(self):
                return QR()

            async def sign_in(self, password):
                self.passwords.append(password)

        client = Client()
        output = io.StringIO()
        with patch.dict(sys.modules, modules), patch.dict(os.environ, {"LOGIN_BROKER": "1", "LOGIN_QR_ONLY": "1", "LOGIN_MODE": "1"}), \
                patch.object(module, "show_qr", lambda url: None), patch.object(module.webbrowser, "open", lambda url: None), \
                patch.object(module.sys, "stdin", io.StringIO(secret_password + "\n")), \
                patch.object(module.getpass, "getpass", side_effect=AssertionError("broker getpass chaqirilmasligi kerak")), \
                contextlib.redirect_stdout(output):
            result = await module.qr_login(client)
        self.assertTrue(result)
        self.assertEqual(client.passwords, [secret_password])
        self.assertIn(module.BROKER_2FA_SIGNAL, output.getvalue())
        self.assertNotIn(secret_password, output.getvalue())
        self.assertNotIn(secret_url, output.getvalue())

    async def test_broker_qr_without_2fa_does_not_request_password(self):
        module = load_setup()
        modules, _ = fake_telethon()

        class QR:
            url = "https://login.telegram.org/?secret=ordinary"

            async def wait(self, timeout):
                return None

        class Client:
            async def qr_login(self):
                return QR()

            async def sign_in(self, password):
                raise AssertionError("2FA bo'lmaganda sign_in chaqirilmasligi kerak")

        output = io.StringIO()
        with patch.dict(sys.modules, modules), patch.dict(os.environ, {"LOGIN_BROKER": "1", "LOGIN_QR_ONLY": "1", "LOGIN_MODE": "1"}), \
                patch.object(module, "show_qr", lambda url: None), patch.object(module.webbrowser, "open", lambda url: None), \
                patch.object(module.sys, "stdin", io.StringIO("must-not-be-read\n")), \
                contextlib.redirect_stdout(output):
            result = await module.qr_login(Client())
        self.assertTrue(result)
        self.assertNotIn(module.BROKER_2FA_SIGNAL, output.getvalue())

    async def test_broker_2fa_can_retry_after_invalid_password(self):
        module = load_setup()
        modules, password_error = fake_telethon()
        invalid_error = modules["telethon.errors"].PasswordHashInvalidError

        class QR:
            url = "https://login.telegram.org/?secret=retry"

            async def wait(self, timeout):
                raise password_error()

        class Client:
            def __init__(self):
                self.passwords = []

            async def qr_login(self):
                return QR()

            async def sign_in(self, password):
                self.passwords.append(password)
                if len(self.passwords) == 1:
                    raise invalid_error()

        client = Client()
        output = io.StringIO()
        with patch.dict(sys.modules, modules), patch.dict(os.environ, {"LOGIN_BROKER": "1", "LOGIN_QR_ONLY": "1", "LOGIN_MODE": "1"}), \
                patch.object(module, "show_qr", lambda url: None), patch.object(module.webbrowser, "open", lambda url: None), \
                patch.object(module.sys, "stdin", io.StringIO("bad-password\ngood-password\n")), \
                contextlib.redirect_stdout(output):
            result = await module.qr_login(client)
        self.assertTrue(result)
        self.assertEqual(client.passwords, ["bad-password", "good-password"])
        self.assertEqual(output.getvalue().count(module.BROKER_2FA_SIGNAL), 2)
        self.assertNotIn("bad-password", output.getvalue())
        self.assertNotIn("good-password", output.getvalue())


if __name__ == "__main__":
    unittest.main()
