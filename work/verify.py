#!/usr/bin/env python3
"""SONA 검증 — 저장소(e0ruv/sona)와 미디어를 목(mock)으로 두고 실제 UI·재생·다운로드를 확인한다.

데스크톱(1440x900) / 모바일(390x844), 다크 / 라이트 모드에서
· 로컬·클라우드 구분 UI가 하나도 없는지 (로컬/클라우드 메뉴·필터·배지·내 기기 배지·파일 불러오기·드래그앤드롭)
· 올라온 곡 목록 · 재생 · 가사 · 시크 · 영상 토글 · 플레이리스트 · 검색
· 곡 다운로드 → 다운로드됨 목록 → 네트워크가 끊겨도 재생 → 다운로드 삭제
· 관리자 창(로고 3회 → 6160)에 곡 올리기/올라온 곡 관리만 있는지
· 가로 넘침 · 콘솔 에러
를 확인하고 스크린샷을 work/shots 에 남긴다.
"""
import base64
import functools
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
os.makedirs(SHOTS, exist_ok=True)

RESULTS = []
NETBLOCK = {'on': False}


def check(name, ok, detail=''):
    RESULTS.append((name, bool(ok), detail))
    print(('PASS  ' if ok else 'FAIL  ') + name + (('  — ' + str(detail)) if detail else ''))


def serve():
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=ROOT)
    socketserver.TCPServer.allow_reuse_address = True
    httpd = socketserver.ThreadingTCPServer(('127.0.0.1', 0), handler)
    port = httpd.server_address[1]
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd, f'http://127.0.0.1:{port}/'


def asset(name):
    return os.path.join(ASSETS, name)


def read_bytes(name):
    with open(asset(name), 'rb') as f:
        return f.read()


def read_text(name):
    with open(asset(name), 'rb') as f:
        return f.read().decode('utf-8')


def overflow(page):
    return page.evaluate("""() => {
      const d = document.documentElement;
      const wide = [...document.querySelectorAll('body *')]
        .filter(el => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX === 'visible')
        .slice(0, 6)
        .map(el => el.className + ' ' + el.scrollWidth + '>' + el.clientWidth);
      return { docW: d.scrollWidth, winW: window.innerWidth, wide };
    }""")


# ─────────────────────────────────────────────────────────── 저장소 목(mock)
MEDIA = {
    't1-drive.wav': ('01 - Midnight Drive.wav', 'audio/wav'),
    't1-cover.png': ('01 - Midnight Drive.png', 'image/png'),
    't1-video.mp4': ('01 - Midnight Drive.mp4', 'video/mp4'),
    't2-bloom.mp3': ('02 - Neon Bloom.mp3', 'audio/mpeg'),
}
MEDIA_BYTES = {name: read_bytes(src) for name, (src, _) in MEDIA.items()}
LRC = read_text('01 - Midnight Drive.lrc')

TRACKS = [
    {
        'id': 't1', 'title': 'Midnight Drive', 'artist': 'SONA Test', 'album': 'Test Album',
        'duration': 30, 'lrc': LRC, 'audio': 'data/media/t1-drive.wav',
        'cover': 'data/media/t1-cover.png', 'video': 'data/media/t1-video.mp4',
        'addedAt': 1734000000000, 'updatedAt': 1734000000000,
    },
    {
        'id': 't2', 'title': 'Neon Bloom', 'artist': 'SONA Test', 'album': 'Neon',
        'duration': 20, 'lrc': '', 'audio': 'data/media/t2-bloom.mp3',
        'addedAt': 1734000100000, 'updatedAt': 1734000100000,
    },
]

CORS = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges'}

# 관리자 수정/올리기가 쓰는 가짜 저장소 (경로 → bytes)
REPO = {}


def tracks_payload(empty=False):
    return json.dumps({'version': 1, 'updatedAt': '2026-12-15T00:00:00Z',
                       'tracks': [] if empty else TRACKS}, ensure_ascii=False)


DEFAULT_TRACKS = tracks_payload(False).encode('utf-8')


def make_api_handler(empty=False):
    def handler(route):
        if NETBLOCK['on']:
            route.abort()
            return
        req = route.request
        url = urllib.parse.urlparse(req.url)
        m = re.match(r'^/repos/([^/]+)/([^/]+)/contents/(.*)$', url.path)
        if not m:
            route.fulfill(status=404, body=json.dumps({'message': 'Not Found'}),
                          content_type='application/json', headers=CORS)
            return
        path = urllib.parse.unquote(m.group(3))
        method = req.method

        if method == 'GET':
            if path == 'data/tracks.json':
                raw = b'' if empty else REPO.get(path, DEFAULT_TRACKS)
                body = {'name': 'tracks.json', 'path': path, 'sha': 'mock-sha', 'size': len(raw),
                        'type': 'file', 'encoding': 'base64', 'content': base64.b64encode(raw).decode()}
                route.fulfill(status=200, body=json.dumps(body), content_type='application/json', headers=CORS)
                return
            route.fulfill(status=404, body=json.dumps({'message': 'Not Found'}),
                          content_type='application/json', headers=CORS)
            return

        if method == 'PUT':
            data = req.post_data_json or {}
            REPO[path] = base64.b64decode(data.get('content', ''))
            body = {'content': {'path': path, 'sha': 'mock-sha'}, 'commit': {'sha': 'c0ffee'}}
            route.fulfill(status=200, body=json.dumps(body), content_type='application/json', headers=CORS)
            return

        if method == 'DELETE':
            REPO.pop(path, None)
            route.fulfill(status=200, body=json.dumps({'commit': {'sha': 'deadbeef'}}),
                          content_type='application/json', headers=CORS)
            return

        route.fulfill(status=405, body='{}', content_type='application/json', headers=CORS)
    return handler


def raw_handler(route):
    if NETBLOCK['on']:
        route.abort()
        return
    url = urllib.parse.urlparse(route.request.url)
    name = urllib.parse.unquote(url.path.rsplit('/', 1)[-1])
    if name not in MEDIA_BYTES:
        route.fulfill(status=404, body=b'', headers=CORS)
        return
    data = MEDIA_BYTES[name]
    headers = dict(CORS)
    headers['Content-Type'] = MEDIA[name][1]
    headers['Accept-Ranges'] = 'bytes'

    # Chromium 은 탐색(seek)할 때 Range 요청을 보낸다 — 206 으로 답해야 위치 이동이 된다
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


def wire(ctx, empty=False):
    ctx.route('https://api.github.com/**', make_api_handler(empty))
    ctx.route('https://raw.githubusercontent.com/**', raw_handler)


def main():
    httpd, base = serve()

    with sync_playwright() as p:
        browser = p.chromium.launch()

        # ─────────────────────────────── 0) 곡이 없을 때 (빈 보관함)
        ectx = browser.new_context(viewport={'width': 1440, 'height': 900})
        wire(ectx, empty=True)
        ep = ectx.new_page()
        ep.goto(base + '?nosw=1', wait_until='networkidle')
        ep.wait_for_timeout(1200)
        check('빈 보관함 안내', '아직 올라온 곡이 없어요' in ep.locator('#content').inner_text(),
              ep.locator('#content').inner_text().replace('\n', ' ')[:80])
        check('빈 보관함: 불러오기 버튼 없음', ep.locator('.onboard').count() == 0
              and ep.locator('[data-act="add-file"]').count() == 0
              and ep.locator('[data-act="add-folder"]').count() == 0)
        ep.screenshot(path=os.path.join(SHOTS, 'desktop-00-home-empty-dark.png'))
        ectx.close()

        # ─────────────────────────────── 1) 데스크톱 (다크)
        ctx = browser.new_context(viewport={'width': 1440, 'height': 900}, device_scale_factor=1)
        wire(ctx)
        page = ctx.new_page()
        console_errors = []
        page.on('console', lambda m: console_errors.append((m.type, m.text, NETBLOCK['on'])) if m.type == 'error' else None)
        page.on('pageerror', lambda e: console_errors.append(('pageerror', str(e), NETBLOCK['on'])))

        page.goto(base + '?nosw=1', wait_until='networkidle')
        page.wait_for_timeout(1600)
        check('페이지 로드 · 타이틀 SONA', page.title() == 'SONA', page.title())
        check('기본 테마 다크', page.evaluate("document.documentElement.dataset.theme") == 'dark')
        check('스플래시 사라짐', page.evaluate("getComputedStyle(document.querySelector('#splash')).visibility") == 'hidden')

        # ── 로컬/클라우드 구분이 화면에 없다
        check('사이드바: 로컬·클라우드 메뉴 없음',
              page.locator('.nav-item[data-view="local"]').count() == 0
              and page.locator('.nav-item[data-view="cloud"]').count() == 0)
        check('사이드바: 홈·노래·다운로드됨·플레이리스트',
              page.locator('.nav-item[data-view="home"]').count() == 1
              and page.locator('.nav-item[data-view="tracks"]').count() == 1
              and page.locator('.nav-item[data-view="downloads"]').count() == 1
              and page.locator('.nav-item[data-view="playlists"]').count() == 1,
              page.locator('#nav').inner_text().replace('\n', ' '))
        check('상단 필터 알약(전체/로컬/클라우드) 없음', page.locator('#filterSeg').count() == 0)
        check('내 기기 곡 수 배지 없음', page.locator('.storage-chip').count() == 0
              and page.locator('#storageChip').count() == 0)
        check('파일 불러오기·드래그앤드롭 없음', page.locator('#fileAny').count() == 0
              and page.locator('#fileFolder').count() == 0
              and page.locator('#dropzone').count() == 0
              and page.locator('#btnAdd').count() == 0)
        check('홈에 + 곡 추가 / 폴더 불러오기 없음', page.locator('[data-act="add-file"]').count() == 0
              and page.locator('[data-act="add-folder"]').count() == 0)

        # ── 홈 (애플뮤직 카드)
        check('홈: 인사 헤더', page.locator('.hh-title').inner_text().strip() != '',
              page.locator('.hh-title').inner_text())
        check('홈: 최근 추가된 음악 큰 카드', page.locator('.feat-row .am-card').count() == 2,
              page.locator('.feat-row .am-card').count())
        check('홈: 카드 그리드(플레이리스트)', page.locator('.card-grid .am-card').count() >= 1
              and page.locator('.am-card.is-new').count() == 1,
              page.locator('.card-grid .am-card').count())
        check('홈: 같은 곡 섹션 중복 없음', '노래' not in page.locator('#content').inner_text().replace('최근 추가된 음악', ''), '')
        check('상단에 중복 로고/제목 없음', page.locator('#tbBrand').is_hidden()
              and page.locator('.tb-title').is_hidden())
        check('홈: 카드 호버 재생 버튼(유리)', page.locator('.am-play').count() >= 2)
        check('홈: 카드 2줄 캡션', page.locator('.am-card .am-title').count() >= 2
              and page.locator('.am-card .am-sub').count() >= 2)
        page.screenshot(path=os.path.join(SHOTS, 'desktop-01-home-dark.png'))

        # ── 노래 목록
        page.click('.nav-item[data-view="tracks"]')
        page.wait_for_timeout(500)
        rows = page.locator('.track-row').count()
        check('올라온 곡 2개', rows == 2, rows)
        head = page.locator('.list-head').inner_text().replace('\n', ' ')
        check('목록 머리: 제목·앨범·시간', '제목' in head and '앨범' in head and '시간' in head, head)
        check('목록 머리: 상태 열 없음', '상태' not in head, head)
        check('곡 행에 로컬/클라우드/가사 배지 없음',
              page.locator('.track-row .badge').count() == 0
              and page.locator('.badge.local').count() == 0
              and page.locator('.badge.cloud').count() == 0,
              page.locator('.track-row').first.inner_text().replace('\n', ' ')[:120])
        titles = page.locator('.t-title').all_inner_texts()
        check('곡 제목 표시', 'Midnight Drive' in titles and 'Neon Bloom' in titles, titles)
        covers = page.locator('.t-cover img.on').count()
        check('커버 썸네일 로드', covers >= 1, covers)
        page.screenshot(path=os.path.join(SHOTS, 'desktop-02-list-dark.png'))

        # ── 재생 + 가사
        page.locator('.track-row').filter(has_text='Midnight Drive').first.click()
        page.wait_for_timeout(2000)
        playing = page.evaluate("""() => ({paused: SONA.Player.paused, t: SONA.Player.currentTime,
                                          nowPanel: document.querySelector('#npTitle').textContent})""")
        check('재생 시작 · 시간 진행', (not playing['paused']) and playing['t'] > 0.4, playing)
        check('지금 재생 패널 제목', playing['nowPanel'] == 'Midnight Drive', playing['nowPanel'])
        check('재생 중 행 표시', page.locator('.track-row.playing').count() == 1)
        check('가사 줄 렌더', page.locator('#npLyrics .lyric-line').count() == 6,
              page.locator('#npLyrics .lyric-line').count())
        check('앨범 아트 블러 배경 베이크', page.evaluate("""() => {
          const bg = getComputedStyle(document.querySelector('#npBg')).backgroundImage;
          return bg.startsWith('url("data:image/');
        }"""))
        check('오로라 레이어', page.locator('#npAurora i').count() == 3)
        check('오로라: transform 애니메이션', page.evaluate("""() => {
          const i = document.querySelector('#npAurora i');
          const cs = getComputedStyle(i);
          return cs.animationName !== 'none' && parseFloat(cs.animationDuration) >= 10;
        }"""))
        check('아트 스퀘어클 반경 16px', page.evaluate("""() => {
          return getComputedStyle(document.querySelector('#npArtWrap')).borderRadius === '16px';
        }"""))

        def cover_scale():
            return page.evaluate("""() => {
              const m = getComputedStyle(document.querySelector('#npArtWrap')).transform;
              if (!m || m === 'none') return 1;
              return parseFloat(m.slice(m.indexOf('(') + 1).split(',')[0]);
            }""")

        page.wait_for_timeout(900)
        s_play = cover_scale()
        check('애플뮤직: 재생 중 커버 scale(1)', abs(s_play - 1) < 0.03, s_play)
        page.evaluate("() => SONA.Player.pause()")
        page.wait_for_timeout(900)
        s_pause = cover_scale()
        check('애플뮤직: 일시정지 시 커버 scale(0.90)', abs(s_pause - 0.9) < 0.03, s_pause)
        page.evaluate("() => SONA.Player.play()")
        page.wait_for_timeout(600)

        check('가사: 좌측 정렬 · 큰 타이포(22px+)', page.evaluate("""() => {
          const cs = getComputedStyle(document.querySelector('#npLyrics .lyric-line'));
          return cs.textAlign === 'left' && parseFloat(cs.fontSize) >= 21;
        }"""))
        check('가사: 현재 줄만 선명 · 나머지는 블러', page.evaluate("""() => {
          const lines = [...document.querySelectorAll('#npLyrics .lyric-line')];
          const active = lines.find(l => l.classList.contains('active')) || lines[0];
          const other = lines.find(l => l !== active);
          const fa = getComputedStyle(active).filter;
          const fo = getComputedStyle(other).filter;
          const opacityOther = parseFloat(getComputedStyle(other).opacity);
          return (fa === 'none' || fa === 'blur(0px)') && fo.indexOf('blur') === 0 && opacityOther < 1;
        }"""))
        check('가사: 현재 줄 살짝 확대', page.evaluate("""() => {
          const el = document.querySelector('#npLyrics .lyric-line.active') || document.querySelector('#npLyrics .lyric-line');
          const m = getComputedStyle(el).transform;
          if (!m || m === 'none') return false;
          const s = parseFloat(m.slice(m.indexOf('(') + 1).split(',')[0]);
          return s > 1.0 && s <= 1.05;
        }"""))
        check('플레이어 바: 좋아요 버튼', page.locator('#pbLike').count() == 1)
        meta_title = page.evaluate("() => navigator.mediaSession && navigator.mediaSession.metadata ? navigator.mediaSession.metadata.title : null")
        check('Media Session 메타데이터', meta_title == 'Midnight Drive', meta_title)
        page.wait_for_timeout(3200)
        active = page.evaluate("() => { const el = document.querySelector('#npLyrics .lyric-line.active'); return el ? el.textContent : null; }")
        check('재생 위치에 맞는 가사 줄 활성', active is not None, active)
        page.screenshot(path=os.path.join(SHOTS, 'desktop-03-playing-dark.png'))

        # 가사 줄 탭 → 시크
        page.locator('#npLyrics .lyric-line').nth(3).click()
        page.wait_for_timeout(500)
        seeked = page.evaluate("() => SONA.Player.currentTime")
        check('가사 줄 탭 시크', 13.0 <= seeked <= 14.5, seeked)

        # 진행바 드래그
        box = page.locator('#pbBar').bounding_box()
        page.mouse.move(box['x'] + box['width'] * 0.5, box['y'] + box['height'] / 2)
        page.mouse.down()
        page.mouse.move(box['x'] + box['width'] * 0.25, box['y'] + box['height'] / 2, steps=6)
        page.mouse.up()
        page.wait_for_timeout(400)
        check('진행바 드래그 시크', page.evaluate("() => SONA.Player.currentTime") < 12,
              page.evaluate("() => Math.round(SONA.Player.currentTime)"))

        # 셔플 · 반복
        page.click('#pbShuffle')
        page.click('#pbRepeat')
        modes = page.evaluate("() => ({s: SONA.Player.shuffle, r: SONA.Player.repeat})")
        check('셔플 켜짐', modes['s'] is True)
        check('반복 all', modes['r'] == 'all', modes['r'])
        page.click('#pbRepeat')
        check('반복 one', page.evaluate("() => SONA.Player.repeat") == 'one')
        page.click('#pbRepeat')
        page.click('#pbShuffle')

        # 영상 토글 (t1 에는 mp4 가 붙어 있다)
        check('지금재생 영상 토글 노출', page.locator('#npMediaToggle').is_visible())
        page.click('#npMediaToggle')
        page.wait_for_timeout(700)
        check('커버→영상 전환', page.evaluate("() => document.querySelector('#npVideo').classList.contains('on') && SONA_APP.state.mediaMode === 'video'"))
        page.screenshot(path=os.path.join(SHOTS, 'desktop-03c-video-dark.png'))
        page.click('#npMediaToggle')
        page.wait_for_timeout(400)
        check('영상→커버 복귀', page.evaluate("() => !document.querySelector('#npVideo').classList.contains('on')"))

        # 플레이리스트
        page.click('.nav-item[data-view="playlists"]')
        page.wait_for_timeout(300)
        page.click('[data-act="new-playlist"]')
        page.fill('#plName', '밤 드라이브')
        page.click('[data-act="create-playlist"]')
        page.wait_for_timeout(500)
        pl_names = page.locator('.pl-card .am-title').all_inner_texts()
        check('플레이리스트 생성', len([n for n in pl_names if n == '밤 드라이브']) == 1, pl_names)

        page.click('.nav-item[data-view="tracks"]')
        page.wait_for_timeout(300)
        page.locator('.track-row').filter(has_text='Midnight Drive').first.locator('.t-more').click(force=True)
        page.wait_for_timeout(260)
        page.click('[data-act="add-pl"]')
        page.wait_for_timeout(260)
        page.click('[data-act="add-to-playlist"]')
        page.wait_for_timeout(500)
        page.click('.side-pl')
        page.wait_for_timeout(500)
        check('플레이리스트에 곡 담김', page.locator('.track-row').count() == 1, page.locator('.track-row').count())
        page.locator('.track-row').first.locator('.t-more').click(force=True)
        page.wait_for_timeout(320)
        check('플레이리스트에서 빼기 메뉴', page.locator('[data-act="remove-from-playlist"]').count() == 1)
        page.click('[data-act="remove-from-playlist"]')
        page.wait_for_timeout(520)
        check('플레이리스트에서 곡 빠짐', page.locator('.track-row').count() == 0, page.locator('.track-row').count())
        page.click('.nav-item[data-view="tracks"]')
        page.wait_for_timeout(400)

        # 검색
        page.fill('#search', 'neon')
        page.wait_for_timeout(400)
        check('검색 필터', page.locator('.track-row').count() == 1, page.locator('.track-row').count())
        page.click('#searchClear')
        page.wait_for_timeout(300)

        # ── 다운로드 → 다운로드됨 → 오프라인 재생 → 다운로드 삭제
        check('곡 행에 다운로드 아이콘', page.locator('.track-row .t-dl').count() == 2,
              page.locator('.track-row .t-dl').count())
        page.locator('.track-row').filter(has_text='Midnight Drive').first.locator('.t-dl').click()
        page.wait_for_function("() => SONA.Offline.has('cloud_t1')", timeout=20000)
        page.wait_for_timeout(700)
        rec = page.evaluate("""() => { const r = SONA.Offline.record('cloud_t1'); return r ? {title: r.title, lrc: (r.lrc||'').slice(0, 4), cover: !!r.coverKey, video: !!r.videoKey, bytes: r.bytes} : null; }""")
        check('다운로드 기록 · 가사·커버·영상 저장', bool(rec) and rec['lrc'] == '[ti:' and rec['cover'] and rec['video'],
              rec)
        check('다운로드 완료 아이콘(체크)', page.locator('.track-row .t-dl.is-done').count() == 1,
              page.locator('.track-row .t-dl.is-done').count())
        check('사이드바 다운로드됨 개수 1', page.locator('[data-count="downloads"]').inner_text() == '1',
              page.locator('[data-count="downloads"]').inner_text())

        page.click('.nav-item[data-view="downloads"]')
        page.wait_for_timeout(600)
        check('다운로드됨 목록 1곡', page.locator('.track-row').count() == 1, page.locator('.track-row').count())
        check('다운로드됨 안내', '오프라인' in page.locator('#content').inner_text())
        page.screenshot(path=os.path.join(SHOTS, 'desktop-03d-downloads-dark.png'))

        page.locator('.track-row').first.click()
        page.wait_for_timeout(2000)
        check('다운로드됨 목록에서 재생', page.evaluate("() => SONA.Player.currentTime") > 0.4,
              page.evaluate("() => SONA.Player.currentTime"))
        check('전체화면 소스 표기: 다운로드됨', page.evaluate("() => document.querySelector('#fpSource').textContent") == '다운로드됨',
              page.evaluate("() => document.querySelector('#fpSource').textContent"))

        # 네트워크 차단 → 새로 열어도 목록과 재생이 살아 있어야 한다
        NETBLOCK['on'] = True
        page.reload(wait_until='domcontentloaded')
        page.wait_for_timeout(1800)
        page.click('.nav-item[data-view="downloads"]')
        page.wait_for_timeout(600)
        check('오프라인: 다운로드됨 목록 유지', page.locator('.track-row').count() == 1,
              page.locator('.track-row').count())
        page.locator('.track-row').first.click()
        page.wait_for_timeout(2200)
        off = page.evaluate("""() => ({t: SONA.Player.currentTime, paused: SONA.Player.paused,
                                       lines: document.querySelectorAll('#npLyrics .lyric-line').length,
                                       src: (SONA.Player.audio && SONA.Player.audio.currentSrc) || ''})""")
        check('오프라인: 재생 진행', (not off['paused']) and off['t'] > 0.4, off)
        check('오프라인: 가사 표시', off['lines'] == 6, off['lines'])
        check('오프라인: 이 기기 저장본(blob) 사용', off['src'].startswith('blob:'), off['src'][:40])
        page.screenshot(path=os.path.join(SHOTS, 'desktop-03e-offline-dark.png'))
        NETBLOCK['on'] = False

        # 다운로드 삭제
        page.locator('.track-row').first.locator('.t-more').click(force=True)
        page.wait_for_timeout(300)
        check('메뉴: 다운로드 삭제', page.locator('[data-act="dl-remove"]').count() == 1,
              page.locator('#contextMenu').inner_text().replace('\n', ' ')[:120])
        page.click('[data-act="dl-remove"]')
        page.wait_for_timeout(400)
        page.click('[data-act="confirm-ok"]')
        page.wait_for_timeout(900)
        check('다운로드 삭제됨', page.evaluate("() => SONA.Offline.has('cloud_t1') === false"))
        check('다운로드됨 목록 비워짐', page.locator('.track-row').count() == 0
              and '다운로드된 곡이 없어요' in page.locator('#content').inner_text())

        # 좋아요 하트
        page.click('.nav-item[data-view="tracks"]')
        page.wait_for_timeout(300)
        page.locator('.track-row').filter(has_text='Midnight Drive').first.click()
        page.wait_for_timeout(1200)
        page.click('#pbLike')
        page.wait_for_timeout(300)
        liked = page.evaluate("""() => ({on: document.querySelector('#pbLike').classList.contains('on'),
                                        saved: JSON.parse(localStorage.getItem('sona.likes') || '[]')})""")
        check('좋아요 하트 켜짐 · 저장', liked['on'] and len(liked['saved']) == 1, liked)
        page.click('#pbLike')
        page.wait_for_timeout(250)

        # 새로고침 유지
        page.reload(wait_until='networkidle')
        page.wait_for_timeout(1600)
        check('새로고침 후 곡 유지', page.evaluate("() => SONA_APP.state.tracks.length") == 2,
              page.evaluate("() => SONA_APP.state.tracks.length"))
        check('새로고침 후 플레이리스트 유지', page.evaluate("() => document.querySelectorAll('.side-pl').length") == 1)

        of = overflow(page)
        check('데스크톱 가로 넘침 없음', of['docW'] <= of['winW'] + 1, of)

        # ── 설정
        page.click('#btnSettings')
        page.wait_for_timeout(500)
        check('설정 화면 렌더', page.locator('.settings-grid').count() == 1)
        check('설정: 버전 1.2.0', '1.2.0' in page.locator('#content').inner_text())
        check('설정: 클라우드 토큰 입력 없음(관리자 전용)', page.locator('#cloudToken').count() == 0)
        page.screenshot(path=os.path.join(SHOTS, 'desktop-04-settings-dark.png'))

        # ── 라이트 모드
        page.click('#btnTheme')
        page.wait_for_timeout(600)
        check('라이트 모드 전환', page.evaluate("document.documentElement.dataset.theme") == 'light')
        page.click('.nav-item[data-view="home"]')
        page.wait_for_timeout(600)
        page.screenshot(path=os.path.join(SHOTS, 'desktop-05-home-light.png'))
        page.click('.nav-item[data-view="tracks"]')
        page.wait_for_timeout(500)
        page.screenshot(path=os.path.join(SHOTS, 'desktop-06-list-light.png'))
        page.locator('.track-row').filter(has_text='Midnight Drive').first.click()
        page.wait_for_timeout(2400)
        page.screenshot(path=os.path.join(SHOTS, 'desktop-07-playing-light.png'))
        page.click('#pbExpand')
        page.wait_for_timeout(900)
        page.screenshot(path=os.path.join(SHOTS, 'desktop-08-full-light.png'))
        page.click('#fpLyricsToggle')
        page.wait_for_timeout(800)
        page.screenshot(path=os.path.join(SHOTS, 'desktop-08b-full-lyrics-light.png'))
        page.wait_for_timeout(600)
        lyric_state = page.evaluate("""() => {
          const el = document.querySelector('#fpLyrics .lyric-line.active');
          if (!el) return { active: false, t: SONA.Player.currentTime, line: null };
          const cs = getComputedStyle(el);
          const blur = (cs.filter || '').match(/blur\(([-\d.]+)px\)/);
          const blurPx = blur ? parseFloat(blur[1]) : 0;
          return { active: blurPx < 0.3 && parseFloat(cs.opacity) > 0.95,
                   filter: cs.filter, opacity: cs.opacity, color: cs.color, t: SONA.Player.currentTime };
        }""")
        check('라이트 모드: 현재 가사 줄 선명', lyric_state['active'], lyric_state)
        page.click('#fpClose')
        page.wait_for_timeout(400)
        page.click('#btnTheme')
        page.wait_for_timeout(500)
        check('다크 복귀', page.evaluate("document.documentElement.dataset.theme") == 'dark')
        page.click('#pbExpand')
        page.wait_for_timeout(900)
        page.screenshot(path=os.path.join(SHOTS, 'desktop-09-full-dark.png'))
        page.click('#fpLyricsToggle')
        page.wait_for_timeout(800)
        page.screenshot(path=os.path.join(SHOTS, 'desktop-10-full-lyrics-dark.png'))
        page.click('#fpClose')
        page.wait_for_timeout(300)
        of2 = overflow(page)
        check('전체화면 가로 넘침 없음', of2['docW'] <= of2['winW'] + 1, of2)

        # ─────────────────────────────── 관리자 (로고 3회 → 6160)
        page.evaluate("() => SONA.Cloud.saveCreds({ owner: 'e0ruv', repo: 'sona', branch: 'main', token: 'ghp_mocktoken' })")
        page.click('.nav-item[data-view="home"]')
        page.wait_for_timeout(400)
        check('관리자: 처음엔 잠김', page.evaluate("() => SONA_APP.state.admin === false")
              and page.locator('#adminPanel.open').count() == 0)

        brand = page.locator('#brandMark')
        for _ in range(3):
            brand.click()
            page.wait_for_timeout(90)
        page.wait_for_timeout(250)
        check('로고 3회 터치 → 비밀번호 창', page.locator('#adminGate').is_visible())
        page.fill('#adminPass', '0000')
        page.wait_for_timeout(400)
        check('틀린 비밀번호 거부', page.locator('#adminPassErr').is_visible()
              and page.locator('#adminPanel.open').count() == 0)
        page.fill('#adminPass', '6160')
        page.wait_for_timeout(900)
        check('비밀번호 6160 → 관리자 창 열림', page.locator('#adminPanel.open').count() == 1
              and page.evaluate("() => SONA_APP.state.admin === true"))
        ad_text = page.locator('#adminPanel').inner_text()
        check('관리자: GitHub 연결 · 곡 올리기 · 올라온 곡 관리',
              'GitHub 연결' in ad_text and '곡 올리기' in ad_text and '올라온 곡 관리' in ad_text,
              ad_text.replace('\n', ' ')[:120])
        check('관리자: 내 기기 곡 올리기 없음',
              '내 기기 곡 올리기' not in ad_text
              and page.locator('[data-ad="push"]').count() == 0
              and page.locator('[data-ad="push-all"]').count() == 0)
        check('관리자: 올라온 곡 2곡 목록', page.locator('.ad-list .ad-row').count() == 2,
              page.locator('.ad-list .ad-row').count())
        page.screenshot(path=os.path.join(SHOTS, 'desktop-11-admin-dark.png'))

        # 올라온 곡 수정 (mock 저장소)
        page.locator('[data-ad="edit"]').first.click()
        page.wait_for_timeout(400)
        page.fill('#adEditTitle', 'Midnight Drive (수정)')
        page.click('#adEditSave')
        page.wait_for_timeout(1400)
        page.evaluate("() => SONA_APP.render()")
        page.wait_for_timeout(300)
        check('관리자: 곡 수정이 목록·앱에 반영',
              'Midnight Drive (수정)' in page.locator('#adminPanel').inner_text()
              and page.evaluate("() => SONA_APP.state.tracks.some(t => t.title === 'Midnight Drive (수정)')"))
        page.screenshot(path=os.path.join(SHOTS, 'desktop-12-admin-edit-dark.png'))

        # 잠금
        page.click('[data-ad="lock"]')
        page.wait_for_timeout(600)
        check('관리자 잠금', page.evaluate("() => SONA_APP.state.admin === false")
              and page.locator('#adminPanel.open').count() == 0)

        # 네트워크를 끊어 둔 구간의 실패 로그는 의도된 것이라 제외한다
        real_errors = [e for e in console_errors if not e[2]]
        check('콘솔 에러 없음 (데스크톱)', len(real_errors) == 0, real_errors[:4])
        ctx.close()

        # ─────────────────────────────── 2) 모바일
        mctx = browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2,
                                   is_mobile=True, has_touch=True,
                                   user_agent='Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1')
        wire(mctx)
        mp = mctx.new_page()
        merr = []
        mp.on('console', lambda m: merr.append(m.text) if m.type == 'error' else None)
        mp.on('pageerror', lambda e: merr.append(str(e)))
        mp.goto(base + '?nosw=1', wait_until='networkidle')
        mp.wait_for_timeout(1600)
        mp.screenshot(path=os.path.join(SHOTS, 'mobile-01-home-dark.png'))
        check('모바일 탭바 4개(다운로드됨 포함)', mp.locator('.tab[data-view="downloads"]').count() == 1
              and mp.locator('.tabbar .tab').count() == 4,
              mp.locator('.tabbar .tab').count())
        mp.tap('.tab[data-view="tracks"]')
        mp.wait_for_timeout(600)
        check('모바일 곡 2개', mp.locator('.track-row').count() == 2, mp.locator('.track-row').count())
        check('모바일: 다운로드 아이콘 노출', mp.locator('.track-row .t-dl').first.is_visible())
        mp.screenshot(path=os.path.join(SHOTS, 'mobile-02-list-dark.png'))
        mp.locator('.track-row').filter(has_text='Midnight Drive').first.tap()
        mp.wait_for_timeout(2200)
        check('모바일 미니플레이어 표시', mp.locator('#miniplayer').is_visible())
        of3 = overflow(mp)
        check('모바일 가로 넘침 없음', of3['docW'] <= of3['winW'] + 1, of3)
        mp.screenshot(path=os.path.join(SHOTS, 'mobile-03-miniplayer-dark.png'))
        mp.tap('#mpOpen')
        mp.wait_for_timeout(900)
        check('전체화면 플레이어 열림', mp.evaluate("() => document.querySelector('#fullplayer').classList.contains('open')"))
        mp.screenshot(path=os.path.join(SHOTS, 'mobile-04-full-art-dark.png'))
        mp.tap('#fpLyricsToggle')
        mp.wait_for_timeout(900)
        check('전체화면 가사 탭', mp.evaluate("() => document.querySelector('#fullplayer').classList.contains('lyrics')"))
        mp.screenshot(path=os.path.join(SHOTS, 'mobile-05-full-lyrics-dark.png'))
        mp.tap('#fpClose')
        mp.wait_for_timeout(500)
        mp.tap('.tab[data-view="tracks"]')
        mp.wait_for_timeout(400)
        # 모바일 다운로드
        mp.locator('.track-row').filter(has_text='Neon Bloom').first.locator('.t-dl').tap()
        mp.wait_for_function("() => SONA.Offline.has('cloud_t2')", timeout=20000)
        mp.wait_for_timeout(500)
        mp.tap('.tab[data-view="downloads"]')
        mp.wait_for_timeout(600)
        check('모바일 다운로드됨 목록', mp.locator('.track-row').count() == 1, mp.locator('.track-row').count())
        mp.screenshot(path=os.path.join(SHOTS, 'mobile-06-downloads-dark.png'))
        # 라이트
        mp.tap('#btnTheme')
        mp.wait_for_timeout(600)
        mp.screenshot(path=os.path.join(SHOTS, 'mobile-07-downloads-light.png'))
        mp.tap('.tab[data-view="home"]')
        mp.wait_for_timeout(600)
        mp.screenshot(path=os.path.join(SHOTS, 'mobile-08-home-light.png'))
        mp.tap('.tab[data-view="tracks"]')
        mp.wait_for_timeout(400)
        mp.locator('.track-row').filter(has_text='Midnight Drive').first.tap()
        mp.wait_for_timeout(2000)
        mp.tap('#mpOpen')
        mp.wait_for_timeout(900)
        mp.screenshot(path=os.path.join(SHOTS, 'mobile-09-full-light.png'))
        mp.tap('#fpLyricsToggle')
        mp.wait_for_timeout(800)
        mp.screenshot(path=os.path.join(SHOTS, 'mobile-10-lyrics-light.png'))
        mp.tap('#fpClose')
        mp.wait_for_timeout(400)
        of4 = overflow(mp)
        check('모바일 라이트 가로 넘침 없음', of4['docW'] <= of4['winW'] + 1, of4)
        check('콘솔 에러 없음 (모바일)', len(merr) == 0, merr[:4])
        mctx.close()

        browser.close()

    httpd.shutdown()

    failed = [r for r in RESULTS if not r[1]]
    print('\n=== %d checks, %d failed ===' % (len(RESULTS), len(failed)))
    for name, ok, detail in failed:
        print('FAILED:', name, detail)
    return 1 if failed else 0


if __name__ == '__main__':
    sys.exit(main())
