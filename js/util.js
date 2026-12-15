/* SONA — 공통 유틸 */
(function () {
  const SONA = (window.SONA = window.SONA || {});

  SONA.$ = (sel, root) => (root || document).querySelector(sel);
  SONA.$$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  SONA.clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  SONA.fmtTime = function (sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    if (h > 0) return h + ':' + String(m).padStart(2, '0') + ':' + String(r).padStart(2, '0');
    return m + ':' + String(r).padStart(2, '0');
  };

  SONA.uid = function (prefix) {
    return (prefix || 'id') + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  };

  SONA.escapeHTML = function (str) {
    return String(str == null ? '' : str).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[c]);
  };

  SONA.debounce = function (fn, ms) {
    let t = 0;
    return function () {
      const args = arguments;
      clearTimeout(t);
      t = setTimeout(() => fn.apply(null, args), ms || 120);
    };
  };

  SONA.formatBytes = function (bytes) {
    const b = Number(bytes) || 0;
    if (b < 1024) return b + ' B';
    if (b < 1024 * 1024) return (b / 1024).toFixed(0) + ' KB';
    if (b < 1024 * 1024 * 1024) return (b / (1024 * 1024)).toFixed(b < 10 * 1024 * 1024 ? 1 : 0) + ' MB';
    return (b / (1024 * 1024 * 1024)).toFixed(2) + ' GB';
  };

  SONA.baseName = function (name) {
    return String(name || '').replace(/\.[^.\\/]+$/, '');
  };

  SONA.ext = function (name) {
    const m = String(name || '').toLowerCase().match(/\.([a-z0-9]+)$/);
    return m ? m[1] : '';
  };

  const AUDIO_EXT = ['mp3', 'm4a', 'wav', 'flac', 'ogg', 'oga', 'opus', 'aac', 'aiff', 'aif', 'webm'];
  const IMAGE_EXT = ['png', 'jpg', 'jpeg', 'webp', 'avif', 'gif', 'bmp'];
  const VIDEO_EXT = ['mp4', 'webm', 'mov', 'm4v'];

  SONA.kindOf = function (file) {
    const ext = SONA.ext(file && file.name);
    if (ext === 'lrc') return 'lrc';
    if (AUDIO_EXT.indexOf(ext) >= 0 || (file && /^audio\//.test(file.type))) return 'audio';
    if (IMAGE_EXT.indexOf(ext) >= 0 || (file && /^image\//.test(file.type))) return 'image';
    if (VIDEO_EXT.indexOf(ext) >= 0 || (file && /^video\//.test(file.type))) return 'video';
    if (ext === 'txt' && file && /lrc|lyric/i.test(file.name)) return 'lrc';
    return 'other';
  };

  SONA.audioMime = function (name) {
    const e = SONA.ext(name);
    return {
      mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', flac: 'audio/flac',
      ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', aac: 'audio/aac',
      aiff: 'audio/aiff', aif: 'audio/aiff', webm: 'audio/webm'
    }[e] || 'audio/mpeg';
  };

  SONA.imageMime = function (name) {
    const e = SONA.ext(name);
    return { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', avif: 'image/avif', gif: 'image/gif' }[e] || 'image/jpeg';
  };

  /* 파일명에서 '01 - ', '01. ' 같은 트랙 번호를 떼어 낸다 */
  SONA.cleanTitle = function (name) {
    const base = SONA.baseName(name).replace(/_/g, ' ').trim();
    const stripped = base.replace(/^\s*\d{1,3}\s*[-.)]\s*/, '');
    return (stripped || base).trim();
  };

  SONA.toast = (function () {
    let timer = 0;
    return function (message, ms) {
      const el = SONA.$('#toast');
      if (!el) return;
      el.textContent = message;
      el.classList.add('on');
      clearTimeout(timer);
      timer = setTimeout(() => el.classList.remove('on'), ms || 2600);
    };
  })();

  SONA.on = function (el, evt, fn, opts) {
    if (el) el.addEventListener(evt, fn, opts);
  };

  SONA.sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  SONA.safeStorage = {
    get(k, fallback) {
      try {
        const v = localStorage.getItem(k);
        return v == null ? fallback : v;
      } catch (e) { return fallback; }
    },
    set(k, v) {
      try { localStorage.setItem(k, v); } catch (e) { /* private mode */ }
    },
    remove(k) {
      try { localStorage.removeItem(k); } catch (e) { /* ignore */ }
    }
  };
})();
