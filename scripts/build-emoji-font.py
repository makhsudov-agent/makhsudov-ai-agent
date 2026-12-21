"""MK Emoji shriftini yasaydi: Microsoft Fluent Emoji 3D (MIT) rasmlaridan bitta rangli shrift (sbix).

Nega shrift: emoji matnning istalgan joyida (bot javobi, Telegram chati, tugma) bir xil ko'rinadi, DOM ga
rasm qo'yilmaydi, shuning uchun aylantirish va yozish silliq qoladi.

Ishlatish: python -I scripts/build-emoji-font.py <webp papka> <chiqish.woff2>
Kerak: Pillow, fonttools, brotli. Rasmlar manbai: npm @lobehub/fluent-emoji-3d (MIT).
"""
import io, os, re, sys

if len(sys.argv) > 3:
    sys.path.insert(0, sys.argv[3])  # fonttools alohida papkada bo'lsa
from PIL import Image
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import newTable
from fontTools.ttLib.tables.sbixStrike import Strike
from fontTools.ttLib.tables.sbixGlyph import Glyph as SbixGlyph
from fontTools.feaLib.builder import addOpenTypeFeaturesFromString

SRC, OUT = sys.argv[1], sys.argv[2]
PX, PPEM, UPM, ADV = 72, 60, 1000, 1290  # rasm 72 px, 1em = 60 px: emoji matndan 1.2 barobar katta (Apple kabi)
SKIN = {0x1F3FB, 0x1F3FC, 0x1F3FD, 0x1F3FE, 0x1F3FF}
# Yozuvda oddiy belgi bo'lib ishlatiladiganlar: matn shriftida qoladi
TEXT_ONLY = {0x23, 0x2A, 0xA9, 0xAE, 0x2122, 0x2139, 0x2194, 0x2195, 0x2196, 0x2197, 0x2198, 0x2199, 0x21A9, 0x21AA,
             0x25AA, 0x25AB, 0x25B6, 0x25C0, 0x25FB, 0x25FC, 0x25FD, 0x25FE, 0x2B05, 0x2B06, 0x2B07, 0x27A1, 0x2714,
             0x2716, 0x23CF, 0x23E9, 0x23EA, 0x23ED, 0x23EE, 0x23EF, 0x23F1, 0x3030, 0x303D, 0x24C2} | set(range(0x30, 0x3A))
FLAG = range(0x1F1E6, 0x1F200)

files = {}
for name in os.listdir(SRC):
    m = re.fullmatch(r'([0-9a-f]+(?:-[0-9a-f]+)*)\.webp', name)
    if not m:
        continue
    cps = [int(x, 16) for x in m.group(1).split('-')]
    if any(c in SKIN for c in cps) or any(0xE0020 <= c <= 0xE007F for c in cps) or cps[-1] == 0x20E3:
        continue
    key = tuple(c for c in cps if c != 0xFE0F)
    if len(key) == 1 and key[0] in TEXT_ONLY:
        continue
    files.setdefault(key, name)

# oilaviy ketma-ketliklar shriftni kattalashtiradi: 3 tadan uzunlari olinmaydi (yurak, kasblar qoladi)
files = {k: v for k, v in files.items() if len(k) <= 4}
gname = lambda key: 'e' + '_'.join('%x' % c for c in key)
order = ['.notdef', 'space', 'zwj', 'vs16']
cmap = {0x20: 'space', 0x200D: 'zwj', 0xFE0F: 'vs16'}
pngs, ligs = {}, []
for key in sorted(files):
    img = Image.open(os.path.join(SRC, files[key])).convert('RGBA')
    img.thumbnail((PX, PX), Image.LANCZOS)
    box = Image.new('RGBA', (PX, PX), (0, 0, 0, 0))
    box.paste(img, ((PX - img.width) // 2, (PX - img.height) // 2))
    buf = io.BytesIO()
    box.quantize(200, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE).save(buf, 'PNG', optimize=True)
    g = gname(key)
    order.append(g)
    pngs[g] = buf.getvalue()
    if len(key) == 1:
        cmap[key[0]] = g
    else:
        ligs.append((key, g))
for key, _ in ligs:  # ketma-ketlik qismi alohida rasmga ega bo'lmasa, bo'sh glif
    for c in key:
        if c not in cmap:
            cmap[c] = 'c%x' % c
            order.append(cmap[c])

fb = FontBuilder(UPM, isTTF=True)
fb.setupGlyphOrder(order)
fb.setupCharacterMap(cmap)


def box_glyph(w, h, y, x=0):
    pen = TTGlyphPen(None)
    if w:
        pen.moveTo((x, y)); pen.lineTo((x, y + h)); pen.lineTo((x + w, y + h)); pen.lineTo((x + w, y)); pen.closePath()
    return pen.glyph()


empty = box_glyph(0, 0, 0)
fb.setupGlyf({g: (box_glyph(1200, 1200, -240, 45) if g in pngs else empty) for g in order})
adv = {g: (ADV if g in pngs else 300 if g == 'space' else 0) for g in order}
fb.setupHorizontalMetrics({g: (adv[g], 45 if g in pngs else 0) for g in order})
# ascent/descent matn shriftiga yaqin: emoji satr balandligini o'zgartirmasin
fb.setupHorizontalHeader(ascent=900, descent=-250)
fb.setupOS2(sTypoAscender=900, sTypoDescender=-250, sTypoLineGap=0, usWinAscent=1000, usWinDescent=300)
fb.setupNameTable({'familyName': 'MK Emoji', 'styleName': 'Regular', 'licenseDescription': 'MIT. Artwork: Microsoft Fluent Emoji.'})
fb.setupPost(keepGlyphNames=False)

sbix = newTable('sbix')
sbix.version, sbix.flags = 1, 1
st = Strike(ppem=PPEM, resolution=72)
for g in order:
    if g in pngs:
        st.glyphs[g] = SbixGlyph(glyphName=g, graphicType='png ', imageData=pngs[g], originOffsetX=0, originOffsetY=0)  # joyi glyf ramkasidan olinadi
    else:
        st.glyphs[g] = SbixGlyph(glyphName=g)
sbix.strikes = {PPEM: st}
fb.font['sbix'] = sbix

# FE0F bo'lsa ham, bo'lmasa ham bir xil glif
singles = [g for c, g in cmap.items() if g in pngs]
rules = [f'sub {g} vs16 by {g};' for g in singles] + (['sub zwj vs16 by zwj;'])
fea = 'languagesystem DFLT dflt;\nfeature ccmp {\n lookup VS {\n  ' + '\n  '.join(rules) + '\n } VS;\n lookup SEQ {\n  '
fea += '\n  '.join(f"sub {' '.join(cmap[c] for c in key)} by {g};" for key, g in sorted(ligs, key=lambda x: -len(x[0])))
fea += '\n } SEQ;\n} ccmp;\n'
addOpenTypeFeaturesFromString(fb.font, fea)
fb.font.flavor = 'woff2'
fb.save(OUT)
print(len(pngs), 'emoji,', len(ligs), 'ketma-ketlik,', round(os.path.getsize(OUT) / 1e6, 2), 'MB')
