#!/usr/bin/env python3
"""관리자 올리기/수정/삭제 검증 — api.github.com 과 raw 미디어를 목(mock)으로 대체.

실제 PAT·저장소 없이
· 관리자 창에서 곡 올리기(음원·커버·LRC·영상) → data/media 업로드 + data/tracks.json 갱신
· 올린 곡이 앱 목록에 바로 반영되고 재생·가사가 되는지
· 관리자에서 곡 정보 수정 / 삭제
· 일반 화면에는 파일 불러오기(로컬)·드래그앤드롭·내 기기 곡 올리기가 없는지
를 확인한다. 실제 저장소는 건드리지 않는다.
"""
import base64
import functools
import hashlib
import http.server
import json
import os
import re
import socketserver
import sys
import threading
import urllib.parse

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ASSETS = os.path.join(ROOT, 'work', 'test-assets')
SHOTS = os.path.join(ROOT, 'work', 'shots')
RESULTS = []

CORS = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*',
        'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges'}

FILES = {}   # repo path → bytes


def check(name, ok, detail=''):
    RESULTS.append((name, bool(ok), detail))
    print(('PASS  ' if ok else 'FAIL  ') + name + (('  — ' + str(detail)) if detail else ''))


def serve():
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=ROOT)
    socketserver.TCPServer.allow_reuse_address = True
    httpd = socketserver.ThreadingTCPServer(('127.0.0.1', 0), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd, f'http://127.0.0.1:{httpd.server_address[1]}/'


def asset(name):
    return os.path.join(ASSETS, name)


def sha_of(path):
    return hashlib.sha1(FILES[path]).hexdigest()


def listing():
    if 'data/tracks.json' not in FILES:
        return None
    return json.loads(FILES['data/tracks.json'].decode('utf-8'))


def api_handler(route):
    req = route.request
    url = urllib.parse.urlparse(req.url)
    m = re.match(r'^/repos/([^/]+)/([^/]+)/contents/(.*)$', url.path)
    if not m:
        route.fulfill(status=404, body=json.dumps({'message': 'Not Found'}), content_type='application/json', headers=CORS)
        return
    path = urllib.parse.unquote(m.group(3))
    method = req.method

    if method == 'GET':
        if path in FILES:
            body = {
                'name': path.split('/')[-1], 'path': path, 'sha': sha_of(path),
                'size': len(FILES[path]), 'type': 'file',
                'content': base64.b64encode(FILES[path]).decode(), 'encoding': 'base64',
            }
            route.fulfill(status=200, body=json.dumps(body), content_type='application/json', headers=CORS)
        else:
            route.fulfill(status=404, body=json.dumps({'message': 'Not Found'}), content_type='application/json', headers=CORS)
        return

    if method == 'PUT':
        data = req.post_data_json or {}
        if path in FILES and not data.get('sha'):
            route.fulfill(status=409, body=json.dumps({'message': 'sha required'}), content_type='application/json', headers=CORS)
            return
        FILES[path] = base64.b64decode(data.get('content', ''))
        body = {'content': {'path': path, 'sha': sha_of(path)}, 'commit': {'sha': 'c0ffee'}}
        route.fulfill(status=200, body=json.dumps(body), content_type='application/json', headers=CORS)
        return

    if method == 'DELETE':
        FILES.pop(path, None)
        route.fulfill(status=200, body=json.dumps({'commit': {'sha': 'deadbeef'}}), content_type='application/json', headers=CORS)
        return

    route.fulfill(status=405, body='{}', content_type='application/json', headers=CORS)


def raw_handler(route):
    """raw.githubusercontent.com/e0ruv/sona/main/<repo path> → 목 저장소의 파일"""
    url = urllib.parse.urlparse(route.request.url)
    parts = url.path.split('/main/', 1)
    path = urllib.parse.unquote(parts[1]) if len(parts) == 2 else ''
    if path not in FILES:
        route.fulfill(status=404, body=b'', headers=CORS)
        return
    data = FILES[path]
    ext = path.rsplit('.', 1)[-1].lower()
    ctype = {'wav': 'audio/wav', 'mp3': 'audio/mpeg', 'png': 'image/png',
             'jpg': 'image/jpeg', 'jpeg': 'image/jpeg', 'mp4': 'video/mp4'}.get(ext, 'application/octet-stream')
    headers = dict(CORS)
    headers['Content-Type'] = ctype
    headers['Accept-Ranges'] = 'bytes'
    rng = route.request.headers.get('range')
    if rng:
        m = re.match(r'bytes=(\d+)-(\d*)', rng)
        if m:
            start = int(m.group(1))
            end = int(m.group(2)) if m.group(2) else len(data) - 1
            end = min(end, len(data) - 1)
            chunk = data[start:end + 1]
            headers['Content-Range'] = 'bytes %d-%d/%d' % (start, end, len(data))
            headers['Content-Length'] = str(len(chunk))
            route.fulfill(status=206, body=chunk, headers=headers)
            return
    headers['Content-Length'] = str(len(data))
    route.fulfill(status=200, body=data, headers=headers)


def main():
    httpd, base = serve()
    with sync_playwright() as p:
        browser = p.chromium.launch()
        ctx = browser.new_context(viewport={'width': 1440, 'height': 900})
        page = ctx.new_page()
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.route('https://api.github.com/**', api_handler)
        page.route('https://raw.githubusercontent.com/**', raw_handler)

        page.goto(base + '?nosw=1', wait_until='networkidle')
        page.wait_for_timeout(1200)

        # 일반 화면: 파일 불러오기(로컬) UI 가 없다
        check('일반 화면: 파일 불러오기·드래그앤드롭 없음',
              page.locator('#fileAny').count() == 0 and page.locator('#fileFolder').count() == 0
              and page.locator('#dropzone').count() == 0)
        check('일반 화면: 곡이 없을 때 안내', '아직 올라온 곡이 없어요' in page.locator('#content').inner_text(),
              page.locator('#content').inner_text().replace('\n', ' ')[:80])

        # 관리자 진입 (로고 3회 → 6160)
        page.evaluate("() => SONA.Cloud.saveCreds({ owner: 'e0ruv', repo: 'sona', branch: 'main', token: 'ghp_mocktoken' })")
        for _ in range(3):
            page.click('#brandMark')
            page.wait_for_timeout(90)
        page.wait_for_timeout(250)
        page.fill('#adminPass', '6160')
        page.wait_for_timeout(700)
        check('관리자 모드 진입', page.locator('#adminPanel.open').count() == 1)

        ad_text = page.locator('#adminPanel').inner_text()
        check('관리자: 내 기기 곡 올리기 없음',
              '내 기기 곡 올리기' not in ad_text
              and page.locator('[data-ad="push"]').count() == 0
              and page.locator('[data-ad="push-all"]').count() == 0)
        check('관리자: 올리기 폼 · 올라온 곡 관리',
              page.locator('#adAudioFile').count() == 1 and page.locator('[data-ad="upload"]').count() == 1
              and '올라온 곡 관리' in ad_text)

        # 음원 없이 올리기 → 거부
        page.click('[data-ad="upload"]')
        page.wait_for_timeout(400)
        check('음원 없이 올리기 거부', '음원 파일' in page.locator('#adStatus').inner_text(),
              page.locator('#adStatus').inner_text())

        # 새 곡 올리기 (음원 · 커버 · LRC · 영상)
        page.set_input_files('#adAudioFile', asset('01 - Midnight Drive.wav'))
        page.set_input_files('#adCoverFile', asset('01 - Midnight Drive.png'))
        page.set_input_files('#adLrcFile', asset('01 - Midnight Drive.lrc'))
        page.set_input_files('#adVideoFile', asset('01 - Midnight Drive.mp4'))
        page.wait_for_timeout(300)
        page.fill('#adTitle', 'Morning Drive')
        page.fill('#adArtist', 'SONA Admin')
        page.fill('#adAlbum', 'Admin Tape')
        page.click('[data-ad="upload"]')
        page.wait_for_function("() => SONA_APP.state.tracks.length === 1", timeout=30000)
        page.wait_for_timeout(1200)

        data = listing()
        entry = (data or {}).get('tracks', [{}])[0]
        check('tracks.json 갱신', bool(data) and len(data['tracks']) == 1
              and entry.get('title') == 'Morning Drive' and entry.get('artist') == 'SONA Admin',
              entry.get('title'))
        media = sorted(k for k in FILES if k.startswith('data/media/'))
        check('음원·커버·영상 업로드', len(media) == 3
              and any(k.endswith('.wav') for k in media)
              and any('cover' in k for k in media)
              and any('video' in k for k in media), media)
        check('가사 함께 저장', bool(entry.get('lrc')) and entry['lrc'].startswith('[ti:Midnight Drive]'),
              (entry.get('lrc') or '')[:20])
        check('앱 목록에 바로 반영', page.evaluate("() => SONA_APP.state.tracks.some(t => t.title === 'Morning Drive')"))
        check('관리자 목록 1곡', page.locator('.ad-list .ad-row').count() == 1, page.locator('.ad-list .ad-row').count())
        page.screenshot(path=os.path.join(SHOTS, 'desktop-13-admin-uploaded-dark.png'))

        # 올린 곡이 실제로 재생된다 (앱 화면에서)
        page.click('[data-ad="close"]')
        page.wait_for_timeout(500)
        page.click('.nav-item[data-view="tracks"]')
        page.wait_for_timeout(600)
        check('앱 목록: 올린 곡 1개', page.locator('.track-row').count() == 1, page.locator('.track-row').count())
        page.locator('.track-row').first.click()
        page.wait_for_timeout(2200)
        played = page.evaluate("""() => ({paused: SONA.Player.paused, t: SONA.Player.currentTime,
                                          title: document.querySelector('#npTitle').textContent,
                                          lines: document.querySelectorAll('#npLyrics .lyric-line').length})""")
        check('올린 곡 재생 · 가사', (not played['paused']) and played['t'] > 0.4 and played['lines'] == 6, played)
        check('올린 곡 영상 토글', page.locator('#npMediaToggle').is_visible())
        page.screenshot(path=os.path.join(SHOTS, 'desktop-13b-admin-track-dark.png'))

        # 관리자: 곡 정보 수정
        for _ in range(3):
            page.click('#brandMark')
            page.wait_for_timeout(90)
        page.wait_for_timeout(300)
        page.locator('[data-ad="edit"]').first.click()
        page.wait_for_timeout(500)
        page.fill('#adEditTitle', 'Morning Drive (수정)')
        page.click('#adEditSave')
        page.wait_for_timeout(1600)
        check('수정 저장', (listing() or {}).get('tracks', [{}])[0].get('title') == 'Morning Drive (수정)',
              (listing() or {}).get('tracks', [{}])[0].get('title'))
        check('수정이 앱 목록에 반영', page.evaluate("() => SONA_APP.state.tracks.some(t => t.title === 'Morning Drive (수정)')"))

        # 관리자: 곡 삭제
        page.locator('[data-ad="del"]').first.click()
        page.wait_for_timeout(400)
        page.click('#adConfirmYes')
        page.wait_for_timeout(1600)
        left = [k for k in FILES if k.startswith('data/media/')]
        check('삭제 후 tracks.json 비움', (listing() or {}).get('tracks') == [], listing())
        check('삭제 후 미디어 파일 정리', left == [], left)
        check('삭제가 앱 목록에 반영', page.evaluate("() => SONA_APP.state.tracks.length") == 0,
              page.evaluate("() => SONA_APP.state.tracks.length"))

        # 연결 확인 (목 repo 정보는 404 → 오류로 표시되면 정상)
        page.click('[data-ad="test"]')
        page.wait_for_timeout(1200)
        check('관리자 상태 표시 동작', page.evaluate("() => SONA.Admin.state.statusKind") in ('ok', 'err'),
              page.evaluate("() => SONA.Admin.state.statusKind"))

        check('페이지 에러 없음', len(errors) == 0, errors[:3])
        browser.close()
    httpd.shutdown()

    failed = [r for r in RESULTS if not r[1]]
    print('\n=== %d checks, %d failed ===' % (len(RESULTS), len(failed)))
    for name, ok, detail in failed:
        print('FAILED:', name, detail)
    return 1 if failed else 0


if __name__ == '__main__':
    raise SystemExit(main())
