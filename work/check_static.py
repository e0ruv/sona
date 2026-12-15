#!/usr/bin/env python3
"""정적 검사 — JS 문법(브라우저 파서로 확인) · YAML · JSON · HTML 중복 id."""
import glob
import json
import os
import re
import sys

import yaml
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ok = True

# ---------------------------------------------------------------- JS 문법
js_files = sorted(glob.glob(os.path.join(ROOT, 'js', '*.js'))) + \
           sorted(glob.glob(os.path.join(ROOT, 'electron', '*.js'))) + \
           [os.path.join(ROOT, 'sw.js')]

with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page()
    page.set_content('<html><body></body></html>')
    for path in js_files:
        src = open(path, encoding='utf-8').read()
        result = page.evaluate("""(src) => {
          try { new Function(src); return 'ok'; } catch (e) { return e.name + ': ' + e.message; }
        }""", src)
        name = os.path.relpath(path, ROOT)
        if result != 'ok':
            ok = False
            print('FAIL  JS 문법', name, result)
        else:
            print('PASS  JS 문법', name)

    # HTML 안의 인라인 스크립트도 검사
    html = open(os.path.join(ROOT, 'index.html'), encoding='utf-8').read()
    inline = re.findall(r'<script>([\s\S]*?)</script>', html)
    for i, src in enumerate(inline):
        result = page.evaluate("""(src) => { try { new Function(src); return 'ok'; } catch (e) { return e.message; } }""", src)
        if result != 'ok':
            ok = False
            print('FAIL  인라인 스크립트 문법', i, result)
        else:
            print('PASS  인라인 스크립트 문법', i)

    # 화면 요소 확인: 앱이 참조하는 id가 실제로 존재하는지
    page.goto('file://' + os.path.join(ROOT, 'index.html'))
    ids = page.evaluate("""() => Array.from(document.querySelectorAll('[id]')).map(e => e.id)""")
    appjs = open(os.path.join(ROOT, 'js', 'app.js'), encoding='utf-8').read()
    cache_ids = re.findall(r"\$\('#([A-Za-z0-9_-]+)'\)", appjs)
    # 설정 카드·모달에서 런타임에 그려지는 id 는 정적 HTML 에 없는 게 정상
    DYNAMIC = {'cloudOwner', 'cloudRepo', 'cloudToken', 'cloudProgress', 'edAlbum', 'edArtist', 'edCoverInput',
               'edCoverName', 'edLrc', 'edTitle', 'edVideoInput', 'edVideoName', 'modalQueue', 'plName', 'usageText'}
    missing = sorted(set(i for i in cache_ids if i not in ids and i not in DYNAMIC))
    if missing:
        ok = False
        print('FAIL  없는 id 참조', missing)
    else:
        print('PASS  참조 id 모두 존재 (' + str(len(set(cache_ids))) + '개)')

    dupes = sorted({i for i in ids if ids.count(i) > 1})
    if dupes:
        ok = False
        print('FAIL  중복 id', dupes)
    else:
        print('PASS  중복 id 없음')
    browser.close()

# ---------------------------------------------------------------- YAML
for path in [os.path.join(ROOT, '.github', 'workflows', 'build-exe.yml'),
             os.path.join(ROOT, 'electron', 'build-exe.yml')]:
    try:
        data = yaml.safe_load(open(path, encoding='utf-8'))
        assert data.get('jobs', {}).get('build', {}).get('steps')
        triggers = data.get(True) or data.get('on')
        print('PASS  YAML 문법', os.path.relpath(path, ROOT), '| 트리거:', list(triggers.keys()) if isinstance(triggers, dict) else triggers,
              '| 스텝:', len(data['jobs']['build']['steps']))
    except Exception as e:
        ok = False
        print('FAIL  YAML', path, e)

# ---------------------------------------------------------------- JSON
for path in [os.path.join(ROOT, 'manifest.webmanifest'), os.path.join(ROOT, 'package.json'),
             os.path.join(ROOT, 'data', 'tracks.json')]:
    try:
        data = json.load(open(path, encoding='utf-8'))
        print('PASS  JSON', os.path.relpath(path, ROOT), '| 키:', ', '.join(list(data.keys())[:6]))
    except Exception as e:
        ok = False
        print('FAIL  JSON', path, e)

# ---------------------------------------------------------------- 패키지 설정
pkg = json.load(open(os.path.join(ROOT, 'package.json'), encoding='utf-8'))
checks = {
    'main': pkg.get('main') == 'electron/main.js',
    'productName': pkg.get('productName') == 'SONA',
    'portable': pkg.get('build', {}).get('portable', {}).get('artifactName', '').startswith('SONA-Portable'),
    'nsis': pkg.get('build', {}).get('nsis', {}).get('artifactName', '').startswith('SONA-Setup'),
    'icon': os.path.exists(os.path.join(ROOT, 'electron', 'build', 'icon.ico')),
    'files': 'index.html' in pkg.get('build', {}).get('files', []),
}
for k, v in checks.items():
    if not v:
        ok = False
        print('FAIL  electron 설정', k)
    else:
        print('PASS  electron 설정', k)

# ---------------------------------------------------------------- 아이콘
ico = os.path.join(ROOT, 'electron', 'build', 'icon.ico')
with open(ico, 'rb') as f:
    head = f.read(6)
print('PASS  .ico 헤더' if head[:4] == b'\x00\x00\x01\x00' else 'FAIL  .ico 헤더', head[:4])

print('\n=== static checks ' + ('OK' if ok else 'FAILED') + ' ===')
sys.exit(0 if ok else 1)
