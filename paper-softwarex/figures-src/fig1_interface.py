"""Fig. 1: the FrugalCast 1.6.0 page on the hourly GHI job of Section 3.1 (jobs/ghi-h1.json).
(a) score table and notes;
(b) fan charts of the four models on 15 to 17 May 2025: a clear, an intermediate and a cloudy day (rule in fig1_screens.py);
(c) reliability diagram and (d) PIT histogram of the whole test (screenshots by figures-src/fig1_screens.py,
taken at twice the screen resolution). Real screenshots: no pixel of the interface is redrawn or changed."""
import os
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
FIG = os.path.join(HERE, '..', 'figures')
half = lambda im: im.resize((im.width // 2, im.height // 2), Image.LANCZOS)
table = half(Image.open(os.path.join(FIG, 'ghi-table.png')).convert('RGB').crop((0, 676, 2696, 1385)))  # score table and notes only; top at a white row above the metric chips (700 cut them)
fan = half(Image.open(os.path.join(FIG, 'ghi-fan.png')).convert('RGB'))
rel = half(Image.open(os.path.join(FIG, 'ghi-rel.png')).convert('RGB'))
pit = half(Image.open(os.path.join(FIG, 'ghi-pit.png')).convert('RGB'))

pad, lab, gap = 16, 46, 40
w = max(table.width, fan.width, rel.width + gap + pit.width) + 2 * pad
h = 3 * lab + table.height + fan.height + rel.height + 3 * pad
canvas = Image.new('RGB', (w, h), 'white')
draw = ImageDraw.Draw(canvas)
try:
    font = ImageFont.truetype('DejaVuSans-Bold.ttf', 30)
except OSError:
    font = ImageFont.truetype('C:/Windows/Fonts/arialbd.ttf', 30)


def put(tag, im, x, y, frame=True):  # panel letters only: no title on the image (Cyril)
    draw.text((x, y + 8), tag, fill='#222222', font=font)
    canvas.paste(im, (x, y + lab))
    if frame:
        draw.rectangle((x - 1, y + lab - 1, x + im.width, y + lab + im.height), outline='#bbbbbb', width=1)


y = 0
put('(a)', table, pad, y); y += lab + table.height + pad
put('(b)', fan, pad, y, frame=False); y += lab + fan.height + pad
put('(c)', rel, pad, y, frame=False)
put('(d)', pit, pad + rel.width + gap, y, frame=False)
canvas.save(os.path.join(FIG, 'fig1-interface.png'), dpi=(300, 300))
print(canvas.size)
