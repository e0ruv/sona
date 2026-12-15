#!/usr/bin/env python3
"""검증용 테스트 자산 생성 (ffmpeg + Pillow 필요).

work/test-assets/ 에 아래 파일을 만든다 (git 에는 올리지 않음):
  01 - Midnight Drive.wav / .lrc / .png / .mp4   (파일명 매칭 · LRC · 커버 · 영상)
  02 - Neon Bloom.mp3                            (ID3v2 태그 + 내장 커버 APIC)
"""
import os
import subprocess

from PIL import Image, ImageDraw

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'test-assets')
os.makedirs(OUT, exist_ok=True)


def cover(path, c1, c2, c3):
    size = 800
    im = Image.new('RGB', (size, size))
    d = ImageDraw.Draw(im)
    for y in range(size):
        t = y / size
        d.line([(0, y), (size, y)], fill=tuple(int(c1[i] + (c2[i] - c1[i]) * t) for i in range(3)))
    overlay = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    od = ImageDraw.Draw(overlay)
    od.ellipse([size * .45, size * .05, size * 1.1, size * .7], fill=c3 + (110,))
    od.ellipse([-size * .2, size * .55, size * .5, size * 1.2], fill=(255, 255, 255, 40))
    Image.alpha_composite(im.convert('RGBA'), overlay).convert('RGB').save(path, quality=92)


def ffmpeg(*args):
    subprocess.run(['ffmpeg', '-y', '-hide_banner', '-loglevel', 'error', *args], check=True)


cover(os.path.join(OUT, '01 - Midnight Drive.png'), (26, 22, 60), (8, 10, 18), (86, 225, 198))
cover(os.path.join(OUT, '02 - Neon Bloom.png'), (46, 14, 64), (12, 8, 20), (139, 124, 255))

ffmpeg('-f', 'lavfi', '-i', 'sine=frequency=330:duration=24', '-c:a', 'pcm_s16le',
       os.path.join(OUT, '01 - Midnight Drive.wav'))

ffmpeg('-f', 'lavfi', '-i', 'sine=frequency=440:duration=18',
       '-i', os.path.join(OUT, '02 - Neon Bloom.png'),
       '-map', '0:a', '-map', '1:v', '-c:a', 'libmp3lame', '-b:a', '128k', '-c:v', 'copy',
       '-id3v2_version', '3',
       '-metadata', 'title=Neon Bloom', '-metadata', 'artist=SONA Test', '-metadata', 'album=Demo Tape',
       '-metadata:s:v', 'title=Album cover', '-metadata:s:v', 'comment=Cover (front)',
       os.path.join(OUT, '02 - Neon Bloom.mp3'))

ffmpeg('-f', 'lavfi', '-i', 'testsrc2=size=360x360:rate=24:duration=4',
       '-f', 'lavfi', '-i', 'sine=frequency=520:duration=4',
       '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest',
       os.path.join(OUT, '01 - Midnight Drive.mp4'))

with open(os.path.join(OUT, '01 - Midnight Drive.lrc'), 'w', encoding='utf-8') as f:
    f.write("""[ti:Midnight Drive]
[ar:SONA Test]
[al:Demo Tape]
[by:enp]
[offset:0]
[00:01.50]밤의 창문에 번지는 불빛
[00:05.00]천천히 달려 아무도 모르게
[00:09.20]라디오는 작게 너의 노래
[00:13.60]이 밤이 끝나기 전에
[00:17.80]같이 있어 줄래
[00:21.20]SONA — midnight drive
""")

print('test assets ready →', OUT)
