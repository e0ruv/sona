/* SONA — LRC 가사 파서
   [mm:ss.xx] 형식, 한 줄에 여러 타임태그, [offset:±ms], 강화 LRC의 <mm:ss.xx> 단어 태그까지 처리. */
(function () {
  const SONA = (window.SONA = window.SONA || {});

  const TIME_TAG = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
  const WORD_TAG = /<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/g;

  SONA.LRC = {
    parse(raw) {
      const result = { lines: [], meta: {}, offset: 0 };
      if (!raw || typeof raw !== 'string') return result;

      const text = raw.replace(/\r\n?/g, '\n');
      const rows = text.split('\n');
      const collected = [];

      rows.forEach((row) => {
        const line = row.trim();
        if (!line) return;

        // 메타 태그만 있는 줄
        const metaMatch = line.match(/^\[(ti|ar|al|by|re|ve|length|author|offset):(.*)\]$/i);
        if (metaMatch) {
          const key = metaMatch[1].toLowerCase();
          const value = metaMatch[2].trim();
          result.meta[key] = value;
          if (key === 'offset') {
            const n = parseInt(value.replace('+', ''), 10);
            if (!isNaN(n)) result.offset = n / 1000;
          }
          return;
        }

        const times = [];
        let m;
        TIME_TAG.lastIndex = 0;
        while ((m = TIME_TAG.exec(line)) !== null) {
          const min = parseInt(m[1], 10);
          const sec = parseInt(m[2], 10);
          let frac = 0;
          if (m[3] != null) {
            const digits = m[3];
            frac = digits.length === 1 ? parseInt(digits, 10) / 10
              : digits.length === 2 ? parseInt(digits, 10) / 100
                : parseInt(digits, 10) / 1000;
          }
          times.push(min * 60 + sec + frac);
        }

        if (!times.length) return; // 타임코드 없는 줄은 무시

        const content = line.replace(TIME_TAG, '').replace(WORD_TAG, '').trim();
        if (!content) return;

        times.forEach((t) => collected.push({ time: t, text: content }));
      });

      collected.sort((a, b) => a.time - b.time);
      const offset = result.offset;
      result.lines = collected.map((l) => ({ time: Math.max(0, l.time - offset), text: l.text }));
      return result;
    },

    /* 현재 시각에 해당하는 줄 인덱스 (없으면 -1) */
    indexAt(lines, time) {
      if (!lines || !lines.length) return -1;
      let lo = 0;
      let hi = lines.length - 1;
      let ans = -1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (lines[mid].time <= time + 0.02) {
          ans = mid;
          lo = mid + 1;
        } else {
          hi = mid - 1;
        }
      }
      return ans;
    },

    hasText(str) {
      return !!(str && String(str).trim());
    }
  };
})();
