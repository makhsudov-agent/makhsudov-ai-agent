"""Shared credential redaction for sidecar stdout/stderr and error responses.

The stream wrapper buffers an incomplete line. This is intentional: a secret
split between two writes must be redacted as one value, not emitted in halves.
"""
from __future__ import annotations

import atexit
import re
import sys
from typing import Any, Iterable


def redact_text(value: Any, secrets: Iterable[Any] | None = None) -> str:
    text = str(value or "")
    values = () if secrets is None else tuple(str(item) for item in secrets if item is not None and str(item))
    for secret in sorted(set(values), key=len, reverse=True):
        text = text.replace(secret, "[REDACTED]")
    text = re.sub(
        r"((?:api[_-]?hash|apiHash|call[_-]?secret|bridge[_-]?secret|password|authorization|access[_-]?token|call_session|session(?:[_-]?(?:path|file))?)\s*[\"']?\s*[:=]\s*[\"']?)[^\s,\"'}]+",
        r"\1[REDACTED]", text, flags=re.IGNORECASE,
    )
    text = re.sub(r"(\b(?:otp|verification\s+code)\b\s*[:=]\s*)\d{4,10}", r"\1[REDACTED]", text, flags=re.IGNORECASE)
    return text.replace("__MAKHSUDOV_TELEGRAM_2FA_REQUIRED__", "[2FA]")[:12000]


class RedactingStream:
    """A stdout/stderr-like stream that never writes an incomplete secret line."""

    def __init__(self, stream: Any, secrets: Iterable[Any] = ()):
        self._stream = stream
        self._secrets = tuple(secrets)
        self._buffer = ""
        self._finished = False

    @property
    def encoding(self) -> str:
        return getattr(self._stream, "encoding", "utf-8")

    @property
    def errors(self) -> str:
        return getattr(self._stream, "errors", "strict")

    @property
    def closed(self) -> bool:
        return bool(self._finished)

    def write(self, value: Any) -> int:
        if self._finished:
            raise ValueError("I/O operation on closed stream")
        data = str(value)
        self._buffer += data
        while "\n" in self._buffer:
            line, self._buffer = self._buffer.split("\n", 1)
            self._stream.write(redact_text(line, self._secrets) + "\n")
        return len(data)

    def writelines(self, lines: Iterable[Any]) -> None:
        for line in lines:
            self.write(line)

    def flush(self) -> None:
        # Do not flush an incomplete line: its secret may be completed by the
        # next write. Complete lines have already been written.
        self._stream.flush()

    def finish(self) -> None:
        if self._finished:
            return
        if self._buffer:
            self._stream.write(redact_text(self._buffer, self._secrets))
            self._buffer = ""
        self._stream.flush()
        self._finished = True

    def close(self) -> None:
        self.finish()

    def isatty(self) -> bool:
        return bool(getattr(self._stream, "isatty", lambda: False)())

    def fileno(self) -> int:
        return self._stream.fileno()

    def __getattr__(self, name: str) -> Any:
        return getattr(self._stream, name)


def install_log_redaction(secrets: Iterable[Any]) -> None:
    """Install idempotent wrappers around the process's stdout and stderr."""
    values = tuple(secrets)
    for name in ("stdout", "stderr"):
        current = getattr(sys, name)
        if isinstance(current, RedactingStream):
            current._secrets = tuple(dict.fromkeys([*current._secrets, *values]))
            continue
        setattr(sys, name, RedactingStream(current, values))
        atexit.register(getattr(sys, name).finish)
