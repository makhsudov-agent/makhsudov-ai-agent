from __future__ import annotations

import math
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

OUT = Path(__file__).resolve().parent
BASE = 1024
SCALE = 2
W = BASE * SCALE


def s(value):
    return int(round(value * SCALE))


def pts(values):
    return [(s(x), s(y)) for x, y in values]


def color(value, alpha=255):
    value = value.lstrip('#')
    return tuple(int(value[i:i + 2], 16) for i in (0, 2, 4)) + (alpha,)


def mix(a, b, t):
    aa, bb = color(a), color(b)
    return tuple(round(aa[i] * (1 - t) + bb[i] * t) for i in range(3)) + (255,)


def font(size, bold=False):
    path = 'C:/Windows/Fonts/segoeuib.ttf' if bold else 'C:/Windows/Fonts/segoeui.ttf'
    if not Path(path).exists():
        path = 'C:/Windows/Fonts/arialbd.ttf' if bold else 'C:/Windows/Fonts/arial.ttf'
    return ImageFont.truetype(path, s(size))


def gradient(top, bottom):
    image = Image.new('RGBA', (W, W))
    draw = ImageDraw.Draw(image)
    a, b = color(top), color(bottom)
    for y in range(W):
        t = y / max(1, W - 1)
        draw.line((0, y, W, y), fill=tuple(round(a[i] * (1 - t) + b[i] * t) for i in range(4)))
    return image


def glow(image, center, radius, tint, alpha=70):
    layer = Image.new('RGBA', image.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    x, y = center
    d.ellipse((s(x - radius), s(y - radius), s(x + radius), s(y + radius)), fill=color(tint, alpha))
    layer = layer.filter(ImageFilter.GaussianBlur(s(radius * 0.42)))
    return Image.alpha_composite(image, layer)


def base_icon(top, bottom, accent, grid=False):
    image = gradient(top, bottom)
    image = glow(image, (512, 440), 390, accent, 48)
    if grid:
        grid_layer = Image.new('RGBA', image.size, (0, 0, 0, 0))
        d = ImageDraw.Draw(grid_layer)
        for x in range(64, 1024, 64):
            d.line((s(x), 0, s(x), W), fill=(255, 255, 255, 10), width=s(1))
        for y in range(64, 1024, 64):
            d.line((0, s(y), W, s(y)), fill=(255, 255, 255, 10), width=s(1))
        image = Image.alpha_composite(image, grid_layer)
    mask = Image.new('L', image.size, 0)
    md = ImageDraw.Draw(mask)
    md.rounded_rectangle((0, 0, W - 1, W - 1), radius=s(220), fill=255)
    result = Image.new('RGBA', image.size, (0, 0, 0, 0))
    result.paste(image, (0, 0), mask)
    d = ImageDraw.Draw(result)
    d.rounded_rectangle((s(3), s(3), W - s(3), W - s(3)), radius=s(217), outline=(255, 255, 255, 42), width=s(3))
    d.arc((s(38), s(38), W - s(38), W - s(38)), 198, 302, fill=color(accent, 105), width=s(3))
    return result


def node(image, x, y, tint='#f4c76c', radius=15, ring=True):
    if ring:
        image.paste(glow(image, (x, y), radius * 3.2, tint, 80))
    d = ImageDraw.Draw(image)
    d.ellipse((s(x - radius - 5), s(y - radius - 5), s(x + radius + 5), s(y + radius + 5)), fill=color('#0b111c', 230), outline=color(tint, 210), width=s(3))
    d.ellipse((s(x - radius), s(y - radius), s(x + radius), s(y + radius)), fill=color(tint))
    d.ellipse((s(x - radius * .35), s(y - radius * .45), s(x + radius * .1), s(y - radius * .05)), fill=(255, 255, 255, 190))


def circuit(image, points, tint='#f4c76c', width=5, nodes=True):
    d = ImageDraw.Draw(image)
    d.line(pts(points), fill=color(tint, 190), width=s(width), joint='curve')
    if nodes:
        for x, y in (points[0], points[-1]):
            node(image, x, y, tint, 10, False)


def spark(image, x, y, size, tint='#f4c76c'):
    d = ImageDraw.Draw(image)
    p = [(x, y - size), (x + size * .22, y - size * .22), (x + size, y), (x + size * .22, y + size * .22),
         (x, y + size), (x - size * .22, y + size * .22), (x - size, y), (x - size * .22, y - size * .22)]
    d.polygon(pts(p), fill=color(tint))


def finish(image, name):
    image = image.resize((BASE, BASE), Image.Resampling.LANCZOS)
    image.save(OUT / f'{name}.png', optimize=True)


def aegis():
    im = base_icon('#14223a', '#070b14', '#e4bc67')
    im = glow(im, (512, 510), 290, '#d8ae55', 50)
    d = ImageDraw.Draw(im)
    outer = [(512, 170), (792, 286), (752, 638), (512, 856), (272, 638), (232, 286)]
    inner = [(512, 224), (742, 318), (708, 606), (512, 790), (316, 606), (282, 318)]
    d.polygon(pts(outer), fill=color('#d9b361'))
    d.polygon(pts(inner), fill=color('#101c30'))
    d.line(pts(inner + [inner[0]]), fill=color('#f7d98e', 210), width=s(4), joint='curve')
    circuit(im, [(512, 332), (512, 460), (400, 532), (512, 624), (624, 532), (512, 460)], '#69d5ef', 5, False)
    circuit(im, [(400, 532), (316, 450)], '#d9b361', 4, False)
    circuit(im, [(624, 532), (708, 450)], '#d9b361', 4, False)
    d.polygon(pts([(512, 414), (592, 510), (512, 606), (432, 510)]), fill=color('#e7c16d'))
    d.polygon(pts([(512, 448), (558, 510), (512, 572), (466, 510)]), fill=color('#173b55'))
    spark(im, 512, 510, 30, '#fff0b8')
    for x, y, c in [(512, 332, '#f4c76c'), (400, 532, '#69d5ef'), (624, 532, '#69d5ef'), (512, 624, '#f4c76c')]:
        node(im, x, y, c, 12)
    finish(im, '01-aegis-core')


def nexus():
    im = base_icon('#151a38', '#080b18', '#8b7cff')
    im = glow(im, (512, 512), 300, '#5cc9ff', 58)
    for box, start, end, tint, width in [((164, 338, 860, 686), 0, 360, '#6ed7ff', 8), ((250, 174, 774, 850), 0, 360, '#a58aff', 6)]:
        layer = Image.new('RGBA', im.size, (0, 0, 0, 0))
        d = ImageDraw.Draw(layer)
        d.arc(tuple(s(v) for v in box), start, end, fill=color(tint, 190), width=s(width))
        layer = layer.rotate(-24 if box[1] == 338 else 28, resample=Image.Resampling.BICUBIC, center=(s(512), s(512)))
        im = Image.alpha_composite(im, layer)
    d = ImageDraw.Draw(im)
    for r, c in [(142, '#243d68'), (112, '#287ea6'), (78, '#55d8ef'), (42, '#d9fbff')]:
        d.ellipse((s(512 - r), s(512 - r), s(512 + r), s(512 + r)), fill=color(c))
    im = glow(im, (512, 512), 120, '#8eefff', 90)
    circuit(im, [(294, 314), (412, 414), (512, 512), (704, 324), (620, 450)], '#9b8cff', 4, False)
    circuit(im, [(512, 512), (512, 788)], '#6ed7ff', 4, False)
    for x, y, c in [(294, 314, '#a58aff'), (704, 324, '#6ed7ff'), (512, 788, '#a58aff')]:
        node(im, x, y, c, 15)
    spark(im, 764, 202, 24, '#f4c76c')
    finish(im, '02-nexus-orb')


def monogram():
    im = base_icon('#1b1d25', '#090a0f', '#e4bc67')
    im = glow(im, (512, 512), 320, '#d8ae55', 35)
    d = ImageDraw.Draw(im)
    path = [(292, 760), (292, 264), (512, 568), (732, 264), (732, 760)]
    d.line(pts(path), fill=color('#9c773b'), width=s(88), joint='curve')
    d.line(pts(path), fill=color('#f0cd7d'), width=s(58), joint='curve')
    d.line(pts([(292, 264), (512, 568), (732, 264)]), fill=color('#fff0b8', 190), width=s(8), joint='curve')
    for x, y in [(292, 264), (732, 264), (292, 760), (732, 760)]:
        node(im, x, y, '#f4c76c', 12)
    d.line((s(362), s(836), s(662), s(836)), fill=color('#6ed7ff', 180), width=s(5))
    spark(im, 512, 164, 25, '#6ed7ff')
    finish(im, '03-monogram-m')


def pulse():
    im = base_icon('#102a31', '#071116', '#55e0b2', grid=True)
    d = ImageDraw.Draw(im)
    for x, y in [(176, 176), (704, 176), (176, 704), (704, 704)]:
        d.rounded_rectangle((s(x), s(y), s(x + 144), s(y + 144)), radius=s(28), outline=color('#55e0b2', 65), width=s(3))
        d.ellipse((s(x + 58), s(y + 58), s(x + 86), s(y + 86)), fill=color('#55e0b2', 130))
    im = glow(im, (512, 540), 280, '#55e0b2', 40)
    d = ImageDraw.Draw(im)
    wave = [(176, 560), (268, 560), (318, 438), (382, 690), (452, 500), (512, 560), (584, 560), (634, 392), (704, 704), (764, 560), (848, 560)]
    d.line(pts(wave), fill=color('#f4c76c'), width=s(18), joint='curve')
    d.line(pts(wave), fill=color('#fff0b8', 170), width=s(4), joint='curve')
    for x, y in [wave[2], wave[4], wave[7], wave[9]]:
        node(im, x, y, '#f4c76c', 10)
    d.rounded_rectangle((s(176), s(824), s(848), s(852)), radius=s(14), fill=color('#55e0b2', 75))
    finish(im, '04-pulse-grid')


def bridge():
    im = base_icon('#102a4a', '#070d19', '#55c9ff')
    im = glow(im, (512, 512), 310, '#3e9cff', 48)
    d = ImageDraw.Draw(im)
    # Two generic chat bubbles, intentionally not a third-party logo.
    d.rounded_rectangle((s(164), s(252), s(586), s(514)), radius=s(66), fill=color('#123c64'), outline=color('#6ed7ff'), width=s(7))
    d.polygon(pts([(260, 500), (236, 606), (382, 514)]), fill=color('#123c64'))
    d.line(pts([(236, 606), (260, 500), (382, 514)]), fill=color('#6ed7ff'), width=s(7), joint='curve')
    d.rounded_rectangle((s(438), s(500), s(860), s(762)), radius=s(66), fill=color('#332b25'), outline=color('#f4c76c'), width=s(7))
    d.polygon(pts([(764, 748), (794, 850), (644, 762)]), fill=color('#332b25'))
    d.line(pts([(794, 850), (764, 748), (644, 762)]), fill=color('#f4c76c'), width=s(7), joint='curve')
    for x, c in [(282, '#6ed7ff'), (374, '#6ed7ff'), (466, '#6ed7ff')]:
        d.ellipse((s(x - 16), s(366), s(x + 16), s(398)), fill=color(c))
    for x, c in [(556, '#f4c76c'), (648, '#f4c76c'), (740, '#f4c76c')]:
        d.ellipse((s(x - 16), s(614), s(x + 16), s(646)), fill=color(c))
    circuit(im, [(512, 460), (512, 500)], '#f4c76c', 6, False)
    node(im, 512, 480, '#f4c76c', 12)
    spark(im, 824, 202, 24, '#6ed7ff')
    finish(im, '05-telegram-bridge')


def voice():
    im = base_icon('#251b46', '#0b0918', '#b28cff')
    im = glow(im, (512, 512), 310, '#9b6cff', 58)
    d = ImageDraw.Draw(im)
    d.ellipse((s(176), s(176), s(848), s(848)), outline=color('#b28cff', 100), width=s(4))
    d.ellipse((s(224), s(224), s(800), s(800)), outline=color('#6ed7ff', 55), width=s(3))
    heights = [90, 150, 230, 320, 220, 390, 280, 460, 340, 250, 360, 210, 290, 160, 100]
    colors = ['#6ed7ff', '#8c9cff', '#b28cff', '#f4c76c']
    for i, h in enumerate(heights):
        x = 264 + i * 36
        c = colors[min(3, i * 4 // len(heights))]
        d.rounded_rectangle((s(x), s(512 - h / 2), s(x + 18), s(512 + h / 2)), radius=s(9), fill=color(c, 235))
    d.rounded_rectangle((s(478), s(350), s(546), s(514)), radius=s(34), fill=color('#f4c76c'))
    d.arc((s(420), s(434), s(604), s(618)), 0, 180, fill=color('#fff0b8'), width=s(10))
    d.line((s(512), s(618), s(512), s(704)), fill=color('#f4c76c'), width=s(10))
    d.line((s(452), s(704), s(572), s(704)), fill=color('#f4c76c'), width=s(10))
    spark(im, 792, 224, 25, '#6ed7ff')
    finish(im, '06-voice-wave')


def brain():
    im = base_icon('#211b38', '#0b0917', '#d5a6ff')
    im = glow(im, (512, 500), 300, '#a66cff', 45)
    d = ImageDraw.Draw(im)
    left = [(196, 376), (494, 306), (494, 770), (196, 694)]
    right = [(828, 376), (530, 306), (530, 770), (828, 694)]
    d.polygon(pts(left), fill=color('#172b42'), outline=color('#f4c76c'))
    d.polygon(pts(right), fill=color('#172b42'), outline=color('#f4c76c'))
    d.line(pts(left + [left[0]]), fill=color('#f4c76c'), width=s(7), joint='curve')
    d.line(pts(right + [right[0]]), fill=color('#f4c76c'), width=s(7), joint='curve')
    d.line((s(512), s(306), s(512), s(786)), fill=color('#6ed7ff'), width=s(6))
    for y in [448, 536, 624]:
        d.line((s(254), s(y), s(446), s(y - 34)), fill=color('#6ed7ff', 120), width=s(4))
        d.line((s(578), s(y - 34), s(770), s(y)), fill=color('#6ed7ff', 120), width=s(4))
    circuit(im, [(338, 260), (512, 174), (686, 260), (512, 306), (338, 260)], '#d5a6ff', 5, False)
    for x, y, c in [(338, 260, '#6ed7ff'), (512, 174, '#f4c76c'), (686, 260, '#6ed7ff')]:
        node(im, x, y, c, 14)
    finish(im, '07-obsidian-brain')


def sentinel():
    im = base_icon('#17232d', '#070b10', '#e4bc67', grid=True)
    im = glow(im, (512, 512), 300, '#d8ae55', 42)
    d = ImageDraw.Draw(im)
    outer = [(512, 158), (806, 334), (806, 690), (512, 866), (218, 690), (218, 334)]
    inner = [(512, 214), (752, 362), (752, 662), (512, 808), (272, 662), (272, 362)]
    d.polygon(pts(outer), fill=color('#d9b361'))
    d.polygon(pts(inner), fill=color('#101c28'))
    d.line(pts(inner + [inner[0]]), fill=color('#fff0b8', 180), width=s(4), joint='curve')
    for x, y in [(512, 214), (752, 362), (752, 662), (512, 808), (272, 662), (272, 362)]:
        circuit(im, [(512, 512), (x, y)], '#6ed7ff', 4, False)
        node(im, x, y, '#6ed7ff', 10)
    d.ellipse((s(392), s(392), s(632), s(632)), fill=color('#0b1522'), outline=color('#f4c76c'), width=s(8))
    d.polygon(pts([(512, 420), (606, 512), (512, 604), (418, 512)]), fill=color('#f4c76c'))
    d.polygon(pts([(512, 458), (568, 512), (512, 566), (456, 512)]), fill=color('#17232d'))
    spark(im, 512, 512, 20, '#fff0b8')
    finish(im, '08-enterprise-sentinel')


def contact_sheet():
    names = [
        ('01-aegis-core', '01  AEGIS CORE', 'Security + AI core'),
        ('02-nexus-orb', '02  NEXUS ORB', 'Connected AI team'),
        ('03-monogram-m', '03  MONOGRAM M', 'Premium minimal'),
        ('04-pulse-grid', '04  PULSE GRID', 'Operations + updates'),
        ('05-telegram-bridge', '05  TELEGRAM BRIDGE', 'Messenger + calls'),
        ('06-voice-wave', '06  VOICE WAVE', 'Voice + live AI'),
        ('07-obsidian-brain', '07  OBSIDIAN BRAIN', 'Memory + knowledge'),
        ('08-enterprise-sentinel', '08  ENTERPRISE SENTINEL', 'Control + admin'),
    ]
    sheet = Image.new('RGB', (1800, 1240), color('#080b12')[:3])
    d = ImageDraw.Draw(sheet)
    title_font = ImageFont.truetype('C:/Windows/Fonts/segoeuib.ttf', 42)
    label_font = ImageFont.truetype('C:/Windows/Fonts/segoeuib.ttf', 23)
    small_font = ImageFont.truetype('C:/Windows/Fonts/segoeui.ttf', 19)
    d.text((54, 38), 'MAKHSUDOV AI AGENT  /  ICON CONCEPTS', font=title_font, fill='#f4f6fb')
    d.text((56, 96), '8 professional directions - choose one for the final app icon', font=small_font, fill='#9aa7ba')
    cell_w, cell_h = 420, 530
    for i, (filename, label, description) in enumerate(names):
        col, row = i % 4, i // 4
        x = 54 + col * cell_w
        y = 160 + row * cell_h
        d.rounded_rectangle((x, y, x + 390, y + 500), radius=22, fill='#111722', outline='#263246', width=2)
        thumb = Image.open(OUT / f'{filename}.png').convert('RGBA').resize((350, 350), Image.Resampling.LANCZOS)
        sheet.paste(thumb, (x + 20, y + 18), thumb)
        d.text((x + 22, y + 386), label, font=label_font, fill='#f4c76c' if i in (0, 2, 7) else '#e8eef8')
        d.text((x + 22, y + 426), description, font=small_font, fill='#9aa7ba')
        d.text((x + 22, y + 462), 'Preview / 1024 px', font=small_font, fill='#65758c')
    sheet.save(OUT / 'contact-sheet.png', optimize=True)

    rows = '\n'.join(f'<article><img src="{f}.png" alt="{label}"><h2>{label}</h2><p>{desc}</p></article>' for f, label, desc in names)
    (OUT / 'index.html').write_text(f'''<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Makhsudov AI Agent - Icon Concepts</title>
<style>body{{margin:0;background:#080b12;color:#e8eef8;font:16px Segoe UI,Arial,sans-serif}}main{{max-width:1500px;margin:auto;padding:42px}}h1{{font-size:30px}}p{{color:#9aa7ba}}section{{display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:20px}}article{{background:#111722;border:1px solid #263246;border-radius:20px;padding:18px}}img{{width:100%;display:block;border-radius:14px}}h2{{font-size:18px;color:#f4c76c;margin:16px 0 6px}}article p{{margin:0;font-size:14px}}</style>
<main><h1>Makhsudov AI Agent — Icon Concepts</h1><p>Choose one direction. The current app icon has not been changed.</p><section>{rows}</section></main></html>''', encoding='utf-8')


def main():
    for fn in [aegis, nexus, monogram, pulse, bridge, voice, brain, sentinel]:
        fn()
    contact_sheet()
    (OUT / 'README.md').write_text('''# App icon concepts

Eight original, locally generated concepts for Makhsudov AI Agent. No existing app icon was replaced.

1. Aegis Core — security shield + neural circuitry.
2. Nexus Orb — connected AI team + orbit.
3. Monogram M — premium minimal monogram.
4. Pulse Grid — operations, activity and updates.
5. Telegram Bridge — generic chat bubbles + account bridge.
6. Voice Wave — voice studio + live AI.
7. Obsidian Brain — memory + knowledge vault.
8. Enterprise Sentinel — control center + admin.

Open `index.html` or `contact-sheet.png` to review. Tell us the number/name you like; only then generate the final PNG/ICO and update the app assets.
''', encoding='utf-8')


if __name__ == '__main__':
    main()
