from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

import generate as g

OUT = Path(__file__).resolve().parent / 'round-2'
OUT.mkdir(parents=True, exist_ok=True)
g.OUT = OUT


def rounded(im, accent='#ffffff'):
    mask = Image.new('L', im.size, 0)
    d = ImageDraw.Draw(mask)
    d.rounded_rectangle((0, 0, g.W - 1, g.W - 1), radius=g.s(220), fill=255)
    result = Image.new('RGBA', im.size, (0, 0, 0, 0))
    result.paste(im, (0, 0), mask)
    d = ImageDraw.Draw(result)
    d.rounded_rectangle((g.s(3), g.s(3), g.W - g.s(3), g.W - g.s(3)), radius=g.s(217), outline=g.color(accent, 45), width=g.s(3))
    return result


def glass_rect(im, box, radius, tint='#ffffff', alpha=30, border=100):
    layer = Image.new('RGBA', im.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    d.rounded_rectangle(tuple(g.s(v) for v in box), radius=g.s(radius), fill=g.color(tint, alpha), outline=g.color(tint, border), width=g.s(3))
    return Image.alpha_composite(im, layer)


def metallic_line(im, points, tint='#f4c76c', width=54):
    d = ImageDraw.Draw(im)
    d.line(g.pts(points), fill=g.color('#050608', 210), width=g.s(width + 18), joint='curve')
    d.line(g.pts(points), fill=g.color(tint), width=g.s(width), joint='curve')
    d.line(g.pts(points), fill=g.color('#fff4c8', 150), width=g.s(max(3, width // 7)), joint='curve')


def diamond(im, cx, cy, size, top='#f4c76c', left='#9b773b', right='#fff0b8', center='#173b55'):
    d = ImageDraw.Draw(im)
    d.polygon(g.pts([(cx, cy - size), (cx + size, cy), (cx, cy + size), (cx - size, cy)]), fill=g.color(top))
    d.polygon(g.pts([(cx, cy - size), (cx, cy), (cx - size, cy)]), fill=g.color(left))
    d.polygon(g.pts([(cx, cy - size), (cx + size, cy), (cx, cy)]), fill=g.color(right))
    d.polygon(g.pts([(cx - size, cy), (cx, cy), (cx, cy + size)]), fill=g.color(center))
    d.polygon(g.pts([(cx + size, cy), (cx, cy + size), (cx, cy)]), fill=g.color('#0d2034'))
    d.line(g.pts([(cx, cy - size), (cx, cy + size)]), fill=g.color('#fff4c8', 150), width=g.s(3))


def crown():
    im = g.base_icon('#111b30', '#05070d', '#e4bc67')
    im = g.glow(im, (512, 500), 340, '#3b82c4', 52)
    d = ImageDraw.Draw(im)
    # A refined crown/diamond mark with metallic facets.
    crown_pts = [(270, 410), (342, 218), (452, 356), (512, 164), (572, 356), (682, 218), (754, 410)]
    d.polygon(g.pts([(x + 10, y + 16) for x, y in crown_pts] + [(754, 492), (270, 492)]), fill=g.color('#030509', 190))
    d.polygon(g.pts(crown_pts + [(754, 492), (270, 492)]), fill=g.color('#c99e4e'))
    d.polygon(g.pts([(292, 420), (356, 270), (452, 396), (512, 224), (572, 396), (668, 270), (732, 420), (732, 458), (292, 458)]), fill=g.color('#f0cd7d'))
    d.rounded_rectangle((g.s(270), g.s(410), g.s(754), g.s(506)), radius=g.s(24), fill=g.color('#d9b361'))
    d.rounded_rectangle((g.s(294), g.s(430), g.s(730), g.s(482)), radius=g.s(14), fill=g.color('#152239'))
    for x, y in [(342, 218), (512, 164), (682, 218)]:
        g.node(im, x, y, '#f4c76c', 13)
    diamond(im, 512, 650, 174, '#f4c76c', '#8c6835', '#fff0b8', '#1b4c70')
    g.circuit(im, [(512, 506), (512, 548)], '#6ed7ff', 5, False)
    g.node(im, 512, 526, '#6ed7ff', 10)
    g.finish(im, 'v2-01-obsidian-crown')


def cube():
    im = g.base_icon('#111a38', '#070a18', '#6ed7ff')
    im = g.glow(im, (512, 520), 330, '#8b7cff', 62)
    d = ImageDraw.Draw(im)
    top = [(512, 196), (806, 354), (512, 512), (218, 354)]
    left = [(218, 354), (512, 512), (512, 842), (218, 684)]
    right = [(512, 512), (806, 354), (806, 684), (512, 842)]
    d.polygon(g.pts(top), fill=g.color('#8be9ff'))
    d.polygon(g.pts(left), fill=g.color('#17456c'))
    d.polygon(g.pts(right), fill=g.color('#514a91'))
    d.line(g.pts(top + [top[0]]), fill=g.color('#e5fcff'), width=g.s(7), joint='curve')
    d.line(g.pts(left + [left[0]]), fill=g.color('#6ed7ff'), width=g.s(6), joint='curve')
    d.line(g.pts(right + [right[0]]), fill=g.color('#b7a5ff'), width=g.s(6), joint='curve')
    # Inner glass facets.
    d.polygon(g.pts([(512, 274), (708, 362), (512, 450), (316, 362)]), fill=g.color('#d9fbff', 150))
    d.polygon(g.pts([(512, 450), (512, 754), (302, 638), (302, 408)]), fill=g.color('#2b7fa4', 110))
    diamond(im, 512, 496, 92, '#f4c76c', '#b38a45', '#fff0b8', '#173b55')
    for x, y, c in [(218, 354, '#6ed7ff'), (806, 354, '#b7a5ff'), (512, 842, '#f4c76c')]:
        g.node(im, x, y, c, 12)
    g.finish(im, 'v2-02-quantum-cube')


def apex():
    im = g.base_icon('#20232b', '#08090d', '#d8dde8')
    im = g.glow(im, (512, 500), 320, '#f4c76c', 28)
    path = [(274, 788), (274, 236), (512, 584), (750, 236), (750, 788)]
    metallic_line(im, path, '#d9b361', 66)
    d = ImageDraw.Draw(im)
    d.line(g.pts([(274, 236), (512, 584), (750, 236)]), fill=g.color('#fff4c8', 190), width=g.s(8), joint='curve')
    d.line((g.s(356), g.s(846), g.s(668), g.s(846)), fill=g.color('#6ed7ff', 180), width=g.s(5))
    for x, y in [(274, 236), (750, 236), (274, 788), (750, 788)]:
        g.node(im, x, y, '#f4c76c', 11)
    g.spark(im, 512, 154, 25, '#6ed7ff')
    g.finish(im, 'v2-03-apex-monogram')


def neon():
    im = g.base_icon('#090d1c', '#03040a', '#6ed7ff', grid=True)
    im = g.glow(im, (512, 512), 330, '#6ed7ff', 62)
    hexagon = [(512, 174), (794, 342), (794, 682), (512, 850), (230, 682), (230, 342)]
    layer = Image.new('RGBA', im.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    d.line(g.pts(hexagon + [hexagon[0]]), fill=g.color('#6ed7ff', 210), width=g.s(12), joint='curve')
    layer = layer.filter(ImageFilter.GaussianBlur(g.s(10)))
    im = Image.alpha_composite(im, layer)
    d = ImageDraw.Draw(im)
    d.line(g.pts(hexagon + [hexagon[0]]), fill=g.color('#8eefff'), width=g.s(4), joint='curve')
    for i, (x, y) in enumerate(hexagon):
        next_x, next_y = hexagon[(i + 1) % len(hexagon)]
        g.circuit(im, [(512, 512), (x, y), (next_x, next_y)], '#a58aff' if i % 2 else '#6ed7ff', 4, False)
        g.node(im, x, y, '#a58aff' if i % 2 else '#6ed7ff', 13)
    d.ellipse((g.s(382), g.s(382), g.s(642), g.s(642)), fill=g.color('#0b1930'), outline=g.color('#6ed7ff'), width=g.s(7))
    diamond(im, 512, 512, 82, '#6ed7ff', '#287ea6', '#d9fbff', '#251b46')
    g.spark(im, 794, 182, 25, '#f4c76c')
    g.finish(im, 'v2-04-neon-nexus')


def solar():
    im = g.base_icon('#2b1c16', '#0d0908', '#f4a261')
    im = g.glow(im, (512, 512), 350, '#f4a261', 70)
    d = ImageDraw.Draw(im)
    for i in range(16):
        a = i * math_pi / 8
        x1, y1 = 512 + math_cos(a) * 210, 512 + math_sin(a) * 210
        x2, y2 = 512 + math_cos(a) * 360, 512 + math_sin(a) * 360
        d.line((g.s(x1), g.s(y1), g.s(x2), g.s(y2)), fill=g.color('#f4c76c', 150), width=g.s(5))
    outer = [(512, 224), (760, 368), (760, 656), (512, 800), (264, 656), (264, 368)]
    d.polygon(g.pts(outer), fill=g.color('#d9823b'))
    inner = [(512, 274), (710, 388), (710, 636), (512, 750), (314, 636), (314, 388)]
    d.polygon(g.pts(inner), fill=g.color('#2b1c16'))
    diamond(im, 512, 512, 142, '#f4c76c', '#b86b32', '#fff0b8', '#6b2f24')
    g.spark(im, 512, 512, 40, '#fff4c8')
    for x, y in [(512, 224), (760, 656), (264, 656)]:
        g.node(im, x, y, '#f4c76c', 11)
    g.finish(im, 'v2-05-solar-forge')


# Local math aliases keep the drawing code readable without adding dependencies.
import math as _math
math_pi = _math.pi
math_cos = _math.cos
math_sin = _math.sin


def glass():
    im = g.base_icon('#17243b', '#080d18', '#8eefff')
    im = g.glow(im, (360, 360), 280, '#6ed7ff', 52)
    im = g.glow(im, (700, 680), 280, '#a58aff', 48)
    im = glass_rect(im, (176, 176, 848, 848), 74, '#d9fbff', 22, 95)
    im = glass_rect(im, (230, 230, 794, 794), 58, '#ffffff', 18, 65)
    im = glass_rect(im, (300, 300, 724, 724), 46, '#6ed7ff', 20, 85)
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((g.s(350), g.s(350), g.s(674), g.s(674)), radius=g.s(42), fill=g.color('#0b1930', 150), outline=g.color('#d9fbff', 130), width=g.s(4))
    g.spark(im, 512, 512, 118, '#f4c76c')
    g.spark(im, 512, 512, 60, '#fff4c8')
    for x, y, c in [(230, 230, '#6ed7ff'), (794, 230, '#a58aff'), (230, 794, '#a58aff'), (794, 794, '#6ed7ff')]:
        g.node(im, x, y, c, 10)
    g.finish(im, 'v2-06-glass-agent')


def cipher():
    im = g.base_icon('#1b2028', '#07090d', '#d8dde8', grid=True)
    d = ImageDraw.Draw(im)
    outer = [(512, 164), (794, 292), (754, 644), (512, 856), (270, 644), (230, 292)]
    inner = [(512, 220), (742, 326), (708, 610), (512, 786), (316, 610), (282, 326)]
    d.polygon(g.pts(outer), fill=g.color('#d8dde8'))
    d.polygon(g.pts(inner), fill=g.color('#111820'))
    d.line(g.pts(inner + [inner[0]]), fill=g.color('#ffffff', 170), width=g.s(4), joint='curve')
    for points in [[(512, 320), (512, 464), (398, 548), (512, 632), (626, 548), (512, 464)], [(398, 548), (316, 450)], [(626, 548), (708, 450)]]:
        g.circuit(im, points, '#d8dde8', 5, False)
    d.polygon(g.pts([(512, 404), (600, 512), (512, 620), (424, 512)]), fill=g.color('#d8dde8'))
    d.polygon(g.pts([(512, 448), (560, 512), (512, 576), (464, 512)]), fill=g.color('#111820'))
    for x, y in [(512, 320), (398, 548), (626, 548), (512, 632)]:
        g.node(im, x, y, '#ffffff', 10)
    g.finish(im, 'v2-07-cipher-shield')


def aurora():
    im = g.gradient('#070b18', '#03040a')
    for center, radius, tint, alpha in [((280, 300), 330, '#55e0b2', 100), ((730, 300), 350, '#6ed7ff', 100), ((520, 760), 390, '#a58aff', 95)]:
        im = g.glow(im, center, radius, tint, alpha)
    im = rounded(im, '#a58aff')
    # A dark negative-space M over a luminous aurora field.
    path = [(274, 788), (274, 236), (512, 584), (750, 236), (750, 788)]
    metallic_line(im, path, '#111522', 94)
    d = ImageDraw.Draw(im)
    d.line(g.pts(path), fill=g.color('#d9fbff', 90), width=g.s(5), joint='curve')
    g.spark(im, 512, 154, 26, '#f4c76c')
    g.finish(im, 'v2-08-aurora-m')


def contact_sheet():
    names = [
        ('v2-01-obsidian-crown', '01  OBSIDIAN CROWN', 'Premium crown + diamond'),
        ('v2-02-quantum-cube', '02  QUANTUM CUBE', 'Isometric 3D + glass'),
        ('v2-03-apex-monogram', '03  APEX MONOGRAM', 'Metallic minimal M'),
        ('v2-04-neon-nexus', '04  NEON NEXUS', 'Neon network core'),
        ('v2-05-solar-forge', '05  SOLAR FORGE', 'Gold energy + AI'),
        ('v2-06-glass-agent', '06  GLASS AGENT', 'Glassmorphism layers'),
        ('v2-07-cipher-shield', '07  CIPHER SHIELD', 'Monochrome security'),
        ('v2-08-aurora-m', '08  AURORA M', 'Aurora gradient M'),
    ]
    sheet = Image.new('RGB', (1800, 1240), '#080b12')
    d = ImageDraw.Draw(sheet)
    title_font = ImageFont.truetype('C:/Windows/Fonts/segoeuib.ttf', 42)
    label_font = ImageFont.truetype('C:/Windows/Fonts/segoeuib.ttf', 23)
    small_font = ImageFont.truetype('C:/Windows/Fonts/segoeui.ttf', 19)
    d.text((54, 38), 'MAKHSUDOV AI AGENT  /  ROUND 2', font=title_font, fill='#f4f6fb')
    d.text((56, 96), 'New premium directions - no previous concept repeated', font=small_font, fill='#9aa7ba')
    cell_w, cell_h = 420, 530
    for i, (filename, label, description) in enumerate(names):
        col, row = i % 4, i // 4
        x, y = 54 + col * cell_w, 160 + row * cell_h
        d.rounded_rectangle((x, y, x + 390, y + 500), radius=22, fill='#111722', outline='#263246', width=2)
        thumb = Image.open(OUT / f'{filename}.png').convert('RGBA').resize((350, 350), Image.Resampling.LANCZOS)
        sheet.paste(thumb, (x + 20, y + 18), thumb)
        d.text((x + 22, y + 386), label, font=label_font, fill='#f4c76c' if i in (0, 2, 4) else '#e8eef8')
        d.text((x + 22, y + 426), description, font=small_font, fill='#9aa7ba')
        d.text((x + 22, y + 462), 'Round 2 / 1024 px', font=small_font, fill='#65758c')
    sheet.save(OUT / 'contact-sheet.png', optimize=True)

    small = Image.new('RGB', (1200, 360), '#e9edf3')
    sd = ImageDraw.Draw(small)
    sf = ImageFont.truetype('C:/Windows/Fonts/segoeui.ttf', 18)
    for i, (filename, _, _) in enumerate(names):
        x = 20 + i * 145
        im = Image.open(OUT / f'{filename}.png').convert('RGBA')
        large = im.resize((96, 96), Image.Resampling.LANCZOS)
        tiny = im.resize((32, 32), Image.Resampling.LANCZOS)
        small.paste(large, (x, 30), large)
        small.paste(tiny, (x + 32, 155), tiny)
        sd.text((x, 215), filename[3:5], font=sf, fill='#172233')
    small.save(OUT / 'small-size-preview.png', optimize=True)

    rows = '\n'.join(f'<article><img src="{f}.png" alt="{label}"><h2>{label}</h2><p>{desc}</p></article>' for f, label, desc in names)
    (OUT / 'index.html').write_text(f'''<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Makhsudov AI Agent - Round 2</title><style>body{{margin:0;background:#080b12;color:#e8eef8;font:16px Segoe UI,Arial,sans-serif}}main{{max-width:1500px;margin:auto;padding:42px}}h1{{font-size:30px}}p{{color:#9aa7ba}}section{{display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:20px}}article{{background:#111722;border:1px solid #263246;border-radius:20px;padding:18px}}img{{width:100%;display:block;border-radius:14px}}h2{{font-size:18px;color:#f4c76c;margin:16px 0 6px}}article p{{margin:0;font-size:14px}}</style><main><h1>Round 2 — new icon directions</h1><p>Premium, 3D, glass, neon, monochrome and aurora styles. No app icon has been changed.</p><section>{rows}</section></main></html>''', encoding='utf-8')
    (OUT / 'README.md').write_text('''# Round 2 icon concepts

Eight new directions, separate from the first set. No app assets were replaced.

1. Obsidian Crown — premium crown and faceted diamond.
2. Quantum Cube — isometric 3D glass cube.
3. Apex Monogram — metallic minimal M.
4. Neon Nexus — neon network core.
5. Solar Forge — gold energy and AI core.
6. Glass Agent — glassmorphism layers.
7. Cipher Shield — monochrome security.
8. Aurora M — aurora gradient negative-space M.

Open `index.html`, `contact-sheet.png`, or `small-size-preview.png` to review.
''', encoding='utf-8')


def main():
    for fn in [crown, cube, apex, neon, solar, glass, cipher, aurora]:
        fn()
    contact_sheet()


if __name__ == '__main__':
    main()
