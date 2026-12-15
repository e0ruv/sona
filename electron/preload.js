'use strict';

/*
 * SONA preload — 페이지에는 "데스크톱 앱에서 실행 중"이라는 사실만 알려 준다.
 * Node API 는 노출하지 않는다.
 */

const { contextBridge } = require('electron');

try {
  contextBridge.exposeInMainWorld('SONA_DESKTOP', {
    isDesktop: true,
    platform: process.platform,
    versions: {
      electron: process.versions.electron,
      chrome: process.versions.chrome
    }
  });
} catch (e) {
  /* contextIsolation 이 꺼진 경우는 없다 */
}
