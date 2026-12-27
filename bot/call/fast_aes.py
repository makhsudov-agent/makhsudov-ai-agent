"""Telegram shifrlashini (AES-IGE) tezlashtirish.

Telethon `cryptg` ni topmasa va Windowsda libssl ko'rinmasa, sof Python shifrlashga tushadi: soniyasiga atigi ~0,5 MB
va shu paytda butun xizmat qotib turadi. Bu modul Python bilan birga keladigan libcrypto-3.dll ni ulaydi: hech narsa
o'rnatilmaydi, tezlik yuzlab barobar oshadi. `cryptg` bor bo'lsa u ishlatiladi (yana ham tez).
"""
from __future__ import annotations

import ctypes
import ctypes.util
import os
import sys
from pathlib import Path


def _candidates():
    roots = [Path(sys.base_prefix) / "DLLs", Path(sys.base_prefix), Path(sys.base_exec_prefix) / "DLLs"]
    for name in ("libcrypto-3.dll", "libcrypto-3-x64.dll", "libcrypto-1_1.dll", "libcrypto-1_1-x64.dll"):
        for root in roots:
            if (root / name).is_file():
                yield str(root / name)
    found = ctypes.util.find_library("crypto")
    if found:
        yield found


def load():
    """(encrypt, decrypt) yoki None. Funksiyalar GIL ni qo'yib yuboradi: shifrlash boshqa ishlarni to'xtatmaydi."""
    for path in _candidates():
        try:
            lib = ctypes.CDLL(path)
            set_enc, set_dec, ige = lib.AES_set_encrypt_key, lib.AES_set_decrypt_key, lib.AES_ige_encrypt
        except (OSError, AttributeError):
            continue
        key_type = ctypes.c_uint8 * 256  # AES_KEY: 60 ta uint + raund soni (244 bayt), zaxira bilan
        for fn in (set_enc, set_dec):
            fn.argtypes, fn.restype = [ctypes.c_char_p, ctypes.c_int, ctypes.c_void_p], ctypes.c_int
        ige.argtypes = [ctypes.c_char_p, ctypes.c_void_p, ctypes.c_size_t, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_int]
        ige.restype = None

        def run(data, key, iv, encrypt, set_key):
            data = bytes(data)
            schedule = (ctypes.c_uint64 * 32).from_buffer(bytearray(ctypes.sizeof(key_type)))
            if len(iv) != 32 or len(data) % 16 or set_key(bytes(key), len(key) * 8, schedule):
                raise ValueError("AES kaliti yoki uzunligi noto'g'ri")
            out, vector = bytearray(len(data)), bytearray(iv)
            if data:
                ige(data, (ctypes.c_char * len(out)).from_buffer(out), len(data), schedule, (ctypes.c_char * 32).from_buffer(vector), encrypt)
            return bytes(out)

        def encrypt(data, key, iv):
            pad = len(data) % 16
            return run(bytes(data) + os.urandom(16 - pad) if pad else data, key, iv, 1, set_enc)

        def decrypt(data, key, iv):
            return run(data, key, iv, 0, set_dec)

        return encrypt, decrypt
    return None


def install() -> str:
    """Eng tez usulni tanlaydi: 'cryptg', 'libcrypto' yoki 'python' (juda sekin)."""
    try:
        from telethon.crypto import aes
    except ImportError:
        return "python"
    if getattr(aes, "cryptg", None):
        return "cryptg"
    pair = load()
    if pair is None:
        return "libssl" if aes.libssl.encrypt_ige else "python"
    aes.AES.encrypt_ige, aes.AES.decrypt_ige = staticmethod(pair[0]), staticmethod(pair[1])
    return "libcrypto"
