"""Video quvurlari sinovi: python -m unittest bot/call/test_video.py (kamera va mikrofon ishlatilmaydi)."""
import asyncio
import os
import shutil
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import video as V  # noqa: E402

FFMPEG = os.environ.get("FFMPEG_BIN") or shutil.which("ffmpeg")


class Pure(unittest.TestCase):
    def test_split_jpegs(self):
        a, b = V.SOI + b"111" + V.EOI, V.SOI + b"22" + V.EOI
        self.assertEqual(V.split_jpegs(a + b + V.SOI + b"3"), ([a, b], V.SOI + b"3"))
        self.assertEqual(V.split_jpegs(b"axlat"), ([], b""))

    def test_rotation(self):
        class R:
            name = "VIDEO_ROTATION_270"
        self.assertEqual(V.rotation_degrees(R()), 270)
        self.assertEqual(V.rotation_degrees(90), 90)
        self.assertEqual(V.rotation_degrees(45), 0)
        self.assertEqual(V.rotation_degrees(None), 0)

    def test_sources(self):
        cams = V.source_candidates({"kind": "camera", "name": "Cam"}, "hd", "nt")
        self.assertEqual(len(cams), 3)
        self.assertEqual(cams[0][-1], "video=Cam")
        self.assertIn("gdigrab", V.source_candidates({"kind": "screen"}, "sd", "nt")[0])
        for bad in ({"kind": "camera", "name": ""}, {"kind": "camera", "name": 'a"b'}, {"kind": "file", "path": "C:/yoq.mp4"},
                    {"kind": "file", "path": __file__}, {"kind": "http"}, {}):
            with self.assertRaises(V.VideoError):
                V.source_candidates(bad, "sd", "nt")

    def test_explain(self):
        self.assertIn("band", V.explain_ffmpeg("Could not run graph (sometimes caused by a device already in use)"))
        self.assertIn("topilmadi", V.explain_ffmpeg("Could not find video device with name [x]"))


@unittest.skipUnless(os.name == "nt", "faqat Windows")
class Shim(unittest.IsolatedAsyncioTestCase):
    async def test_child_of_launcher_is_killed_too(self):
        """Chocolatey ffmpeg'i kabi: ishga tushirgich ichidagi jarayon ham to'xtashi kerak."""
        proc = await asyncio.create_subprocess_exec("cmd.exe", "/c", "ping -n 30 127.0.0.1", stdout=asyncio.subprocess.PIPE)
        await proc.stdout.readline()
        proc.tree = V.is_shim("cmd.exe")
        self.assertTrue(proc.tree)
        t = time.monotonic()
        await V.kill(proc)
        self.assertLess(time.monotonic() - t, 3)
        self.assertIsNotNone(proc.returncode)
        await proc.stdout.read()  # quvur yopilgan: ichki jarayon qolmagan


@unittest.skipUnless(FFMPEG, "ffmpeg yo'q")
class Pipes(unittest.IsolatedAsyncioTestCase):
    async def _until(self, cond, s=12):
        t = time.monotonic()
        while time.monotonic() - t < s:
            if cond():
                return True
            await asyncio.sleep(0.02)
        return False

    async def test_pump_to_jpeg_with_rotation(self):
        enc = V.JpegEncoder(FFMPEG, max_side=320, fps=30)
        n = [0]

        async def on(data, w, h):
            n[0] += 1
            self.assertEqual(len(data), w * h * 3 // 2)
            await enc.feed(data, w, h, 90)

        pump = V.VideoPump(FFMPEG, on)
        await pump.start({"kind": "test"}, "sd")
        self.assertTrue(await self._until(lambda: enc.seq >= 5))
        self.assertEqual(enc.dim, (180, 320))
        out = subprocess.run([FFMPEG, "-hide_banner", "-i", "-", "-f", "null", "-"], input=enc.jpeg, capture_output=True)
        self.assertIn(b"180x320", out.stderr)
        self.assertTrue(enc.fresh())
        t = time.monotonic()
        await pump.stop()
        await enc.close()
        self.assertLess(time.monotonic() - t, 3)
        self.assertFalse(enc.fresh())
        self.assertGreater(n[0], 5)

    async def test_image_and_broken_file(self):
        with tempfile.TemporaryDirectory() as d:
            img = Path(d) / "a.png"
            subprocess.run([FFMPEG, "-loglevel", "error", "-f", "lavfi", "-i", "color=red:s=101x77", "-frames:v", "1", str(img)], check=True)
            got = []
            pump = V.VideoPump(FFMPEG, lambda data, w, h: got.append((len(data), w, h)))
            await pump.start({"kind": "file", "path": str(img)}, "sd")
            self.assertTrue(await self._until(lambda: len(got) > 2))
            self.assertEqual(got[0], (640 * 360 * 3 // 2, 640, 360))
            await pump.stop()
            bad = Path(d) / "b.mp4"
            bad.write_bytes(b"bu video emas" * 50)
            errs = []
            pump = V.VideoPump(FFMPEG, lambda *a: None, errs.append)
            await pump.start({"kind": "file", "path": str(bad)}, "sd")
            self.assertTrue(await self._until(lambda: errs))
            self.assertIn("Faylni ochib", errs[0])
            await pump.stop()


if __name__ == "__main__":
    unittest.main()
