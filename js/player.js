/* SONA — 오디오 재생 엔진
   <audio> 요소를 그대로 쓴다. WebAudio(createMediaElementSource) 라우팅은
   iPhone Safari에서 메인 스레드가 바쁠 때 지직거림·끊김을 만들기 때문에 걸지 않는다. */
(function () {
  const SONA = (window.SONA = window.SONA || {});
  const audio = document.getElementById('audio');
  const listeners = {};

  const state = {
    queue: [],
    index: -1,
    current: null,
    shuffle: false,
    repeat: 'off', // off | all | one
    volume: 0.9,
    muted: false,
    pendingSeek: null,
    history: [],
    loading: false,
    embedPaused: true,
    embedTime: 0,
    embedDuration: 0
  };

  /* 외부 링크 임베드 곡(YouTube · SoundCloud · Spotify · Apple Music)은 <audio> 대신 iframe 으로 재생한다 */
  function isEmbed(track) {
    return !!(track && track.sourceType === 'embed');
  }

  function resetEmbed() {
    state.embedPaused = true;
    state.embedTime = 0;
    state.embedDuration = 0;
  }

  function emit(type, payload) {
    (listeners[type] || []).forEach((fn) => {
      try { fn(payload); } catch (e) { console.warn('[SONA] listener', type, e); }
    });
  }

  function on(type, fn) {
    (listeners[type] = listeners[type] || []).push(fn);
    return () => {
      listeners[type] = (listeners[type] || []).filter((f) => f !== fn);
    };
  }

  function setMediaSession(track, art) {
    if (!('mediaSession' in navigator)) return;
    try {
      if (!track) {
        navigator.mediaSession.metadata = null;
        return;
      }
      navigator.mediaSession.metadata = new MediaMetadata({
        title: track.title || 'SONA',
        artist: track.artist || '',
        album: track.album || 'SONA',
        artwork: art ? [{ src: art, sizes: '512x512', type: 'image/png' }] : []
      });
    } catch (e) { /* MediaMetadata 없음 */ }
  }

  function updatePosition() {
    if (!('mediaSession' in navigator) || !navigator.mediaSession.setPositionState) return;
    try {
      if (!audio.duration || !isFinite(audio.duration)) return;
      navigator.mediaSession.setPositionState({
        duration: audio.duration,
        position: Math.min(audio.currentTime, audio.duration),
        playbackRate: audio.playbackRate || 1
      });
    } catch (e) { /* ignore */ }
  }

  async function load(track, opts) {
    if (!track) return;
    const options = opts || {};
    state.loading = true;
    state.pendingSeek = options.startAt != null ? Number(options.startAt) : null;
    state.current = track;

    if (isEmbed(track)) {
      // 앞서 재생하던 <audio> 를 멈추고 외부 임베드로 넘긴다
      state.loading = false;
      state.pendingSeek = null;
      try { audio.pause(); audio.removeAttribute('src'); audio.load(); } catch (e) { /* ignore */ }
      setMediaSession(null);
      state.embedPaused = true;
      state.embedTime = 0;
      state.embedDuration = Number(track.duration) || 0;
      emit('track', track);
      emit('media', { audio: null, cover: track.coverUrl || null, video: null, embed: true });
      return;
    }

    resetEmbed();
    emit('track', track);

    let media;
    try {
      media = await SONA.Media.resolve(track);
    } catch (e) {
      media = { audio: null };
    }
    if (!media.audio) {
      state.loading = false;
      emit('error', { message: '음원을 불러오지 못했어요', track });
      return;
    }

    audio.src = media.audio;
    audio.load();
    setMediaSession(track, media.cover);

    if (options.autoplay !== false) {
      play().catch(() => { /* 사용자 제스처 전이면 조용히 무시 */ });
    }
    emit('media', media);
    state.loading = false;
  }

  /* 외부 임베드의 재생 상태를 iframe 컨트롤러(app.js)가 알려준다 */
  function setEmbedState(patch) {
    if (!isEmbed(state.current)) return;
    const p = patch || {};
    const wasPaused = state.embedPaused;
    if (p.paused != null) state.embedPaused = !!p.paused;
    if (p.time != null) state.embedTime = Math.max(0, Number(p.time) || 0);
    if (p.duration != null) state.embedDuration = Math.max(0, Number(p.duration) || 0);
    if (p.time != null) emit('time', state.embedTime);
    if (p.duration != null) emit('loaded', { track: state.current, duration: state.embedDuration });
    if (p.paused != null && wasPaused !== state.embedPaused) {
      emit(state.embedPaused ? 'pause' : 'play');
    }
  }

  /* 임베드 플레이어가 재생을 끝냈을 때 (YouTube playerState 0) */
  function embedEnded() {
    if (!isEmbed(state.current)) return;
    emit('ended');
    next(true);
  }

  async function play() {
    if (!state.current) return;
    if (isEmbed(state.current)) {
      const ctl = SONA.EmbedCtl;
      if (ctl && ctl.canControl()) {
        ctl.play();
        state.embedPaused = false;
        emit('play');
      } else {
        emit('hint', { message: '임베드 플레이어에서 직접 재생을 눌러 주세요' });
      }
      return;
    }
    try {
      await audio.play();
    } catch (e) {
      if (e && e.name === 'NotAllowedError') {
        emit('blocked', e);
        return;
      }
      emit('error', { message: '재생할 수 없는 파일이에요', error: e });
    }
  }

  function pause() {
    if (isEmbed(state.current)) {
      const ctl = SONA.EmbedCtl;
      if (ctl && ctl.canControl()) {
        ctl.pause();
        state.embedPaused = true;
        emit('pause');
      } else if (!state.embedPaused) {
        state.embedPaused = true;
        emit('pause');
      }
      return;
    }
    audio.pause();
  }

  function toggle() {
    if (!state.current) return;
    if (isEmbed(state.current)) {
      if (state.embedPaused) play();
      else pause();
      return;
    }
    if (audio.paused) play();
    else pause();
  }

  function seek(seconds) {
    if (!state.current) return;
    const target = Math.max(0, Number(seconds) || 0);
    if (isEmbed(state.current)) {
      const ctl = SONA.EmbedCtl;
      if (ctl && ctl.canSeek()) {
        ctl.seek(target);
        state.embedTime = target;
        emit('time', target);
      }
      return;
    }
    if (state.loading || audio.readyState === 0 || !isFinite(audio.duration) || audio.duration === 0) {
      state.pendingSeek = target; // 메타데이터 전에 눌러도 기억
      emit('time', target);
      return;
    }
    audio.currentTime = Math.min(target, audio.duration || target);
    emit('time', audio.currentTime);
    updatePosition();
  }

  function indexOf(id) {
    return state.queue.findIndex((t) => t && t.id === id);
  }

  function randomIndex() {
    if (state.queue.length <= 1) return state.index;
    let i = state.index;
    for (let guard = 0; guard < 24 && i === state.index; guard++) {
      i = Math.floor(Math.random() * state.queue.length);
    }
    return i;
  }

  function next(auto) {
    if (!state.queue.length) return;
    if (auto && state.repeat === 'one') {
      if (isEmbed(state.current)) { emit('embedreplay'); return; }
      seek(0);
      play();
      return;
    }
    if (state.index < 0) {
      load(state.queue[0], { autoplay: true });
      return;
    }
    let target;
    if (state.shuffle) target = randomIndex();
    else target = state.index + 1;

    if (target >= state.queue.length) {
      if (state.repeat === 'all') target = 0;
      else if (auto) { pause(); emit('queueend'); return; }
      else target = 0;
    }
    state.history.push(state.index);
    setIndex(target, true);
  }

  function prev() {
    if (!state.queue.length) return;
    if (!isEmbed(state.current) && audio.currentTime > 3) { // 3초 지나면 곡 처음으로
      seek(0);
      return;
    }
    let target;
    if (state.history.length) {
      target = state.history.pop();
    } else if (state.shuffle) {
      target = randomIndex();
    } else {
      target = state.index - 1;
      if (target < 0) target = state.repeat === 'all' ? state.queue.length - 1 : 0;
    }
    setIndex(target, true);
  }

  function setIndex(i, autoplay) {
    if (i < 0 || i >= state.queue.length) return;
    state.index = i;
    load(state.queue[i], { autoplay: autoplay !== false });
  }

  /* 같은 곡의 메타데이터만 갱신 (가사·커버·영상을 새로 붙였을 때) */
  function replaceCurrent(track) {
    if (!track || !state.current || track.id !== state.current.id) return;
    state.current = track;
    emit('trackmeta', track);
  }

  function setQueue(list, startIndex, autoplay) {
    state.queue = Array.isArray(list) ? list.slice() : [];
    state.history = [];
    const i = Math.max(0, Math.min(state.queue.length - 1, startIndex || 0));
    if (!state.queue.length) {
      state.index = -1;
      state.current = null;
      resetEmbed();
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      setMediaSession(null);
      emit('queue', state.queue);
      emit('track', null);
      return;
    }
    state.index = i;
    emit('queue', state.queue);
    load(state.queue[i], { autoplay: autoplay !== false });
  }

  /* 큐에 곡을 밀어 넣기 (재생 중 '다음 곡' 목록에 추가) */
  function enqueue(track, position) {
    if (!track) return;
    if (position === 'next') {
      state.queue.splice(state.index + 1, 0, track);
    } else {
      state.queue.push(track);
    }
    emit('queue', state.queue);
  }

  function removeFromQueue(id) {
    const i = indexOf(id);
    if (i < 0) return;
    if (i === state.index) return; // 재생 중인 곡은 큐에서 빼지 않음
    state.queue.splice(i, 1);
    if (i < state.index) state.index--;
    emit('queue', state.queue);
  }

  function setShuffle(v) {
    state.shuffle = !!v;
    emit('settings', { shuffle: state.shuffle, repeat: state.repeat });
  }

  function setRepeat(mode) {
    state.repeat = ['off', 'all', 'one'].indexOf(mode) >= 0 ? mode : 'off';
    audio.loop = state.repeat === 'one' ? false : false; // 한 곡 반복은 ended에서 처리
    emit('settings', { shuffle: state.shuffle, repeat: state.repeat });
  }

  function setVolume(v) {
    const vol = SONA.clamp(Number(v), 0, 1);
    state.volume = vol;
    state.muted = vol === 0;
    audio.volume = vol;
    audio.muted = false;
    emit('volume', { volume: vol, muted: state.muted });
  }

  function toggleMute() {
    state.muted = !state.muted;
    audio.muted = state.muted;
    emit('volume', { volume: state.volume, muted: state.muted });
  }

  function init() {
    audio.addEventListener('loadedmetadata', () => {
      const t = state.current;
      if (t && (!t.duration || !isFinite(t.duration))) {
        t.duration = isFinite(audio.duration) ? audio.duration : 0;
      }
      if (state.pendingSeek != null) {
        const target = state.pendingSeek;
        state.pendingSeek = null;
        try { audio.currentTime = Math.min(target, audio.duration || target); } catch (e) { /* ignore */ }
      }
      emit('loaded', { track: t, duration: audio.duration });
      updatePosition();
    });

    audio.addEventListener('timeupdate', () => {
      emit('time', audio.currentTime);
      updatePosition();
    });
    audio.addEventListener('durationchange', () => emit('duration', audio.duration));
    audio.addEventListener('play', () => emit('play'));
    audio.addEventListener('pause', () => emit('pause'));
    audio.addEventListener('playing', () => emit('playing'));
    audio.addEventListener('waiting', () => emit('waiting'));
    audio.addEventListener('canplay', () => emit('canplay'));
    audio.addEventListener('ended', () => {
      emit('ended');
      next(true);
    });
    audio.addEventListener('error', () => {
      if (!audio.src) return;
      emit('error', { message: '음원을 재생할 수 없어요. 파일 형식을 확인해 주세요.' });
    });

    audio.volume = state.volume;

    if ('mediaSession' in navigator) {
      const safe = (fn) => (...args) => { try { fn(...args); } catch (e) { /* ignore */ } };
      try {
        navigator.mediaSession.setActionHandler('play', safe(() => play()));
        navigator.mediaSession.setActionHandler('pause', safe(() => pause()));
        navigator.mediaSession.setActionHandler('previoustrack', safe(() => prev()));
        navigator.mediaSession.setActionHandler('nexttrack', safe(() => next(false)));
        navigator.mediaSession.setActionHandler('seekbackward', safe((d) => seek(audio.currentTime - ((d && d.seekOffset) || 10))));
        navigator.mediaSession.setActionHandler('seekforward', safe((d) => seek(audio.currentTime + ((d && d.seekOffset) || 10))));
        navigator.mediaSession.setActionHandler('seekto', safe((d) => { if (d && d.seekTime != null) seek(d.seekTime); }));
      } catch (e) { /* 지원하지 않는 액션 */ }
    }

    return audio;
  }

  SONA.Player = {
    init, on, load, play, pause, toggle, seek, next, prev, setQueue, enqueue, removeFromQueue, replaceCurrent,
    setShuffle, setRepeat, setVolume, toggleMute, indexOf, setIndex,
    setEmbedState, embedEnded, isEmbed,
    get current() { return state.current; },
    get queue() { return state.queue; },
    get index() { return state.index; },
    get shuffle() { return state.shuffle; },
    get repeat() { return state.repeat; },
    get volume() { return state.volume; },
    get muted() { return state.muted; },
    get audio() { return audio; },
    get currentTime() { return isEmbed(state.current) ? state.embedTime : (audio.currentTime || 0); },
    get duration() {
      if (isEmbed(state.current)) return state.embedDuration || (state.current && state.current.duration) || 0;
      return isFinite(audio.duration) ? audio.duration : (state.current && state.current.duration) || 0;
    },
    get paused() { return isEmbed(state.current) ? state.embedPaused : audio.paused; },
    get pendingSeek() { return state.pendingSeek; }
  };
})();
