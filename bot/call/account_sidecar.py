"""Izolangan Telegram account uchun lightweight chat sidecar.

Bu modul qo'ng'iroq (PyTgCalls) ochmaydi. Primary account existing sidecar.py'da
qoladi; additional account'lar alohida TelegramClient, Ghost archive, AccountTools
va LiveActions bilan ishlaydi. Faqat localhost va x-call-secret bilan.
"""
from __future__ import annotations

import asyncio
import base64
import json
import os
import re
import sys
import urllib.request
from pathlib import Path
from typing import Any

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import fast_aes  # noqa: E402
from account_tools import AccountTools, ToolError  # noqa: E402
from ghost import Ghost  # noqa: E402
from live_actions import LiveActionError, LiveActions  # noqa: E402
from confirmation import confirmation_middleware  # noqa: E402
from log_redaction import install_log_redaction, redact_text as shared_redact_text  # noqa: E402


def load_env() -> dict[str, str]:
    env: dict[str, str] = {}
    path = Path(os.environ.get("BOT_ENV_FILE") or (HERE.parent / ".env"))
    if path.exists():
        for line in path.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                key, value = line.split("=", 1)
                env[key.strip()] = value.strip().strip('"').strip("'")
    allowed = {
        "TG_API_ID", "TG_API_HASH", "CALL_SECRET", "BRIDGE_SECRET", "CALL_PORT", "SIDECAR_PORT", "OWNER_ID",
        "BOT_ENV_FILE", "BOT_DATA_DIR", "BOT_LOG_DIR", "CALL_SESSION", "CALL_PYTHON",
        "CALL_ACCOUNT_ID", "ACCOUNT_RELAY_DIR", "FFMPEG_BIN",
    }
    env.update({key: value for key, value in os.environ.items()
                if key in allowed or key.startswith("GHOST_") or key in ("CALL_LIVE", "CALL_STREAM")})
    return env


ENV = load_env()
DATA_DIR = Path(ENV.get("BOT_DATA_DIR") or (HERE.parent / "data")).resolve()
API_ID = int(ENV.get("TG_API_ID", "0") or 0)
API_HASH = ENV.get("TG_API_HASH", "")
SECRET = ENV.get("CALL_SECRET", "")
BRIDGE_SECRET = ENV.get("BRIDGE_SECRET") or SECRET
BRIDGE = f"http://127.0.0.1:{ENV.get('CALL_PORT', '8790')}"
SIDECAR_PORT = int(ENV.get("SIDECAR_PORT", "8801"))
OWNER_ID = int(ENV.get("OWNER_ID", "0") or 0)
ACCOUNT_ID = re.sub(r"[^a-z0-9_-]", "", str(ENV.get("CALL_ACCOUNT_ID") or "additional").lower())[:64] or "additional"
SESSION = ENV.get("CALL_SESSION") or str(DATA_DIR / "call" / "kibriddin_call")
if SESSION.endswith(".session"):
    SESSION = SESSION[:-len(".session")]
RELAY_DIR = Path(ENV.get("ACCOUNT_RELAY_DIR") or (DATA_DIR / "tmp" / "relay")).resolve()


def env_bool(value: Any, default: bool = False) -> bool:
    if value is None or value == "":
        return default
    return str(value).strip().lower() not in {"0", "false", "off", "no", "yoq"}


def redact_text(value: Any, secrets=None) -> str:
    """Remove credentials/session paths before an error reaches UI or a log."""
    values = (API_HASH, SECRET, BRIDGE_SECRET, SESSION) if secrets is None else secrets
    # Keep the sidecar's historical response-size limit while sharing the
    # streaming-safe implementation with the primary sidecar.
    return shared_redact_text(value, values)[:2000]


install_log_redaction((API_HASH, SECRET, BRIDGE_SECRET, SESSION))


def explain(error: Exception) -> tuple[str, str]:
    name = type(error).__name__
    text = redact_text(error)
    lowered = text.lower()
    if "privacy" in name.lower() or "privacy" in lowered:
        return "privacy", "Telegram maxfiylik sozlamasi bu amalni rad etdi."
    if "blocked" in name.lower() or "userisblocked" in lowered:
        return "blocked", "Bu account blocked holatida."
    if "floodwait" in name.lower() or "flood" in lowered:
        return "flood", "Telegram FloodWait qaytardi; keyinroq urinib ko'ring."
    if any(word in lowered for word in ("disconnect", "network", "timeout", "connection", "offline")):
        return "offline", "Telegram ulanishi uzildi yoki sidecar qayta ulanmoqda."
    return "other", f"{name}: {text}"[:240]


async def ensure_client_connected(client: Any) -> None:
    check = getattr(client, "is_connected", None)
    if callable(check) and not check():
        await client.connect()


class ChatAccountService:
    """HTTP'dan mustaqil, test qilinadigan account-scoped servis."""

    def __init__(self, client: Any, ghost: Ghost, tools: AccountTools, live: LiveActions, *, account_id: str, me: Any = None, authorized: bool = False):
        self.client = client
        self.ghost = ghost
        self.tools = tools
        self.live = live
        self.account_id = account_id
        self.me = me
        self.authorized = bool(authorized)

    def identity(self) -> dict[str, Any]:
        me = self.me
        name = " ".join(str(x or "") for x in (getattr(me, "first_name", ""), getattr(me, "last_name", ""))).strip()
        return {"id": self.account_id, "name": name, "username": getattr(me, "username", "") or ""}

    async def health(self) -> dict[str, Any]:
        connected = False
        try:
            connected = bool(self.client.is_connected()) if callable(getattr(self.client, "is_connected", None)) else True
        except Exception:
            connected = False
        identity = self.identity()
        return {
            "ok": self.authorized and connected, "in_call": False,
            "name": identity["name"], "username": identity["username"],
            "account": identity, "reason": "" if self.authorized and connected else "auth",
        }

    async def dispatch(self, pathname: str, body: dict[str, Any]) -> dict[str, Any]:
        if not isinstance(body, dict):
            raise ToolError("JSON obyekt kutildi")
        if pathname == "/dialogs":
            return {"ok": True, "dialogs": await self.ghost.dialogs(limit=int(body.get("limit") or 20))}
        if pathname == "/read":
            return {"ok": True, "messages": await self.ghost.read_chat(
                body.get("peer"), limit=int(body.get("limit") or 20),
                query=str(body.get("query") or "")[:100], before_id=int(body.get("beforeId") or 0),
            )}
        if pathname == "/inbox":
            rows = self.ghost.recent(since=int(body.get("since") or 0), limit=int(body.get("limit") or 50), include_deleted=bool(body.get("deleted")))
            return {"ok": True, "messages": rows, "count": len(rows)}
        if pathname == "/send":
            return await self.live.dispatch({
                "action": "send", "peer": body.get("peer"), "text": body.get("text", ""),
                "file": body.get("file", ""), "kind": body.get("kind", ""),
                "replyTo": body.get("reply_to", body.get("replyTo", 0)),
            })
        if pathname == "/edit":
            return await self.live.dispatch({
                "action": "edit", "peer": body.get("peer"), "msgId": body.get("id"),
                "text": body.get("text", ""),
            })
        if pathname == "/live":
            return await self.live.dispatch(body)
        if pathname == "/tools":
            return await self.tools.dispatch(body)
        if pathname == "/media":
            result = await self.ghost.download_media(body.get("peer"), body.get("msgId", body.get("msg_id")), thumb=body.get("thumb") is True)
            encoded = base64.b64encode(result["data"]).decode("ascii")
            return {"ok": True, "dataUrl": f"data:{result['mime']};base64,{encoded}", "name": result["name"], "mime": result["mime"], "size": len(result["data"])}
        if pathname == "/avatar":
            data = await self.ghost.avatar(body.get("peer"))
            if not data:
                return {"ok": True, "dataUrl": ""}
            encoded = base64.b64encode(data).decode("ascii")
            return {"ok": True, "dataUrl": f"data:image/jpeg;base64,{encoded}"}
        raise ToolError("Bu account sidecar amalini qo'llab-quvvatlamaydi")


async def main() -> None:
    from aiohttp import web
    from telethon import TelegramClient

    print("shifrlash:", fast_aes.install())
    client = TelegramClient(SESSION, API_ID, API_HASH, connection_retries=None, retry_delay=5, auto_reconnect=True)
    me = None
    authorized = False
    try:
        await client.connect()
        authorized = bool(await client.is_user_authorized())
        if authorized:
            me = await client.get_me()
    except Exception as error:  # noqa: BLE001 - health'da offline ko'rsatiladi
        print(f"account sidecar ulanish xatosi: {type(error).__name__}")

    def ghost_post(payload: dict[str, Any]) -> None:
        body = dict(payload)
        body["account"] = ACCOUNT_ID
        request = urllib.request.Request(BRIDGE + "/event", data=json.dumps(body).encode(), method="POST")
        request.add_header("x-call-secret", BRIDGE_SECRET)
        request.add_header("content-type", "application/json")
        try:
            with urllib.request.urlopen(request, timeout=10):
                pass
        except Exception:  # noqa: BLE001 - event best effort
            pass

    ghost = Ghost(client, ENV, OWNER_ID, DATA_DIR, ghost_post)
    if authorized and env_bool(ENV.get("GHOST_MODE"), False):
        ghost.install()

    async def resolve_peer(peer: Any) -> Any:
        await ensure_client_connected(client)
        if isinstance(peer, str) and peer.lstrip("-").isdigit():
            peer = int(peer)
        try:
            return await client.get_input_entity(peer)
        except Exception:
            return await client.get_entity(peer)

    async def stay_offline() -> None:
        try:
            from telethon.tl.functions.account import UpdateStatusRequest
            await client(UpdateStatusRequest(offline=True))
        except Exception:  # noqa: BLE001
            pass

    tools = AccountTools(client, ghost, resolve_peer=resolve_peer, stay_offline=stay_offline, data_dir=DATA_DIR)
    live = LiveActions(client, RELAY_DIR, resolve_peer=resolve_peer, stay_offline=stay_offline, explain=explain)
    service = ChatAccountService(client, ghost, tools, live, account_id=ACCOUNT_ID, me=me, authorized=authorized)

    def authed(request: Any) -> bool:
        return bool(SECRET) and request.headers.get("x-call-secret") == SECRET

    async def guarded(request: Any, pathname: str) -> Any:
        if not authed(request):
            return web.Response(status=401)
        try:
            body = await request.json()
            if not isinstance(body, dict):
                raise ValueError
        except Exception:
            return web.json_response({"ok": False, "error": "JSON so'rov noto'g'ri"}, status=400)
        try:
            return web.json_response(await service.dispatch(pathname, body))
        except (ToolError, LiveActionError) as error:
            return web.json_response({"ok": False, "error": redact_text(error.message), "kind": error.kind}, status=error.status)
        except Exception as error:  # noqa: BLE001
            kind, friendly = explain(error)
            return web.json_response({"ok": False, "error": friendly, "kind": kind}, status=503 if kind in {"offline", "flood", "privacy", "blocked"} else 500)

    async def health(request: Any) -> Any:
        if not authed(request):
            return web.Response(status=401)
        return web.json_response(await service.health())

    app = web.Application(middlewares=[confirmation_middleware(key=SECRET, account_id=ACCOUNT_ID, data_dir=DATA_DIR, authed=authed)])
    app.add_routes([web.get("/health", health)] + [web.post(path, lambda request, p=path: guarded(request, p)) for path in
        ("/send", "/edit", "/live", "/tools", "/dialogs", "/read", "/inbox", "/media", "/avatar")])
    runner = web.AppRunner(app)
    await runner.setup()
    await web.TCPSite(runner, "127.0.0.1", SIDECAR_PORT).start()
    print(f"Account sidecar tayyor: {ACCOUNT_ID} @ 127.0.0.1:{SIDECAR_PORT}")
    while True:
        await asyncio.sleep(15)


if __name__ == "__main__":
    if not (API_ID and API_HASH and SECRET):
        print("TG_API_ID, TG_API_HASH va CALL_SECRET kerak.")
        sys.exit(1)
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        pass
