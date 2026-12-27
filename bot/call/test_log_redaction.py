import io
import unittest

from log_redaction import RedactingStream, redact_text


class LogRedactionTest(unittest.TestCase):
    def test_split_secret_is_buffered_until_complete_line(self):
        target = io.StringIO()
        stream = RedactingStream(target, ["split-secret-value"])
        stream.write("api_hash=split-")
        self.assertEqual(target.getvalue(), "")
        stream.write("secret-value\n")
        self.assertNotIn("split-secret-value", target.getvalue())
        self.assertIn("[REDACTED]", target.getvalue())

    def test_sensitive_assignment_and_exit_flush(self):
        target = io.StringIO()
        stream = RedactingStream(target, [])
        stream.write("password=abc")
        stream.write("def\n")
        self.assertNotIn("abcdef", target.getvalue())
        stream.write("session=C:\\private\\account.session")
        stream.finish()
        self.assertNotIn("C:\\private\\account.session", target.getvalue())
        self.assertIn("[REDACTED]", target.getvalue())

    def test_normal_lines_and_markers_remain_safe(self):
        self.assertEqual(redact_text("Telegram offline", []), "Telegram offline")
        cleaned = redact_text("__MAKHSUDOV_TELEGRAM_2FA_REQUIRED__ otp=123456", [])
        self.assertNotIn("123456", cleaned)
        self.assertNotIn("__MAKHSUDOV_TELEGRAM_2FA_REQUIRED__", cleaned)


if __name__ == "__main__":
    unittest.main()
