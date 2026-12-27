"""Ovozli va dumaloq video xabarni Telegram talabiga tayyorlaydi: OGG/Opus, haqiqiy davomiylik va
to'lqin shakli, 384x384 H.264. Telethon o'zi to'lqin hisoblamaydi: usiz xabar Telegramda tekis chiziq bo'lib ko'rinadi.
"""
from __future__ import annotations

import asyncio
import os
import random
import time
from array import array
from pathlib import Path

from video import VideoError, kill, spawn

RATE = 8000
BARS = 100
MAX_ROUND = 60  # Telegram dumaloq videosi 60 soniyagacha


def shape(pcm: bytes) -> tuple[float, list[int]]:
    """s16le mono (8 kHz) -> (soniya, 0–31 oralig'idagi to'lqin). Eng baland joy 31 ga teng."""
    samples = array("h")
    samples.frombytes(pcm[: len(pcm) // 2 * 2])
    total = len(samples)
    if not total:
        return 0.0, []
    peaks = []
    for i in range(BARS):
        a, b = i * total // BARS, max(i * total // BARS + 1, (i + 1) * total // BARS)
        part = samples[a:b]
        peaks.append(max(max(part), -min(part)) if len(part) else 0)
    top = max(max(peaks), 600)  # jimjit yozuvda shovqin baland ko'rinmasin
    return total / RATE, [min(31, p * 31 // top) for p in peaks]


def pack(values: list[int]) -> bytes:
    """5 bitli qiymatlarni Telegram tartibida baytlarga joylaydi (message_extras.waveform ning teskarisi)."""
    bits = 0
    for i, v in enumerate(values):
        bits |= (v & 31) << (i * 5)
    return bits.to_bytes((len(values) * 5 + 7) // 8, "little")


async def run(args: list[str], timeout: float) -> bytes | None:
    """ffmpeg ni ishga tushiradi; xato yoki kechikishda None."""
    proc = None
    try:
        proc = await spawn(os.environ.get("FFMPEG_BIN") or "ffmpeg", args)
        out, _ = await asyncio.wait_for(proc.communicate(), timeout)
        return out if proc.returncode == 0 else None
    except (asyncio.TimeoutError, OSError, ValueError, RuntimeError, VideoError):
        return None
    finally:
        if proc is not None and proc.returncode is None:
            await kill(proc)


def temp(folder: Path, suffix: str) -> Path:
    return folder / f".voice-{time.time_ns()}-{random.randint(1000, 9999)}{suffix}"


async def convert(args: list[str], output: Path, timeout: float) -> Path | None:
    done = await run(["-y", *args, str(output)], timeout)
    if done is not None and output.is_file() and output.stat().st_size:
        return output
    output.unlink(missing_ok=True)
    return None


def span(value) -> list[str]:
    """[boshi, oxiri] (soniya) -> ffmpeg kesish parametrlari. Noto'g'ri oraliqda ValueError."""
    if value in (None, "", []):
        return []
    if not isinstance(value, (list, tuple)) or len(value) != 2 or any(isinstance(x, bool) or not isinstance(x, (int, float)) for x in value):
        raise ValueError("Kesish oralig'i noto'g'ri")
    a, b = float(value[0]), float(value[1])
    if not 0 <= a < b <= 7200 or b - a < 0.5:  # NaN ham shu yerda rad bo'ladi
        raise ValueError("Kesish oralig'i noto'g'ri")
    return ["-ss", f"{a:.3f}", "-t", f"{b - a:.3f}"]


async def to_opus(source: str, folder: Path, trim=None) -> Path | None:
    return await convert(["-i", source, *span(trim), "-vn", "-c:a", "libopus", "-b:a", "32k", "-application", "voip", "-ar", "48000", "-ac", "1"], temp(folder, ".ogg"), 60)


async def to_round(source: str, folder: Path, trim=None) -> Path | None:
    square = "crop='min(iw,ih)':'min(iw,ih)',scale=384:384,fps=30,format=yuv420p"
    return await convert(["-i", source, *(span(trim) or ["-t", str(MAX_ROUND)]), "-vf", square, "-c:v", "libx264", "-preset", "veryfast", "-crf", "26",
                          "-c:a", "aac", "-b:a", "64k", "-ac", "1", "-movflags", "+faststart"], temp(folder, ".mp4"), 150)


async def measure(source: str) -> tuple[float, list[int]]:
    pcm = await run(["-i", source, "-vn", "-f", "s16le", "-ac", "1", "-ar", str(RATE), "pipe:1"], 40)
    return shape(pcm) if isinstance(pcm, bytes) and pcm else (0.0, [])


async def voice_attributes(source: str) -> list:
    """Ovozli xabar uchun atributlar; o'lchab bo'lmasa bo'sh (xabar baribir ketadi)."""
    from telethon.tl.types import DocumentAttributeAudio
    seconds, wave = await measure(source)
    return [DocumentAttributeAudio(duration=max(1, round(seconds)), voice=True, waveform=pack(wave))] if seconds else []


async def round_attributes(source: str) -> list:
    from telethon.tl.types import DocumentAttributeVideo
    seconds, _ = await measure(source)
    return [DocumentAttributeVideo(duration=min(MAX_ROUND, max(1, round(seconds))), w=384, h=384, round_message=True, supports_streaming=True)] if seconds else []
