/* SONA — 앨범 아트 블러 배경 + 포인트 컬러
   저해상도 확대 대신 640px 캔버스에서 3패스 박스 블러를 한 번 구워(베이크) WebP로 캐시한다.
   → 가사창 배경이 뭉개지지 않고, 재생 중 매 프레임 블러를 다시 계산하지 않는다. */
(function () {
  const SONA = (window.SONA = window.SONA || {});
  const SIZE = 640;
  const RADIUS = 26;
  const cache = new Map();

  function loadImage(url) {
    return new Promise((resolve, reject) => {
      if (!url) { reject(new Error('no url')); return; }
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.decoding = 'async';
      const t = setTimeout(() => reject(new Error('image timeout')), 12000);
      img.onload = () => { clearTimeout(t); resolve(img); };
      img.onerror = () => { clearTimeout(t); reject(new Error('image load')); };
      img.src = url;
    });
  }

  /* 한 방향 박스 블러 (누적합, 경계는 클램프) */
  function blurPass(src, dst, w, h, r, horizontal) {
    const len = horizontal ? w : h;
    const lines = horizontal ? h : w;
    const acc = new Float32Array(4);
    for (let line = 0; line < lines; line++) {
      const base = horizontal ? line * w : line;
      const step = horizontal ? 1 : w;
      acc[0] = acc[1] = acc[2] = acc[3] = 0;
      // 초기 윈도
      for (let k = -r; k <= r; k++) {
        const i = Math.min(len - 1, Math.max(0, k));
        const p = (base + i * step) * 4;
        acc[0] += src[p]; acc[1] += src[p + 1]; acc[2] += src[p + 2]; acc[3] += src[p + 3];
      }
      const div = r * 2 + 1;
      for (let i = 0; i < len; i++) {
        const p = (base + i * step) * 4;
        dst[p] = acc[0] / div;
        dst[p + 1] = acc[1] / div;
        dst[p + 2] = acc[2] / div;
        dst[p + 3] = acc[3] / div;
        const outIdx = Math.min(len - 1, Math.max(0, i - r));
        const inIdx = Math.min(len - 1, Math.max(0, i + r + 1));
        const po = (base + outIdx * step) * 4;
        const pi = (base + inIdx * step) * 4;
        acc[0] += src[pi] - src[po];
        acc[1] += src[pi + 1] - src[po + 1];
        acc[2] += src[pi + 2] - src[po + 2];
        acc[3] += src[pi + 3] - src[po + 3];
      }
    }
  }

  function blur3(data, w, h) {
    let a = new Uint8ClampedArray(data);
    let b = new Uint8ClampedArray(data.length);
    for (let pass = 0; pass < 3; pass++) {
      blurPass(a, b, w, h, RADIUS, true);
      blurPass(b, a, w, h, RADIUS, false);
    }
    return a;
  }

  async function prepare(url) {
    if (!url) return null;
    if (cache.has(url)) return cache.get(url);
    const promise = (async () => {
      const img = await loadImage(url);
      const canvas = document.createElement('canvas');
      canvas.width = SIZE;
      canvas.height = SIZE;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      // cover-crop
      const iw = img.naturalWidth || img.width;
      const ih = img.naturalHeight || img.height;
      const scale = Math.max(SIZE / iw, SIZE / ih);
      const dw = iw * scale;
      const dh = ih * scale;
      ctx.drawImage(img, (SIZE - dw) / 2, (SIZE - dh) / 2, dw, dh);
      let dataUrl = '';
      let accent = 'rgb(120, 104, 220)';
      let accentRgb = '120,104,220';
      try {
        const imgData = ctx.getImageData(0, 0, SIZE, SIZE);
        const blurred = blur3(imgData.data, SIZE, SIZE);
        // 중심부 평균색 → 포인트 컬러
        let r = 0, g = 0, b = 0, n = 0;
        for (let y = SIZE * 0.25; y < SIZE * 0.75; y += 8) {
          for (let x = SIZE * 0.25; x < SIZE * 0.75; x += 8) {
            const p = ((y | 0) * SIZE + (x | 0)) * 4;
            r += blurred[p]; g += blurred[p + 1]; b += blurred[p + 2]; n++;
          }
        }
        if (n) {
          const ar = Math.round(r / n);
          const ag = Math.round(g / n);
          const ab = Math.round(b / n);
          accent = 'rgb(' + ar + ',' + ag + ',' + ab + ')';
          accentRgb = ar + ',' + ag + ',' + ab;
        }
        const out = ctx.createImageData(SIZE, SIZE);
        out.data.set(blurred);
        ctx.putImageData(out, 0, 0);
        dataUrl = canvas.toDataURL('image/webp', 0.86);
        if (dataUrl.indexOf('data:image/webp') !== 0) dataUrl = canvas.toDataURL('image/png');
      } catch (e) {
        // 캔버스가 오염된 경우(외부 이미지 CORS) 원본을 낮은 해상도로만 사용
        dataUrl = canvas.toDataURL('image/webp', 0.7);
      }
      return { blur: dataUrl, accent, accentRgb };
    })().catch(() => null);
    cache.set(url, promise);
    return promise;
  }

  SONA.Art = { prepare, loadImage, SIZE };
})();
