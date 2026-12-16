/* SONA — IndexedDB 저장소
   tracks(올라온 곡 메타 캐시) · blobs(다운로드·업로드용 원본) · downloads(다운로드됨) · playlists · meta
   새로고침·앱 재실행·오프라인에서도 남는다. */
(function () {
  const SONA = (window.SONA = window.SONA || {});
  const DB_NAME = 'sona';
  const DB_VERSION = 2;
  let dbPromise = null;

  function open() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      let req;
      try {
        req = indexedDB.open(DB_NAME, DB_VERSION);
      } catch (e) {
        reject(e);
        return;
      }
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('tracks')) db.createObjectStore('tracks', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs', { keyPath: 'key' });
        if (!db.objectStoreNames.contains('downloads')) db.createObjectStore('downloads', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('playlists')) db.createObjectStore('playlists', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'k' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbPromise;
  }

  async function tx(store, mode, fn) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const t = db.transaction(store, mode);
      const s = t.objectStore(store);
      let result;
      try {
        result = fn(s);
      } catch (e) {
        reject(e);
        return;
      }
      t.oncomplete = () => resolve(result && result.__req ? result.__req.result : result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  }

  function reqOf(request) {
    return { __req: request };
  }

  SONA.DB = {
    open,

    async allTracks() {
      const list = await tx('tracks', 'readonly', (s) => reqOf(s.getAll()));
      return (list || []).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    },

    async putTrack(track) {
      await tx('tracks', 'readwrite', (s) => s.put(track));
      return track;
    },

    async deleteTrack(id) {
      await tx('tracks', 'readwrite', (s) => {
        s.delete(id);
        return null;
      });
    },

    async putBlob(key, blob) {
      await tx('blobs', 'readwrite', (s) => s.put({ key, blob, size: blob.size, type: blob.type }));
    },

    async getBlob(key) {
      if (!key) return null;
      const rec = await tx('blobs', 'readonly', (s) => reqOf(s.get(key)));
      return rec || null;
    },

    async deleteBlob(key) {
      if (!key) return;
      await tx('blobs', 'readwrite', (s) => {
        s.delete(key);
        return null;
      });
    },

    async blobKeys() {
      const keys = await tx('blobs', 'readonly', (s) => reqOf(s.getAllKeys()));
      return keys || [];
    },

    async allDownloads() {
      const list = await tx('downloads', 'readonly', (s) => reqOf(s.getAll()));
      return list || [];
    },

    async getDownload(id) {
      const rec = await tx('downloads', 'readonly', (s) => reqOf(s.get(id)));
      return rec || null;
    },

    async putDownload(rec) {
      await tx('downloads', 'readwrite', (s) => s.put(rec));
      return rec;
    },

    async deleteDownload(id) {
      await tx('downloads', 'readwrite', (s) => {
        s.delete(id);
        return null;
      });
    },

    async allPlaylists() {
      const list = await tx('playlists', 'readonly', (s) => reqOf(s.getAll()));
      return (list || []).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    },

    async putPlaylist(pl) {
      await tx('playlists', 'readwrite', (s) => s.put(pl));
      return pl;
    },

    async deletePlaylist(id) {
      await tx('playlists', 'readwrite', (s) => {
        s.delete(id);
        return null;
      });
    },

    async setMeta(k, v) {
      await tx('meta', 'readwrite', (s) => s.put({ k, v }));
    },

    async getMeta(k) {
      const rec = await tx('meta', 'readonly', (s) => reqOf(s.get(k)));
      return rec ? rec.v : null;
    },

    async usage() {
      try {
        if (navigator.storage && navigator.storage.estimate) {
          const est = await navigator.storage.estimate();
          return { usage: est.usage || 0, quota: est.quota || 0 };
        }
      } catch (e) { /* ignore */ }
      return { usage: 0, quota: 0 };
    },

    async clearAll() {
      await tx('tracks', 'readwrite', (s) => { s.clear(); return null; });
      await tx('blobs', 'readwrite', (s) => { s.clear(); return null; });
      await tx('downloads', 'readwrite', (s) => { s.clear(); return null; });
      await tx('playlists', 'readwrite', (s) => { s.clear(); return null; });
      await tx('meta', 'readwrite', (s) => { s.clear(); return null; });
    }
  };

  /* Blob → objectURL 캐시 (같은 곡을 다시 열 때 재생성하지 않음) */
  const urlCache = new Map();

  SONA.Media = {
    async urlForKey(key) {
      if (!key) return null;
      if (urlCache.has(key)) return urlCache.get(key);
      const rec = await SONA.DB.getBlob(key);
      if (!rec || !rec.blob) return null;
      const url = URL.createObjectURL(rec.blob);
      urlCache.set(key, url);
      return url;
    },

    forgetKey(key) {
      if (!key) return;
      if (urlCache.has(key)) {
        try { URL.revokeObjectURL(urlCache.get(key)); } catch (e) { /* ignore */ }
        urlCache.delete(key);
      }
    },

    forgetTrack(track) {
      if (!track) return;
      [track.audioKey, track.coverKey, track.videoKey].forEach((k) => this.forgetKey(k));
    },

    /* 다운로드된 곡은 이 기기의 blob 으로 먼저 재생한다 → 네트워크가 없어도 그대로 */
    async resolve(track) {
      if (!track) return { audio: null, cover: null, video: null };
      if (track.sourceType === 'embed') {
        // 외부 링크 임베드 곡은 <audio> 없이 iframe 플레이어로 재생한다
        return { audio: null, cover: track.coverUrl || null, video: null, embed: true };
      }
      const rec = SONA.Offline && SONA.Offline.record(track.id);
      if (rec) {
        const [audio, cover, video] = await Promise.all([
          this.urlForKey(rec.audioKey),
          this.urlForKey(rec.coverKey),
          this.urlForKey(rec.videoKey)
        ]);
        if (audio) return { audio, cover: cover || track.coverUrl || null, video: video || track.videoUrl || null, offline: true };
      }
      if (track.source === 'cloud') {
        return { audio: track.audioUrl || null, cover: track.coverUrl || null, video: track.videoUrl || null };
      }
      const [audio, cover, video] = await Promise.all([
        this.urlForKey(track.audioKey),
        this.urlForKey(track.coverKey),
        this.urlForKey(track.videoKey)
      ]);
      return { audio, cover, video };
    }
  };
})();
