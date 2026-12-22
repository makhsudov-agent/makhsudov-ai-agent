import os
import subprocess
import sys
import unittest

import power


class Power(unittest.TestCase):
    def tearDown(self):
        power.boost(False)

    def test_on_off_and_repeat(self):
        want = os.name == "nt"
        self.assertEqual(power.boost(True, awake=True), want)
        self.assertEqual(power.boost({"id": 1}, awake=True), want)
        self.assertEqual(power._state["awake"], want)
        self.assertFalse(power.boost(None))
        self.assertEqual(power._state, {"fast": False, "awake": False})

    @unittest.skipUnless(os.name == "nt", "faqat Windows")
    def test_child(self):
        p = subprocess.Popen([sys.executable, "-c", "input()"], stdin=subprocess.PIPE)
        try:
            self.assertTrue(power.boost_child(p.pid))
        finally:
            p.communicate(b"\n")
        self.assertFalse(power.boost_child(0))


if __name__ == "__main__":
    unittest.main()
