import unittest

import account_sidecar as sidecar


class RedactionTest(unittest.TestCase):
    def test_credentials_paths_and_auth_markers_are_removed(self):
        cleaned = sidecar.redact_text(
            "api_hash=unit-api-secret CALL_SECRET=unit-call-secret "
            "session=C:\\private\\account.session __MAKHSUDOV_TELEGRAM_2FA_REQUIRED__ otp=123456",
            ["unit-api-secret", "unit-call-secret", "C:\\private\\account.session"],
        )
        for secret in ("unit-api-secret", "unit-call-secret", "C:\\private\\account.session", "123456", "__MAKHSUDOV_TELEGRAM_2FA_REQUIRED__"):
            self.assertNotIn(secret, cleaned)
        self.assertIn("[REDACTED]", cleaned)

    def test_normal_error_remains_readable(self):
        self.assertEqual(sidecar.redact_text("Telegram offline", []), "Telegram offline")


if __name__ == "__main__":
    unittest.main()
