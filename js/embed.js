/* SONA — 외부 링크 임베드 (YouTube · SoundCloud · Spotify · Apple Music)
   관리자 "링크로 추가"에서 쓰는 링크 판별 · 메타데이터 조회(oEmbed / iTunes lookup)와
   재생 화면에서 쓰는 임베드 플레이어 규격(iframe src · allow · 자동재생)을 한곳에 모은다. */
(function () {
  'use strict';
  const SONA = (window.SONA = window.SONA || {});

  const PROVIDERS = {
    youtube: { label: 'YouTube', short: 'YT' },
    soundcloud: { label: 'SoundCloud', short: 'SC' },
    spotify: { label: 'Spotify', short: 'SP' },
    apple: { label: 'Apple Music', short: 'AM' }
  };

  function label(provider) { return (PROVIDERS[provider] || {}).label || '외부 링크'; }
  function shortLabel(provider) { return (PROVIDERS[provider] || {}).short || 'EXT'; }
  function isEmbed(track) { return !!(track && track.sourceType === 'embed' && track.embedUrl); }
  function canControl(provider) { return provider === 'youtube' || provider === 'soundcloud'; }

  function str(v) { return v == null ? '' : String(v).trim(); }

  function prettySlug(s) {
    let t = str(s);
    try { t = decodeURIComponent(t); } catch (e) { /* ignore */ }
    return t.replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();
  }

  /* http(s) URL 로 정리 (스킴이 없으면 https 를 붙인다) */
  function cleanUrl(raw) {
    let s = str(raw);
    if (!s) return '';
    if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
    try {
      const u = new URL(s);
      if (!/^https?:$/.test(u.protocol)) return '';
      return u.toString();
    } catch (e) { return ''; }
  }

  /* ============================================================ URL 판별 */
  function parse(raw) {
    const externalInput = cleanUrl(raw);
    if (!externalInput) return null;
    let u;
    try { u = new URL(externalInput); } catch (e) { return null; }
    const host = u.hostname.toLowerCase();
    const seg = u.pathname.split('/').filter(Boolean);

    /* ── YouTube: watch · youtu.be · shorts · embed · live ─────────────── */
    if (/^(www\.|m\.|music\.|gaming\.)?youtube\.com$/.test(host)
      || /^youtu\.be$/.test(host)
      || /^(www\.)?youtube-nocookie\.com$/.test(host)) {
      let id = '';
      if (/^youtu\.be$/.test(host)) {
        id = seg[0] || '';
      } else if (/^\/watch\/?$/.test(u.pathname)) {
        id = u.searchParams.get('v') || '';
      } else {
        const m = u.pathname.match(/^\/(shorts|embed|live|v)\/([^/?#]+)/i);
        if (m) id = m[2];
      }
      id = id.split(/[?&#]/)[0];
      if (!/^[A-Za-z0-9_-]{6,20}$/.test(id)) return null;
      return {
        provider: 'youtube',
        id: id,
        externalUrl: 'https://www.youtube.com/watch?v=' + id,
        embedUrl: 'https://www.youtube.com/embed/' + id + '?rel=0&playsinline=1',
        embedKind: 'video',
        thumbnail: 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg',
        fallbackTitle: '',
        fallbackArtist: ''
      };
    }

    /* ── SoundCloud: soundcloud.com/<artist>/<track|sets/…> ────────────── */
    if (/^(www\.|m\.|on\.)?soundcloud\.com$/.test(host)) {
      if (seg.length < 2) return null;
      if (/^(discover|stream|search|you|upload|charts|pages|terms-of-use|people)$/i.test(seg[0])) return null;
      const externalUrl = 'https://soundcloud.com/' + seg.map(encodeURIComponent).join('/');
      const isSet = seg[1] === 'sets';
      const slug = isSet ? seg[2] : seg[1];
      if (!slug) return null;
      return {
        provider: 'soundcloud',
        id: seg.slice(0, isSet ? 3 : 2).join('/'),
        externalUrl: externalUrl,
        embedUrl: 'https://w.soundcloud.com/player/?url=' + encodeURIComponent(externalUrl)
          + '&color=%238b7cff&visual=true&show_comments=false&hide_related=true&show_reposts=false&show_user=true',
        embedKind: isSet ? 'playlist' : 'track',
        thumbnail: '',
        fallbackTitle: prettySlug(slug),
        fallbackArtist: prettySlug(seg[0])
      };
    }

    /* ── Spotify: open.spotify.com/track|album|playlist/<id> ───────────── */
    if (/^(open|play)\.spotify\.com$/.test(host)) {
      const m = u.pathname.match(/^\/(?:intl-[a-z-]+\/)?(track|album|playlist|episode|show)\/([A-Za-z0-9]+)/i);
      if (!m) return null;
      const kind = m[1].toLowerCase();
      const id = m[2];
      return {
        provider: 'spotify',
        id: id,
        externalUrl: 'https://open.spotify.com/' + kind + '/' + id,
        embedUrl: 'https://open.spotify.com/embed/' + kind + '/' + id + '?utm_source=generator&theme=0',
        embedKind: kind,
        thumbnail: '',
        fallbackTitle: '',
        fallbackArtist: ''
      };
    }

    /* ── Apple Music: music.apple.com/<cc>/album|song|playlist/…/<id>[?i=] */
    if (/^(music|embed\.music)\.apple\.com$/.test(host)) {
      const m = u.pathname.match(/\/(\d{3,})\/?$/);
      if (!m) return null;
      const idx = /^[a-z]{2}$/i.test(seg[0] || '') ? 1 : 0;
      const kind = (seg[idx] || '').toLowerCase();
      const collectionId = m[1];
      const iParam = u.searchParams.get('i') || '';
      const songId = iParam || (kind === 'song' ? collectionId : '');
      const embedKind = songId ? 'song' : (kind || 'album');
      const cleanPath = u.pathname.replace(/\/+$/, '');
      const query = songId ? '?i=' + encodeURIComponent(songId) : '';
      const slugSeg = seg.length >= 2 ? seg[seg.length - 2] : '';
      return {
        provider: 'apple',
        id: songId || collectionId,
        collectionId: collectionId,
        externalUrl: 'https://music.apple.com' + cleanPath + query,
        embedUrl: 'https://embed.music.apple.com' + cleanPath + (u.search || ''),
        embedKind: embedKind,
        thumbnail: '',
        fallbackTitle: prettySlug(slugSeg),
        fallbackArtist: ''
      };
    }

    return null;
  }

  /* ============================================================ 메타데이터 조회 */
  function fetchJSON(url, timeoutMs) {
    const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = setTimeout(() => { if (ctl) ctl.abort(); }, timeoutMs || 7000);
    return fetch(url, {
      signal: ctl ? ctl.signal : undefined,
      headers: { Accept: 'application/json' },
      mode: 'cors',
      cache: 'no-store'
    }).then((res) => {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    }).finally(() => clearTimeout(timer));
  }

  let jsonpSeq = 0;
  function jsonp(url, timeoutMs) {
    return new Promise((resolve, reject) => {
      const cb = '__sonaJsonp' + (++jsonpSeq) + '_' + Date.now();
      const script = document.createElement('script');
      let done = false;
      const cleanup = (err) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        try { delete window[cb]; } catch (e) { window[cb] = undefined; }
        if (script.parentNode) script.parentNode.removeChild(script);
        if (err) reject(err);
      };
      const timer = setTimeout(() => cleanup(new Error('timeout')), timeoutMs || 7000);
      window[cb] = (data) => { cleanup(); resolve(data); };
      script.onerror = () => cleanup(new Error('script error'));
      script.src = url + (url.indexOf('?') >= 0 ? '&' : '?') + 'callback=' + cb;
      document.head.appendChild(script);
    });
  }

  async function firstJson(urls) {
    for (let i = 0; i < urls.length; i++) {
      try {
        const data = await fetchJSON(urls[i]);
        if (data && (data.title || data.author_name || data.thumbnail_url)) return data;
      } catch (e) { /* 다음 후보로 */ }
    }
    return null;
  }

  function upscaleArt(url) {
    return str(url).replace(/\/(\d+)x(\d+)(?:bb|sr)?\./, '/600x600$3.');
  }

  async function fetchMeta(parsed) {
    const out = {
      title: '', artist: '', album: '', thumbnail: '',
      duration: 0, lookupOk: false
    };
    if (!parsed) return out;
    const p = parsed.provider;
    const enc = encodeURIComponent(parsed.externalUrl);

    if (p === 'youtube') {
      const d = await firstJson([
        'https://noembed.com/embed?url=' + enc,
        'https://www.youtube.com/oembed?format=json&url=' + enc
      ]);
      if (d) {
        out.lookupOk = true;
        out.title = str(d.title);
        out.artist = str(d.author_name);
        if (d.thumbnail_url) out.thumbnail = d.thumbnail_url;
      }
      if (!out.thumbnail) out.thumbnail = parsed.thumbnail || '';
    } else if (p === 'soundcloud') {
      const d = await firstJson([
        'https://soundcloud.com/oembed?format=json&url=' + enc,
        'https://noembed.com/embed?url=' + enc
      ]);
      if (d) {
        out.lookupOk = true;
        let title = str(d.title);
        let artist = str(d.author_name);
        // SoundCloud oEmbed 은 제목에 "Track by Artist" 형태로 오기도 한다
        const by = title.match(/^(.*?)\s+by\s+(.+)$/i);
        if (by) {
          const tail = by[2].trim();
          // "제목 by 아티스트" 형태이면서 아티스트가 비었거나 꼬리와 같을 때만 떼어 낸다
          if (!artist) { title = by[1].trim(); artist = tail; }
          else if (tail.toLowerCase() === artist.toLowerCase()) title = by[1].trim();
        }
        out.title = title;
        out.artist = artist;
        if (d.thumbnail_url) out.thumbnail = d.thumbnail_url;
      }
      if (!out.title) out.title = parsed.fallbackTitle || '';
      if (!out.artist) out.artist = parsed.fallbackArtist || '';
    } else if (p === 'spotify') {
      const d = await firstJson(['https://open.spotify.com/oembed?url=' + enc]);
      if (d) {
        out.lookupOk = true;
        out.title = str(d.title);
        out.artist = str(d.author_name);
        if (d.thumbnail_url) out.thumbnail = d.thumbnail_url;
      }
      if (!out.artist) {
        const n = await firstJson(['https://noembed.com/embed?url=' + enc]);
        if (n) {
          if (!out.title) out.title = str(n.title);
          if (n.author_name) out.artist = str(n.author_name);
          if (!out.thumbnail && n.thumbnail_url) out.thumbnail = n.thumbnail_url;
        }
      }
    } else if (p === 'apple') {
      const lookupId = parsed.id || parsed.collectionId;
      const url = 'https://itunes.apple.com/lookup?id=' + encodeURIComponent(lookupId);
      let d = null;
      try { d = await fetchJSON(url); } catch (e) {
        try { d = await jsonp(url); } catch (e2) { d = null; }
      }
      const r = d && Array.isArray(d.results) ? d.results[0] : null;
      if (r) {
        out.lookupOk = true;
        out.title = str(r.trackName || r.collectionName);
        out.artist = str(r.artistName);
        out.album = (r.collectionName && r.collectionName !== r.trackName) ? str(r.collectionName) : '';
        out.thumbnail = upscaleArt(r.artworkUrl100 || r.artworkUrl60 || '');
        if (r.trackTimeMillis) out.duration = Math.round(Number(r.trackTimeMillis) / 1000) || 0;
      }
      if (!out.title) out.title = parsed.fallbackTitle || '';
      if (!out.artist) out.artist = parsed.fallbackArtist || '';
    }

    if (!out.thumbnail && parsed.thumbnail) out.thumbnail = parsed.thumbnail;
    out.lookupOk = out.lookupOk && !!(out.title || out.artist);
    return out;
  }

  /* ============================================================ iframe 규격 */
  function setParams(base, params) {
    try {
      const u = new URL(base);
      Object.keys(params || {}).forEach((k) => {
        const v = params[k];
        if (v != null && v !== '') u.searchParams.set(k, v);
      });
      return u.toString();
    } catch (e) { return base; }
  }

  /* opts: { compact: 모바일 미니 도크용, theme: 'dark'|'light', origin: location.origin } */
  function frameSpec(track, opts) {
    const o = opts || {};
    const provider = (track && track.provider) || '';
    const compact = !!o.compact;
    let src = (track && track.embedUrl) || '';
    let allow = 'autoplay; encrypted-media; fullscreen; picture-in-picture';
    let controllable = false;

    if (provider === 'youtube') {
      const params = { autoplay: '1', rel: '0', playsinline: '1', enablejsapi: '1' };
      if (o.origin) params.origin = o.origin;
      src = setParams(src, params);
      allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen';
      controllable = true;
    } else if (provider === 'soundcloud') {
      src = setParams(src, { auto_play: 'true', enable_api: 'true', visual: compact ? 'false' : 'true' });
      allow = 'autoplay';
      controllable = true;
    } else if (provider === 'spotify') {
      src = setParams(src, { theme: o.theme === 'light' ? '1' : '0' });
      allow = 'autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture';
      controllable = false;
    } else if (provider === 'apple') {
      allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
      controllable = false;
    }

    return { provider: provider, label: label(provider), src: src, allow: allow, controllable: controllable, compact: compact };
  }

  SONA.Embed = { PROVIDERS, label, shortLabel, isEmbed, canControl, parse, fetchMeta, frameSpec };
})();
