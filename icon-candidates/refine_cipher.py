from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

import generate as g

OUT = Path(__file__).resolve().parent / 'round-2'
g.OUT = OUT


def shape(im, points, fill, outline=None, width=0):
    d = ImageDraw.Draw(im)
    d.polygon(g.pts(points), fill=g.color(fill))
    if outline and width:
        d.line(g.pts(points + [points[0]]), fill=g.color(outline), width=g.s(width), joint='curve')


def line(im, points, tint='#d8dde8', width=5):
    ImageDraw.Draw(im).line(g.pts(points), fill=g.color(tint), width=g.s(width), joint='curve')


def refined():
    # Keep the original 07 palette and flat cipher-shield language.
    im = g.base_icon('#1b2028', '#07090d', '#d8dde8', grid=True)
    im = g.glow(im, (512, 512), 310, '#d8dde8', 24)
    outer = [(512, 164), (794, 292), (754, 644), (512, 856), (270, 644), (230, 292)]
    inner = [(512, 220), (742, 326), (708, 610), (512, 786), (316, 610), (282, 326)]

    # Very restrained depth; the icon remains flat/monochrome like the original.
    shadow = Image.new('RGBA', im.size, (0, 0, 0, 0))
    ImageDraw.Draw(shadow).polygon(g.pts([(x + 8, y + 12) for x, y in outer]), fill=(0, 0, 0, 120))
    shadow = shadow.filter(ImageFilter.GaussianBlur(g.s(12)))
    im = Image.alpha_composite(im, shadow)
    shape(im, outer, '#d8dde8')
    shape(im, inner, '#111820')
    line(im, outer + [outer[0]], '#f4f6fb', 5)
    line(im, inner + [inner[0]], '#8a96a3', 3)

    # Clean, symmetric circuit paths.
    traces = [
        [(512, 292), (512, 404)],
        [(424, 512), (326, 394)],
        [(600, 512), (698, 394)],
        [(512, 620), (512, 684)],
        [(424, 512), (398, 548), (512, 620)],
        [(600, 512), (626, 548), (512, 620)],
    ]
    for points in traces:
        line(im, points, '#d8dde8', 5)
    for x, y in [(512, 292), (326, 394), (698, 394), (398, 548), (626, 548), (512, 684)]:
        g.node(im, x, y, '#ffffff', 10)

    # Original central diamond, with cleaner proportions and a crisp inner cutout.
    diamond = [(512, 404), (600, 512), (512, 620), (424, 512)]
    shape(im, diamond, '#d8dde8')
    cutout = [(512, 448), (560, 512), (512, 576), (464, 512)]
    shape(im, cutout, '#111820')
    line(im, [(512, 404), (512, 448)], '#ffffff', 3)
    line(im, [(512, 576), (512, 620)], '#8a96a3', 3)

    # Small monochrome accents, not a new color scheme.
    line(im, [(410, 738), (614, 738)], '#65717e', 3)
    g.node(im, 512, 738, '#d8dde8', 7)
    g.finish(im, 'v2-07-cipher-shield-refined')
    return im.resize((g.BASE, g.BASE), Image.Resampling.LANCZOS)


def previews(refined_image):
    original = Image.open(OUT / 'v2-07-cipher-shield.png').convert('RGBA')
    sheet = Image.new('RGB', (1600, 850), '#080b12')
    d = ImageDraw.Draw(sheet)
    title = ImageFont.truetype('C:/Windows/Fonts/segoeuib.ttf', 38)
    label = ImageFont.truetype('C:/Windows/Fonts/segoeuib.ttf', 25)
    small = ImageFont.truetype('C:/Windows/Fonts/segoeui.ttf', 20)
    d.text((54, 38), '07  /  CIPHER SHIELD — REFINED', font=title, fill='#f4f6fb')
    d.text((56, 94), 'Same original monochrome style. Cleaner geometry, symmetry and contours.', font=small, fill='#9aa7ba')
    for i, (image, heading, sub) in enumerate([
        (original, 'ORIGINAL 07', 'Original flat cipher shield'),
        (refined_image, 'REFINED 07', 'Same style / refined execution'),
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
    sheet.save(OUT / 'cipher-refined-comparison.png', optimize=True)

    small_sheet = Image.new('RGB', (900, 300), '#e9edf3')
    sd = ImageDraw.Draw(small_sheet)
    sf = ImageFont.truetype('C:/Windows/Fonts/segoeui.ttf', 20)
    for i, image in enumerate([original, refined_image]):
        x = 80 + i * 430
        large = image.resize((160, 160), Image.Resampling.LANCZOS)
        tiny = image.resize((64, 64), Image.Resampling.LANCZOS)
        micro = image.resize((32, 32), Image.Resampling.LANCZOS)
        small_sheet.paste(large, (x, 24), large)
        small_sheet.paste(tiny, (x + 190, 70), tiny)
        small_sheet.paste(micro, (x + 190, 160), micro)
        sd.text((x, 210), 'ORIGINAL 07' if i == 0 else 'REFINED 07', font=sf, fill='#172233')
    small_sheet.save(OUT / 'cipher-refined-small-preview.png', optimize=True)


def main():
    previews(refined())


if __name__ == '__main__':
    main()
