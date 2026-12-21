from pathlib import Path
from math import sin, cos, pi
from PIL import Image, ImageDraw, ImageFont, ImageFilter

OUT = Path(__file__).resolve().parent
W, H = 1200, 800


def font(size, bold=False):
    regular = 'C:/Windows/Fonts/segoeui.ttf'
    bold_font = 'C:/Windows/Fonts/segoeuib.ttf'
    if not Path(bold_font if bold else regular).exists():
        regular = 'C:/Windows/Fonts/arial.ttf'
        bold_font = 'C:/Windows/Fonts/arialbd.ttf'
    return ImageFont.truetype(bold_font if bold else regular, size)


def rgb(value):
    value = value.lstrip('#')
    return tuple(int(value[i:i + 2], 16) for i in (0, 2, 4))


def mix(a, b, t):
    aa, bb = rgb(a), rgb(b)
    return tuple(round(aa[i] * (1 - t) + bb[i] * t) for i in range(3))


def background(top, bottom, glow_color):
    image = Image.new('RGB', (W, H))
    draw = ImageDraw.Draw(image)
    a, b = rgb(top), rgb(bottom)
    for y in range(H):
        t = y / (H - 1)
        draw.line((0, y, W, y), fill=tuple(round(a[i] * (1 - t) + b[i] * t) for i in range(3)))
    glow = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    gd.ellipse((650, -260, 1450, 540), fill=rgb(glow_color) + (85,))
    gd.ellipse((-300, 400, 500, 1200), fill=rgb(glow_color) + (35,))
    glow = glow.filter(ImageFilter.GaussianBlur(150))
    return Image.alpha_composite(image.convert('RGBA'), glow).convert('RGB')


def rr(draw, box, radius, fill, outline=None, width=1):
    draw.rounded_rectangle(box, radius=radius, fill=fill, outline=outline, width=width)


def txt(draw, x, y, value, size=14, color='#e5e7eb', bold=False, anchor=None):
    draw.text((x, y), value, font=font(size, bold), fill=color, anchor=anchor)


def sidebar(draw, accent, light=False, active=0):
    panel = '#ffffff' if light else '#111827'
    line = '#dbe3ee' if light else '#273449'
    ink = '#172033' if light else '#e5e7eb'
    muted = '#64748b' if light else '#94a3b8'
    rr(draw, (22, 92, 214, 764), 20, panel, line)
    draw.ellipse((42, 112, 82, 152), fill=accent)
    txt(draw, 62, 132, 'M', 20, '#ffffff', True, 'mm')
    txt(draw, 94, 119, 'MAKHSUDOV', 14, ink, True)
    txt(draw, 94, 139, 'AI AGENT', 10, muted)
    items = ['Bosh panel', 'Telegram', 'Voice Studio', 'Faoliyat', 'Yangilanishlar', 'Sozlamalar']
    for i, label in enumerate(items):
        y = 190 + i * 60
        if i == active:
            rr(draw, (36, y - 8, 200, y + 34), 10, mix(accent, panel if light else '#111827', 0.78))
        draw.ellipse((50, y + 4, 62, y + 16), fill=accent if i == active else muted)
        txt(draw, 76, y, label, 13, ink if i == active else muted, i == active)
    rr(draw, (38, 674, 198, 738), 12, mix(accent, panel if light else '#111827', 0.86))
    txt(draw, 52, 688, 'SERVER ONLINE', 10, accent, True)
    txt(draw, 52, 708, 'PID 6672  ·  Live', 11, ink)


def header(draw, title, subtitle, accent, light=False):
    ink = '#172033' if light else '#f8fafc'
    muted = '#64748b' if light else '#94a3b8'
    txt(draw, 244, 28, title, 25, ink, True)
    txt(draw, 244, 63, subtitle, 12, muted)
    rr(draw, (1030, 30, 1176, 66), 18, mix(accent, '#ffffff' if light else '#111827', 0.82), accent)
    txt(draw, 1103, 48, '●  LIVE', 11, accent, True, 'mm')


def kpi(draw, box, label, value, accent, light=False, note=''):
    fill = '#ffffff' if light else '#111827'
    line = '#dbe3ee' if light else '#273449'
    ink = '#172033' if light else '#f8fafc'
    muted = '#64748b' if light else '#94a3b8'
    rr(draw, box, 16, fill, line)
    x1, y1, x2, y2 = box
    txt(draw, x1 + 16, y1 + 14, label, 11, muted)
    txt(draw, x1 + 16, y1 + 38, value, 25, ink, True)
    txt(draw, x1 + 16, y2 - 22, note or '↗ 12.4%', 11, accent, True)


def line_chart(draw, box, accent, light=False, bars=False):
    fill = '#ffffff' if light else '#111827'
    line = '#dbe3ee' if light else '#273449'
    grid = '#e8edf4' if light else '#243147'
    muted = '#64748b' if light else '#94a3b8'
    rr(draw, box, 16, fill, line)
    x1, y1, x2, y2 = box
    txt(draw, x1 + 18, y1 + 15, 'ACTIVITY OVERVIEW', 11, muted, True)
    txt(draw, x2 - 18, y1 + 15, 'LAST 7 DAYS', 10, accent, True, 'ra')
    left, top, right, bottom = x1 + 22, y1 + 58, x2 - 22, y2 - 28
    for i in range(4):
        y = top + (bottom - top) * i / 3
        draw.line((left, y, right, y), fill=grid, width=1)
    if bars:
        count = 12
        step = (right - left) / count
        for i in range(count):
            height = 25 + (sin(i * 1.7) + 1) * 45 + (i % 3) * 12
            x = left + i * step + 5
            draw.rounded_rectangle((x, bottom - height, x + step * 0.55, bottom), radius=4, fill=accent if i % 3 else mix(accent, fill, 0.45))
    else:
        points = []
        for i in range(30):
            x = left + (right - left) * i / 29
            y = bottom - 35 - (sin(i * 0.42) + 1) * 48 - (cos(i * 0.19) + 1) * 22
            points.append((x, y))
        draw.line(points, fill=accent, width=4, joint='curve')
        for x, y in points[::7]:
            draw.ellipse((x - 4, y - 4, x + 4, y + 4), fill=fill, outline=accent, width=2)


def messages(draw, box, accent, light=False):
    fill = '#ffffff' if light else '#111827'
    line = '#dbe3ee' if light else '#273449'
    ink = '#172033' if light else '#e5e7eb'
    muted = '#64748b' if light else '#94a3b8'
    rr(draw, box, 16, fill, line)
    x1, y1, x2, y2 = box
    txt(draw, x1 + 18, y1 + 15, 'TELEGRAM LIVE', 11, accent, True)
    rows = [
        ('Ali', 'Loyiha tayyormi?', False),
        ('Agent', 'Ha, yakunladim ✅', True),
        ('Dilnoza', 'Rasmni yubor%', False),
    ]
    # Explicit positions keep the mock readable at thumbnail size.
    for i, (name, message, outgoing) in enumerate(rows):
        y = y1 + 58 + i * 60
        bubble = (x1 + 18, y, x2 - 18, y + 42) if outgoing else (x1 + 18, y, x1 + 310, y + 42)
        rr(draw, bubble, 12, mix(accent, fill, 0.82) if outgoing else mix('#94a3b8', fill, 0.88))
        txt(draw, bubble[0] + 10, y + 5, name, 10, accent if outgoing else muted, True)
        txt(draw, bubble[0] + 10, y + 21, message, 11, ink)
    rr(draw, (x1 + 18, y2 - 48, x2 - 18, y2 - 14), 10, mix('#94a3b8', fill, 0.9))
    txt(draw, x1 + 30, y2 - 40, 'Xabar yozing...', 11, muted)


def table(draw, box, accent, light=False, rows=5):
    fill = '#ffffff' if light else '#111827'
    line = '#dbe3ee' if light else '#273449'
    grid = '#e8edf4' if light else '#243147'
    ink = '#172033' if light else '#e5e7eb'
    muted = '#64748b' if light else '#94a3b8'
    rr(draw, box, 16, fill, line)
    x1, y1, x2, y2 = box
    txt(draw, x1 + 18, y1 + 15, 'RECENT TASKS', 11, muted, True)
    headers = ['TASK', 'AGENT', 'STATUS']
    xs = [x1 + 18, x1 + 300, x2 - 150]
    for x, label in zip(xs, headers):
        txt(draw, x, y1 + 48, label, 10, muted, True)
    names = ['Onboarding flow', 'Telegram reply', 'Voice transcript', 'Release notes', 'Admin report']
    agents = ['Sardor', 'Kibriddin', 'Peter', 'Mark', 'Tester']
    for i in range(rows):
        y = y1 + 76 + i * 30
        draw.line((x1 + 18, y - 8, x2 - 18, y - 8), fill=grid)
        txt(draw, xs[0], y, names[i % len(names)], 11, ink)
        txt(draw, xs[1], y, agents[i % len(agents)], 11, muted)
        rr(draw, (xs[2], y - 3, xs[2] + 82, y + 18), 9, mix(accent, fill, 0.82))
        txt(draw, xs[2] + 41, y + 7, 'DONE' if i % 2 == 0 else 'LIVE', 9, accent, True, 'mm')


def clean_enterprise():
    image = background('#0b1018', '#111c2c', '#2563eb')
    draw = ImageDraw.Draw(image)
    sidebar(draw, '#38bdf8', active=0)
    header(draw, 'Operations overview', 'Makhsudov AI Agent · Live control', '#38bdf8')
    for i, (label, value) in enumerate([('TOTAL TASKS', '100'), ('COMPLETED', '08'), ('IN PROGRESS', '32'), ('ERRORS', '00')]):
        kpi(draw, (244 + i * 234, 108, 462 + i * 234, 202), label, value, '#38bdf8', note='↗ live')
    line_chart(draw, (244, 226, 710, 500), '#38bdf8')
    messages(draw, (730, 226, 1176, 500), '#38bdf8')
    table(draw, (244, 526, 1176, 738), '#38bdf8')
    return image


def glass_motion():
    image = background('#100b24', '#171334', '#a855f7')
    draw = ImageDraw.Draw(image)
    sidebar(draw, '#c084fc', active=3)
    header(draw, 'AI Orbit', 'Glassmorphism · motion · neural workspace', '#c084fc')
    rr(draw, (244, 108, 1176, 252), 22, '#251b46', '#7c3aed', 2)
    txt(draw, 270, 132, 'YOUR AI ORBIT', 30, '#f5f3ff', True)
    txt(draw, 270, 178, 'Agents, chats and automations in one glass workspace.', 13, '#c4b5fd')
    for i, (x, y, r, color) in enumerate([(930, 176, 54, '#22d3ee'), (1030, 176, 34, '#f472b6'), (860, 176, 24, '#a78bfa')]):
        draw.ellipse((x - r, y - r, x + r, y + r), outline=color, width=4)
        draw.ellipse((x - 7, y - 7, x + 7, y + 7), fill=color)
    for i, (label, value) in enumerate([('ACTIVE AGENTS', '08'), ('MESSAGES', '1.2k'), ('AUTOMATIONS', '24')]):
        kpi(draw, (244 + i * 316, 278, 544 + i * 316, 368), label, value, '#c084fc', note='↗ growing')
    line_chart(draw, (244, 394, 710, 574), '#22d3ee')
    messages(draw, (730, 394, 1176, 574), '#c084fc')
    for i, label in enumerate(['VOICE', 'STORIES', 'MEDIA']):
        rr(draw, (244 + i * 316, 602, 544 + i * 316, 734), 16, '#1d1938', '#4c1d95')
        txt(draw, (264 + i * 316), 626, label, 12, '#c084fc', True)
        txt(draw, (264 + i * 316), 654, 'Ready to create', 20, '#f5f3ff', True)
        txt(draw, (264 + i * 316), 694, 'One-click workspace →', 12, '#a5b4fc')
    return image


def dense_admin():
    image = background('#0b1118', '#101923', '#0891b2')
    draw = ImageDraw.Draw(image)
    sidebar(draw, '#22d3ee', active=4)
    header(draw, 'Admin command center', 'Dense operations · real-time metrics', '#22d3ee')
    values = [('USERS', '1,240'), ('TASKS', '100'), ('QUEUED', '08'), ('RUNNING', '32'), ('SUCCESS', '98%'), ('ERRORS', '02')]
    for i, (label, value) in enumerate(values):
        col, row = i % 3, i // 3
        kpi(draw, (244 + col * 316, 104 + row * 104, 544 + col * 316, 190 + row * 104), label, value, '#22d3ee', note='updated now')
    line_chart(draw, (244, 330, 700, 558), '#22d3ee', bars=True)
    table(draw, (720, 330, 1176, 558), '#22d3ee', rows=5)
    table(draw, (244, 584, 1176, 738), '#22d3ee', rows=4)
    return image


def dark_ai():
    image = background('#05060c', '#0b1024', '#7c3aed')
    draw = ImageDraw.Draw(image)
    rr(draw, (22, 92, 88, 764), 20, '#111827', '#273449')
    draw.ellipse((38, 116, 72, 150), fill='#a78bfa')
    txt(draw, 55, 133, 'M', 17, '#ffffff', True, 'mm')
    for i in range(6):
        y = 202 + i * 70
        draw.ellipse((43, y, 67, y + 24), fill='#a78bfa' if i == 1 else '#334155')
    txt(draw, 120, 30, 'MAKHSUDOV AI', 27, '#f8fafc', True)
    txt(draw, 120, 65, 'Autonomous agent platform', 12, '#94a3b8')
    rr(draw, (120, 108, 1176, 350), 24, '#111827', '#7c3aed', 2)
    txt(draw, 150, 142, 'BUILD WITH', 12, '#a78bfa', True)
    txt(draw, 150, 174, 'INTELLIGENCE', 38, '#f8fafc', True)
    txt(draw, 150, 228, 'Telegram · Voice · Agents · Automation', 15, '#c4b5fd')
    rr(draw, (150, 278, 330, 320), 20, '#7c3aed')
    txt(draw, 240, 299, 'LAUNCH WORKSPACE', 11, '#ffffff', True, 'mm')
    for i in range(9):
        angle = i * 2 * pi / 9
        x = 920 + cos(angle) * (95 + (i % 3) * 25)
        y = 228 + sin(angle) * 72
        draw.line((920, 228, x, y), fill='#4c1d95', width=2)
        draw.ellipse((x - 9, y - 9, x + 9, y + 9), fill='#22d3ee' if i % 2 else '#a78bfa')
    draw.ellipse((850, 158, 990, 298), outline='#a78bfa', width=3)
    draw.ellipse((900, 208, 940, 248), fill='#a78bfa')
    for i, (label, value) in enumerate([('AGENTS', '08'), ('LIVE CHATS', '14'), ('AUTOMATIONS', '24')]):
        kpi(draw, (120 + i * 354, 380, 454 + i * 354, 474), label, value, '#a78bfa', note='online now')
    messages(draw, (120, 504, 710, 738), '#22d3ee')
    line_chart(draw, (730, 504, 1176, 738), '#a78bfa')
    return image


def minimal_light():
    image = background('#eef2f7', '#f8fafc', '#99f6e4')
    draw = ImageDraw.Draw(image)
    sidebar(draw, '#0d9488', light=True, active=1)
    header(draw, 'Good morning, Makhsudov', 'Minimal workspace · calm and focused', '#0d9488', light=True)
    for i, (label, value) in enumerate([('CONVERSATIONS', '14'), ('MESSAGES', '1.2k'), ('TASKS DONE', '86%')]):
        kpi(draw, (244 + i * 316, 108, 544 + i * 316, 202), label, value, '#0d9488', light=True, note='↗ on track')
    line_chart(draw, (244, 228, 710, 502), '#0d9488', light=True)
    messages(draw, (730, 228, 1176, 502), '#0d9488', light=True)
    table(draw, (244, 528, 1176, 738), '#0d9488', light=True)
    return image


def contact_sheet(images):
    sheet = Image.new('RGB', (1800, 1100), '#070b12')
    draw = ImageDraw.Draw(sheet)
    txt(draw, 34, 24, 'MAKHSUDOV AI AGENT — DESIGN DIRECTIONS', 30, '#f8fafc', True)
    txt(draw, 34, 66, 'Five original mockups · choose a direction before upgrading the app', 14, '#94a3b8')
    names = [
        ('01  CLEAN ENTERPRISE', 'Neutral dark · crisp cards · enterprise'),
        ('02  GLASS & MOTION', 'Glassmorphism · gradient · premium'),
        ('03  DENSE ADMIN', 'Charts · tables · operations'),
        ('04  DARK AI SaaS', 'Futuristic · neon · AI platform'),
        ('05  MINIMAL LIGHT', 'Light · calm · focused workspace'),
    ]
    for i, (image, (name, description)) in enumerate(zip(images, names)):
        col, row = i % 3, i // 3
        x, y = 30 + col * 590, 108 + row * 480
        thumb = image.resize((560, 373), Image.Resampling.LANCZOS)
        sheet.paste(thumb, (x, y))
        rr(draw, (x, y + 388, x + 560, y + 458), 12, '#111827', '#273449')
        txt(draw, x + 14, y + 400, name, 16, '#f4c76c', True)
        txt(draw, x + 14, y + 427, description, 12, '#94a3b8')
    x, y = 30 + 2 * 590, 108 + 480
    rr(draw, (x, y, x + 560, y + 458), 16, '#111827', '#273449')
    txt(draw, x + 24, y + 34, 'NEXT STEP', 14, '#38bdf8', True)
    txt(draw, x + 24, y + 78, 'Choose 1–5', 30, '#f8fafc', True)
    txt(draw, x + 24, y + 130, 'I will upgrade the whole', 15, '#94a3b8')
    txt(draw, x + 24, y + 156, 'agent design to your choice.', 15, '#94a3b8')
    txt(draw, x + 24, y + 214, 'No app code changed yet.', 13, '#f4c76c')
    sheet.save(OUT / 'contact-sheet.png')


def main():
    images = [clean_enterprise(), glass_motion(), dense_admin(), dark_ai(), minimal_light()]
    names = ['01-clean-enterprise.png', '02-glass-motion.png', '03-dense-admin.png', '04-dark-ai-saas.png', '05-minimal-light.png']
    for image, name in zip(images, names):
        image.save(OUT / name)
    contact_sheet(images)
    print('Created:', ', '.join(names + ['contact-sheet.png']))


if __name__ == '__main__':
    main()
