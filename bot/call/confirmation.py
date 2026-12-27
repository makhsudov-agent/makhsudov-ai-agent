"""Python sidecar uchun bir martalik, action-bound confirmation proof'lar.

Node bot `desktop-confirm.js` bilan bir xil token formatini ishlatadi. Sidecar
proof'i aniq yuborilgan JSON matni hashlarini tekshiradi; therefore JSON
key/order/format o'zgartirib payload'ni aldamzib bo'lmaydi.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import re
import time
from pathlib import Path
from typing import Any

DEFAULT_TTL_MS = 120_000
MAX_TTL_MS = 300_000
_READ_DESK = {"state", "history", "devices", "frame"}
_READ_LIVE = {"stories", "story_views"}


def _text(value: Any) -> str:
    return "" if value is None else str(value)


def binding_for_sidecar(pathname: str, body: dict[str, Any], account_id: str) -> dict[str, str]:
    action = _text(body.get("action") or "")
    if pathname == "/send":
        action = "send"
    elif pathname == "/edit":
        action = "edit"
    elif pathname == "/call":
        action = "call"
    elif pathname == "/hangup":
        action = "hangup"
    elif pathname == "/desk":
        action = _text(body.get("action") or "state")
    elif pathname not in {"/live", "/tools"}:
        action = pathname.lstrip("/")
    peer = body.get("peer", body.get("user_id", ""))
    return {"account": _text(account_id or "primary"), "peer": _text(peer), "action": action}


def requires_confirmation(pathname: str, body: dict[str, Any]) -> bool:
    if pathname in {"/send", "/edit", "/call", "/hangup", "/tools"}:
        return True
    if pathname == "/live":
        return _text(body.get("action") or "").lower() not in _READ_LIVE
    if pathname == "/desk":
        return _text(body.get("action") or "state").lower() not in _READ_DESK
    return False


def _b64encode(value: bytes) -> str:
    return base64.urlsafe_b64encode(value).rstrip(b"=").decode("ascii")


def _b64decode(value: str) -> bytes:
    return base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))


def _signature(key: str, encoded: str) -> str:
    return _b64encode(hmac.new(str(key).encode(), encoded.encode(), hashlib.sha256).digest())


def make_proof(*, key: str, binding: dict[str, str], raw_json: str, ttl_ms: int = DEFAULT_TTL_MS,
               now_ms: int | None = None, nonce: str = "") -> str:
    """Test va lokal vositlar uchun proof yaratadi; production Node bot ishlatadi."""
    now = int(time.time() * 1000) if now_ms is None else int(now_ms)
    ttl = max(1000, min(MAX_TTL_MS, int(ttl_ms)))
    payload = {
        "v": 1,
        "nonce": nonce or os.urandom(24).hex(),
        "iat": now,
        "exp": now + ttl,
        "account": _text(binding.get("account") or "primary"),
        "peer": _text(binding.get("peer") or ""),
        "action": _text(binding.get("action") or ""),
        "hash": hashlib.sha256(raw_json.encode()).hexdigest(),
    }
    encoded = _b64encode(json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode())
    return f"{encoded}.{_signature(key, encoded)}"


class ReplayStore:
    def __init__(self, directory: Path):
        self.directory = Path(directory)

    def _marker(self, nonce: str) -> Path:
        return self.directory / (hashlib.sha256(nonce.encode()).hexdigest() + ".used")

    def consume(self, nonce: str, expires_at: int, now_ms: int | None = None) -> bool:
        now = int(time.time() * 1000) if now_ms is None else int(now_ms)
        if not self.directory or not nonce or int(expires_at) <= now:
            return False
        self.directory.mkdir(parents=True, exist_ok=True, mode=0o700)
        marker = self._marker(nonce)
        for _attempt in range(2):
            try:
                fd = os.open(marker, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
                try:
                    os.write(fd, str(expires_at).encode())
                finally:
                    os.close(fd)
                return True
            except FileExistsError:
                try:
                    old = int(marker.read_text(encoding="utf-8"))
                    if old <= now:
                        marker.unlink()
                        continue
                except (OSError, ValueError):
                    pass
                return False
        return False


def verify_proof(token: str, *, key: str, pathname: str, body: dict[str, Any], raw_json: str,
                 account_id: str, data_dir: Path, now_ms: int | None = None,
                 replay: ReplayStore | None = None) -> bool:
    """HMAC + expiry + account/peer/action + raw payload hash + replay tekshiradi."""
    try:
        if not key or not token or len(token) > 8192:
            return False
        encoded, supplied = token.split(".", 1)
        if not hmac.compare_digest(supplied, _signature(key, encoded)):
            return False
        payload = json.loads(_b64decode(encoded))
        if not isinstance(payload, dict) or payload.get("v") != 1:
            return False
        nonce = _text(payload.get("nonce"))
        if not re.fullmatch(r"[0-9a-fA-F]{48,128}", nonce):
            return False
        now = int(time.time() * 1000) if now_ms is None else int(now_ms)
        issued = int(payload.get("iat"))
        expires = int(payload.get("exp"))
        if expires <= now or issued > now + 5000 or expires - issued > MAX_TTL_MS:
            return False
        binding = binding_for_sidecar(pathname, body, account_id)
        for field in ("account", "peer", "action"):
            if _text(payload.get(field)) != binding[field]:
                return False
        if _text(payload.get("hash")) != hashlib.sha256(raw_json.encode()).hexdigest():
            return False
        store = replay or ReplayStore(Path(data_dir) / "desktop-confirm-sidecar")
        return store.consume(nonce, expires, now)
    except (ValueError, TypeError, KeyError, json.JSONDecodeError, UnicodeError):
        return False


def confirmation_middleware(*, key: str, account_id: str, data_dir: Path, authed):
    """aiohttp app uchun reusable mutation guard; read-only handler'lar tegmaydi."""
    from aiohttp import web

    @web.middleware
    async def guard(request, handler):
        if request.method == "POST" and request.path in {"/send", "/edit", "/live", "/tools", "/desk", "/call", "/hangup"}:
            raw = await request.text()
            try:
                body = json.loads(raw)
            except Exception:
                return await handler(request)
            if isinstance(body, dict) and requires_confirmation(request.path, body):
                if not authed(request):
                    return web.Response(status=401)
                if not verify_proof(request.headers.get("x-sidecar-confirm", ""), key=key,
                                    pathname=request.path, body=body, raw_json=raw,
                                    account_id=account_id, data_dir=data_dir):
                    return web.json_response({"ok": False, "error": "Tasdiq kerak yoki proof yaroqsiz", "kind": "confirm"}, status=403)
        return await handler(request)

    return guard


__all__ = [
    "DEFAULT_TTL_MS", "MAX_TTL_MS", "ReplayStore", "binding_for_sidecar",
    "requires_confirmation", "make_proof", "verify_proof", "confirmation_middleware",
]
