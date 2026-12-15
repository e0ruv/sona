#!/usr/bin/env python3
"""SONA 검증 — 로컬 HTTP 서버 + Playwright.

데스크톱(1440x900) / 모바일(390x844), 다크 / 라이트 모드에서
로컬 파일 가져오기 · ID3 · LRC 싱크 · 시크 · 플레이리스트 · 필터 · 새로고침 유지 ·
가로 넘침 · 콘솔 에러를 확인하고 스크린샷을 work/shots 에 남긴다.
"""
import functools
import http.server
import json
import os
import socketserver
import sys
import threading

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ASSETS = os.path.join(ROOT, 'work', 'test-assets')
SHOTS = os.path.join(ROOT, 'work', 'shots')
os.makedirs(SHOTS, exist_ok=True)

RESULTS = []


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


def overflow(page):
    return page.evaluate("""() => {
      const d = document.documentElement;
      const wide = [...document.querySelectorAll('body *')]
        .filter(el => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX === 'visible')
        .slice(0, 6)
        .map(el => el.className + ' ' + el.scrollWidth + '>' + el.clientWidth);
      return { docW: d.scrollWidth, winW: window.innerWidth, wide };
    }""")


def main():
    httpd, base = serve()
    console_errors = []

    with sync_playwright() as p:
        browser = p.chromium.launch()

        # ─────────────────────────────── 데스크톱 (다크)
        ctx = browser.new_context(viewport={'width': 1440, 'height': 900}, device_scale_factor=1)
        page = ctx.new_page()
        page.on('console', lambda m: console_errors.append(('console', m.type, m.text)) if m.type == 'error' else None)
        page.on('pageerror', lambda e: console_errors.append(('pageerror', str(e))))

        page.goto(base + '?nosw=1', wait_until='networkidle')
        page.wait_for_timeout(900)
        check('페이지 로드 · 타이틀 SONA', page.title() == 'SONA', page.title())
        check('기본 테마 다크', page.evaluate("document.documentElement.dataset.theme") == 'dark')
        check('스플래시 사라짐', page.evaluate("getComputedStyle(document.querySelector('#splash')).visibility") == 'hidden')
        page.screenshot(path=os.path.join(SHOTS, 'desktop-01-home-empty-dark.png'))

        # 로컬 파일 가져오기 (wav + lrc + cover + id3 mp3)
        page.set_input_files('#fileAny', [asset('01 - Midnight Drive.wav'), asset('01 - Midnight Drive.lrc'),
                                          asset('01 - Midnight Drive.png'), asset('02 - Neon Bloom.mp3')])
        page.wait_for_timeout(4500)
        rows = page.locator('.track-row').count()
        check('곡 2개 추가됨', rows == 2, rows)
        titles = page.locator('.t-title').all_inner_texts()
        check('WAV 파일명 → 제목', 'Midnight Drive' in titles, titles)
        check('ID3 제목 파싱', 'Neon Bloom' in titles, titles)
        artists = page.locator('.t-sub').all_inner_texts()
        check('ID3 아티스트 파싱', any('SONA Test' in a for a in artists), artists)
        check('로컬 배지 표시', page.locator('.badge.local').count() >= 2)
        check('가사 배지 표시', page.locator('.badge.lrc').count() >= 1)
        covers = page.locator('.t-cover img.on').count()
        check('커버 썸네일 로드', covers >= 2, covers)
        check('ID3 내장 커버 추출', page.evaluate("""() => {
          const t = SONA_APP.state.tracks.find(t => t.title === 'Neon Bloom');
          return !!(t && t.coverKey);
        }"""))
        page.screenshot(path=os.path.join(SHOTS, 'desktop-02-list-dark.png'))

        # 재생 + 진행 (가사가 있는 WAV 곡)
        page.locator('.track-row').filter(has_text='Midnight Drive').first.click()
        page.wait_for_timeout(1800)
        playing = page.evaluate("""() => ({paused: SONA.Player.paused, t: SONA.Player.currentTime,
                                          cur: document.querySelector('#pbTitle').textContent,
                                          nowPanel: document.querySelector('#npTitle').textContent})""")
        check('재생 시작 · 시간 진행', (not playing['paused']) and playing['t'] > 0.4, playing)
        check('지금 재생 패널 제목', playing['nowPanel'] == 'Midnight Drive', playing['nowPanel'])
        check('재생 중 행 표시', page.locator('.track-row.playing').count() == 1)
        check('가사 줄 렌더', page.locator('#npLyrics .lyric-line').count() == 6, page.locator('#npLyrics .lyric-line').count())
        check('가사 블러 배경 베이크', page.evaluate("""() => {
          const bg = getComputedStyle(document.querySelector('#npBg')).backgroundImage;
          return bg.startsWith('url("data:image/');
        }"""))
        meta_title = page.evaluate("() => navigator.mediaSession && navigator.mediaSession.metadata ? navigator.mediaSession.metadata.title : null")
        check('Media Session 메타데이터', meta_title == 'Midnight Drive', meta_title)
        page.wait_for_timeout(3500)
        active = page.evaluate("""() => {
          const el = document.querySelector('#npLyrics .lyric-line.active');
          return el ? el.textContent : null;
        }""")
        check('재생 위치에 맞는 가사 줄 활성', active is not None, active)
        page.screenshot(path=os.path.join(SHOTS, 'desktop-03-playing-dark.png'))

        # 가사 줄 탭 → 시크
        line = page.locator('#npLyrics .lyric-line').nth(3)
        line.click()
        page.wait_for_timeout(500)
        seeked = page.evaluate("() => SONA.Player.currentTime")
        check('가사 줄 탭 시크', 13.0 <= seeked <= 14.5, seeked)
        # 메타데이터 전 시크 기억: 곡을 바꾸자마자 시크
        page.evaluate("() => { SONA.Player.setQueue(SONA_APP.state.tracks, 1, true); SONA.Player.seek(9); }")
        page.wait_for_timeout(1200)
        pending = page.evaluate("() => Math.round(SONA.Player.currentTime)")
        check('메타데이터 전 시크 위치 유지', 8 <= pending <= 11, pending)

        # 진행바 드래그
        box = page.locator('#pbBar').bounding_box()
        page.mouse.move(box['x'] + box['width'] * 0.5, box['y'] + box['height'] / 2)
        page.mouse.down()
        page.mouse.move(box['x'] + box['width'] * 0.25, box['y'] + box['height'] / 2, steps=6)
        page.mouse.up()
        page.wait_for_timeout(400)
        check('진행바 드래그 시크', page.evaluate("() => SONA.Player.currentTime") < 8, page.evaluate("() => Math.round(SONA.Player.currentTime)"))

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

        # 플레이리스트 만들기 + 담기
        page.click('.nav-item[data-view="playlists"]')
        page.wait_for_timeout(300)
        page.click('[data-act="new-playlist"]')
        page.fill('#plName', '밤 드라이브')
        page.click('[data-act="create-playlist"]')
        page.wait_for_timeout(500)
        pl_names = page.locator('.pl-card .pl-name').all_inner_texts()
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
        page.screenshot(path=os.path.join(SHOTS, 'desktop-03b-playlist-dark.png'))
        page.locator('.track-row').first.locator('.t-more').click(force=True)
        page.wait_for_timeout(320)
        check('플레이리스트에서 빼기 메뉴', page.locator('[data-act="remove-from-playlist"]').count() == 1)
        page.click('[data-act="remove-from-playlist"]')
        page.wait_for_timeout(520)
        check('플레이리스트에서 곡 빠짐', page.locator('.track-row').count() == 0, page.locator('.track-row').count())
        page.screenshot(path=os.path.join(SHOTS, 'desktop-03b2-playlist-empty.png'))
        page.click('.nav-item[data-view="tracks"]')
        page.wait_for_timeout(400)

        # 필터
        page.click('[data-filter="cloud"]')
        page.wait_for_timeout(300)
        check('클라우드 필터 → 빈 상태', page.locator('.track-row').count() == 0)
        page.click('[data-filter="local"]')
        page.wait_for_timeout(300)
        check('로컬 필터 → 2곡', page.locator('.track-row').count() == 2, page.locator('.track-row').count())
        page.click('[data-filter="all"]')
        page.wait_for_timeout(300)

        # 검색
        page.fill('#search', 'neon')
        page.wait_for_timeout(400)
        check('검색 필터', page.locator('.track-row').count() == 1, page.locator('.track-row').count())
        page.click('#searchClear')
        page.wait_for_timeout(300)

        # 영상(mp4) 붙이기 → 커버↔영상 토글
        page.set_input_files('#fileAny', [asset('01 - Midnight Drive.mp4')])
        page.wait_for_timeout(1800)
        check('영상이 곡에 연결됨', page.evaluate("""() => {
          const t = SONA_APP.state.tracks.find(t => t.title === 'Midnight Drive');
          return !!(t && t.videoKey);
        }"""))
        page.locator('.track-row').filter(has_text='Midnight Drive').first.click()
        page.wait_for_timeout(1500)
        check('지금재생 영상 토글 노출', page.locator('#npMediaToggle').is_visible())
        page.click('#npMediaToggle')
        page.wait_for_timeout(900)
        check('커버→영상 전환', page.evaluate("() => document.querySelector('#npVideo').classList.contains('on') && SONA_APP.state.mediaMode === 'video'"))
        page.screenshot(path=os.path.join(SHOTS, 'desktop-03c-video-dark.png'))
        page.click('#npMediaToggle')
        page.wait_for_timeout(400)
        check('영상→커버 복귀', page.evaluate("() => !document.querySelector('#npVideo').classList.contains('on')"))

        # 곡 수정 모달 (제목·LRC)
        page.locator('.track-row').filter(has_text='Neon Bloom').first.locator('.t-more').click(force=True)
        page.wait_for_timeout(280)
        page.click('[data-act="edit"]')
        page.wait_for_timeout(350)
        page.fill('#edTitle', 'Neon Bloom (Edit)')
        page.fill('#edLrc', '[00:01.00]편집한 가사\n[00:04.00]두 번째 줄')
        page.click('[data-act="save-track"]')
        page.wait_for_timeout(700)
        check('곡 수정 저장', page.evaluate("() => SONA_APP.state.tracks.some(t => t.title === 'Neon Bloom (Edit)')"),
              page.locator('.t-title').all_inner_texts())
        page.locator('.track-row').filter(has_text='Neon Bloom (Edit)').first.click()
        page.wait_for_timeout(1500)
        check('수정한 가사 반영', page.locator('#npLyrics .lyric-line').count() == 2,
              page.locator('#npLyrics .lyric-line').count())

        # 새로고침 유지
        page.reload(wait_until='networkidle')
        page.wait_for_timeout(900)
        persisted = page.locator('.track-row').count()
        check('새로고침 후 곡 유지', persisted == 2, persisted)
        check('새로고침 후 플레이리스트 유지', page.evaluate("() => document.querySelectorAll('.side-pl').length") == 1)

        # 가로 넘침 (데스크톱)
        of = overflow(page)
        check('데스크톱 가로 넘침 없음', of['docW'] <= of['winW'] + 1, of)

        # 설정 화면
        page.click('#btnSettings')
        page.wait_for_timeout(400)
        check('설정 화면 렌더', page.locator('#cloudToken').count() == 1)
        page.screenshot(path=os.path.join(SHOTS, 'desktop-04-settings-dark.png'))

        # 라이트 모드
        page.click('#btnTheme')
        page.wait_for_timeout(500)
        check('라이트 모드 전환', page.evaluate("document.documentElement.dataset.theme") == 'light')
        check('라이트 모드 저장', page.evaluate("localStorage.getItem('sona.theme')") == 'light')
        page.screenshot(path=os.path.join(SHOTS, 'desktop-05-settings-light.png'))
        page.click('.nav-item[data-view="tracks"]')
        page.wait_for_timeout(500)
        page.screenshot(path=os.path.join(SHOTS, 'desktop-06-list-light.png'))
        page.locator('.track-row').filter(has_text='Midnight Drive').first.click()
        page.wait_for_timeout(2500)
        page.screenshot(path=os.path.join(SHOTS, 'desktop-07-playing-light.png'))
        page.click('#pbExpand')
        page.wait_for_timeout(900)
        page.screenshot(path=os.path.join(SHOTS, 'desktop-08-full-light.png'))
        page.click('#fpClose')
        page.wait_for_timeout(400)
        page.click('#btnTheme')
        page.wait_for_timeout(400)
        check('다크 복귀', page.evaluate("document.documentElement.dataset.theme") == 'dark')
        page.click('#pbExpand')
        page.wait_for_timeout(900)
        page.screenshot(path=os.path.join(SHOTS, 'desktop-09-full-dark.png'))
        page.click('#fpLyricsToggle')
        page.wait_for_timeout(700)
        page.screenshot(path=os.path.join(SHOTS, 'desktop-10-full-lyrics-dark.png'))
        page.click('#fpClose')
        page.wait_for_timeout(300)
        check('콘솔 에러 없음 (데스크톱)', len(console_errors) == 0, console_errors[:4])
        ctx.close()

        # ─────────────────────────────── 모바일
        mctx = browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2,
                                   is_mobile=True, has_touch=True,
                                   user_agent='Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1')
        mp = mctx.new_page()
        merr = []
        mp.on('console', lambda m: merr.append(m.text) if m.type == 'error' else None)
        mp.on('pageerror', lambda e: merr.append(str(e)))
        mp.goto(base + '?nosw=1', wait_until='networkidle')
        mp.wait_for_timeout(900)
        mp.screenshot(path=os.path.join(SHOTS, 'mobile-01-home-empty-dark.png'))
        mp.set_input_files('#fileAny', [asset('01 - Midnight Drive.wav'), asset('01 - Midnight Drive.lrc'),
                                        asset('01 - Midnight Drive.png'), asset('02 - Neon Bloom.mp3')])
        mp.wait_for_timeout(4500)
        check('모바일 곡 추가', mp.locator('.track-row').count() == 2, mp.locator('.track-row').count())
        check('모바일 미니플레이어 숨김(재생 전)', mp.locator('#miniplayer').is_hidden())
        mp.screenshot(path=os.path.join(SHOTS, 'mobile-02-list-dark.png'))
        mp.locator('.track-row').filter(has_text='Midnight Drive').first.tap()
        mp.wait_for_timeout(2200)
        check('모바일 미니플레이어 표시', mp.locator('#miniplayer').is_visible())
        of2 = overflow(mp)
        check('모바일 가로 넘침 없음', of2['docW'] <= of2['winW'] + 1, of2)
        mp.screenshot(path=os.path.join(SHOTS, 'mobile-03-miniplayer-dark.png'))
        mp.tap('#mpOpen')
        mp.wait_for_timeout(900)
        check('전체화면 플레이어 열림', mp.evaluate("() => document.querySelector('#fullplayer').classList.contains('open')"))
        mp.screenshot(path=os.path.join(SHOTS, 'mobile-04-full-art-dark.png'))
        mp.tap('#fpLyricsToggle')
        mp.wait_for_timeout(900)
        check('전체화면 가사 탭', mp.evaluate("() => document.querySelector('#fullplayer').classList.contains('lyrics')"))
        mp.screenshot(path=os.path.join(SHOTS, 'mobile-05-full-lyrics-dark.png'))
        # 가사 줄 탭 시크
        mp.locator('#fpLyrics .lyric-line').nth(4).tap()
        mp.wait_for_timeout(600)
        t2 = mp.evaluate("() => SONA.Player.currentTime")
        check('모바일 가사 탭 시크', 16.5 <= t2 <= 19.5, t2)
        mp.tap('#fpClose')
        mp.wait_for_timeout(500)
        mp.tap('.tab[data-view="tracks"]')
        mp.wait_for_timeout(400)
        mp.screenshot(path=os.path.join(SHOTS, 'mobile-06-list-playing-dark.png'))
        # 라이트
        mp.tap('#btnTheme')
        mp.wait_for_timeout(500)
        mp.screenshot(path=os.path.join(SHOTS, 'mobile-07-list-light.png'))
        mp.tap('#mpOpen')
        mp.wait_for_timeout(900)
        mp.screenshot(path=os.path.join(SHOTS, 'mobile-08-full-light.png'))
        mp.tap('#fpLyricsToggle')
        mp.wait_for_timeout(800)
        mp.screenshot(path=os.path.join(SHOTS, 'mobile-09-lyrics-light.png'))
        mp.tap('#fpClose')
        mp.wait_for_timeout(400)
        check('콘솔 에러 없음 (모바일)', len(merr) == 0, merr[:4])
        of3 = overflow(mp)
        check('라이트 모드 가로 넘침 없음', of3['docW'] <= of3['winW'] + 1, of3)
        mctx.close()

        # ─────────────────────────────── 클라우드 UI (로컬 시드)
        cctx = browser.new_context(viewport={'width': 1280, 'height': 860})
        cp = cctx.new_page()
        cerr = []
        cp.on('console', lambda m: cerr.append(m.text) if m.type == 'error' else None)
        cp.on('pageerror', lambda e: cerr.append(str(e)))
        cp.goto(base + '?nosw=1', wait_until='networkidle')
        cp.wait_for_timeout(700)
        cp.evaluate("""async () => {
          const t = { id: 'cloud_demo1', cloudId: 'demo1', source: 'cloud', title: 'Cloud Demo',
                      artist: 'SONA Cloud', album: '', duration: 200, lrc: '[00:01.00]클라우드 가사',
                      audioUrl: 'https://raw.githubusercontent.com/e0ruv/sona/main/data/media/demo.mp3',
                      coverUrl: null, createdAt: Date.now() };
          await SONA.DB.putTrack(t);
          SONA_APP.state.tracks.push(t);
          SONA_APP.render();
        }""")
        cp.wait_for_timeout(500)
        check('클라우드 배지 렌더', cp.locator('.badge.cloud').count() >= 1)
        cp.click('[data-filter="cloud"]')
        cp.wait_for_timeout(400)
        crows = cp.locator('.track-row').count()
        check('클라우드 필터 1곡', crows == 1, crows)
        cp.screenshot(path=os.path.join(SHOTS, 'desktop-11-cloud-filter-dark.png'))
        cp.click('[data-filter="all"]')
        cp.wait_for_timeout(300)
        check('콘솔 에러 없음 (클라우드 UI)', len(cerr) == 0, cerr[:4])
        cctx.close()

        browser.close()

    httpd.shutdown()

    failed = [r for r in RESULTS if not r[1]]
    print('\n=== %d checks, %d failed ===' % (len(RESULTS), len(failed)))
    if failed:
        for name, ok, detail in failed:
            print('FAILED:', name, detail)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
