"""Kompyuter boshqaruvi yordamchisi (bot/mcp/computer.js chaqiradi).

Ishlatish: python desktop.py <amal>   (argumentlar stdin orqali JSON, javob stdout ga bitta JSON qator)
Amallar: screenshot, click, move, scroll, type, key, windows, focus, open.
Sichqoncha, tugmalar va skrinshot: pyautogui + Pillow. Faqat Unicode matn yozish uchun Windows SendInput (ctypes).
"""
import ctypes
import json
import os
import re
import subprocess
import sys
import time

import pyautogui
from PIL import ImageGrab

pyautogui.FAILSAFE = True  # sichqonchani ekran burchagiga olib borsangiz, agent to'xtaydi
pyautogui.PAUSE = 0.05

SENSITIVE = re.compile(r"parol|password|пароль|bank|karta|card|payme|click\.uz|uzum ?bank|to.lov|payment|checkout|2fa|otp", re.I)
BLOCKED_KEYS = {"ctrl+alt+del", "ctrl+alt+delete", "win+l"}


def active_title():
    try:
        w = pyautogui.getActiveWindow()
        return (w.title if w else "") or ""
    except Exception:
        return ""


# ---- Unicode matn (o'zbek, rus harflari): KEYEVENTF_UNICODE ----
if sys.platform == "win32":
    from ctypes import wintypes

    ULONG_PTR = ctypes.c_size_t

    class KEYBDINPUT(ctypes.Structure):
        _fields_ = [("wVk", wintypes.WORD), ("wScan", wintypes.WORD), ("dwFlags", wintypes.DWORD), ("time", wintypes.DWORD), ("dwExtraInfo", ULONG_PTR)]

    class MOUSEINPUT(ctypes.Structure):
        _fields_ = [("dx", wintypes.LONG), ("dy", wintypes.LONG), ("mouseData", wintypes.DWORD), ("dwFlags", wintypes.DWORD), ("time", wintypes.DWORD), ("dwExtraInfo", ULONG_PTR)]

    class _U(ctypes.Union):
        _fields_ = [("ki", KEYBDINPUT), ("mi", MOUSEINPUT)]

    class INPUT(ctypes.Structure):
        _fields_ = [("type", wintypes.DWORD), ("u", _U)]

    def _send_unit(code, up):
        inp = INPUT(type=1, u=_U(ki=KEYBDINPUT(0, code, 0x0004 | (0x0002 if up else 0), 0, 0)))
        if ctypes.windll.user32.SendInput(1, ctypes.byref(inp), ctypes.sizeof(INPUT)) != 1:
            raise RuntimeError("Klaviatura kiritish rad etildi (himoyalangan oyna bo'lishi mumkin)")

    def type_unicode(text):
        for ch in text:
            if ch == "\r":
                continue
            if ch == "\n":
                pyautogui.press("enter")
                continue
            data = ch.encode("utf-16-le")
            for i in range(0, len(data), 2):
                unit = int.from_bytes(data[i:i + 2], "little")
                _send_unit(unit, False)
                _send_unit(unit, True)
            time.sleep(0.004)
else:
    def type_unicode(text):
        pyautogui.write(text, interval=0.01)


def screenshot(a):
    mon = a.get("monitor")
    img = ImageGrab.grab(all_screens=mon == "all")
    ox, oy = 0, 0
    if mon == "all" and sys.platform == "win32":
        # barcha monitorlar rasmi virtual ekranning chap-yuqori burchagidan boshlanadi (manfiy bo'lishi mumkin)
        ox = ctypes.windll.user32.GetSystemMetrics(76)  # SM_XVIRTUALSCREEN
        oy = ctypes.windll.user32.GetSystemMetrics(77)  # SM_YVIRTUALSCREEN
    w, h = img.size
    max_w = int(a.get("maxWidth") or 1366)
    scale = max(1.0, w / float(max_w))
    small = img.resize((round(w / scale), round(h / scale))) if scale > 1 else img
    small.convert("RGB").save(a["path"], "JPEG", quality=80)
    return {"path": a["path"], "width": small.size[0], "height": small.size[1], "scale": scale, "offsetX": ox, "offsetY": oy, "window": active_title()}


def main():
    action = sys.argv[1] if len(sys.argv) > 1 else ""
    raw = sys.stdin.read() or "{}"
    a = json.loads(raw)
    if action == "screenshot":
        return screenshot(a)
    if action == "click":
        pyautogui.click(int(a["x"]), int(a["y"]), clicks=2 if a.get("double") else 1, button=a.get("button") or "left")
        return {"window": active_title()}
    if action == "move":
        pyautogui.moveTo(int(a["x"]), int(a["y"]), duration=0.1)
        return {}
    if action == "scroll":
        if a.get("x") is not None:
            pyautogui.moveTo(int(a["x"]), int(a["y"]))
        pyautogui.scroll(int(a.get("notches", 0)) * 120)
        return {}
    if action == "type":
        t = active_title()
        if SENSITIVE.search(t):
            raise RuntimeError(f"Faol oyna ({t}) parol/to'lov oynasiga o'xshaydi: agent bu yerga yozmaydi.")
        type_unicode(str(a.get("text", "")))
        return {"window": t}
    if action == "key":
        keys = str(a.get("keys", "")).lower().replace(" ", "")
        if keys in BLOCKED_KEYS:
            raise RuntimeError("Bu birikma taqiqlangan")
        parts = [{"control": "ctrl", "return": "enter", "escape": "esc", "del": "delete"}.get(k, k) for k in keys.split("+") if k]
        bad = [k for k in parts if k not in pyautogui.KEYBOARD_KEYS]
        if bad:
            raise RuntimeError("Noma'lum tugma: " + ", ".join(bad))
        pyautogui.hotkey(*parts) if len(parts) > 1 else pyautogui.press(parts[0])
        return {"window": active_title()}
    if action == "windows":
        wins = [w for w in pyautogui.getAllWindows() if w.title and w.visible][:40]
        return {"active": active_title(), "windows": [{"title": w.title, "app": "", "pid": 0} for w in wins]}
    if action == "focus":
        q = str(a.get("title", "")).lower()
        for w in pyautogui.getAllWindows():
            if w.title and q in w.title.lower():
                if w.isMinimized:
                    w.restore()
                try:
                    w.activate()
                except Exception:
                    pyautogui.press("alt")
                    w.activate()
                time.sleep(0.15)
                return {"window": active_title()}
        raise RuntimeError("Oyna topilmadi: " + q)
    if action == "open":
        target = str(a.get("target", ""))
        if a.get("args"):
            subprocess.Popen([target] + str(a["args"]).split(), close_fds=True)
        else:
            os.startfile(target)  # dastur nomi, fayl, papka yoki havola
        return {}
    raise RuntimeError("Noma'lum amal: " + action)


if __name__ == "__main__":
    try:
        out = main() or {}
        out["ok"] = True
    except pyautogui.FailSafeException:
        out = {"ok": False, "error": "To'xtatildi: sichqoncha ekran burchagiga olib borildi (favqulodda to'xtatish)."}
    except Exception as e:  # noqa: BLE001 - xato matni agentga qaytadi
        out = {"ok": False, "error": str(e)}
    sys.stdout.write(json.dumps(out, ensure_ascii=False))
