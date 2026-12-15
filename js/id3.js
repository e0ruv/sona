/* SONA — ID3v2 태그 파서 (외부 라이브러리 없이)
   제목(TIT2) · 아티스트(TPE1) · 앨범(TALB) · 내장 커버(APIC) · 내장 가사(USLT) + ID3v1 폴백 */
(function () {
  const SONA = (window.SONA = window.SONA || {});

  function syncsafe(b, off) {
    return ((b[off] & 0x7f) << 21) | ((b[off + 1] & 0x7f) << 14) | ((b[off + 2] & 0x7f) << 7) | (b[off + 3] & 0x7f);
  }
  function int32(b, off) {
    return ((b[off] & 0xff) << 24) | ((b[off + 1] & 0xff) << 16) | ((b[off + 2] & 0xff) << 8) | (b[off + 3] & 0xff);
  }
  function ascii(b, start, end) {
    let s = '';
    for (let i = start; i < end && i < b.length; i++) {
      if (b[i] === 0) break;
      s += String.fromCharCode(b[i]);
    }
    return s;
  }
  function decodeText(bytes, encoding) {
    let label = 'utf-8';
    if (encoding === 0) label = 'iso-8859-1';
    else if (encoding === 1) label = 'utf-16';
    else if (encoding === 2) label = 'utf-16be';
    try {
      const dec = new TextDecoder(label, { fatal: false });
      return dec.decode(bytes).replace(/\u0000+$/g, '').replace(/^\uFEFF/, '');
    } catch (e) {
      let out = '';
      for (let i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i]);
      return out.replace(/\u0000+$/g, '');
    }
  }
  /* 인코딩별 문자열 종료 지점 찾기 */
  function findTerminator(bytes, start, encoding) {
    if (encoding === 1 || encoding === 2) {
      for (let i = start; i + 1 < bytes.length; i += 2) {
        if (bytes[i] === 0 && bytes[i + 1] === 0) return i;
      }
      return bytes.length;
    }
    for (let i = start; i < bytes.length; i++) {
      if (bytes[i] === 0) return i;
    }
    return bytes.length;
  }

  function deunsync(bytes) {
    const out = new Uint8Array(bytes.length);
    let j = 0;
    for (let i = 0; i < bytes.length; i++) {
      out[j++] = bytes[i];
      if (bytes[i] === 0xff && bytes[i + 1] === 0x00) i++;
    }
    return out.subarray(0, j);
  }

  function parseTag(bytes) {
    const info = { title: '', artist: '', album: '', year: '', cover: null, lyrics: '' };
    const version = bytes[3];
    const flags = bytes[5];
    const size = syncsafe(bytes, 6);
    let body = bytes.subarray(10, Math.min(bytes.length, 10 + size));
    if (flags & 0x80) body = deunsync(body);

    let off = 0;
    if (flags & 0x40) {
      const extSize = version === 4 ? syncsafe(body, 0) : int32(body, 0);
      off = 4 + extSize;
    }

    let guard = 0;
    while (off + 10 <= body.length && guard++ < 512) {
      const id = String.fromCharCode(body[off], body[off + 1], body[off + 2], body[off + 3]);
      if (!/^[A-Z0-9]{4}$/.test(id)) break;
      const frameSize = version === 4 ? syncsafe(body, off + 4) : int32(body, off + 4);
      if (frameSize <= 0 || off + 10 + frameSize > body.length) break;
      const content = body.subarray(off + 10, off + 10 + frameSize);
      off += 10 + frameSize;

      if (id === 'TIT2') info.title = decodeText(content.subarray(1), content[0]).trim();
      else if (id === 'TPE1') info.artist = decodeText(content.subarray(1), content[0]).trim();
      else if (id === 'TALB') info.album = decodeText(content.subarray(1), content[0]).trim();
      else if (id === 'TYER' || id === 'TDRC') info.year = decodeText(content.subarray(1), content[0]).trim();
      else if (id === 'USLT') {
        const encoding = content[0];
        const descEnd = findTerminator(content, 4, encoding);
        const text = decodeText(content.subarray(descEnd + (encoding === 1 || encoding === 2 ? 2 : 1)), encoding).trim();
        if (text) info.lyrics = text;
      } else if (id === 'APIC') {
        const encoding = content[0];
        let p = 1;
        while (p < content.length && content[p] !== 0) p++;
        const mime = ascii(content, 1, p) || 'image/jpeg';
        const picType = content[p + 1];
        const descEnd = findTerminator(content, p + 2, encoding);
        const dataStart = descEnd + (encoding === 1 || encoding === 2 ? 2 : 1);
        const data = content.subarray(dataStart);
        if (data.length > 32) {
          if (!info.cover || picType === 3) {
            info.cover = { blob: new Blob([data], { type: mime }), mime };
          }
        }
      }
    }
    return info;
  }

  function parseV1(bytes) {
    const out = { title: '', artist: '', album: '' };
    if (bytes.length < 128) return out;
    const start = bytes.length - 128;
    if (!(bytes[start] === 0x54 && bytes[start + 1] === 0x41 && bytes[start + 2] === 0x47)) return out;
    const read = (from, len) => {
      let s = '';
      for (let i = start + from; i < start + from + len; i++) {
        if (bytes[i] === 0) break;
        s += String.fromCharCode(bytes[i]);
      }
      return s.trim();
    };
    out.title = read(3, 30);
    out.artist = read(33, 30);
    out.album = read(63, 30);
    return out;
  }

  SONA.ID3 = {
    /* File → {title, artist, album, cover, lyrics} (태그가 없으면 빈 값) */
    async parseFile(file) {
      const empty = { title: '', artist: '', album: '', cover: null, lyrics: '' };
      try {
        const head = new Uint8Array(await file.slice(0, 10).arrayBuffer());
        let info = null;
        if (head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x33) {
          const size = syncsafe(head, 6);
          if (size > 0 && size < 64 * 1024 * 1024) {
            const buf = await file.slice(0, Math.min(file.size, 10 + size + 10)).arrayBuffer();
            info = parseTag(new Uint8Array(buf));
          }
        }
        if (!info || (!info.title && !info.artist && !info.cover)) {
          const tail = new Uint8Array(await file.slice(Math.max(0, file.size - 128)).arrayBuffer());
          const v1 = parseV1(tail);
          info = info || empty;
          info.title = info.title || v1.title;
          info.artist = info.artist || v1.artist;
          info.album = info.album || v1.album;
        }
        return Object.assign(empty, info);
      } catch (e) {
        return empty;
      }
    }
  };
})();
