/* SONA — 오프라인 다운로드 (애플뮤직의 '다운로드됨')
   올라온 곡의 음원·커버·가사·영상을 이 기기(IndexedDB)에 저장해 두고,
   저장된 곡은 네트워크 없이도 그대로 재생한다. 저장소의 곡은 건드리지 않는다. */
(function () {
  const SONA = (window.SONA = window.SONA || {});
  const DB = SONA.DB;

  const ids = new Set();
  const records = new Map();
  const busy = new Set();
  const MAX_BYTES = 80 * 1024 * 1024;

  function keyFor(id, kind) { return 'dl_' + id + '.' + kind; }

  function has(id) { return !!id && ids.has(id); }
  function record(id) { return (id && records.get(id)) || null; }
  function isBusy(id) { return busy.has(id); }
  function all() {
    return Array.from(records.values()).sort((a, b) => (b.downloadedAt || 0) - (a.downloadedAt || 0));
  }
  function count() { return records.size; }
  function bytesTotal() {
    let sum = 0;
    records.forEach((r) => { sum += r.bytes || 0; });
    return sum;
  }

  async function load() {
    let list = [];
    try { list = await DB.allDownloads(); } catch (e) { list = []; }
    ids.clear();
    records.clear();
    list.forEach((r) => { ids.add(r.id); records.set(r.id, r); });
    return list;
  }

  function fetchBlob(url, onPct) {
    return fetch(url, { mode: 'cors' }).then((res) => {
      if (!res.ok) throw new Error('내려받기 실패 (' + res.status + ')');
      const total = Number(res.headers.get('content-length') || 0);
      const type = res.headers.get('content-type') || '';
      if (!res.body || !res.body.getReader || !total) {
        return res.blob().then((b) => { if (onPct) onPct(1); return b; });
      }
      const reader = res.body.getReader();
      const chunks = [];
      let loaded = 0;
      const pump = () => reader.read().then((step) => {
        if (step.done) return new Blob(chunks, { type });
        chunks.push(step.value);
        loaded += step.value.length;
        if (onPct) onPct(Math.min(1, loaded / total));
        return pump();
      });
      return pump();
    });
  }

  async function download(track, onProgress) {
    if (!track || !track.id) throw new Error('곡 정보가 없어요');
    if (busy.has(track.id)) return record(track.id);
    if (ids.has(track.id)) return record(track.id);
    if (track.source !== 'cloud' && !track.audioUrl) throw new Error('내려받을 음원 주소가 없어요');

    busy.add(track.id);
    const report = (pct, label) => { if (typeof onProgress === 'function') onProgress(Math.max(0, Math.min(1, pct)), label); };
    const audioKey = keyFor(track.id, 'audio');
    const coverKey = keyFor(track.id, 'cover');
    const videoKey = keyFor(track.id, 'video');
    const written = [];
    let bytes = 0;

    try {
      report(0.02, '음원');
      const audioBlob = await fetchBlob(track.audioUrl, (p) => report(0.02 + p * 0.82, '음원'));
      if (audioBlob.size > MAX_BYTES) throw new Error('파일이 너무 커요 (' + SONA.formatBytes(audioBlob.size) + ')');
      await DB.putBlob(audioKey, audioBlob);
      written.push(audioKey);
      bytes += audioBlob.size;

      let hasCover = false;
      if (track.coverUrl) {
        try {
          report(0.86, '커버');
          const coverBlob = await fetchBlob(track.coverUrl);
          await DB.putBlob(coverKey, coverBlob);
          written.push(coverKey);
          bytes += coverBlob.size;
          hasCover = true;
        } catch (e) { /* 커버는 없어도 재생에 지장 없음 */ }
      }

      let hasVideo = false;
      if (track.videoUrl) {
        try {
          report(0.92, '영상');
          const videoBlob = await fetchBlob(track.videoUrl);
          if (videoBlob.size <= MAX_BYTES) {
            await DB.putBlob(videoKey, videoBlob);
            written.push(videoKey);
            bytes += videoBlob.size;
            hasVideo = true;
          }
        } catch (e) { /* 영상은 없어도 재생에 지장 없음 */ }
      }

      const rec = {
        id: track.id,
        cloudId: track.cloudId || '',
        title: track.title || '제목 없음',
        artist: track.artist || '',
        album: track.album || '',
        duration: track.duration || 0,
        lrc: track.lrc || '',
        audioKey,
        coverKey: hasCover ? coverKey : null,
        videoKey: hasVideo ? videoKey : null,
        bytes,
        downloadedAt: Date.now()
      };
      await DB.putDownload(rec);
      ids.add(rec.id);
      records.set(rec.id, rec);
      report(1, '완료');
      return rec;
    } catch (e) {
      for (const key of written) {
        try { await DB.deleteBlob(key); } catch (err) { /* ignore */ }
        SONA.Media.forgetKey(key);
      }
      throw e;
    } finally {
      busy.delete(track.id);
    }
  }

  async function remove(id) {
    const rec = records.get(id) || (await DB.getDownload(id));
    if (!rec) return false;
    for (const key of [rec.audioKey, rec.coverKey, rec.videoKey].filter(Boolean)) {
      try { await DB.deleteBlob(key); } catch (e) { /* ignore */ }
      SONA.Media.forgetKey(key);
    }
    await DB.deleteDownload(id);
    ids.delete(id);
    records.delete(id);
    return true;
  }

  SONA.Offline = {
    load, has, record, all, count, isBusy, download, remove, bytesTotal, MAX_BYTES,
    get ids() { return ids; }
  };
})();
