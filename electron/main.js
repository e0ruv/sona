'use strict';

/*
 * SONA desktop shell
 * -----------------------------------------------------------------------------
 * 웹앱(index.html)을 윈도우 앱 창에 담는다.
 *
 * 파일을 file:// 로 바로 열면 Chromium 이 IndexedDB(로컬 음원 저장)를 막기 때문에,
 * sona://app/... 커스텀 스킴으로 서빙한다. 그러면 웹과 똑같은 출처(origin)를 갖고
 * 오프라인에서도 로컬 파일 저장·가사·영상이 모두 동작한다.
 */

const { app, BrowserWindow, Menu, protocol, net, shell, session } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');

const ROOT = path.join(__dirname, '..');
const SCHEME = 'sona';
const APP_URL = `${SCHEME}://app/index.html`;
const BG = '#07090c';

protocol.registerSchemesAsPrivileged([
  {
    scheme: SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true
    }
  }
]);

let mainWindow = null;

/* ------------------------------------------------------------------ 서버 */
function mimeFor(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  return {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.webmanifest': 'application/manifest+json; charset=utf-8',
    '.woff2': 'font/woff2',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.svg': 'image/svg+xml',
    '.mp3': 'audio/mpeg',
    '.m4a': 'audio/mp4',
    '.wav': 'audio/wav',
    '.flac': 'audio/flac',
    '.ogg': 'audio/ogg',
    '.mp4': 'video/mp4',
    '.ico': 'image/x-icon'
  }[ext] || 'application/octet-stream';
}

function resolveInside(urlPath) {
  const decoded = decodeURIComponent(urlPath.split('?')[0].split('#')[0]);
  const clean = path.normalize(decoded).replace(/^([/\\])+/, '');
  const target = path.join(ROOT, clean || 'index.html');
  const rel = path.relative(ROOT, target);
  if (rel.startsWith('..') || path.isAbsolute(rel)) return null;
  return target;
}

function registerProtocol() {
  protocol.handle(SCHEME, async (request) => {
    const url = new URL(request.url);
    let filePath = resolveInside(url.pathname);
    if (!filePath) return new Response('Not found', { status: 404 });
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      // 확장자 없는 경로는 앱 셸로 (해시 라우팅 대비)
      if (!path.extname(filePath)) {
        filePath = path.join(ROOT, 'index.html');
      } else {
        return new Response('Not found', { status: 404 });
      }
    }
    try {
      const res = await net.fetch(pathToFileURL(filePath).toString());
      const headers = new Headers(res.headers);
      headers.set('Content-Type', mimeFor(filePath));
      headers.set('Cache-Control', 'no-cache');
      return new Response(res.body, { status: res.status, headers });
    } catch (err) {
      return new Response('Read error', { status: 500 });
    }
  });
}

/* ------------------------------------------------------------------ 창 상태 */
const stateFile = () => path.join(app.getPath('userData'), 'window-state.json');

function readState() {
  try {
    const raw = JSON.parse(fs.readFileSync(stateFile(), 'utf8'));
    const width = Number(raw.width);
    const height = Number(raw.height);
    return {
      width: width >= 960 && width <= 6000 ? Math.round(width) : 1320,
      height: height >= 620 && height <= 4000 ? Math.round(height) : 860,
      maximized: raw.maximized === true
    };
  } catch (e) {
    return { width: 1320, height: 860, maximized: false };
  }
}

function saveState(win) {
  if (!win || win.isDestroyed()) return;
  try {
    if (win.isMinimized() || win.isFullScreen()) return;
    const b = win.isMaximized() ? win.getNormalBounds() : win.getBounds();
    fs.mkdirSync(path.dirname(stateFile()), { recursive: true });
    fs.writeFileSync(stateFile(), JSON.stringify({ width: b.width, height: b.height, maximized: win.isMaximized() }));
  } catch (e) { /* 기본 크기로 다음 실행 */ }
}

/* ------------------------------------------------------------------ 메뉴 */
function buildMenu() {
  const template = [
    {
      label: 'SONA',
      submenu: [
        { role: 'about', label: 'SONA 정보' },
        { type: 'separator' },
        { role: 'quit', label: '종료' }
      ]
    },
    {
      label: '편집',
      submenu: [
        { role: 'undo', label: '실행 취소' },
        { role: 'redo', label: '다시 실행' },
        { type: 'separator' },
        { role: 'cut', label: '잘라내기' },
        { role: 'copy', label: '복사' },
        { role: 'paste', label: '붙여넣기' },
        { role: 'selectAll', label: '모두 선택' }
      ]
    },
    {
      label: '보기',
      submenu: [
        { role: 'reload', label: '새로 고침' },
        { role: 'toggleDevTools', label: '개발자 도구' },
        { type: 'separator' },
        { role: 'zoomIn', label: '확대' },
        { role: 'zoomOut', label: '축소' },
        { role: 'resetZoom', label: '원래 크기' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: '전체 화면' }
      ]
    }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

/* ------------------------------------------------------------------ 창 */
function createWindow() {
  const st = readState();
  mainWindow = new BrowserWindow({
    width: st.width,
    height: st.height,
    minWidth: 960,
    minHeight: 620,
    backgroundColor: BG,
    title: 'SONA',
    icon: path.join(__dirname, 'build', 'icon.png'),
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      backgroundThrottling: false
    }
  });

  if (st.maximized) mainWindow.maximize();

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    mainWindow.focus();
  });

  mainWindow.loadURL(APP_URL);

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(`${SCHEME}://`)) {
      event.preventDefault();
      if (/^https?:/i.test(url)) shell.openExternal(url);
    }
  });

  mainWindow.on('resize', () => saveState(mainWindow));
  mainWindow.on('move', () => saveState(mainWindow));
  mainWindow.on('close', () => saveState(mainWindow));
  mainWindow.on('closed', () => { mainWindow = null; });
}

/* ------------------------------------------------------------------ 생명주기 */
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    app.setAppUserModelId('io.github.e0ruv.sona');
    registerProtocol();
    // 카메라·마이크 등은 쓰지 않는다
    session.defaultSession.setPermissionRequestHandler((wc, permission, callback) => {
      callback(false);
    });
    buildMenu();
    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
