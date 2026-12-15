"""SONA 앱 아이콘 — 최종 로고(downloads/sona-logo-03.png)에서 파생.

소스: 액체유리 스쿼클 + 민트→보라 이중 나선 'S'.
- 웹/PWA: 1024, 512, 192, 180(apple), 64/48/32(favicon), maskable 512
- Electron: build/icon.ico(16~256) + build/icon.png(512)
- 앱 내부: logo.png(256), splash.png(560)
"""
from PIL import Image, ImageFilter
import os

SRC = '/workspace/downloads/sona-logo-03.png'
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
ICONS = os.path.join(ROOT, 'icons')
BUILD = os.path.join(ROOT, 'electron', 'build')
os.makedirs(ICONS, exist_ok=True)
os.makedirs(BUILD, exist_ok=True)

src = Image.open(SRC).convert('RGB')
W, H = src.size
# 스쿼클 본체를 꽉 채우는 정사각 크롭 (글로우는 살짝 남김)
CROP = 930
cx, cy = 631, 646
box = (cx - CROP // 2, cy - CROP // 2, cx + CROP // 2, cy + CROP // 2)
sq = src.crop(box)
base = 1024
icon = sq.resize((base, base), Image.LANCZOS)

# 웹/PWA 아이콘
sizes = {
    'icon-1024.png': 1024,
    'icon-512.png': 512,
    'icon-192.png': 192,
    'apple-touch-icon.png': 180,
    'favicon-64.png': 64,
    'favicon-48.png': 48,
    'favicon-32.png': 32,
}
for name, s in sizes.items():
    icon.resize((s, s), Image.LANCZOS).save(os.path.join(ICONS, name), optimize=True)

# maskable: 안전 영역(80%) 안에 로고를 두고 배경은 아이콘 코너색으로 채움
m = 512
pad = int(m * 0.11)
inner = m - pad * 2
mask_bg = Image.new('RGB', (m, m), (9, 11, 17))
mask_bg.paste(icon.resize((inner, inner), Image.LANCZOS), (pad, pad))
mask_bg.save(os.path.join(ICONS, 'icon-maskable-512.png'), optimize=True)

# 앱 내부용 로고(둥근 모서리 유지, 투명 배경 없이 그대로)
icon.resize((256, 256), Image.LANCZOS).save(os.path.join(ICONS, 'logo.png'), optimize=True)
# 헤더용 작은 마크(모서리 둥글림을 한 번 더)
mark = icon.resize((96, 96), Image.LANCZOS)
mark.save(os.path.join(ICONS, 'mark-96.png'), optimize=True)

# 스플래시: 로고 주변에 은은한 글로우를 얹은 정사각 이미지
splash = Image.new('RGB', (720, 720), (7, 9, 12))
core = icon.resize((520, 520), Image.LANCZOS)
glow = core.filter(ImageFilter.GaussianBlur(46))
splash.paste(glow, (100, 100))
splash.paste(core, (100, 100))
splash.resize((560, 560), Image.LANCZOS).save(os.path.join(ICONS, 'splash.png'), optimize=True)

# Electron 아이콘
icon.resize((512, 512), Image.LANCZOS).save(os.path.join(BUILD, 'icon.png'), optimize=True)
ico_sizes = [(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)]
icon.resize((256, 256), Image.LANCZOS).save(
    os.path.join(BUILD, 'icon.ico'), format='ICO', sizes=ico_sizes
)

print('done', sorted(os.listdir(ICONS)), sorted(os.listdir(BUILD)))
