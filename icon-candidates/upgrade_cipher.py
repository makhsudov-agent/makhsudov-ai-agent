from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

import generate as g
import generate_v2 as v

OUT = Path(__file__).resolve().parent / 'round-2'
g.OUT = OUT


def polygon_mask(points):
    mask = Image.new('L', (g.W, g.W), 0)
    ImageDraw.Draw(mask).polygon(g.pts(points), fill=255)
    return mask


def upgraded_cipher():
    im = g.base_icon('#252f3b', '#070a0f', '#c9d5e3', grid=True)
    im = g.glow(im, (512, 500), 350, '#6ed7ff', 42)
    outer = [(512, 150), (806, 286), (770, 644), (512, 866), (254, 644), (218, 286)]
    inner = [(512, 214), (742, 326), (710, 604), (512, 794), (314, 604), (282, 326)]

    # Soft depth behind the shield, not a flat drop shadow.
    shadow = Image.new('RGBA', im.size, (0, 0, 0, 0))
    sd = ImageDraw.Draw(shadow)
    sd.polygon(g.pts([(x + 14, y + 22) for x, y in outer]), fill=(0, 0, 0, 190))
    shadow = shadow.filter(ImageFilter.GaussianBlur(g.s(20)))
    im = Image.alpha_composite(im, shadow)

    # Brushed metallic rim and deep graphite inset.
    im.paste(g.gradient('#f7fafc', '#77869a'), (0, 0), polygon_mask(outer))
    im.paste(g.gradient('#1d2b3a', '#080d14'), (0, 0), polygon_mask(inner))
    d = ImageDraw.Draw(im)
    d.line(g.pts(outer + [outer[0]]), fill=g.color('#f8fbff'), width=g.s(6), joint='curve')
    d.line(g.pts(inner + [inner[0]]), fill=g.color('#8ea2b5'), width=g.s(4), joint='curve')

    # Beveled side facets give the shield a machined, enterprise finish.
    facets = Image.new('RGBA', im.size, (0, 0, 0, 0))
    fd = ImageDraw.Draw(facets)
    fd.polygon(g.pts([(218, 286), (282, 326), (314, 604), (254, 644)]), fill=(255, 255, 255, 42))
    fd.polygon(g.pts([(806, 286), (742, 326), (710, 604), (770, 644)]), fill=(0, 0, 0, 65))
    fd.polygon(g.pts([(254, 644), (314, 604), (512, 794), (512, 866)]), fill=(255, 255, 255, 20))
    im = Image.alpha_composite(im, facets)

    im = g.glow(im, (512, 512), 150, '#6ed7ff', 72)
    d = ImageDraw.Draw(im)

    # Symmetric circuitry: security + AI, with no visual clutter at small sizes.
    traces = [
        [(512, 292), (512, 394), (420, 474), (512, 554), (604, 474), (512, 394)],
        [(420, 474), (326, 394)],
        [(604, 474), (698, 394)],
        [(512, 554), (512, 684)],
    ]
    for points in traces:
        g.circuit(im, points, '#c9d5e3', 5, False)
    for x, y, c in [(512, 292, '#f4c76c'), (326, 394, '#6ed7ff'), (698, 394, '#6ed7ff'), (512, 684, '#6ed7ff')]:
        g.node(im, x, y, c, 11)

    # Hexagonal cipher housing and faceted AI core.
    hexagon = [(512, 366), (652, 444), (652, 580), (512, 658), (372, 580), (372, 444)]
    d.polygon(g.pts(hexagon), fill=g.color('#0a1421'))
    d.line(g.pts(hexagon + [hexagon[0]]), fill=g.color('#e7eef7'), width=g.s(8), joint='curve')
    inner_hex = [(512, 394), (624, 456), (624, 568), (512, 630), (400, 568), (400, 456)]
    d.polygon(g.pts(inner_hex), fill=g.color('#102b3d'))
    d.line(g.pts(inner_hex + [inner_hex[0]]), fill=g.color('#6ed7ff', 170), width=g.s(3), joint='curve')
    v.diamond(im, 512, 512, 88, '#e7eef7', '#718399', '#ffffff', '#173b55')
    g.spark(im, 512, 512, 24, '#6ed7ff')

    # Restrained highlight and baseline complete the premium finish.
    d.line((g.s(410), g.s(738), g.s(614), g.s(738)), fill=g.color('#6ed7ff', 150), width=g.s(4))
    d.ellipse((g.s(500), g.s(726), g.s(524), g.s(750)), fill=g.color('#f4c76c'))
    g.finish(im, 'v2-07-cipher-shield-upgraded')
    return im.resize((g.BASE, g.BASE), Image.Resampling.LANCZOS)


def comparison(upgraded):
    original = Image.open(OUT / 'v2-07-cipher-shield.png').convert('RGBA')
    sheet = Image.new('RGB', (1600, 850), '#080b12')
    d = ImageDraw.Draw(sheet)
    title = ImageFont.truetype('C:/Windows/Fonts/segoeuib.ttf', 38)
    label = ImageFont.truetype('C:/Windows/Fonts/segoeuib.ttf', 25)
    small = ImageFont.truetype('C:/Windows/Fonts/segoeui.ttf', 20)
    d.text((54, 38), '07  /  CIPHER SHIELD — UPGRADE', font=title, fill='#f4f6fb')
    d.text((56, 94), 'Original preserved. New version: metallic bevel + depth + AI cipher core.', font=small, fill='#9aa7ba')
    for i, (image, heading, sub) in enumerate([
        (original, 'BEFORE  /  07', 'Original flat cipher shield'),
        (upgraded, 'UPGRADED  /  07 PRO', 'Premium metallic enterprise edition'),
    ]):
        x = 90 + i * 760
        d.rounded_rectangle((x, 160, x + 670, 790), radius=24, fill='#111722', outline='#263246', width=2)
        thumb = image.resize((440, 440), Image.Resampling.LANCZOS)
        sheet.paste(thumb, (x + 115, 190), thumb)
        d.text((x + 34, 650), heading, font=label, fill='#f4c76c' if i else '#e8eef8')
        d.text((x + 34, 694), sub, font=small, fill='#9aa7ba')
        tiny = image.resize((64, 64), Image.Resampling.LANCZOS)
        micro = image.resize((32, 32), Image.Resampling.LANCZOS)
        sheet.paste(tiny, (x + 36, 738), tiny)
        sheet.paste(micro, (x + 116, 754), micro)
        d.text((x + 170, 754), '64 px  /  32 px check', font=small, fill='#65758c')
    sheet.save(OUT / 'cipher-upgrade-comparison.png', optimize=True)

    # A standalone small-size proof for quick Windows taskbar review.
    small_sheet = Image.new('RGB', (900, 300), '#e9edf3')
    sd = ImageDraw.Draw(small_sheet)
    sf = ImageFont.truetype('C:/Windows/Fonts/segoeui.ttf', 20)
    for i, image in enumerate([original, upgraded]):
        x = 80 + i * 430
        large = image.resize((160, 160), Image.Resampling.LANCZOS)
        tiny = image.resize((64, 64), Image.Resampling.LANCZOS)
        micro = image.resize((32, 32), Image.Resampling.LANCZOS)
        small_sheet.paste(large, (x, 24), large)
        small_sheet.paste(tiny, (x + 190, 70), tiny)
        small_sheet.paste(micro, (x + 190, 160), micro)
        sd.text((x, 210), 'ORIGINAL' if i == 0 else '07 PRO', font=sf, fill='#172233')
    small_sheet.save(OUT / 'cipher-upgrade-small-preview.png', optimize=True)


def main():
    upgraded = upgraded_cipher()
    comparison(upgraded)


if __name__ == '__main__':
    main()
