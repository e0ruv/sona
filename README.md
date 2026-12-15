# SONA

**내 음악을, 가장 아름답게.**
기기에 있는 음원과 LRC 가사를 그대로 불러와 애플뮤직 스타일 가사 화면으로 듣는 개인 뮤직 플레이어입니다.
웹 · 폰 앱(PWA) · 윈도우 `.exe` 세 가지로 같은 앱을 씁니다.

- 라이브(배포 후): https://e0ruv.github.io/sona/
- 저장소: https://github.com/e0ruv/sona

---

## 무엇이 되나요

### 1. 로컬 음원 (기기 파일)
- **파일 선택 / 폴더 선택 / 드래그앤드롭**으로 `mp3 · m4a · wav · flac · ogg` 를 불러옵니다.
- 같은 이름의 **`.lrc` 가사 · 커버 이미지 · `.mp4` 영상**을 함께 넣으면 자동으로 짝지어집니다.
  (`01 - Midnight Drive.mp3` + `01 - Midnight Drive.lrc` + `01 - Midnight Drive.jpg`)
- MP3 안에 박힌 **ID3 태그**(제목·아티스트·앨범·내장 커버 APIC·내장 가사 USLT)를 순수 JS로 읽습니다. 외부 통신 없음.
- 불러온 파일은 브라우저 **IndexedDB** 에 저장되어 새로고침·앱 재실행에도 남습니다.

### 2. 클라우드 (GitHub 동기화)
- 설정에서 저장소(`e0ruv/sona`)와 **Fine-grained PAT**(`Contents: Read and write`)를 넣으면
  `data/tracks.json`(곡 목록)과 `data/media/`(음원·커버·영상)를 GitHub에 보관합니다.
- 곡 하나당 **60MB** 까지 업로드할 수 있고, 올린 곡은 폰·PC 어디서든 같은 목록으로 재생됩니다.
- 저장소가 공개라면 **목록 읽기(불러오기)는 PAT 없이도** 됩니다. 올리기·삭제에는 PAT가 필요합니다.
- 각 곡에 `로컬` / `클라우드` 배지가 붙고, 상단 필터(`전체`·`로컬`·`클라우드`)로 나눠 볼 수 있습니다.

### 3. 플레이어
- 재생/일시정지, 이전/다음, **셔플**, **반복(끔·전체·1곡)**, 볼륨, 다음 재생 큐
- **가사 싱크**: 현재 줄은 선명·확대, 앞뒤 줄은 흐리게. 가사 줄을 누르면 그 위치로 이동(메타데이터 로드 전에 눌러도 기억)
- **커버 ↔ 음소거 영상 토글** (영상이 있는 곡만)
- 앨범 아트로 만든 **블러 배경** (640px 캔버스 3패스 박스 블러를 한 번 구워 WebP로 캐시 — 깨짐 없음)
- **Media Session**: 잠금화면·이어폰 버튼으로 재생 제어
- 키보드: `Space` 재생/정지 · `←`/`→` 5초 이동 · `Shift+←/→` 이전/다음 곡 · `M` 음소거

### 4. 플레이리스트
- 생성·이름 변경·삭제, 곡 담기/빼기, 통째로 재생

### 5. 디자인
- 애플 리퀴드 글래스 + 스포티파이 다크 하이브리드, `Pretendard Variable`, `tabular-nums`
- 로고의 **민트 `#2ee6b6` + 바이올렛 `#8b7cff`** 그라데이션을 포인트 컬러로 사용
- **다크(기본) / 라이트** 모드 — 상단 ☀/☾ 버튼 또는 설정에서 전환, 선택은 `localStorage` 에 저장
- 모바일: 하단 플로팅 탭바 + 미니 플레이어 → 탭하면 전체화면 플레이어(커버/가사)
- `touch-action: manipulation` 으로 모바일 더블탭 확대 방지

---

## 폴더 구조

```
index.html                 앱 셸 (모든 화면의 마크업 + 아이콘 sprite)
css/app.css                디자인 시스템 (다크/라이트, 데스크톱/모바일)
js/util.js                 공통 유틸
js/lrc.js                  LRC 파서 (다중 타임태그·offset·강화 LRC)
js/id3.js                  ID3v2.3/2.4 파서 (TIT2/TPE1/TALB/APIC/USLT) + ID3v1 폴백
js/db.js                   IndexedDB(tracks·blobs·playlists·meta) + objectURL 캐시
js/cloud.js                GitHub Contents API 동기화
js/art.js                  앨범 아트 블러 베이크 · 포인트 컬러 추출
js/player.js               <audio> 재생 엔진 (큐·셔플·반복·Media Session)
js/app.js                  화면 렌더 · 가져오기 · 모달 · 클라우드 액션
manifest.webmanifest       PWA 매니페스트
sw.js                      서비스 워커 (앱 셸 캐시, /data/·API·음원은 네트워크 전용)
icons/                     로고에서 파생한 PNG 아이콘 일체 (192/512/maskable/180/32/48/64/1024)
fonts/PretendardVariable.woff2
data/tracks.json           클라우드 곡 목록 (앱이 PAT로 갱신)
data/media/                클라우드 음원·커버·영상 (앱이 업로드)
electron/main.js           Electron 메인 (sona:// 커스텀 스킴으로 앱 서빙)
electron/preload.js        contextBridge (데스크톱 여부만 노출)
electron/build/icon.ico    윈도우 아이콘
electron/build-exe.yml     GitHub Actions 워크플로우 참고본
package.json               electron-builder 설정 (portable + NSIS)
work/verify.py             Playwright 검증 (57개 체크 + 스크린샷)
work/verify_cloud.py       GitHub API 목(mock) 기반 동기화 검증 (15개 체크)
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
npm run dist       # dist/SONA-Setup-1.0.0.exe, dist/SONA-Portable-1.0.0.exe
```

> Electron 은 `file://` 대신 `sona://app/index.html` 로 앱을 서빙합니다.
> `file://` 에서는 Chromium 이 IndexedDB 를 막아 로컬 음원 저장이 안 되기 때문입니다.

---

## 배포

### GitHub Pages
저장소 → Settings → Pages → Source: `Deploy from a branch`, Branch: `main` / `(root)`.
`https://e0ruv.github.io/sona/` 로 열립니다.

### 윈도우 `.exe` 자동 빌드
`.github/workflows/build-exe.yml` 이 있어야 Actions 가 돕니다.
**이 저장소의 GitHub App 토큰에는 `workflows` 권한이 없어 워크플로우 파일은 푸시되지 않았습니다.**
아래 중 한 번만 하면 됩니다.

1. https://github.com/e0ruv/sona/new/main → 파일 이름 `.github/workflows/build-exe.yml`
   → `electron/build-exe.yml` 내용을 그대로 붙여넣고 커밋
2. 또는 `workflow` 스코프가 있는 PAT 로
   ```bash
   mkdir -p .github/workflows
   cp electron/build-exe.yml .github/workflows/build-exe.yml
   git add -f .github/workflows/build-exe.yml && git commit -m "ci: exe 빌드" && git push
   ```

이후 `main` 에 푸시할 때마다 `windows-latest` 에서 빌드해
Releases 에 `SONA-Setup-1.0.0.exe` · `SONA-Portable-1.0.0.exe` 를 올립니다.

---

## 클라우드 동기화 설정

1. GitHub → Settings → Developer settings → **Fine-grained personal access tokens** → Generate new token
2. Repository access: `e0ruv/sona` 만 선택
3. Permissions → **Contents: Read and write** (Metadata: Read 는 자동)
4. SONA → 설정 → 클라우드 동기화에 토큰 붙여넣기 → **저장** → **연결 확인**
5. 곡 목록의 `⋯` → **클라우드로 올리기**, 또는 설정의 **로컬 곡 올리기**

- PAT 는 그 브라우저의 `localStorage` 에만 저장되고 어디로도 전송되지 않습니다(요청은 GitHub API 로만).
- 저장소가 **public** 이어야 올린 음원을 `raw.githubusercontent.com` 에서 바로 스트리밍할 수 있습니다.

---

## 알려진 한계

- **오디오 소리만으로 LRC 타임코드를 자동 생성하지는 않습니다.** LRC 파일을 넣거나 곡 수정에서 붙여넣으면 됩니다.
- 클라우드 곡 스트리밍은 공개 저장소 기준입니다. 비공개 저장소는 재생 URL 에 토큰이 필요해 별도 처리가 필요합니다.
- iOS Safari 는 백그라운드 재생·Media Session 동작이 기기 설정에 따라 달라질 수 있습니다.
- 로컬 음원은 기기(브라우저)마다 따로 저장됩니다. 기기 간 공유는 클라우드로만 됩니다.
- 한 곡 60MB 제한은 GitHub Contents API 업로드 한도(100MB)와 모바일 메모리를 고려한 값입니다.

---

## 검증

```bash
python3 work/make_test_assets.py                        # 테스트 자산 생성(ffmpeg)
PLAYWRIGHT_BROWSERS_PATH=... python3 work/verify.py      # 57 checks
PLAYWRIGHT_BROWSERS_PATH=... python3 work/verify_cloud.py  # 15 checks (mock GitHub API)
PLAYWRIGHT_BROWSERS_PATH=... python3 work/check_static.py  # JS/YAML/JSON/HTML
```

- 데스크톱 1440×900 / 모바일 390×844, 다크·라이트 모두 스크린샷: `work/shots/`
- 확인 항목: 로컬 파일 가져오기 · ID3 파싱 · LRC 싱크 · 가사 탭 시크 · 진행바 드래그 · 셔플/반복 ·
  플레이리스트 · 필터 · 검색 · 새로고침 유지 · 커버↔영상 토글 · 곡 수정 · 가로 넘침 0 · 콘솔 에러 0
