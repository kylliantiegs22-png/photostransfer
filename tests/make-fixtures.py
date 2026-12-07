"""Make realistic test photos: 4032x3024 JPEGs, 3-8 MB each, with EXIF GPS (made-up locations)."""
import sys, os, random
from PIL import Image, ImageFilter, ImageDraw
out = sys.argv[1]; n = int(sys.argv[2]) if len(sys.argv) > 2 else 8
os.makedirs(out, exist_ok=True)
from fractions import Fraction
def rat(x): return Fraction(int(round(x * 10000)), 10000)
def dms(v):
    v = abs(v); d = int(v); m = int((v - d) * 60); s = (v - d - m / 60) * 3600
    return (rat(d), rat(m), rat(s))
for i in range(n):
    p = os.path.join(out, f'photo{i+1}.jpg')
    if os.path.exists(p): continue
    random.seed(i)
    W, H = 4032, 3024
    noise = Image.effect_noise((W // 2, H // 2), 60 + i * 6).resize((W, H)).convert('RGB')
    base = Image.new('RGB', (W, H), (random.randint(40, 200), random.randint(40, 200), random.randint(40, 200)))
    im = Image.blend(base, noise, 0.55)
    d = ImageDraw.Draw(im)
    for _ in range(30):
        x, y = random.randint(0, W), random.randint(0, H)
        d.rectangle([x, y, x + random.randint(50, 600), y + random.randint(50, 600)], outline=(255, 255, 255), width=8)
    d.text((100, 100), f'TEST PHOTO {i+1}', fill=(255, 255, 0))
    lat, lng = -33.80 - i * 0.001, 151.10 + i * 0.001  # made-up test points
    exif = Image.Exif()
    exif[0x0110] = 'Test camera'
    gps = {1: 'S', 2: dms(lat), 3: 'E', 4: dms(lng)}
    exif[0x8825] = gps
    q = 92
    im.save(p, 'JPEG', quality=q, exif=exif)
    print(p, os.path.getsize(p))
