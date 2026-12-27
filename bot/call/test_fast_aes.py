"""Tez shifrlash natijasi Telethon'ning sof Python usuli bilan bayt-bayt bir xil bo'lishi shart."""
import os
import unittest

import fast_aes
from telethon.crypto import aes


def slow(name, data, key, iv):
    keep = aes.cryptg, aes.libssl.encrypt_ige, aes.libssl.decrypt_ige
    aes.cryptg = aes.libssl.encrypt_ige = aes.libssl.decrypt_ige = None
    try:
        return ORIGINAL[name](data, key, iv)
    finally:
        aes.cryptg, aes.libssl.encrypt_ige, aes.libssl.decrypt_ige = keep


ORIGINAL = {n: getattr(aes.AES, n) for n in ("encrypt_ige", "decrypt_ige")}


class FastAes(unittest.TestCase):
    def setUp(self):
        self.pair = fast_aes.load()
        if self.pair is None:
            self.skipTest("bu kompyuterda libcrypto yo'q")

    def test_matches_python(self):
        for bits in (16, 24, 32):
            for size in (16, 48, 1040, 4096):
                key, iv, data = os.urandom(bits), os.urandom(32), os.urandom(size)
                sealed = self.pair[0](data, key, iv)
                self.assertEqual(sealed, slow("encrypt_ige", data, key, iv))
                self.assertEqual(slow("decrypt_ige", sealed, key, iv), data)
                self.assertEqual(self.pair[1](sealed, key, iv), data)

    def test_padding_and_bad_input(self):
        key, iv = os.urandom(32), os.urandom(32)
        self.assertEqual(self.pair[1](self.pair[0](b"salom", key, iv), key, iv)[:5], b"salom")
        self.assertEqual(self.pair[0](b"", key, iv), b"")
        for args in ((b"x" * 15, key, iv), (b"x" * 16, b"short", iv), (b"x" * 16, key, iv[:16])):
            with self.assertRaises(ValueError):
                self.pair[1](*args)

    def test_install_is_fast(self):
        self.assertIn(fast_aes.install(), ("cryptg", "libcrypto"))
        key, iv, data = os.urandom(32), os.urandom(32), os.urandom(1 << 20)
        self.assertEqual(aes.AES.decrypt_ige(aes.AES.encrypt_ige(data, key, iv), key, iv), data)


if __name__ == "__main__":
    unittest.main()
