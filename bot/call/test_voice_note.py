import asyncio
import os
import shutil
import tempfile
import unittest
from array import array
from pathlib import Path

import voice_note as V
from message_extras import waveform

FFMPEG = os.environ.get("FFMPEG_BIN") or shutil.which("ffmpeg")


class Shape(unittest.TestCase):
    def test_pack_is_inverse_of_reader(self):
        values = [(i * 7) % 32 for i in range(100)]
        packed = V.pack(values)
        self.assertEqual(len(packed), 63)
        self.assertEqual(waveform(packed), values)

    def test_shape_follows_loudness(self):
        quiet, loud = array("h", [300, -300] * 4000), array("h", [20000, -20000] * 4000)
        seconds, wave = V.shape((quiet + loud).tobytes())
        self.assertEqual((seconds, len(wave)), (2.0, 100))
        self.assertLess(max(wave[:49]), 2)
        self.assertEqual(min(wave[51:]), 31)
        self.assertEqual(V.shape(b""), (0.0, []))
        self.assertEqual(len(V.shape(array("h", [5] * 30).tobytes())[1]), 100)


@unittest.skipUnless(FFMPEG, "ffmpeg yo'q")
class Convert(unittest.TestCase):
    def test_voice_and_round(self):
        async def go():
            with tempfile.TemporaryDirectory() as tmp:
                folder = Path(tmp)
                source = folder / "in.webm"
                made = await V.run(["-y", "-f", "lavfi", "-i", "testsrc=s=320x240:d=2", "-f", "lavfi", "-i", "sine=440:d=2",
                                    "-c:v", "libvpx", "-c:a", "libopus", str(source)], 60)
                self.assertIsNotNone(made)
                voice = await V.to_opus(str(source), folder)
                self.assertEqual(voice.read_bytes()[:4], b"OggS")
                attribute, = await V.voice_attributes(str(voice))
                self.assertTrue(attribute.voice)
                self.assertEqual((attribute.duration, len(attribute.waveform)), (2, 63))
                short = await V.to_opus(str(source), folder, [0.5, 1.5])
                self.assertAlmostEqual((await V.measure(str(short)))[0], 1.0, delta=0.12)
                short.unlink()
                movie = await V.to_round(str(source), folder)
                self.assertEqual(movie.read_bytes()[4:8], b"ftyp")
                attribute, = await V.round_attributes(str(movie))
                self.assertEqual((attribute.w, attribute.h, attribute.round_message, attribute.duration), (384, 384, True, 2))
                self.assertIsNone(await V.to_opus(str(folder / "yoq.webm"), folder))
                self.assertEqual([p for p in folder.glob(".voice-*") if p not in (voice, movie)], [])
        asyncio.run(go())


if __name__ == "__main__":
    unittest.main()
