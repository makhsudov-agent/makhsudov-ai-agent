import unittest
from unittest.mock import patch

import sidecar


class PrimarySidecarSecurityTest(unittest.TestCase):
    def test_explain_does_not_return_credentials_or_session_path(self):
        error = RuntimeError("api_hash=unit-api-secret session=C:\\private\\account.session password=unit-password")
        with patch.object(sidecar, "API_HASH", "unit-api-secret"), \
             patch.object(sidecar, "SECRET", "unit-call-secret"), \
             patch.object(sidecar, "SESSION", "C:\\private\\account.session"):
            _kind, message = sidecar.explain(error)
        self.assertNotIn("unit-api-secret", message)
        self.assertNotIn("unit-call-secret", message)
        self.assertNotIn("C:\\private\\account.session", message)
        self.assertNotIn("unit-password", message)
        self.assertIn("[REDACTED]", message)


if __name__ == "__main__":
    unittest.main()
