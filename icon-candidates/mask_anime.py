from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

import generate as g
import generate_v2 as v

OUT = Path(__file__).resolve().parent / 'round-2'
g.OUT = OUT


def shape(im, points, fill, outline='#e8edf2', width=6):
    d = ImageDraw.Draw(im)
    d.polygon(g.pts(points), fill=g.color(fill))
    if outline and width:
        d.line(g.pts(points + [points[0]]), fill=g.color(outline), width=g.s(width), joint='curve')


def mirror(points):
    return [(1024 - x, y) for x, y in points]


def line(im, points, tint='#e8edf2', width=5):
    ImageDraw.Draw(im).line(g.pts(points), fill=g.color(tint), width=g.s(width), joint='curve')


def mask_anime():
    # Same graphite / white / silver palette as original 07.
    im = g.gradient('#252b33', '#07090d')
    im = g.glow(im, (512, 500), 350, '#d8dde8', 28)
    grid = Image.new('RGBA', im.size, (0, 0, 0, 0))
    gd = ImageDraw.Draw(grid)
    for x in range(64, 1024, 64):
        gd.line((g.s(x), 0, g.s(x), g.W), fill=(255, 255, 255, 10), width=g.s(1))
    for y in range(64, 1024, 64):
        gd.line((0, g.s(y), g.W, g.s(y)), fill=(255, 255, 255, 10), width=g.s(1))
    im = Image.alpha_composite(im, grid)
    im = v.rounded(im, '#d8dde8')

    # Original 07 shield silhouette remains the outer frame.
    shield = [(512, 124), (824, 278), (774, 660), (512, 894), (250, 660), (200, 278)]
    shape(im, shield, '#111820', '#d8dde8', 14)
    inner_shield = [(512, 176), (772, 308), (728, 626), (512, 830), (296, 626), (252, 308)]
    line(im, inner_shield + [inner_shield[0]], '#65717e', 4)

    # Back hair silhouette: original anime-inspired spiky hair, not a character copy.
    hair_back = [(390, 334), (350, 230), (440, 272), (512, 170), (584, 272), (674, 230), (634, 334), (650, 454), (374, 454)]
    shape(im, hair_back, '#0b1118', '#d8dde8', 6)

    # Broad muscular arms, drawn in grayscale with armored gauntlets.
    left_arm = [(238, 522), (354, 498), (414, 612), (372, 758), (282, 862), (172, 806), (188, 650)]
    shape(im, left_arm, '#9aa6b2', '#e8edf2', 7)
    shape(im, mirror(left_arm), '#9aa6b2', '#e8edf2', 7)
    line(im, [(238, 604), (314, 650), (344, 728)], '#d8dde8', 6)
    line(im, mirror([(238, 604), (314, 650), (344, 728)]), '#d8dde8', 6)
    line(im, [(214, 704), (274, 746), (294, 806)], '#65717e', 5)
    line(im, mirror([(214, 704), (274, 746), (294, 806)]), '#65717e', 5)

    # Armored torso and abdominal plates.
    torso = [(370, 500), (454, 540), (512, 520), (570, 540), (654, 500), (710, 620), (660, 820), (512, 890), (364, 820), (314, 620)]
    shape(im, torso, '#202a35', '#e8edf2', 8)
    shape(im, [(370, 548), (492, 584), (492, 704), (398, 664), (344, 610)], '#303b47', '#65717e', 4)
    shape(im, mirror([(370, 548), (492, 584), (492, 704), (398, 664), (344, 610)]), '#303b47', '#65717e', 4)
    line(im, [(512, 584), (512, 806)], '#65717e', 4)
    for y in [650, 714, 778]:
        line(im, [(438, y), (512, y + 18), (586, y)], '#65717e', 4)

    # Neck and anime face shape.
    shape(im, [(454, 474), (570, 474), (590, 566), (512, 610), (434, 566)], '#aeb6bf', '#111820', 6)
    face = [(414, 304), (610, 304), (634, 404), (594, 506), (512, 552), (430, 506), (390, 404)]
    shape(im, face, '#c7d0d9', '#111820', 6)

    # Front hair spikes frame the mask.
    hair_front = [(390, 334), (370, 250), (448, 292), (512, 224), (576, 292), (654, 250), (634, 334), (586, 300), (512, 338), (438, 300)]
    shape(im, hair_front, '#111820', '#d8dde8', 5)

    # White/silver mask with dark anime eye visor.
    mask = [(394, 342), (630, 342), (650, 420), (590, 472), (512, 442), (434, 472), (374, 420)]
    shape(im, mask, '#e8edf2', '#111820', 6)
    left_eye = [(414, 392), (486, 404), (468, 438), (408, 426)]
    shape(im, left_eye, '#111820', None, 0)
    shape(im, mirror(left_eye), '#111820', None, 0)
    line(im, [(430, 410), (468, 418)], '#d8dde8', 4)
    line(im, mirror([(430, 410), (468, 418)]), '#d8dde8', 4)
    shape(im, [(512, 350), (542, 424), (512, 458), (482, 424)], '#aeb6bf', '#65717e', 3)
    lower_mask = [(434, 472), (590, 472), (570, 532), (512, 556), (454, 532)]
    shape(im, lower_mask, '#c7d0d9', '#111820', 5)
    line(im, [(470, 502), (554, 502)], '#111820', 5)
    line(im, [(414, 352), (470, 352)], '#ffffff', 4)

    # Broad armored shoulder pads sit over the muscular arms.
    left_pad = [(198, 500), (350, 452), (430, 540), (390, 652), (250, 630), (164, 572)]
    shape(im, left_pad, '#303b47', '#e8edf2', 8)
    shape(im, mirror(left_pad), '#303b47', '#e8edf2', 8)
    shape(im, [(230, 520), (342, 488), (390, 548), (360, 600), (260, 584)], '#111820', '#65717e', 4)
    shape(im, mirror([(230, 520), (342, 488), (390, 548), (360, 600), (260, 584)]), '#111820', '#65717e', 4)
    line(im, [(202, 526), (330, 486)], '#ffffff', 5)
    line(im, mirror([(202, 526), (330, 486)]), '#ffffff', 5)

    # Angular gauntlets / fists complete the warrior silhouette.
    left_fist = [(170, 760), (280, 720), (360, 790), (330, 900), (220, 924), (140, 850)]
    shape(im, left_fist, '#303b47', '#e8edf2', 8)
    shape(im, mirror(left_fist), '#303b47', '#e8edf2', 8)
    for x, y in [(202, 806), (246, 786), (290, 806)]:
        line(im, [(x, y), (x + 18, y + 54)], '#65717e', 4)
        line(im, mirror([(x, y), (x + 18, y + 54)]), '#65717e', 4)

    # Original 07 cipher emblem returns on the chest.
    emblem = [(512, 606), (606, 658), (606, 766), (512, 818), (418, 766), (418, 658)]
    shape(im, emblem, '#0b1118', '#e8edf2', 7)
    inner = [(512, 632), (578, 670), (578, 748), (512, 786), (446, 748), (446, 670)]
    shape(im, inner, '#202a35', '#65717e', 3)
    v.diamond(im, 512, 708, 60, '#e8edf2', '#65717e', '#ffffff', '#111820')
    line(im, [(512, 818), (512, 850)], '#d8dde8', 4)
    g.node(im, 512, 850, '#e8edf2', 9)

    g.finish(im, 'v2-07-mask-anime')
    return im.resize((g.BASE, g.BASE), Image.Resampling.LANCZOS)


def previews(upgraded):
    original = Image.open(OUT / 'v2-07-cipher-shield.png').convert('RGBA')
    sheet = Image.new('RGB', (1600, 850), '#080b12')
    d = ImageDraw.Draw(sheet)
    title = ImageFont.truetype('C:/Windows/Fonts/segoeuib.ttf', 38)
    label = ImageFont.truetype('C:/Windows/Fonts/segoeuib.ttf', 25)
    small = ImageFont.truetype('C:/Windows/Fonts/segoeui.ttf', 20)
    d.text((54, 38), '07  /  MASK ANIME CONCEPT', font=title, fill='#f4f6fb')
    d.text((56, 94), 'Same graphite / white / silver palette and shield language as original 07.', font=small, fill='#9aa7ba')
    for i, (image, heading, sub) in enumerate([
        (original, 'ORIGINAL 07', 'Monochrome cipher shield'),
        (upgraded, 'MASK ANIME', 'Original masked warrior concept'),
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
    sheet.save(OUT / 'mask-anime-comparison.png', optimize=True)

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
        sd.text((x, 210), 'ORIGINAL 07' if i == 0 else 'MASK ANIME', font=sf, fill='#172233')
    small_sheet.save(OUT / 'mask-anime-small-preview.png', optimize=True)


def main():
    previews(mask_anime())


if __name__ == '__main__':
    main()
