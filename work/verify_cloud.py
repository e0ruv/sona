#!/usr/bin/env python3
"""클라우드(GitHub) 동기화 로직 검증 — api.github.com 을 목(mock)으로 대체.

실제 PAT 없이도 업로드 → tracks.json 갱신 → pull → 삭제 흐름과
base64 인코딩/미디어 경로/공개 raw URL 규칙이 맞는지 확인한다.
"""
import base64
import functools
import http.server
import json
import os
import re
import socketserver
import threading
import urllib.parse

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ASSETS = os.path.join(ROOT, 'work', 'test-assets')
RESULTS = []


def check(name, ok, detail=''):
    RESULTS.append((name, bool(ok), detail))
    print(('PASS  ' if ok else 'FAIL  ') + name + (('  — ' + str(detail)) if detail else ''))


def serve():
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=ROOT)
    socketserver.TCPServer.allow_reuse_address = True
    httpd = socketserver.ThreadingTCPServer(('127.0.0.1', 0), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd, f'http://127.0.0.1:{httpd.server_address[1]}/'


FILES = {}   # repo path → bytes
SHAS = {}


def sha_of(path):
    import hashlib
    return hashlib.sha1(FILES[path]).hexdigest()


def api_handler(route):
    req = route.request
    url = urllib.parse.urlparse(req.url)
    m = re.match(r'^/repos/([^/]+)/([^/]+)/contents/(.*)$', url.path)
    if not m:
        route.fulfill(status=404, body=json.dumps({'message': 'Not Found'}), content_type='application/json')
        return
    path = urllib.parse.unquote(m.group(3))
    method = req.method
    origin = 'https://api.github.com'

    if method == 'GET':
        if path in FILES:
            body = {
                'name': path.split('/')[-1], 'path': path, 'sha': sha_of(path),
                'size': len(FILES[path]), 'type': 'file',
                'content': base64.b64encode(FILES[path]).decode(),
                'encoding': 'base64',
                'download_url': f'https://raw.githubusercontent.com/e0ruv/sona/main/{path}'
            }
            route.fulfill(status=200, body=json.dumps(body), content_type='application/json',
                          headers={'Access-Control-Allow-Origin': '*'})
        else:
            route.fulfill(status=404, body=json.dumps({'message': 'Not Found'}), content_type='application/json',
                          headers={'Access-Control-Allow-Origin': '*'})
        return

    if method == 'PUT':
        data = req.post_data_json or {}
        raw = base64.b64decode(data.get('content', ''))
        if path in FILES and not data.get('sha'):
            route.fulfill(status=409, body=json.dumps({'message': 'sha required'}), content_type='application/json',
                          headers={'Access-Control-Allow-Origin': '*'})
            return
        FILES[path] = raw
        SHAS[path] = sha_of(path)
        body = {'content': {'path': path, 'sha': SHAS[path]}, 'commit': {'sha': 'c0ffee'}}
        route.fulfill(status=200, body=json.dumps(body), content_type='application/json',
                      headers={'Access-Control-Allow-Origin': '*'})
        return

    if method == 'DELETE':
        FILES.pop(path, None)
        route.fulfill(status=200, body=json.dumps({'commit': {'sha': 'deadbeef'}}), content_type='application/json',
                      headers={'Access-Control-Allow-Origin': '*'})
        return

    route.fulfill(status=405, body='{}', content_type='application/json')


def main():
    httpd, base = serve()
    with sync_playwright() as p:
        browser = p.chromium.launch()
        ctx = browser.new_context(viewport={'width': 1280, 'height': 860})
        page = ctx.new_page()
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.route('https://api.github.com/**', api_handler)

        page.goto(base + '?nosw=1', wait_until='networkidle')
        page.wait_for_timeout(600)

        # 로컬 곡 준비
        page.set_input_files('#fileAny', [
            os.path.join(ASSETS, '01 - Midnight Drive.wav'),
            os.path.join(ASSETS, '01 - Midnight Drive.lrc'),
            os.path.join(ASSETS, '01 - Midnight Drive.png'),
        ])
        page.wait_for_timeout(3500)

        # 토큰 저장 후 업로드
        result = page.evaluate("""async () => {
          SONA.Cloud.saveCreds({ owner: 'e0ruv', repo: 'sona', branch: 'main', token: 'ghp_mocktoken' });
          const track = SONA_APP.state.tracks[0];
          const progress = [];
          const saved = await SONA.Cloud.pushTrack(track, (msg, pct) => progress.push([msg, pct]));
          return { id: saved.id, cloudId: saved.cloudId, audioUrl: saved.audioUrl, coverUrl: saved.coverUrl,
                   progress: progress.length, lastPct: progress[progress.length - 1][1] };
        }""")
        check('푸시 성공 · 클라우드 트랙 반환', bool(result['cloudId']), result)
        check('진행률 콜백 동작', result['progress'] >= 2 and result['lastPct'] == 100, result['progress'])

        moved = [k for k in FILES if k.startswith('data/media/')]
        check('음원·커버 업로드 경로', len(moved) == 2 and any(k.endswith('.wav') for k in moved) and any('cover' in k for k in moved), moved)
        check('오디오 60MB 제한 이하', all(len(FILES[k]) < 60 * 1024 * 1024 for k in moved))
        check('가사 함께 업로드', json.loads(FILES['data/tracks.json'])['tracks'][0]['lrc'].startswith('[ti:Midnight Drive]'))

        # 목록 구조
        listing = json.loads(FILES['data/tracks.json'])
        entry = listing['tracks'][0]
        check('tracks.json 구조', listing['version'] == 1 and entry['audio'].startswith('data/media/') and entry['title'] == 'Midnight Drive', entry)

        # pull
        pulled = page.evaluate("""async () => {
          const list = await SONA.Cloud.pull();
          return list.map(t => ({ id: t.id, source: t.source, title: t.title, audio: t.audioUrl, cover: t.coverUrl,
                                  lrc: (t.lrc || '').slice(0, 4), duration: t.duration }));
        }""")
        check('pull 이 클라우드 트랙 반환', len(pulled) == 1 and pulled[0]['source'] == 'cloud', pulled)
        check('공개 raw URL 규칙', pulled[0]['audio'] == 'https://raw.githubusercontent.com/e0ruv/sona/main/' + entry['audio'], pulled[0]['audio'])
        check('pull 시 가사 유지', pulled[0]['lrc'] == '[ti:', pulled[0]['lrc'])

        # UI: 관리자 모드(로고 3회 터치 → 6160)에서 클라우드 목록 새로고침
        for _ in range(3):
            page.click('#brandMark')
            page.wait_for_timeout(90)
        page.wait_for_timeout(250)
        page.fill('#adminPass', '6160')
        page.wait_for_timeout(600)
        check('관리자 모드 진입', page.locator('#adminPanel.open').count() == 1)
        page.click('[data-ad="pull"]')
        page.wait_for_timeout(1500)
        page.evaluate("() => SONA_APP.setView('tracks')")
        page.wait_for_timeout(500)
        cloud_rows = page.locator('.badge.cloud').count()
        check('관리자에서 클라우드 불러오기 → 배지', cloud_rows >= 1, cloud_rows)

        # 삭제
        removed = page.evaluate("""async () => {
          const t = SONA_APP.state.tracks.find(x => x.source === 'cloud');
          await SONA.Cloud.remove(t);
          return 'ok';
        }""")
        check('클라우드 삭제 호출', removed == 'ok')
        check('삭제 후 tracks.json 비움', json.loads(FILES['data/tracks.json'])['tracks'] == [], json.loads(FILES['data/tracks.json']))
        media_left = [k for k in FILES if k.startswith('data/media/')]
        check('삭제 후 미디어 파일 정리', media_left == [], media_left)

        # 연결 확인 (mock repo info 는 404 → 오류 처리 확인)
        page.click('[data-ad="test"]')
        page.wait_for_timeout(1200)
        status = page.evaluate("() => SONA.Admin.state.statusKind")
        check('관리자 연결 확인 실패도 상태로 표시', status in ('ok', 'err'), status)

        check('콘솔/페이지 에러 없음', len(errors) == 0, errors[:3])
        browser.close()
    httpd.shutdown()

    failed = [r for r in RESULTS if not r[1]]
    print('\n=== %d checks, %d failed ===' % (len(RESULTS), len(failed)))
    return 1 if failed else 0


if __name__ == '__main__':
    raise SystemExit(main())
