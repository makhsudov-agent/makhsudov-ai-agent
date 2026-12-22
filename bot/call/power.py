"""
Qo'ng'iroq vaqtida quvvat rejimi (Windows).

Noutbuk batareyada bo'lsa, Windows oynasiz jarayonlarni tejamkor rejimga o'tkazib, bir necha barobar sekinlashtiradi:
video uzilib-uzilib ketadi. Qo'ng'iroq (yoki kamera sinovi) davomida shu cheklov olinadi va kompyuter uxlab qolmaydi;
tugashi bilan hammasi Windows ixtiyoriga qaytadi. Boshqa tizimlarda hech narsa qilmaydi.
"""
import os

_state = {"fast": False, "awake": False}
_THROTTLING = 4  # ProcessPowerThrottling
_ABOVE_NORMAL, _NORMAL = 0x8000, 0x20
_CONTINUOUS, _SYSTEM, _DISPLAY = 0x80000000, 0x1, 0x2


def _api():
    import ctypes
    from ctypes import wintypes as w
    k = ctypes.WinDLL("kernel32", use_last_error=True)
    k.GetCurrentProcess.restype = w.HANDLE
    k.OpenProcess.restype = w.HANDLE
    k.OpenProcess.argtypes = [w.DWORD, w.BOOL, w.DWORD]
    k.CloseHandle.argtypes = [w.HANDLE]
    k.SetProcessInformation.argtypes = [w.HANDLE, ctypes.c_int, ctypes.c_void_p, w.DWORD]
    k.SetPriorityClass.argtypes = [w.HANDLE, w.DWORD]
    k.SetThreadExecutionState.argtypes = [w.DWORD]
    k.SetThreadExecutionState.restype = w.DWORD
    return ctypes, w, k


def _throttle(handle, fast, api):
    ctypes, w, k = api
    # (versiya, boshqariladigan bayroq, holat): fast -> cheklov aniq o'chiriladi, aks holda qaror Windowsniki
    row = (w.ULONG * 3)(1, 1 if fast else 0, 0)
    ok = bool(k.SetProcessInformation(handle, _THROTTLING, ctypes.byref(row), ctypes.sizeof(row)))
    k.SetPriorityClass(handle, _ABOVE_NORMAL if fast else _NORMAL)
    return ok


def boost(fast, awake=False):
    """O'z jarayonimiz uchun. Takror chaqirish xavfsiz; xato qo'ng'iroqni to'xtatmaydi."""
    fast, awake = bool(fast), bool(awake)
    if os.name != "nt" or (fast, awake) == (_state["fast"], _state["awake"]):
        return _state["fast"]
    try:
        api = _api()
        if fast != _state["fast"]:
            _throttle(api[2].GetCurrentProcess(), fast, api)
        if awake != _state["awake"]:
            api[2].SetThreadExecutionState(_CONTINUOUS | (_SYSTEM | _DISPLAY if awake else 0))
        _state.update(fast=fast, awake=awake)
    except (OSError, AttributeError) as e:
        print("quvvat rejimi o'zgarmadi:", repr(e))
    return _state["fast"]


def boost_child(pid):
    """Qo'ng'iroq uchun ochilgan ffmpeg: u qisqa yashaydi, qaytarish shart emas."""
    if os.name != "nt" or not pid:
        return False
    try:
        api = _api()
        handle = api[2].OpenProcess(0x0200, False, int(pid))  # PROCESS_SET_INFORMATION
        if not handle:
            return False
        try:
            return _throttle(handle, True, api)
        finally:
            api[2].CloseHandle(handle)
    except (OSError, AttributeError):
        return False
