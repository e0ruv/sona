#!/usr/bin/env python3
"""SONA 외부 링크(임베드) 추가 검증 — 저장소·oEmbed·iTunes·임베드 페이지를 모두 목(mock)으로 둔다.

· 관리자 창의 "링크로 추가" 카드 (YouTube · SoundCloud · Spotify · Apple Music)
· 링크 판별 → oEmbed/iTunes 자동 채움 → 제목·아티스트 수정 → 곡 추가 (data/tracks.json)
· 목록에 플랫폼 배지로 표시되고 ↓ 다운로드 버튼 대신 배지가 뜨는지
· 재생하면 <audio> 대신 지금 재생/전체화면/모바일 도크에 임베드 iframe 하나만 표시
· 조회 실패 시 수동 입력 폴백 · PAT 없을 때 이 기기에만 추가 · 관리자에서 삭제
· 직접 올린 곡 재생과의 전환, 다크/라이트, 데스크톱/모바일 가로 넘침, 콘솔 에러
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
CORS = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*',
        'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges'}
REPO = {}
FAIL_META = {'on': False}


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
    with open(os.path.join(ASSETS, name), 'rb') as f:
        return f.read()


MEDIA = {
    't1-drive.wav': ('01 - Midnight Drive.wav', 'audio/wav'),
    't1-cover.png': ('01 - Midnight Drive.png', 'image/png'),
}
MEDIA_BYTES = {k: asset(v[0]) for k, v in MEDIA.items()}

TRACKS = [
    {
        'id': 't1', 'title': 'Midnight Drive', 'artist': 'SONA Test', 'album': 'Test Album',
        'duration': 30, 'lrc': '', 'audio': 'data/media/t1-drive.wav', 'cover': 'data/media/t1-cover.png',
        'addedAt': 1734000000000, 'updatedAt': 1734000000000,
    }
]
DEFAULT_TRACKS = json.dumps({'version': 1, 'updatedAt': '2026-12-16T00:00:00Z', 'tracks': TRACKS},
                            ensure_ascii=False).encode('utf-8')

YT_ID = 'dQw4w9WgXcQ'
SP_ID = '4cOdK2wGLETKBW3PvgPWqT'
SC_PATH = 'oubly/ouch'
AM_ID = '1558534133'


def tracks_payload():
    raw = REPO.get('data/tracks.json', DEFAULT_TRACKS)
    return json.loads(raw.decode('utf-8'))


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
        raw = REPO.get(path, DEFAULT_TRACKS if path == 'data/tracks.json' else None)
        if raw is None:
            route.fulfill(status=404, body=json.dumps({'message': 'Not Found'}), content_type='application/json', headers=CORS)
            return
        body = {'name': path.split('/')[-1], 'path': path, 'sha': 'mock-sha-' + path[-6:],
                'size': len(raw), 'type': 'file', 'encoding': 'base64',
                'content': base64.b64encode(raw).decode()}
        route.fulfill(status=200, body=json.dumps(body), content_type='application/json', headers=CORS)
        return
    if method == 'PUT':
        data = req.post_data_json or {}
        REPO[path] = base64.b64decode(data.get('content', ''))
        route.fulfill(status=200, body=json.dumps({'content': {'path': path, 'sha': 'new-sha'}, 'commit': {'sha': 'c0ffee'}}),
                      content_type='application/json', headers=CORS)
        return
    if method == 'DELETE':
        REPO.pop(path, None)
        route.fulfill(status=200, body=json.dumps({'commit': {'sha': 'dead'}}), content_type='application/json', headers=CORS)
        return
    route.fulfill(status=405, body='{}', content_type='application/json', headers=CORS)


def raw_handler(route):
    url = urllib.parse.urlparse(route.request.url)
    name = urllib.parse.unquote(url.path.rsplit('/', 1)[-1])
    if name not in MEDIA_BYTES:
        route.fulfill(status=404, body=b'', headers=CORS)
        return
    data = MEDIA_BYTES[name]
    headers = dict(CORS)
    headers['Content-Type'] = MEDIA[name][1]
    headers['Accept-Ranges'] = 'bytes'
    rng = route.request.headers.get('range')
    if rng:
        mm = re.match(r'bytes=(\d+)-(\d*)', rng)
        if mm:
            start = int(mm.group(1))
            end = int(mm.group(2)) if mm.group(2) else len(data) - 1
            end = min(end, len(data) - 1)
            chunk = data[start:end + 1]
            headers['Content-Range'] = 'bytes %d-%d/%d' % (start, end, len(data))
            headers['Content-Length'] = str(len(chunk))
            route.fulfill(status=206, body=chunk, headers=headers)
            return
    headers['Content-Length'] = str(len(data))
    route.fulfill(status=200, body=data, headers=headers)


def json_route(route, payload, status=200):
    route.fulfill(status=status, body=json.dumps(payload, ensure_ascii=False),
                  content_type='application/json', headers=CORS)


def meta_handler(route):
    """oEmbed · iTunes lookup 목"""
    if FAIL_META['on']:
        json_route(route, {'error': 'unavailable'}, 503)
        return
    url = urllib.parse.urlparse(route.request.url)
    host = url.hostname or ''
    q = urllib.parse.parse_qs(url.query)
    src = (q.get('url') or [''])[0]
    if host == 'noembed.com':
        if 'youtube' in src or 'youtu.be' in src:
            json_route(route, {'title': 'Rick Astley - Never Gonna Give You Up (Official Video)',
                               'author_name': 'Rick Astley',
                               'thumbnail_url': 'https://i.ytimg.com/vi/%s/hqdefault.jpg' % YT_ID})
        elif 'soundcloud' in src:
            json_route(route, {'title': 'Ouch by oubly', 'author_name': 'oubly',
                               'thumbnail_url': 'https://i1.sndcdn.com/artworks-test-t500x500.jpg'})
        else:
            json_route(route, {'error': 'no match'}, 404)
        return
    if host == 'www.youtube.com' and url.path == '/oembed':
        json_route(route, {'title': 'Rick Astley - Never Gonna Give You Up (Official Video)',
                           'author_name': 'Rick Astley',
                           'thumbnail_url': 'https://i.ytimg.com/vi/%s/hqdefault.jpg' % YT_ID})
        return
    if host == 'soundcloud.com' and url.path == '/oembed':
        json_route(route, {'title': 'Ouch by oubly', 'author_name': 'oubly',
                           'thumbnail_url': 'https://i1.sndcdn.com/artworks-test-t500x500.jpg'})
        return
    if host == 'open.spotify.com' and url.path == '/oembed':
        json_route(route, {'title': 'Never Gonna Give You Up', 'author_name': 'Rick Astley',
                           'thumbnail_url': 'https://i.scdn.co/image/ab67616d0000b273test'})
        return
    if host == 'itunes.apple.com' and url.path == '/lookup':
        json_route(route, {'resultCount': 1, 'results': [{
            'wrapperType': 'track', 'kind': 'song', 'trackId': int(q.get('id', ['0'])[0] or 0),
            'artistName': 'KAI', 'collectionName': 'Lovestruck Mixtape - EP',
            'trackName': 'The Suns Always Violet When Youre Around',
            'artworkUrl100': 'https://is1-ssl.mzstatic.com/image/thumb/Music/test/100x100bb.jpg',
            'trackTimeMillis': 214000}]})
        return
    json_route(route, {'error': 'not mocked'}, 404)


PLAYER_STUB = b"""<!DOCTYPE html><html><body style="margin:0;background:#111;color:#fff;font:13px sans-serif">
<div id="p">embed player stub</div></body></html>"""


def frame_handler(route):
    route.fulfill(status=200, body=PLAYER_STUB, content_type='text/html; charset=utf-8', headers=CORS)


def image_handler(route):
    route.fulfill(status=200, body=MEDIA_BYTES['t1-cover.png'], content_type='image/png', headers=CORS)


def wire(ctx):
    ctx.route('https://api.github.com/**', api_handler)
    ctx.route('https://raw.githubusercontent.com/**', raw_handler)
    ctx.route('https://noembed.com/**', meta_handler)
    ctx.route('https://www.youtube.com/oembed**', meta_handler)
    ctx.route('https://soundcloud.com/oembed**', meta_handler)
    ctx.route('https://open.spotify.com/oembed**', meta_handler)
    ctx.route('https://itunes.apple.com/lookup**', meta_handler)
    ctx.route(re.compile(r'https://www\.youtube\.com/embed/.*'), frame_handler)
    ctx.route(re.compile(r'https://w\.soundcloud\.com/.*'), frame_handler)
    ctx.route(re.compile(r'https://open\.spotify\.com/embed/.*'), frame_handler)
    ctx.route(re.compile(r'https://embed\.music\.apple\.com/.*'), frame_handler)
    ctx.route(re.compile(r'https://i\.ytimg\.com/.*'), image_handler)
    ctx.route(re.compile(r'https://i\.scdn\.co/.*'), image_handler)
    ctx.route(re.compile(r'https://i1\.sndcdn\.com/.*'), image_handler)
    ctx.route(re.compile(r'https://is1-ssl\.mzstatic\.com/.*'), image_handler)


def overflow(page):
    return page.evaluate("""() => {
      const d = document.documentElement;
      const wide = [...document.querySelectorAll('body *')]
        .filter(el => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX === 'visible')
        .slice(0, 6)
        .map(el => el.className + ' ' + el.scrollWidth + '>' + el.clientWidth);
      return { docW: d.scrollWidth, winW: window.innerWidth, wide };
    }""")


def admin_open(page):
    # 데스크톱은 사이드바 로고, 모바일은 상단 로고를 세 번 누른다
    target = '#brandMark' if page.locator('#brandMark').is_visible() else '#tbBrand'
    for _ in range(3):
        page.click(target)
        page.wait_for_timeout(90)
    page.wait_for_timeout(260)
    page.fill('#adminPass', '6160')
    page.wait_for_timeout(800)


def main():
    httpd, base = serve()
    with sync_playwright() as p:
        browser = p.chromium.launch()

        # ─────────────────────────────── 0) 링크 파서 단위 확인
        ctx = browser.new_context(viewport={'width': 1440, 'height': 900})
        wire(ctx)
        page = ctx.new_page()
        errors = []
        def on_console(m):
            # 조회 실패(503)를 일부러 만든 구간의 리소스 로그는 의도된 것이라 제외한다
            if m.type == 'error' and not FAIL_META['on']:
                errors.append(m.text)
        page.on('console', on_console)
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto(base + '?nosw=1', wait_until='networkidle')
        page.wait_for_timeout(1200)

        parsed = page.evaluate("""() => [
          SONA.Embed.parse('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=30'),
          SONA.Embed.parse('https://youtu.be/dQw4w9WgXcQ'),
          SONA.Embed.parse('https://www.youtube.com/shorts/dQw4w9WgXcQ'),
          SONA.Embed.parse('youtube.com/watch?v=dQw4w9WgXcQ'),
          SONA.Embed.parse('https://soundcloud.com/oubly/ouch'),
          SONA.Embed.parse('https://soundcloud.com/oubly/sets/late-night'),
          SONA.Embed.parse('https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT'),
          SONA.Embed.parse('https://open.spotify.com/intl-ko/album/4cOdK2wGLETKBW3PvgPWqT'),
          SONA.Embed.parse('https://music.apple.com/kr/album/song/1558534128?i=1558534133'),
          SONA.Embed.parse('https://music.apple.com/us/album/lovestruck-mixtape-ep/1558534128'),
          SONA.Embed.parse('https://example.com/song/123'),
          SONA.Embed.parse('hello world')
        ]""")
        check('YouTube watch/shorts/youtu.be/스킴없음 판별', all(x and x['provider'] == 'youtube' for x in parsed[:4]),
              [x and x['provider'] for x in parsed[:4]])
        check('YouTube 임베드 URL 생성',
              parsed[0]['embedUrl'] == 'https://www.youtube.com/embed/%s?rel=0&playsinline=1' % YT_ID,
              parsed[0]['embedUrl'])
        check('YouTube 썸네일', parsed[0]['thumbnail'] == 'https://i.ytimg.com/vi/%s/hqdefault.jpg' % YT_ID,
              parsed[0]['thumbnail'])
        check('SoundCloud 트랙/세트 판별',
              parsed[4] and parsed[4]['provider'] == 'soundcloud' and parsed[5] and parsed[5]['embedKind'] == 'playlist',
              [parsed[4] and parsed[4]['embedKind'], parsed[5] and parsed[5]['embedKind']])
        check('SoundCloud 위젯 URL', parsed[4]['embedUrl'].startswith('https://w.soundcloud.com/player/?url='),
              parsed[4]['embedUrl'][:60])
        check('Spotify 트랙/앨범(intl 경로) 판별',
              parsed[6]['embedUrl'].startswith('https://open.spotify.com/embed/track/' + SP_ID)
              and parsed[7]['embedUrl'].startswith('https://open.spotify.com/embed/album/'),
              [parsed[6]['embedUrl'][:50], parsed[7]['embedUrl'][:50]])
        check('Apple Music 곡(i=) 임베드', parsed[8]['embedUrl'] ==
              'https://embed.music.apple.com/kr/album/song/1558534128?i=1558534133' and parsed[8]['provider'] == 'apple',
              parsed[8]['embedUrl'])
        check('Apple Music 앨범 임베드', parsed[9]['embedUrl'] ==
              'https://embed.music.apple.com/us/album/lovestruck-mixtape-ep/1558534128', parsed[9]['embedUrl'])
        check('지원하지 않는 링크는 null', parsed[10] is None and parsed[11] is None)

        # ─────────────────────────────── 1) 관리자 · 링크로 추가 (YouTube)
        page.evaluate("() => SONA.Cloud.saveCreds({ owner: 'e0ruv', repo: 'sona', branch: 'main', token: 'ghp_mocktoken' })")
        admin_open(page)
        ad_text = page.locator('#adminPanel').inner_text()
        check('관리자: 링크로 추가 카드', '링크로 추가' in ad_text and page.locator('#adLinkUrl').count() == 1,
              ad_text.replace('\n', ' ')[:90])
        check('관리자: 기존 GitHub 연결·곡 올리기·올라온 곡 관리 유지',
              'GitHub 연결' in ad_text and '곡 올리기' in ad_text and '올라온 곡 관리' in ad_text)

        page.fill('#adLinkUrl', 'https://www.youtube.com/watch?v=%s' % YT_ID)
        page.wait_for_timeout(1400)
        det = page.evaluate("""() => ({
          chip: (document.querySelector('.link-detect .prov-chip') || {}).textContent || '',
          title: (document.querySelector('#adLinkTitle') || {}).value || '',
          artist: (document.querySelector('#adLinkArtist') || {}).value || '',
          thumb: !!document.querySelector('.lp-art img')
        })""")
        check('링크 붙여넣기 → 플랫폼 자동 판별(YouTube)', 'YouTube' in det['chip'], det['chip'])
        check('oEmbed 자동 채움 (제목·아티스트·썸네일)',
              'Never Gonna' in det['title'] and 'Rick Astley' in det['artist'] and det['thumb'],
              (det['title'], det['artist'], det['thumb']))
        page.screenshot(path=os.path.join(SHOTS, 'embed-desktop-01-admin-link-youtube.png'))

        page.fill('#adLinkTitle', 'Never Gonna (내 제목)')
        page.click('[data-ad="link-add"]')
        page.wait_for_function("() => SONA_APP.state.tracks.some(t => t.title === 'Never Gonna (내 제목)')", timeout=20000)
        page.wait_for_timeout(900)
        entry = next((t for t in tracks_payload()['tracks'] if t.get('provider') == 'youtube'), None)
        check('tracks.json: sourceType embed · provider · externalUrl · embedUrl',
              bool(entry) and entry.get('sourceType') == 'embed' and entry.get('provider') == 'youtube'
              and entry.get('externalUrl') == 'https://www.youtube.com/watch?v=' + YT_ID
              and entry.get('embedUrl', '').startswith('https://www.youtube.com/embed/' + YT_ID),
              entry)
        check('수정한 제목이 저장됨', bool(entry) and entry.get('title') == 'Never Gonna (내 제목)',
              entry and entry.get('title'))
        check('음원 파일 없이 목록 항목만 추가 (data/media 변화 없음)',
              not [k for k in REPO if k.startswith('data/media/')], list(REPO))
        check('관리자 올라온 곡 목록에 링크 곡 표시',
              'YouTube' in page.locator('.ad-list').inner_text(), page.locator('.ad-list').inner_text().replace('\n', ' ')[:90])
        page.screenshot(path=os.path.join(SHOTS, 'embed-desktop-02-admin-list.png'))

        # ─────────────────────────────── 2) 목록 · 재생 (임베드 iframe)
        page.click('[data-ad="close"]')
        page.wait_for_timeout(500)
        page.click('.nav-item[data-view="tracks"]')
        page.wait_for_timeout(600)
        rows = page.locator('.track-row').count()
        embed_row = page.locator('.track-row').filter(has_text='Never Gonna (내 제목)')
        check('목록에 함께 나열', rows == 2, rows)
        check('외부 링크 곡에는 ↓ 다운로드 버튼 대신 플랫폼 배지',
              embed_row.locator('.t-dl').count() == 0 and embed_row.locator('.t-src').count() == 1
              and embed_row.locator('.t-src').inner_text() == 'YT',
              embed_row.inner_text().replace('\n', ' ')[:90])
        check('직접 올린 곡의 다운로드 버튼은 그대로',
              page.locator('.track-row').filter(has_text='Midnight Drive').first.locator('.t-dl').count() == 1)

        embed_row.first.click()
        page.wait_for_timeout(1600)
        np = page.evaluate("""() => {
          const host = document.querySelector('#npEmbed');
          const fr = host ? host.querySelector('iframe') : null;
          return {
            hidden: host ? host.hidden : null,
            src: fr ? fr.getAttribute('src') : '',
            allow: fr ? fr.getAttribute('allow') : '',
            audioSrc: (SONA.Player.audio && SONA.Player.audio.getAttribute('src')) || '',
            audioPaused: SONA.Player.audio ? SONA.Player.audio.paused : null,
            prov: document.querySelector('#npProv') ? document.querySelector('#npProv').hidden : null,
            dlHidden: document.querySelector('#npDl').hidden,
            embedCurrent: document.body.classList.contains('embed-current'),
            iframes: document.querySelectorAll('iframe.embed-frame').length,
            title: document.querySelector('#npTitle').textContent
          };
        }""")
        check('지금 재생 패널에 임베드 플레이어', np['hidden'] is False and np['src'].startswith('https://www.youtube.com/embed/' + YT_ID),
              np['src'][:70])
        check('YouTube 임베드 자동재생 파라미터', 'autoplay=1' in np['src'] and 'enablejsapi=1' in np['src'], np['src'])
        check('iframe allow 에 autoplay', 'autoplay' in (np['allow'] or '') and 'encrypted-media' in (np['allow'] or ''), np['allow'])
        check('<audio> 로 재생하지 않음', np['audioSrc'] == '', np['audioSrc'])
        check('임베드 iframe 은 한 개만', np['iframes'] == 1, np['iframes'])
        check('플랫폼 칩 표시 · 다운로드 버튼 숨김', np['prov'] is False and np['dlHidden'] is True, (np['prov'], np['dlHidden']))
        check('임베드 재생 중 표시(embed-current)', np['embedCurrent'] is True)
        check('지금 재생 제목', np['title'] == 'Never Gonna (내 제목)', np['title'])
        check('임베드 재생 중 진행바·볼륨 숨김', page.evaluate(
            """() => getComputedStyle(document.querySelector('.pb-progress')).display === 'none'
                 && getComputedStyle(document.querySelector('#pbVolumeBtn')).display === 'none'"""))
        page.screenshot(path=os.path.join(SHOTS, 'embed-desktop-03-playing-youtube.png'))

        # 전체화면으로 옮겨도 iframe 은 하나
        page.click('#pbExpand')
        page.wait_for_timeout(900)
        full = page.evaluate("""() => ({
          inFull: !!document.querySelector('#fpEmbed iframe'),
          npEmpty: !document.querySelector('#npEmbed iframe'),
          iframes: document.querySelectorAll('iframe.embed-frame').length,
          source: document.querySelector('#fpSource').textContent
        })""")
        check('전체화면에서도 임베드 플레이어 표시 · 한 개만', full['inFull'] and full['npEmpty'] and full['iframes'] == 1, full)
        check('전체화면 소스 표기: 플랫폼 · 외부 링크', 'YouTube' in full['source'] and '외부' in full['source'], full['source'])
        page.screenshot(path=os.path.join(SHOTS, 'embed-desktop-04-full-youtube.png'))
        page.click('#fpClose')
        page.wait_for_timeout(500)
        check('전체화면 닫으면 지금 재생으로 복귀 · iframe 한 개',
              page.evaluate("""() => !!document.querySelector('#npEmbed iframe')
                             && !document.querySelector('#fpEmbed iframe')
                             && document.querySelectorAll('iframe.embed-frame').length === 1"""))

        # 직접 올린 곡으로 전환 → iframe 정리 · <audio> 재생
        page.locator('.track-row').filter(has_text='Midnight Drive').first.click()
        page.wait_for_timeout(2000)
        sw = page.evaluate("""() => ({
          iframes: document.querySelectorAll('iframe.embed-frame').length,
          embedCurrent: document.body.classList.contains('embed-current'),
          paused: SONA.Player.paused,
          t: SONA.Player.currentTime,
          audioSrc: (SONA.Player.audio && SONA.Player.audio.getAttribute('src')) || ''
        })""")
        check('직접 올린 곡으로 전환: 임베드 iframe 제거', sw['iframes'] == 0 and sw['embedCurrent'] is False, sw)
        check('직접 올린 곡 <audio> 재생 유지', (not sw['paused']) and sw['t'] > 0.4 and sw['audioSrc'] != '', sw)

        # 다른 플랫폼도 추가 (Spotify · Apple · SoundCloud)
        def ensure_admin():
            if page.evaluate("() => !!SONA_APP.state.admin && document.querySelector('#adminPanel').classList.contains('open')"):
                return
            page.click('#brandMark', click_count=3, delay=90)
            page.wait_for_timeout(260)
            if page.locator('#adminPass').is_visible():
                page.fill('#adminPass', '6160')
                page.wait_for_timeout(700)

        def add_link(url, expect_provider):
            ensure_admin()
            page.fill('#adLinkUrl', url)
            page.wait_for_timeout(1300)
            page.click('[data-ad="link-add"]')
            page.wait_for_function(
                "() => SONA_APP.state.tracks.some(t => t.sourceType === 'embed' && t.provider === %r)" % expect_provider,
                timeout=20000)
            page.wait_for_timeout(700)
            return next((t for t in tracks_payload()['tracks'] if t.get('provider') == expect_provider), None)

        sp = add_link('https://open.spotify.com/track/' + SP_ID, 'spotify')
        check('Spotify 링크 추가 · oEmbed 제목·아티스트',
              bool(sp) and sp.get('title') == 'Never Gonna Give You Up' and sp.get('artist') == 'Rick Astley'
              and sp.get('embedUrl', '').startswith('https://open.spotify.com/embed/track/'),
              sp and (sp.get('title'), sp.get('artist')))
        ap = add_link('https://music.apple.com/kr/album/song/1558534128?i=' + AM_ID, 'apple')
        check('Apple Music 링크 추가 · iTunes lookup 채움',
              bool(ap) and 'Violet' in (ap.get('title') or '') and ap.get('artist') == 'KAI'
              and ap.get('embedUrl', '').startswith('https://embed.music.apple.com/'),
              ap and (ap.get('title'), ap.get('artist')))
        sc = add_link('https://soundcloud.com/' + SC_PATH, 'soundcloud')
        check('SoundCloud 링크 추가 · 제목/아티스트 분리',
              bool(sc) and sc.get('title') == 'Ouch' and sc.get('artist') == 'oubly', sc and (sc.get('title'), sc.get('artist')))
        page.screenshot(path=os.path.join(SHOTS, 'embed-desktop-05-admin-all-providers.png'))

        # Spotify 재생 (제어 불가 임베드)
        page.click('[data-ad="close"]')
        page.wait_for_timeout(400)
        page.click('.nav-item[data-view="tracks"]')
        page.wait_for_timeout(600)
        page.locator('.track-row').filter(has_text='Never Gonna Give You Up').first.click()
        page.wait_for_timeout(1500)
        sp_play = page.evaluate("""() => {
          const fr = document.querySelector('#npEmbed iframe');
          return { src: fr ? fr.getAttribute('src') : '',
                   note: document.querySelector('#pbEmbedText').textContent,
                   kind: (document.querySelector('#npEmbed') || {}).dataset ? document.querySelector('#npEmbed').dataset.provider : '' };
        }""")
        check('Spotify 재생: open.spotify.com/embed iframe', sp_play['src'].startswith('https://open.spotify.com/embed/track/'), sp_play['src'][:70])
        check('Spotify 안내 문구(직접 재생)', '직접 재생' in sp_play['note'], sp_play['note'])
        page.screenshot(path=os.path.join(SHOTS, 'embed-desktop-06-spotify.png'))

        # 조회 실패 폴백 (수동 입력)
        FAIL_META['on'] = True
        ensure_admin()
        page.fill('#adLinkUrl', 'https://youtu.be/aaaaaaaaaaa')
        page.wait_for_timeout(2000)
        fb = page.evaluate("""() => ({
          title: (document.querySelector('#adLinkTitle') || {}).value || '',
          hint: (document.querySelector('.link-card .hint') || {}).textContent || ''
        })""")
        check('조회 실패해도 폼 유지 · 수동 입력 안내', fb['title'] == '' and ('직접 입력' in fb['hint'] or '자동 조회' in fb['hint']), fb)
        page.fill('#adLinkTitle', '직접 입력한 곡')
        page.fill('#adLinkArtist', '내 아티스트')
        page.click('[data-ad="link-add"]')
        page.wait_for_function("() => SONA_APP.state.tracks.some(t => t.title === '직접 입력한 곡')", timeout=20000)
        page.wait_for_timeout(700)
        manual = next((t for t in tracks_payload()['tracks'] if t.get('title') == '직접 입력한 곡'), None)
        check('메타데이터 없이도 수동 입력으로 추가', bool(manual) and manual.get('artist') == '내 아티스트'
              and manual.get('sourceType') == 'embed', manual)
        FAIL_META['on'] = False

        # 관리자 삭제 (링크 곡)
        before = len(tracks_payload()['tracks'])
        page.locator('.ad-row').filter(has_text='직접 입력한 곡').first.locator('[data-ad="del"]').click()
        page.wait_for_timeout(400)
        page.click('#adConfirmYes')
        page.wait_for_timeout(1600)
        after = tracks_payload()['tracks']
        check('관리자: 링크 곡 삭제', len(after) == before - 1
              and not any(t.get('title') == '직접 입력한 곡' for t in after), (before, len(after)))
        page.click('[data-ad="lock"]')
        page.wait_for_timeout(500)

        of = overflow(page)
        check('데스크톱 가로 넘침 없음', of['docW'] <= of['winW'] + 1, of)

        # 라이트 모드
        page.click('#btnTheme')
        page.wait_for_timeout(500)
        page.click('.nav-item[data-view="tracks"]')
        page.wait_for_timeout(400)
        page.locator('.track-row').filter(has_text='Never Gonna (내 제목)').first.click()
        page.wait_for_timeout(1500)
        check('라이트 모드에서도 임베드 플레이어', page.evaluate(
            "() => !!document.querySelector('#npEmbed iframe') && document.documentElement.dataset.theme === 'light'"))
        page.screenshot(path=os.path.join(SHOTS, 'embed-desktop-07-playing-light.png'))
        check('라이트 모드 가로 넘침 없음', overflow(page)['docW'] <= 1441)
        page.click('#btnTheme')
        page.wait_for_timeout(400)

        check('콘솔 에러 없음 (데스크톱)', len(errors) == 0, errors[:4])
        ctx.close()

        # ─────────────────────────────── 3) PAT 없이 이 기기에만 추가
        nctx = browser.new_context(viewport={'width': 1280, 'height': 860})
        wire(nctx)
        np_page = nctx.new_page()
        nerr = []
        np_page.on('console', lambda m: nerr.append(m.text) if m.type == 'error' else None)
        np_page.on('pageerror', lambda e: nerr.append(str(e)))
        np_page.goto(base + '?nosw=1', wait_until='networkidle')
        np_page.wait_for_timeout(1300)
        admin_open(np_page)
        check('PAT 없이도 링크로 추가 사용 가능', np_page.locator('#adLinkUrl').count() == 1
              and 'PAT가 없어도' in np_page.locator('.link-card').inner_text())
        np_page.fill('#adLinkUrl', 'https://youtu.be/aaaaaaaaaaa')
        np_page.wait_for_timeout(1500)
        np_page.fill('#adLinkTitle', '로컬 미리보기 곡')
        np_page.click('[data-ad="link-add"]')
        np_page.wait_for_function("() => SONA_APP.state.tracks.some(t => t.title === '로컬 미리보기 곡')", timeout=15000)
        np_page.wait_for_timeout(600)
        local = np_page.evaluate("""() => {
          const t = SONA_APP.state.tracks.find(x => x.title === '로컬 미리보기 곡');
          return t ? { source: t.source, embed: SONA.Embed.isEmbed(t), id: t.id } : null;
        }""")
        check('PAT 없음 → 이 기기에만 추가 (source local)', bool(local) and local['source'] == 'local' and local['embed'], local)
        check('목록에 이 기기에만 추가된 링크 표시', '이 기기에만' in np_page.locator('.link-card').inner_text())
        np_page.click('[data-ad="close"]')
        np_page.wait_for_timeout(400)
        np_page.click('.nav-item[data-view="tracks"]')
        np_page.wait_for_timeout(500)
        np_page.locator('.track-row').filter(has_text='로컬 미리보기 곡').first.click()
        np_page.wait_for_timeout(1500)
        check('PAT 없이 추가한 링크 곡도 재생(임베드)', np_page.evaluate("() => !!document.querySelector('#npEmbed iframe')"))
        # 새로고침 후에도 남아 있는지
        np_page.reload(wait_until='networkidle')
        np_page.wait_for_timeout(1800)
        check('새로고침 후에도 이 기기에 남음', np_page.evaluate(
            "() => SONA_APP.state.tracks.some(t => t.title === '로컬 미리보기 곡' && t.source === 'local')"))
        # 삭제
        nbar = np_page.select_option if False else None
        admin_open(np_page)
        np_page.locator('.link-local-list .ad-row').first.locator('[data-ad="link-local-del"]').click()
        np_page.wait_for_timeout(900)
        check('이 기기에만 추가한 링크 곡 삭제', np_page.evaluate(
            "() => !SONA_APP.state.tracks.some(t => t.title === '로컬 미리보기 곡')"))
        check('콘솔 에러 없음 (로컬 추가)', len(nerr) == 0, nerr[:4])
        nctx.close()

        # ─────────────────────────────── 4) 모바일
        mctx = browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2,
                                   is_mobile=True, has_touch=True,
                                   user_agent='Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1')
        wire(mctx)
        mp = mctx.new_page()
        merr = []
        mp.on('console', lambda m: merr.append(m.text) if m.type == 'error' else None)
        mp.on('pageerror', lambda e: merr.append(str(e)))
        mp.goto(base + '?nosw=1', wait_until='networkidle')
        mp.wait_for_timeout(1500)
        admin_open(mp)
        check('모바일 관리자에 링크로 추가 카드', mp.locator('#adLinkUrl').count() == 1
              and '링크로 추가' in mp.locator('#adminPanel').inner_text())
        mp.fill('#adLinkUrl', 'https://www.youtube.com/watch?v=%s' % YT_ID)
        mp.wait_for_timeout(1500)
        check('모바일: 링크 관리자 가로 넘침 없음', overflow(mp)['docW'] <= 391, overflow(mp))
        mp.screenshot(path=os.path.join(SHOTS, 'embed-mobile-01-admin-link.png'))
        mp.tap('[data-ad="link-add"]')
        mp.wait_for_function("() => SONA_APP.state.tracks.some(t => t.provider === 'youtube')", timeout=20000)
        mp.wait_for_timeout(1200)
        check('모바일: 링크 곡 추가', mp.evaluate("() => SONA_APP.state.tracks.some(t => t.provider === 'youtube')"))
        mp.tap('[data-ad="close"]')
        mp.wait_for_timeout(500)
        mp.tap('.tab[data-view="tracks"]')
        mp.wait_for_timeout(700)
        row = mp.locator('.track-row').filter(has_text='Never Gonna').first
        check('모바일: 플랫폼 배지 표시', row.locator('.t-src').count() == 1 and row.locator('.t-dl').count() == 0,
              row.inner_text().replace('\n', ' ')[:70])
        row.tap()
        mp.wait_for_timeout(1800)
        mob = mp.evaluate("""() => ({
          dock: !!document.querySelector('#miniEmbed iframe'),
          np: !!document.querySelector('#npEmbed iframe'),
          count: document.querySelectorAll('iframe.embed-frame').length,
          badge: document.querySelector('#mpProv').hidden === false,
          mini: document.querySelector('#miniplayer').hidden === false
        })""")
        check('모바일: 미니 도크에 임베드 · iframe 한 개', mob['dock'] and not mob['np'] and mob['count'] == 1, mob)
        check('모바일: 미니플레이어에 플랫폼 배지', mob['badge'] and mob['mini'], mob)
        check('모바일: 가로 넘침 없음', overflow(mp)['docW'] <= 391, overflow(mp))
        mp.screenshot(path=os.path.join(SHOTS, 'embed-mobile-02-dock-youtube.png'))
        mp.tap('#mpOpen')
        mp.wait_for_timeout(1200)
        fullm = mp.evaluate("""() => ({
          fp: !!document.querySelector('#fpEmbed iframe'),
          dock: !!document.querySelector('#miniEmbed iframe'),
          count: document.querySelectorAll('iframe.embed-frame').length
        })""")
        check('모바일 전체화면: 임베드 옮겨가고 도크 비움', fullm['fp'] and not fullm['dock'] and fullm['count'] == 1, fullm)
        check('모바일 전체화면 가로 넘침 없음', overflow(mp)['docW'] <= 391, overflow(mp))
        mp.screenshot(path=os.path.join(SHOTS, 'embed-mobile-03-full-youtube.png'))
        mp.tap('#fpClose')
        mp.wait_for_timeout(800)
        check('모바일: 전체화면 닫으면 도크로 복귀', mp.evaluate(
            "() => !!document.querySelector('#miniEmbed iframe') && !document.querySelector('#fpEmbed iframe')"))
        mp.tap('#mpOpen')
        mp.wait_for_timeout(700)
        check('가로 넘침 없음 (라이트 전환 전)', overflow(mp)['docW'] <= 391)
        mp.tap('#fpClose')
        mp.wait_for_timeout(400)
        mp.tap('#btnTheme')
        mp.wait_for_timeout(600)
        mp.screenshot(path=os.path.join(SHOTS, 'embed-mobile-04-dock-light.png'))
        check('모바일 라이트 가로 넘침 없음', overflow(mp)['docW'] <= 391, overflow(mp))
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
