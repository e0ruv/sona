/* SONA — GitHub 클라우드 동기화
   저장소의 data/tracks.json(곡 목록) + data/media/*(음원·커버·영상)를 GitHub Contents API로 읽고 쓴다.
   PAT는 이 기기의 localStorage에만 있고 서버로 보내지 않는다. */
(function () {
  const SONA = (window.SONA = window.SONA || {});
  const API = 'https://api.github.com';
  const MAX_BYTES = 60 * 1024 * 1024; // 곡 하나 60MB 제한

  const KEYS = {
    owner: 'sona.cloud.owner',
    repo: 'sona.cloud.repo',
    branch: 'sona.cloud.branch',
    token: 'sona.cloud.token'
  };

  function cfg() {
    return {
      owner: SONA.safeStorage.get(KEYS.owner, 'e0ruv'),
      repo: SONA.safeStorage.get(KEYS.repo, 'sona'),
      branch: SONA.safeStorage.get(KEYS.branch, 'main'),
      token: SONA.safeStorage.get(KEYS.token, '')
    };
  }

  function saveCreds(patch) {
    Object.keys(patch).forEach((k) => {
      if (patch[k] == null) return;
      SONA.safeStorage.set(KEYS[k], String(patch[k]).trim());
    });
  }

  function isConnected() {
    return !!cfg().token;
  }

  function repoPath(p) {
    const c = cfg();
    return '/repos/' + c.owner + '/' + c.repo + (p || '');
  }

  function mediaUrl(path) {
    const c = cfg();
    if (!path) return null;
    if (/^https?:/.test(path)) return path;
    return 'https://raw.githubusercontent.com/' + c.owner + '/' + c.repo + '/' + encodeURIComponent(c.branch) + '/' +
      path.split('/').map((s) => encodeURIComponent(s)).join('/');
  }

  async function gh(path, options) {
    const c = cfg();
    const opt = options || {};
    const method = opt.method || 'GET';
    const headers = {
      Accept: opt.raw ? 'application/vnd.github.raw' : 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28'
    };
    // 읽기는 공개 저장소면 토큰 없이도 가능 (새 기기에서 목록만 먼저 보는 용도)
    if (c.token) headers.Authorization = 'Bearer ' + c.token;
    else if (method !== 'GET') throw new Error('GitHub 토큰이 없어요. 설정에서 PAT를 넣어 주세요.');
    const res = await fetch(API + path, {
      method: opt.method || 'GET',
      headers,
      body: opt.body ? JSON.stringify(opt.body) : undefined,
      cache: 'no-store'
    });
    if (opt.raw && res.ok) return res.text();
    let data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    if (!res.ok) {
      const msg = (data && data.message) || ('GitHub 오류 ' + res.status);
      const err = new Error(msg);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  function b64encode(bytes) {
    let out = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      out += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(out);
  }

  function b64decode(str) {
    const bin = atob(String(str || '').replace(/\s/g, ''));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  function textFromB64(str) {
    return new TextDecoder('utf-8').decode(b64decode(str));
  }

  function textToB64(text) {
    return b64encode(new TextEncoder().encode(text));
  }

  function safeName(name, fallback) {
    const base = String(name || fallback || 'file').replace(/[^\w.\-가-힣]+/g, '_').slice(-70);
    return base || fallback || 'file';
  }

  async function readTracksFile() {
    try {
      const data = await gh(repoPath('/contents/data/tracks.json?ref=' + encodeURIComponent(cfg().branch)));
      if (!data || !data.content) return { tracks: [], sha: null };
      const parsed = JSON.parse(textFromB64(data.content));
      return { tracks: Array.isArray(parsed.tracks) ? parsed.tracks : [], sha: data.sha || null, raw: parsed };
    } catch (e) {
      if (e.status === 404) return { tracks: [], sha: null };
      throw e;
    }
  }

  async function writeTracksFile(tracks, lists) {
    const c = cfg();
    const payload = {
      version: 1,
      updatedAt: new Date().toISOString(),
      tracks
    };
    // sha 는 매번 새로 읽어 충돌을 줄인다
    let sha = null;
    try {
      const cur = await gh(repoPath('/contents/data/tracks.json?ref=' + encodeURIComponent(c.branch)));
      sha = cur && cur.sha;
    } catch (e) {
      if (e.status !== 404) throw e;
    }
    const body = {
      message: 'SONA: 곡 목록 업데이트 (' + tracks.length + '곡)',
      content: textToB64(JSON.stringify(payload, null, 2)),
      branch: c.branch
    };
    if (sha) body.sha = sha;
    return gh(repoPath('/contents/data/tracks.json'), { method: 'PUT', body });
  }

  async function uploadFile(path, blob, message) {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    if (bytes.length > MAX_BYTES) {
      throw new Error('파일이 60MB를 넘어요 (' + SONA.formatBytes(bytes.length) + ')');
    }
    let sha = null;
    try {
      const cur = await gh(repoPath('/contents/' + path + '?ref=' + encodeURIComponent(cfg().branch)));
      sha = cur && cur.sha;
    } catch (e) {
      if (e.status !== 404) throw e;
    }
    const body = {
      message: message || ('SONA: ' + path.split('/').pop() + ' 업로드'),
      content: b64encode(bytes),
      branch: cfg().branch
    };
    if (sha) body.sha = sha;
    return gh(repoPath('/contents/' + path), { method: 'PUT', body });
  }

  async function test() {
    const c = cfg();
    if (!c.token) throw new Error('토큰이 없어요');
    const repo = await gh(repoPath(''));
    return { repo: repo.full_name, private: repo.private, permissions: repo.permissions || null };
  }

  /* 클라우드 목록 → 앱 트랙 형태 (직접 올린 곡 · 외부 링크 임베드 곡) */
  function toTrack(entry) {
    const id = String(entry.id || SONA.uid('c'));
    const embed = entry.sourceType === 'embed';
    return {
      id: 'cloud_' + id,
      cloudId: id,
      source: 'cloud',
      sourceType: embed ? 'embed' : undefined,
      provider: embed ? (entry.provider || '') : undefined,
      externalUrl: embed ? (entry.externalUrl || '') : undefined,
      embedUrl: embed ? (entry.embedUrl || '') : undefined,
      embedKind: embed ? (entry.embedKind || '') : undefined,
      thumbnail: embed ? (entry.thumbnail || '') : undefined,
      title: entry.title || '제목 없음',
      artist: entry.artist || '알 수 없는 아티스트',
      album: entry.album || '',
      duration: Number(entry.duration) || 0,
      lrc: entry.lrc || '',
      audioUrl: embed ? null : mediaUrl(entry.audio),
      coverUrl: embed ? (entry.thumbnail || null) : (entry.cover ? mediaUrl(entry.cover) : null),
      videoUrl: embed ? null : (entry.video ? mediaUrl(entry.video) : null),
      fileName: embed ? '' : ((entry.audio || '').split('/').pop() || ''),
      path: entry.audio || '',
      coverPath: entry.cover || null,
      videoPath: entry.video || null,
      createdAt: Number(entry.addedAt) || Date.now(),
      updatedAt: Number(entry.updatedAt) || 0
    };
  }

  async function pull() {
    const { tracks } = await readTracksFile();
    return tracks.map(toTrack).filter((t) => t.audioUrl || (t.sourceType === 'embed' && t.embedUrl));
  }

  /* 외부 링크 임베드 곡 — 음원 파일 없이 tracks.json 항목만 기록한다 */
  async function pushEmbedTrack(track, id, report) {
    const entry = {
      id,
      title: track.title,
      artist: track.artist,
      album: track.album || '',
      duration: Math.round(track.duration || 0),
      lrc: track.lrc || '',
      sourceType: 'embed',
      provider: track.provider || '',
      externalUrl: track.externalUrl || '',
      embedUrl: track.embedUrl || '',
      embedKind: track.embedKind || '',
      addedAt: track.createdAt || Date.now(),
      updatedAt: Date.now()
    };
    if (track.thumbnail) entry.thumbnail = track.thumbnail;

    report('곡 목록 갱신 중…', 60);
    const { tracks } = await readTracksFile();
    const idx = tracks.findIndex((t) => String(t.id) === String(id));
    if (idx >= 0) tracks[idx] = Object.assign({}, tracks[idx], entry);
    else tracks.push(entry);
    await writeTracksFile(tracks);
    report('완료', 100);
    return toTrack(entry);
  }

  async function pushTrack(track, onProgress) {
    const report = (msg, pct) => { if (typeof onProgress === 'function') onProgress(msg, pct); };
    const id = track.cloudId || (track.id ? String(track.id).replace(/^cloud_/, '') : '') || SONA.uid('c');
    if (track.sourceType === 'embed') {
      if (!track.embedUrl) throw new Error('임베드 주소가 없어요');
      return pushEmbedTrack(track, id, report);
    }
    const entry = {
      id,
      title: track.title,
      artist: track.artist,
      album: track.album || '',
      duration: Math.round(track.duration || 0),
      lrc: track.lrc || '',
      addedAt: track.createdAt || Date.now(),
      updatedAt: Date.now()
    };

    const jobs = [];
    if (track.audioKey || track.source === 'local') {
      const rec = await SONA.DB.getBlob(track.audioKey);
      if (!rec) throw new Error('음원 파일을 찾지 못했어요');
      const name = safeName(track.fileName || (track.title + '.mp3'), 'audio.mp3');
      const path = 'data/media/' + id + '-' + name;
      jobs.push({ kind: 'audio', path, blob: rec.blob, label: '음원' });
      entry.audio = path;
    } else if (track.audioUrl) {
      entry.audio = track.path || '';
    }

    if (track.coverKey) {
      const rec = await SONA.DB.getBlob(track.coverKey);
      if (rec) {
        const path = 'data/media/' + id + '-cover.' + (SONA.ext(track.coverName || 'jpg') || 'jpg');
        jobs.push({ kind: 'cover', path, blob: rec.blob, label: '커버' });
        entry.cover = path;
      }
    } else if (track.coverPath) {
      entry.cover = track.coverPath;
    }

    if (track.videoKey) {
      const rec = await SONA.DB.getBlob(track.videoKey);
      if (rec) {
        const path = 'data/media/' + id + '-video.mp4';
        jobs.push({ kind: 'video', path, blob: rec.blob, label: '영상' });
        entry.video = path;
      }
    } else if (track.videoPath) {
      entry.video = track.videoPath;
    }

    if (!entry.audio) throw new Error('올릴 음원이 없어요');

    for (let i = 0; i < jobs.length; i++) {
      const job = jobs[i];
      report(job.label + ' 올리는 중… (' + SONA.formatBytes(job.blob.size) + ')', Math.round((i / jobs.length) * 80));
      await uploadFile(job.path, job.blob, 'SONA: ' + track.title + ' ' + job.label);
    }

    report('곡 목록 갱신 중…', 85);
    const { tracks } = await readTracksFile();
    const idx = tracks.findIndex((t) => String(t.id) === String(id));
    if (idx >= 0) tracks[idx] = Object.assign({}, tracks[idx], entry);
    else tracks.push(entry);
    await writeTracksFile(tracks);
    report('완료', 100);

    return toTrack(entry);
  }

  async function remove(track) {
    if (!track || !track.cloudId) return;
    const { tracks } = await readTracksFile();
    const entry = tracks.find((t) => String(t.id) === String(track.cloudId));
    const next = tracks.filter((t) => String(t.id) !== String(track.cloudId));
    await writeTracksFile(next);
    // 미디어 파일도 정리 (실패해도 목록에서는 이미 빠짐)
    if (entry) {
      for (const path of [entry.audio, entry.cover, entry.video].filter(Boolean)) {
        try {
          const cur = await gh(repoPath('/contents/' + path + '?ref=' + encodeURIComponent(cfg().branch)));
          await gh(repoPath('/contents/' + path), {
            method: 'DELETE',
            body: { message: 'SONA: ' + path.split('/').pop() + ' 삭제', sha: cur.sha, branch: cfg().branch }
          });
        } catch (e) { /* 이미 없거나 권한 문제 — 목록은 정리됨 */ }
      }
    }
    return next.length;
  }

  SONA.Cloud = {
    cfg, saveCreds, isConnected, test, pull, pushTrack, remove, mediaUrl,
    readTracksFile, writeTracksFile, MAX_BYTES
  };
})();
