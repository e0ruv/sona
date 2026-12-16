# SONA

**내 음악을, 가장 아름답게.**
저장소에 올라온 곡을 애플뮤직처럼 감상하는 개인 스트리밍 플레이어입니다.
웹 · 폰 앱(PWA) · 윈도우 `.exe` 세 가지로 같은 앱을 씁니다.

- 라이브(배포 후): https://e0ruv.github.io/sona/
- 저장소: https://github.com/e0ruv/sona

---

## 무엇이 되나요

### 1. 올라온 곡만 감상하는 플레이어
- 곡은 저장소(`e0ruv/sona`)의 `data/tracks.json` + `data/media/` 에서 바로 스트리밍합니다.
- 감상 화면에는 **로컬/클라우드 구분이 없습니다.** 그냥 `홈 · 노래 · 다운로드됨 · 플레이리스트` 네 개만 있습니다.
- 기기에 있는 파일을 불러오는 기능(파일 선택·폴더·드래그앤드롭)은 없습니다. 곡은 **관리자 창에서 직접 올립니다**.
- 저장소가 공개라면 목록 읽기·재생은 PAT 없이 됩니다. 올리기·수정·삭제에만 PAT가 필요합니다.

### 2. 다운로드됨 (오프라인 저장)
- 곡 행의 `↓` 버튼, `⋯` 메뉴의 `다운로드`, 지금 재생 화면·전체화면의 다운로드 칩으로 **음원·커버·가사·영상**을 이 기기(IndexedDB)에 저장합니다.
- 저장이 끝나면 초록 체크로 바뀌고, `다운로드됨` 보관함에 모입니다. 네트워크가 끊겨도 목록·가사·재생이 그대로 동작합니다.
- `다운로드 삭제`로 이 기기에서만 지울 수 있습니다. 저장소의 곡은 그대로 남습니다.

### 3. 애플뮤직 감성
- **애플 시스템 폰트**: 외부 웹폰트 없이 기기에 있는 SF Pro 와 Apple SD Gothic Neo 를 그대로 씁니다(본문·UI `SF Pro Text` 우선, 제목·곡명·가사 `SF Pro Display` 우선). 재생 시간·숫자는 `tabular-nums` 로 폭을 고정합니다.
- **리퀴드 글래스**: 사이드바·플레이어 바·미니플레이어·탭바에 `blur(32px) saturate(180%)` 유리 질감 + 얇은 상단 하이라이트.
- **홈**: 시간대 인사 + `최근 추가된 음악` 큰 스퀘어클 카드 가로 스크롤, `좋아하는 곡`·`다운로드됨`·`플레이리스트` 카드 그리드(2줄 캡션, 호버 시 유리 재생 버튼).
- **지금 재생 · 전체화면**: 앨범 커버에서 뽑은 주조색으로 움직이는 **앰비언트 오로라** 배경(640px 블러 위 2~3개 컬러 글로우, `transform`만 사용), 스퀘어클 아트(16px)가 일시정지 `scale(0.90)` → 재생 `scale(1)`로 탄력 있게 커지며 커버 색 그림자.
- **가사**: 21~25px 굵은 산세리프, 현재 줄만 선명·살짝 확대(`scale(1.02)`), 지난 줄·다음 줄은 블러와 낮은 투명도로 페이드, 부드러운 중앙 스크롤. 줄을 누르면 그 위치로 이동.
- **다크(기본) / 라이트** 모두 애플뮤직 톤. 로고의 민트 `#2ee6b6` + 바이올렛 `#8b7cff` 를 포인트 컬러로 유지.

### 4. 플레이어
- 재생/일시정지, 이전/다음, **셔플**, **반복(끔·전체·1곡)**, 볼륨, 다음 재생 큐, **좋아요 하트**
- **커버 ↔ 음소거 영상 토글** (영상이 있는 곡만)
- **Media Session**: 잠금화면·이어폰 버튼으로 재생 제어
- 키보드: `Space` 재생/정지 · `←`/`→` 5초 이동 · `Shift+←/→` 이전/다음 곡 · `M` 음소거

### 5. 플레이리스트
- 생성·이름 변경·삭제, 곡 담기/빼기, 통째로 재생 (이 기기에 저장)

### 6. 외부 링크로 곡 추가 (YouTube · SoundCloud · Spotify · Apple Music)
- 관리자 창의 **링크로 추가** 카드에 링크를 붙여넣으면 플랫폼을 알아서 판별하고
  oEmbed(YouTube · SoundCloud · Spotify) / iTunes lookup(Apple Music)로 **제목·아티스트·커버**를 채웁니다. 채운 값은 고쳐도 됩니다.
  - YouTube `watch` · `youtu.be` · `shorts` · `live` → `youtube.com/embed/<id>` (자동재생 · IFrame API로 재생/일시정지/이동)
  - SoundCloud 트랙·세트 → `w.soundcloud.com/player` 위젯 (Widget API로 재생/일시정지/이동)
  - Spotify 트랙·앨범·플레이리스트 → `open.spotify.com/embed/...`
  - Apple Music 곡·앨범·플레이리스트 → `embed.music.apple.com/...`
- 조회가 실패해도 제목·아티스트를 직접 입력해 추가할 수 있습니다.
- PAT가 있으면 `data/tracks.json` 에 `sourceType: "embed"` · `provider` · `externalUrl` · `embedUrl` 로 저장되고,
  없으면 **이 기기에만** 담겨 미리 들을 수 있습니다(관리자 카드에서 삭제).
- 목록에서는 ↓ 다운로드 버튼 대신 **플랫폼 배지(YT · SC · SP · AM)** 로 표시되고, 재생하면 `<audio>` 대신
  `지금 재생` 패널 · 전체화면 · 모바일 미니 도크 중 한 곳에 **임베드 플레이어(iframe) 하나만** 떠서 바로 재생됩니다.
  (화면 크기가 바뀌면 플레이어가 알맞은 자리로 옮겨가고, 직접 올린 곡으로 넘어가면 iframe 은 정리됩니다.)
- 직접 올린 음원(`mp3`·`m4a`·`wav` …)과 오프라인 다운로드·가사·다크/라이트 모드는 그대로입니다. 외부 링크 곡은 다운로드 대상이 아닙니다.

### 7. 관리자 모드 (로고 3회 터치 → 비밀번호 `6160`)
- 사이드바(모바일은 상단)의 **SONA 로고를 1.5초 안에 세 번** 누르면 비밀번호 창이 열립니다.
- **GitHub 연결** — 저장소와 Fine-grained PAT(`Contents: Read and write`).
- **링크로 추가** — 위 6번. 링크만으로 곡을 채웁니다.
- **곡 올리기** — 음원(필수) · 커버 · LRC · mp4 영상을 한 번에 올립니다. 제목·아티스트·앨범을 비우면 파일명을 씁니다.
- **올라온 곡 관리** — 올린 곡의 정보 수정, 저장소에서 삭제(음원·커버·영상 파일까지 정리).
- 곡 하나당 **60MB** 까지. 올리면 앱 목록에 바로 반영됩니다.
- ‘잠금’을 누르면 감상 전용 화면으로 돌아갑니다. 새로 열 때마다 잠김 상태로 시작합니다.

---

## 폴더 구조

```
index.html                 앱 셸 (모든 화면의 마크업 + 아이콘 sprite)
css/app.css                디자인 시스템 (리퀴드 글래스, 다크/라이트, 데스크톱/모바일, 오로라)
js/util.js                 공통 유틸
js/lrc.js                  LRC 파서 (다중 타임태그·offset·강화 LRC)
js/db.js                   IndexedDB(tracks·blobs·downloads·playlists·meta) + objectURL 캐시
js/cloud.js                GitHub Contents API 동기화 (직접 올린 곡 + 외부 링크 임베드 곡)
js/offline.js              다운로드(오프라인 저장) — 음원·커버·가사·영상
js/art.js                  앨범 아트 블러 베이크 · 포인트 컬러 추출
js/embed.js                외부 링크 판별 · oEmbed/iTunes 메타데이터 · 임베드 iframe 규격
js/player.js               <audio> + 임베드 재생 엔진 (큐·셔플·반복·Media Session)
js/app.js                  화면 렌더 · 재생 · 다운로드 · 모달 · 좋아요 · 관리자 게이트
js/admin.js                관리자 (GitHub 연결 · 곡 올리기 · 올라온 곡 관리)
manifest.webmanifest       PWA 매니페스트
sw.js                      서비스 워커 (sona-shell-v5, /data/·API·음원은 네트워크 전용)
icons/                     로고에서 파생한 PNG 아이콘 일체 (192/512/maskable/180/32/48/64/1024)
data/tracks.json           올라온 곡 목록 (관리자 창이 갱신)
data/media/                올라온 음원·커버·영상 (관리자 창이 업로드)
electron/main.js           Electron 메인 (sona:// 커스텀 스킴으로 앱 서빙)
electron/preload.js        contextBridge (데스크톱 여부만 노출)
electron/build/icon.ico    윈도우 아이콘
electron/build-exe.yml     GitHub Actions 워크플로우 참고본
package.json               electron-builder 설정 (portable + NSIS)
work/verify.py             Playwright 검증 (UI·재생·다운로드·오프라인 + 스크린샷)
work/verify_cloud.py       관리자 올리기/수정/삭제 검증 (GitHub API 목)
work/verify_embed.py       외부 링크 추가·임베드 재생 검증 (oEmbed·iTunes·임베드 페이지 목)
work/check_static.py       JS/YAML/JSON/HTML 정적 검사
work/test-assets/          테스트용 WAV·MP3·LRC·커버·MP4
```

---

## 로컬에서 실행

```bash
# 웹 (정적 서버만 있으면 됩니다)
python3 -m http.server 8080
# → http://localhost:8080

# 윈도우 앱 (Node 20+)
npm install
npm start          # 개발 실행
npm run dist       # dist/SONA-Setup-1.4.0.exe, dist/SONA-Portable-1.4.0.exe
```

> Electron 은 `file://` 대신 `sona://app/index.html` 로 앱을 서빙합니다.
> `file://` 에서는 Chromium 이 IndexedDB 를 막아 다운로드 저장이 안 되기 때문입니다.

---

## 배포

### GitHub Pages
저장소 → Settings → Pages → Source: `Deploy from a branch`, Branch: `main` / `(root)`.
`https://e0ruv.github.io/sona/` 로 열립니다.

### 윈도우 `.exe` 자동 빌드
`.github/workflows/build-exe.yml` 이 있어야 Actions 가 돕니다. `main` 에 푸시할 때마다
`windows-latest` 에서 빌드해 Releases 에 `SONA-Setup-1.4.0.exe` · `SONA-Portable-1.4.0.exe` 를 올립니다.

---

## 관리자 설정 (곡 올리기)

1. SONA 로고를 1.5초 안에 **세 번** 누르고 비밀번호 `6160` 을 입력합니다.
2. GitHub → Settings → Developer settings → **Fine-grained personal access tokens** → Generate new token
3. Repository access: `e0ruv/sona` 만 선택, Permissions → **Contents: Read and write**
4. 관리자 → GitHub 연결에 토큰 붙여넣기 → **저장** → **연결 확인**
5. **곡 올리기**에서 음원(+커버·LRC·영상)을 고르고 **올리기**
6. ‘잠금’을 누르면 다시 감상 전용 화면으로 돌아갑니다.

- PAT 는 그 브라우저의 `localStorage` 에만 저장되고 어디로도 전송되지 않습니다(요청은 GitHub API 로만).
- 저장소가 **public** 이어야 올린 음원을 `raw.githubusercontent.com` 에서 바로 스트리밍할 수 있습니다.

---

## 알려진 한계

- **오디오 소리만으로 LRC 타임코드를 자동 생성하지는 않습니다.** 곡을 올릴 때 `.lrc` 를 함께 넣으면 됩니다.
- 스트리밍은 공개 저장소 기준입니다. 비공개 저장소는 재생 URL 에 토큰이 필요해 별도 처리가 필요합니다.
- iOS Safari 는 백그라운드 재생·Media Session 동작이 기기 설정에 따라 달라질 수 있습니다.
- 다운로드는 기기(브라우저)마다 따로 저장됩니다. 같은 기기에서 앱을 지우면 함께 사라집니다.
- 한 곡 60MB 제한은 GitHub Contents API 업로드 한도(100MB)와 모바일 메모리를 고려한 값입니다.

---

## 검증

```bash
python3 work/make_test_assets.py                             # 테스트 자산 생성(ffmpeg)
python3 work/verify.py                                       # UI·재생·다운로드·오프라인 (99 checks)
python3 work/verify_cloud.py                                 # 관리자 올리기/수정/삭제 (21 checks, mock GitHub API)
python3 work/check_static.py                                 # JS/YAML/JSON/HTML
```

- 데스크톱 1440×900 / 모바일 390×844, 다크·라이트 모두 스크린샷: `work/shots/`
- `verify.py` 는 저장소 응답을 목(mock)으로 바꿔 **실제 스트리밍 경로**(Range 요청 포함)로 재생·시크를 확인합니다.
- 확인 항목: 로컬/클라우드 구분 UI 부재 · 홈 카드 · 목록(제목·앨범·시간) · 오로라 · 커버 물리(0.90↔1) ·
  가사 블러/확대 · 가사 탭 시크 · 진행바 드래그 · 셔플/반복 · 플레이리스트 · 검색 · 영상 토글 ·
  **다운로드 → 다운로드됨 → 네트워크 차단 후 재생(blob) → 다운로드 삭제** ·
  관리자(로고 3회 → 6160, 틀린 비번 거부, 올리기/수정/삭제) · 가로 넘침 0 · 콘솔 에러 0
