/* SONA — 화면과 상호작용
   뷰 렌더 · 곡 가져오기 · 플레이리스트 · 클라우드 동기화 · 전체화면 플레이어 */
(function () {
  'use strict';
  const SONA = window.SONA;
  const $ = SONA.$, $$ = SONA.$$;
  const esc = SONA.escapeHTML;
  const fmt = SONA.fmtTime;
  const DB = SONA.DB, Player = SONA.Player, Cloud = SONA.Cloud, Art = SONA.Art, LRC = SONA.LRC;

  const state = {
    view: 'home',
    filter: 'all',
    query: '',
    tracks: [],
    playlists: [],
    playlistId: null,
    current: null,
    media: { audio: null, cover: null, video: null },
    lyrics: [],
    activeLine: -1,
    fullOpen: false,
    fpTab: 'art',
    mediaMode: 'cover',
    cloudNote: '',
    cloudStatus: 'idle', // idle | ok | err | busy
    importing: false,
    settingsDraft: null,
    admin: false,
    likes: new Set()
  };

  const ADMIN_PASSCODE = '6160';

  const el = {};
  const VIEW_META = {
    home: ['지금 듣기', '내 음악을 한곳에서'],
    tracks: ['전체 곡', '모든 음원'],
    local: ['로컬', '이 기기에 저장된 음악'],
    cloud: ['클라우드', 'GitHub 저장소와 동기화된 음악'],
    playlists: ['플레이리스트', '내가 만든 목록'],
    settings: ['설정', 'SONA 환경 설정']
  };

  /* =========================================================== helpers */
  const byId = (id) => state.tracks.find((t) => t.id === id) || null;

  function localTracks() { return state.tracks.filter((t) => t.source !== 'cloud'); }
  function cloudTracks() { return state.tracks.filter((t) => t.source === 'cloud'); }

  function matchesQuery(track, q) {
    if (!q) return true;
    const hay = (track.title + ' ' + track.artist + ' ' + (track.album || '')).toLowerCase();
    return hay.indexOf(q) >= 0;
  }

  function visibleTracks() {
    let list = state.tracks.slice();
    const view = state.view;
    if (view === 'local') list = list.filter((t) => t.source !== 'cloud');
    if (view === 'cloud') list = list.filter((t) => t.source === 'cloud');
    if (state.filter === 'local') list = list.filter((t) => t.source !== 'cloud');
    if (state.filter === 'cloud') list = list.filter((t) => t.source === 'cloud');
    const q = state.query.trim().toLowerCase();
    if (q) list = list.filter((t) => matchesQuery(t, q));
    return list;
  }

  function playlistById(id) { return state.playlists.find((p) => p.id === id) || null; }

  function playlistTracks(pl) {
    if (!pl) return [];
    return pl.trackIds.map(byId).filter(Boolean);
  }

  function currentTheme() {
    return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
  }

  function badgeHTML(track) {
    const out = [];
    out.push(track.source === 'cloud'
      ? '<span class="badge cloud">클라우드</span>'
      : '<span class="badge local">로컬</span>');
    if (track.lrc && track.lrc.trim()) out.push('<span class="badge lrc">가사</span>');
    return out.join('');
  }

  function emptyState(opts) {
    const o = opts || {};
    return `<div class="empty">
      <div class="big-ico"><svg class="ico"><use href="#${o.icon || 'i-folder'}"/></svg></div>
      <h3>${esc(o.title || '아직 곡이 없어요')}</h3>
      <p>${o.desc || '음악 파일을 끌어다 놓거나 아래 버튼으로 불러오면 바로 재생할 수 있어요.'}</p>
      <div class="hero-actions">
        <button class="glass-btn accent" data-act="add-file"><svg class="ico"><use href="#i-plus"/></svg><span>파일 추가</span></button>
        <button class="glass-btn" data-act="add-folder"><svg class="ico"><use href="#i-folder"/></svg><span>폴더 불러오기</span></button>
      </div>
      <p class="hint" style="margin-top:14px">mp3 · m4a · wav · flac · ogg / LRC 가사 / 커버 이미지 / mp4 영상</p>
    </div>`;
  }

  /* =========================================================== render: shell */
  function render(opts) {
    const o = opts || {};
    renderShell();
    renderContent();
    renderNow();
    renderTransport();
    renderQueue();
    renderStorageChip();
    if (o.scroll !== false) el.content.scrollTop = 0;
  }

  function renderShell() {
    const viewKey = state.view === 'playlist' ? 'playlists' : state.view;
    document.body.dataset.view = viewKey;
    $$('.nav-item[data-view]', el.sidebar).forEach((b) => b.classList.toggle('on', b.dataset.view === viewKey));
    $$('.tab', el.tabbar).forEach((b) => b.classList.toggle('on', b.dataset.view === viewKey));

    const counts = { all: state.tracks.length, local: localTracks().length, cloud: cloudTracks().length, playlists: state.playlists.length };
    $$('[data-count]').forEach((n) => { n.textContent = String(counts[n.dataset.count] || 0); });

    const meta = state.view === 'playlist'
      ? ['플레이리스트', (playlistById(state.playlistId) || {}).name || '']
      : (VIEW_META[state.view] || VIEW_META.home);
    el.viewTitle.textContent = state.view === 'home' ? greeting() : meta[0];
    el.viewSub.textContent = state.view === 'playlist' ? meta[1] : meta[1];

    $$('#filterSeg button').forEach((b) => b.classList.toggle('on', b.dataset.filter === state.filter));
    el.searchClear.hidden = !state.query;
    document.title = state.view === 'home' ? 'SONA' : meta[0] + ' · SONA';

    renderSidePlaylists();
  }

  function renderSidePlaylists() {
    const list = state.playlists;
    if (!list.length) {
      el.sidePlaylists.innerHTML = '<p class="side-empty">아직 없어요. + 로 만들어 보세요.</p>';
      return;
    }
    el.sidePlaylists.innerHTML = list.map((p) => `
      <button class="side-pl ${state.view === 'playlist' && state.playlistId === p.id ? 'on' : ''}" data-act="open-playlist" data-id="${p.id}">
        <svg class="ico"><use href="#i-list"/></svg><span>${esc(p.name)}</span>
      </button>`).join('');
  }

  function renderStorageChip() {
    const local = localTracks();
    const cloud = cloudTracks();
    let text = local.length + '곡 · 이 기기';
    if (Cloud.isConnected()) text = local.length + '곡 · 클라우드 ' + cloud.length + '곡';
    el.storageText.textContent = text;
    el.storageChip.title = Cloud.isConnected()
      ? Cloud.cfg().owner + '/' + Cloud.cfg().repo + ' 연결됨'
      : 'GitHub를 연결하면 폰·PC에서 같은 목록을 들을 수 있어요';
  }

  function renderContent() {
    const view = state.view;
    if (view === 'home') el.content.innerHTML = viewHome();
    else if (view === 'playlists') el.content.innerHTML = viewPlaylists();
    else if (view === 'playlist') el.content.innerHTML = viewPlaylistDetail();
    else if (view === 'settings') el.content.innerHTML = viewSettings();
    else el.content.innerHTML = viewTracks();
    hydrateMedia(el.content);
    if (view === 'settings') bindSettingsView();
  }

  /* =========================================================== views */
  function greeting() {
    const h = new Date().getHours();
    if (h < 5) return '늦은 밤이에요';
    if (h < 11) return '좋은 아침이에요';
    if (h < 17) return '좋은 오후예요';
    if (h < 22) return '좋은 저녁이에요';
    return '편안한 밤이에요';
  }

  function coverInner(track) {
    if (!track) return '<svg class="ico"><use href="#i-lyrics"/></svg>';
    if (track.coverUrl) return `<img data-cover-url="${esc(track.coverUrl)}" alt="" loading="lazy">`;
    if (track.coverKey) return `<img data-cover-key="${esc(track.coverKey)}" alt="" loading="lazy">`;
    return '<svg class="ico"><use href="#i-lyrics"/></svg>';
  }

  function quickCardHTML(track) {
    return `<button class="qp-card" data-act="play" data-id="${track.id}" title="${esc(track.title || '')}">
      <span class="qp-cover">${coverInner(track)}</span>
      <span class="qp-text">
        <span class="qp-title">${esc(track.title || '제목 없음')}</span>
        <span class="qp-sub">${esc(track.artist || '알 수 없는 아티스트')}</span>
      </span>
      <span class="qp-play"><svg class="ico"><use href="#i-play"/></svg></span>
    </button>`;
  }

  function squareCardHTML(track) {
    return `<button class="sq-card" data-act="play" data-id="${track.id}">
      <span class="sq-cover">${coverInner(track)}
        ${track.videoKey || track.videoUrl ? '<span class="sq-vmark"><svg class="ico"><use href="#i-video"/></svg></span>' : ''}
        <span class="sq-play"><svg class="ico"><use href="#i-play"/></svg></span>
      </span>
      <span class="sq-title">${esc(track.title || '제목 없음')}</span>
      <span class="sq-sub">${esc(track.artist || '알 수 없는 아티스트')}</span>
    </button>`;
  }

  function viewHome() {
    const all = state.tracks;
    const recent = all.slice().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    const quick = recent.slice(0, 6);
    const squares = recent.slice(0, 12);
    const liked = all.filter((t) => state.likes.has(t.id)).slice(0, 12);
    const pls = state.playlists.slice(0, 8);

    const head = `
      <div class="home-head">
        <div class="hh-text">
          <p class="hh-eyebrow">지금 듣기</p>
          <h2 class="hh-title">${esc(greeting())}</h2>
        </div>
        ${all.length ? `<div class="hh-actions">
          <button class="chip-btn" data-act="add-file"><svg class="ico"><use href="#i-plus"/></svg><span>곡 추가</span></button>
          <button class="chip-btn" data-act="add-folder"><svg class="ico"><use href="#i-folder"/></svg><span>폴더 불러오기</span></button>
        </div>` : ''}
      </div>`;

    if (!all.length) {
      return head + `<div class="home-empty">
        <div class="onboard" data-act="add-folder">
          <span class="ob-art"><svg class="ico"><use href="#i-upload"/></svg></span>
          <h3>여기로 음악을 끌어다 놓으세요</h3>
          <p>음원과 같은 이름의 .lrc 가사, 커버 이미지, mp4 영상을 함께 넣으면 자동으로 짝지어져요.</p>
          <span class="ob-formats">mp3 · m4a · wav · flac · ogg / LRC / JPG · PNG / MP4</span>
          <div class="ob-actions">
            <span class="glass-btn accent" role="button" data-act="add-file"><svg class="ico"><use href="#i-plus"/></svg><span>곡 추가</span></span>
            <span class="glass-btn" role="button" data-act="add-folder"><svg class="ico"><use href="#i-folder"/></svg><span>폴더 불러오기</span></span>
          </div>
        </div>
      </div>`;
    }

    const quickHTML = `<section class="section">
      <div class="section-head"><h3>퀵 픽</h3><button data-act="go-tracks">전체 보기</button></div>
      <div class="quick-grid">${quick.map(quickCardHTML).join('')}</div>
    </section>`;

    const recentHTML = `<section class="section">
      <div class="section-head"><h3>최근 추가된 음악</h3><button data-act="go-tracks">전체 보기</button></div>
      <div class="card-grid">${squares.map(squareCardHTML).join('')}</div>
    </section>`;

    const likedHTML = liked.length ? `<section class="section">
      <div class="section-head"><h3>좋아하는 곡</h3><span class="sh-note">${liked.length}곡</span></div>
      <div class="card-grid">${liked.map(squareCardHTML).join('')}</div>
    </section>` : '';

    const plHTML = `<section class="section">
      <div class="section-head"><h3>플레이리스트</h3><button data-act="go-playlists">모두 보기</button></div>
      <div class="card-grid">${pls.map(plCardHTML).join('')}
        <button class="sq-card is-new" data-act="new-playlist">
          <span class="sq-cover"><svg class="ico"><use href="#i-plus"/></svg></span>
          <span class="sq-title">새 플레이리스트</span>
          <span class="sq-sub">좋아하는 곡을 모아 보세요</span>
        </button>
      </div>
    </section>`;

    return head + quickHTML + recentHTML + likedHTML + plHTML;
  }

  function plCardHTML(pl) {
    const tracks = playlistTracks(pl);
    const cover = tracks.find((t) => t.coverKey || t.coverUrl);
    return `<button class="sq-card pl-card" data-act="open-playlist" data-id="${pl.id}">
      <span class="sq-cover pl-cover">${cover ? `<img data-cover-key="${cover.coverKey || ''}" data-cover-url="${cover.coverUrl || ''}" alt="">` : '<svg class="ico"><use href="#i-list"/></svg>'}
        <span class="sq-play"><svg class="ico"><use href="#i-play"/></svg></span>
      </span>
      <span class="sq-title pl-name">${esc(pl.name)}</span>
      <span class="sq-sub pl-count">${tracks.length}곡</span>
    </button>`;
  }

  function viewTracks() {
    const list = visibleTracks();
    const q = state.query.trim();
    const title = q ? '검색 결과' : (state.view === 'local' ? '로컬 음악' : state.view === 'cloud' ? '클라우드 음악' : '전체 곡');

    if (state.view === 'cloud' && !Cloud.isConnected() && !cloudTracks().length) {
      return `<div class="mini-note"><svg class="ico"><use href="#i-cloud"/></svg><span>아직 클라우드가 연결되지 않았어요. 연결하면 폰과 PC에서 같은 목록으로 들을 수 있어요.</span></div>
        ${emptyState({ title: '클라우드가 비어 있어요', desc: '아직 클라우드에 올린 곡이 없어요. 클라우드 목록은 이 기기의 곡과 함께 여기에 모입니다.', icon: 'i-cloud' })}`;
    }

    if (!list.length) {
      if (q) {
        return `<div class="empty"><div class="big-ico"><svg class="ico"><use href="#i-search"/></svg></div><h3>“${esc(q)}” 검색 결과가 없어요</h3><p>다른 단어로 검색하거나 필터를 전체로 바꿔 보세요.</p></div>`;
      }
      return emptyState({ title: '여기에 곡이 없어요', desc: state.view === 'local' ? '기기에 있는 음악 파일을 불러오면 여기에 쌓여요.' : '음악 파일을 끌어다 놓으면 바로 추가돼요.' });
    }

    const total = list.reduce((acc, t) => acc + (t.duration || 0), 0);
    return `
      <div class="list-head">
        <span class="h-idx">#</span><span></span><span>제목</span><span class="h-album">앨범</span><span class="h-status">상태</span><span class="h-dur">시간</span><span></span>
      </div>
      <div data-list="main">${trackListHTML(list)}</div>
      <p class="hint list-foot">${title} · ${list.length}곡 · ${fmt(total)}</p>`;
  }

  function trackListHTML(list, opts) {
    const o = opts || {};
    if (!list.length) return '';
    return list.map((t, i) => trackRowHTML(t, i, o)).join('');
  }

  function trackRowHTML(track, index, opts) {
    const o = opts || {};
    const isCurrent = state.current && state.current.id === track.id;
    const playing = isCurrent && !Player.paused;
    const cover = coverInner(track);
    return `<div class="track-row ${isCurrent ? 'playing' : ''}" data-act="row" data-id="${track.id}">
      <div class="t-idx">
        <span class="t-num">${index + 1}</span>
        <button class="t-play" data-act="play" data-id="${track.id}" aria-label="재생"><svg class="ico"><use href="#i-play"/></svg></button>
        <div class="eq ${playing ? '' : 'paused'}"><i></i><i></i><i></i></div>
      </div>
      <div class="t-cover">${cover}${track.videoKey || track.videoUrl ? '<span class="t-vmark"><svg class="ico"><use href="#i-video"/></svg></span>' : ''}</div>
      <div class="t-main">
        <div class="t-title">${esc(track.title || '제목 없음')}</div>
        <div class="t-sub">${esc(track.artist || '알 수 없는 아티스트')}</div>
      </div>
      <div class="t-album">${track.album ? esc(track.album) : '<span class="t-dash">—</span>'}</div>
      <div class="t-badges">${badgeHTML(track)}</div>
      <div class="t-dur num">${track.duration ? fmt(track.duration) : '--:--'}</div>
      <button class="t-more" data-act="menu" data-id="${track.id}" aria-label="곡 메뉴"><svg class="ico"><use href="#i-more"/></svg></button>
    </div>`;
  }

  function viewPlaylists() {
    const cards = state.playlists.map((p) => {
      const tracks = playlistTracks(p);
      const cover = tracks.find((t) => t.coverKey || t.coverUrl);
      return `<button class="pl-card" data-act="open-playlist" data-id="${p.id}">
        <div class="pl-cover">${cover ? `<img data-cover-key="${cover.coverKey || ''}" data-cover-url="${cover.coverUrl || ''}" alt="">` : '<svg class="ico"><use href="#i-list"/></svg>'}</div>
        <div class="pl-name">${esc(p.name)}</div>
        <div class="pl-count">${tracks.length}곡</div>
      </button>`;
    }).join('');

    if (!state.playlists.length) {
      return `<div class="empty">
        <div class="big-ico"><svg class="ico"><use href="#i-list"/></svg></div>
        <h3>첫 플레이리스트를 만들어 보세요</h3>
        <p>곡 목록의 ⋯ 메뉴에서 ‘플레이리스트에 추가’로 모을 수 있어요.</p>
        <div class="hero-actions"><button class="glass-btn accent" data-act="new-playlist"><svg class="ico"><use href="#i-plus"/></svg><span>새 플레이리스트</span></button></div>
      </div>`;
    }

    return `<div class="section-head"><h3>내 플레이리스트</h3><button data-act="new-playlist"><svg class="ico" style="width:14px;height:14px;vertical-align:-2px"><use href="#i-plus"/></svg> 새로 만들기</button></div>
      <div class="pl-grid">${cards}</div>`;
  }

  function viewPlaylistDetail() {
    const pl = playlistById(state.playlistId);
    if (!pl) return emptyState({ title: '플레이리스트를 찾을 수 없어요', icon: 'i-list' });
    const tracks = playlistTracks(pl);
    const total = tracks.reduce((a, t) => a + (t.duration || 0), 0);
    const cover = tracks.find((t) => t.coverKey || t.coverUrl);

    return `
      <section class="hero" style="padding:24px 26px">
        <div style="display:flex;gap:20px;align-items:flex-end;flex-wrap:wrap">
          <div style="width:132px;height:132px;border-radius:18px;overflow:hidden;flex:0 0 auto;background:linear-gradient(145deg,rgba(139,123,255,.35),rgba(86,225,198,.18));display:grid;place-items:center;box-shadow:0 18px 40px rgba(0,0,0,.45)">
            ${cover ? `<img data-cover-key="${cover.coverKey || ''}" data-cover-url="${cover.coverUrl || ''}" alt="" style="width:100%;height:100%;object-fit:cover">` : '<svg class="ico" style="width:44px;height:44px;color:rgba(255,255,255,.7)"><use href="#i-list"/></svg>'}
          </div>
          <div style="min-width:0;flex:1">
            <p class="hero-eyebrow">playlist</p>
            <h2 style="font-size:28px;margin:8px 0 6px">${esc(pl.name)}</h2>
            <p>${tracks.length}곡 · ${fmt(total)}</p>
            <div class="hero-actions" style="margin-top:14px">
              <button class="glass-btn accent" data-act="play-playlist" data-id="${pl.id}"><svg class="ico"><use href="#i-play"/></svg><span>재생</span></button>
              <button class="glass-btn" data-act="rename-playlist" data-id="${pl.id}"><svg class="ico"><use href="#i-edit"/></svg><span>이름 변경</span></button>
              <button class="glass-btn" data-act="delete-playlist" data-id="${pl.id}"><svg class="ico"><use href="#i-trash"/></svg><span>삭제</span></button>
            </div>
          </div>
        </div>
      </section>
      ${tracks.length ? `<div class="list-head"><span class="h-idx">#</span><span></span><span>제목</span><span class="h-album">앨범</span><span class="h-status">상태</span><span class="h-dur">시간</span><span></span></div>
        <div data-list="playlist">${tracks.map((t, i) => trackRowHTML(t, i)).join('')}</div>`
        : emptyState({ title: '아직 곡이 없어요', desc: '곡 목록에서 ⋯ → ‘플레이리스트에 추가’로 담을 수 있어요.', icon: 'i-plus' })}`;
  }

  function viewSettings() {
    const cfg = Cloud.cfg();
    const theme = currentTheme();

    return `<div class="settings-grid">
      <section class="card">
        <div class="card-head"><svg class="ico"><use href="#i-sun"/></svg><h3>화면 테마</h3><span class="badge gray">${theme === 'dark' ? '다크' : '라이트'}</span></div>
        <p class="desc">SONA는 로고의 민트·바이올렛 컬러를 그대로 씁니다. 밝은 곳에서는 라이트 모드가 편해요.</p>
        <div class="seg" style="width:fit-content">
          <button data-act="theme" data-theme-value="dark" class="${theme === 'dark' ? 'on' : ''}">다크</button>
          <button data-act="theme" data-theme-value="light" class="${theme === 'light' ? 'on' : ''}">라이트</button>
        </div>
      </section>

      <section class="card">
        <div class="card-head"><svg class="ico"><use href="#i-download"/></svg><h3>앱으로 설치</h3></div>
        <p class="desc">폰에서는 ‘홈 화면에 추가’, 윈도우에서는 GitHub Releases의 설치 파일로 같은 앱을 쓸 수 있어요.</p>
        <div class="kv"><span>버전</span><span>1.1.0</span></div>
        <div class="kv"><span>실행 환경</span><span>${window.SONA_DESKTOP ? '데스크톱 앱' : (window.matchMedia('(display-mode: standalone)').matches ? '설치된 앱(PWA)' : '브라우저')}</span></div>
        <div class="kv"><span>바로가기</span><span>Space 재생 · ←/→ 5초 이동</span></div>
        <div class="card-actions" style="margin-top:14px">
          <a class="btn" href="https://github.com/${esc(cfg.owner)}/${esc(cfg.repo)}/releases" target="_blank" rel="noopener"><svg class="ico"><use href="#i-download"/></svg>Windows 설치 파일</a>
        </div>
      </section>

      <section class="card">
        <div class="card-head"><svg class="ico"><use href="#i-folder"/></svg><h3>데이터</h3></div>
        <p class="desc">음원은 이 기기의 브라우저 저장소(IndexedDB)에만 있어요. 인터넷에 올리지 않습니다.</p>
        <div class="kv"><span>내 기기 곡</span><span>${localTracks().length}곡</span></div>
        <div class="kv"><span>저장 공간</span><span id="usageText">계산 중…</span></div>
        <div class="card-actions" style="margin-top:14px">
          <button class="btn danger" data-act="clear-local">로컬 데이터 비우기</button>
        </div>
      </section>
    </div>`;
  }

  async function bindSettingsView() {
    const usage = await DB.usage();
    const t = $('#usageText');
    if (t) t.textContent = usage.usage ? SONA.formatBytes(usage.usage) + (usage.quota ? ' / ' + SONA.formatBytes(usage.quota) : '') : '—';
  }

  /* =========================================================== now playing */
  async function renderNow() {
    const track = state.current;
    const has = !!track;
    el.npTitle.textContent = has ? track.title : '아직 재생 중인 곡이 없어요';
    el.npArtist.textContent = has ? (track.artist || '알 수 없는 아티스트') : '곡을 선택하면 여기서 가사를 볼 수 있어요';
    el.pbTitle.textContent = has ? track.title : '재생할 곡을 선택하세요';
    el.pbArtist.textContent = has ? (track.artist || '') : 'SONA';
    el.mpTitle.textContent = has ? track.title : '재생할 곡을 선택하세요';
    el.mpArtist.textContent = has ? (track.artist || '') : '';
    el.fpTitle.textContent = has ? track.title : '재생할 곡을 선택하세요';
    el.fpArtist.textContent = has ? (track.artist || '') : '';
    el.fpSource.textContent = has ? (track.source === 'cloud' ? '클라우드' : '로컬') : 'SONA';

    el.miniplayer.hidden = !has;
    el.npLyrics.setAttribute('data-empty', state.lyrics.length ? '0' : '1');

    if (!has) {
      state.media = { audio: null, cover: null, video: null };
      state.lyrics = [];
      [el.npArt, el.pbArtImg, el.mpArtImg, el.fpArt].forEach((img) => { img.removeAttribute('src'); img.classList.remove('on'); });
      el.npBg.classList.add('none');
      el.fpBg.classList.add('none');
      el.npVideo.classList.remove('on');
      el.npMediaToggle.hidden = true;
      el.fpMediaToggle.hidden = true;
      renderLyrics('idle');
      return;
    }

    const media = state.media;
    const cover = media.cover || '';
    [el.npArt, el.fpArt].forEach((img) => {
      if (cover) { img.src = cover; img.classList.add('on'); }
      else { img.removeAttribute('src'); img.classList.remove('on'); }
    });
    [el.pbArtImg, el.mpArtImg].forEach((img) => {
      if (cover) { img.src = cover; img.classList.add('on'); }
      else { img.removeAttribute('src'); img.classList.remove('on'); }
    });

    const hasVideo = !!(media.video);
    el.npMediaToggle.hidden = !hasVideo;
    el.fpMediaToggle.hidden = !hasVideo;
    if (!hasVideo) setMediaMode('cover');

    // 가사
    const parsed = LRC.parse(track.lrc || '');
    state.lyrics = parsed.lines;
    state.activeLine = -1;
    renderLyrics();

    // 앨범 아트 블러 배경
    if (cover) {
      const art = await Art.prepare(cover);
      if (state.current && state.current.id === track.id && art) {
        el.npBg.style.backgroundImage = 'url(' + art.blur + ')';
        el.fpBg.style.backgroundImage = 'url(' + art.blur + ')';
        el.npBg.classList.remove('none');
        el.fpBg.classList.remove('none');
        document.documentElement.style.setProperty('--art-accent', art.accent);
        if (art.accentRgb) document.documentElement.style.setProperty('--art-accent-rgb', art.accentRgb);
      }
    } else {
      el.npBg.classList.add('none');
      el.fpBg.classList.add('none');
    }
  }

  function renderLyrics(mode) {
    if (mode === 'idle') {
      const idle = `<div class="lyrics-empty"><b>곡을 재생해 보세요</b>LRC 가사가 있는 곡은 재생 위치에 맞춰 한 줄씩 떠요. 가사 줄을 누르면 그 위치로 이동해요.</div>`;
      el.npLyrics.innerHTML = idle;
      el.fpLyrics.innerHTML = idle;
      return;
    }
    const lines = state.lyrics;
    const html = lines.length
      ? lines.map((l, i) => `<div class="lyric-line" data-act="lyric" data-time="${l.time}" data-i="${i}">${esc(l.text)}</div>`).join('')
      : `<div class="lyrics-empty"><b>가사가 없어요</b>곡 메뉴에서 ‘수정’을 열어 LRC 가사를 붙여넣으면, 재생 위치에 맞춰 한 줄씩 떠요.</div>`;
    el.npLyrics.innerHTML = html;
    el.fpLyrics.innerHTML = html;
    state.activeLine = -1;
  }

  function updateLyricLine(time) {
    if (!state.lyrics.length) return;
    const idx = LRC.indexAt(state.lyrics, time);
    if (idx === state.activeLine) return;
    state.activeLine = idx;
    [el.npLyrics, el.fpLyrics].forEach((box) => {
      const items = box.querySelectorAll('.lyric-line');
      items.forEach((node, i) => {
        node.classList.toggle('active', i === idx);
        node.classList.toggle('past', idx >= 0 && i < idx);
      });
      const active = items[idx];
      if (active && box.offsetParent !== null) {
        // offsetTop 은 스크롤 컨테이너 기준이 아닐 수 있어 rect 로 계산한다
        const boxRect = box.getBoundingClientRect();
        const lineRect = active.getBoundingClientRect();
        const delta = (lineRect.top - boxRect.top) - box.clientHeight * 0.42 + lineRect.height / 2;
        box.scrollTo({ top: Math.max(0, box.scrollTop + delta), behavior: 'smooth' });
      }
    });
  }

  function setMediaMode(mode) {
    const video = state.media.video;
    const on = mode === 'video' && !!video;
    state.mediaMode = on ? 'video' : 'cover';

    if (on) {
      el.npVideo.src = video;
      el.npVideo.currentTime = Player.currentTime || 0;
      el.npVideo.classList.add('on');
      el.npVideo.play().catch(() => {});
    } else {
      el.npVideo.pause();
      el.npVideo.classList.remove('on');
      el.npVideo.removeAttribute('src');
    }
  }

  /* =========================================================== transport */
  function renderTransport() {
    const playing = !!state.current && !Player.paused;
    document.body.classList.toggle('is-playing', playing);
    const shuffleOn = Player.shuffle;
    const repeat = Player.repeat;
    ['pbShuffle', 'fpShuffle'].forEach((k) => el[k].classList.toggle('on', shuffleOn));
    ['pbRepeat', 'fpRepeat'].forEach((k) => {
      el[k].classList.toggle('on', repeat !== 'off');
      const use = el[k].querySelector('use');
      if (use) use.setAttribute('href', repeat === 'one' ? '#i-repeat-one' : '#i-repeat');
    });
    const vol = Player.muted ? 0 : Player.volume;
    el.pbVolume.value = String(vol);
    const volUse = el.pbVolumeBtn.querySelector('use');
    if (volUse) volUse.setAttribute('href', vol === 0 ? '#i-volume-mute' : '#i-volume');
    paintProgress(Player.currentTime, Player.duration);
    el.fpLyricsToggle.classList.toggle('on', state.fpTab === 'lyrics');
    const liked = !!state.current && state.likes.has(state.current.id);
    [el.pbLike, el.fpLike].forEach((b) => {
      if (!b) return;
      b.classList.toggle('on', liked);
      b.setAttribute('aria-pressed', liked ? 'true' : 'false');
      b.title = liked ? '좋아요 취소' : '좋아요';
    });
  }

  let lastPaint = { cur: -1, dur: -1, pct: -1 };
  function paintProgress(cur, dur, force) {
    const f = force === true;
    const pct = dur > 0 ? SONA.clamp(cur / dur, 0, 1) : 0;
    if (f || Math.abs(pct - lastPaint.pct) > 0.0008) {
      const w = (pct * 100).toFixed(2) + '%';
      [['pbFill', 'pbThumb'], ['fpFill', 'fpThumb']].forEach(([fill, thumb]) => {
        if (!el[fill].parentElement.closest('.bar').classList.contains('dragging')) {
          el[fill].style.width = w;
          el[thumb].style.left = w;
        }
      });
      el.mpLineFill.style.width = w;
      lastPaint.pct = pct;
    }
    if (f || Math.floor(cur) !== Math.floor(lastPaint.cur)) {
      const label = fmt(cur);
      el.pbCur.textContent = label;
      el.fpCur.textContent = label;
      lastPaint.cur = cur;
    }
    if (f || Math.floor(dur) !== Math.floor(lastPaint.dur)) {
      const label = dur ? fmt(dur) : '0:00';
      el.pbDur.textContent = label;
      el.fpDur.textContent = label;
      lastPaint.dur = dur;
    }
    const barNow = String(Math.round(pct * 100));
    el.pbBar.setAttribute('aria-valuenow', barNow);
    el.fpBar.setAttribute('aria-valuenow', barNow);
  }

  function bindBar(bar, fill, thumb) {
    let dragging = false;
    let dragPct = 0;
    const pctFrom = (evt) => {
      const r = bar.getBoundingClientRect();
      return SONA.clamp((evt.clientX - r.left) / Math.max(1, r.width), 0, 1);
    };
    const paint = (p) => {
      fill.style.width = p * 100 + '%';
      thumb.style.left = p * 100 + '%';
    };
    bar.addEventListener('pointerdown', (evt) => {
      if (!state.current) return;
      dragging = true;
      dragPct = pctFrom(evt);
      bar.classList.add('dragging');
      try { bar.setPointerCapture(evt.pointerId); } catch (e) { /* ignore */ }
      paint(dragPct);
      const dur = Player.duration;
      if (dur) { el.pbCur.textContent = fmt(dragPct * dur); el.fpCur.textContent = fmt(dragPct * dur); }
      evt.preventDefault();
    });
    bar.addEventListener('pointermove', (evt) => {
      if (!dragging) return;
      dragPct = pctFrom(evt);
      paint(dragPct);
      const dur = Player.duration;
      if (dur) { el.pbCur.textContent = fmt(dragPct * dur); el.fpCur.textContent = fmt(dragPct * dur); }
    });
    const finish = () => {
      if (!dragging) return;
      dragging = false;
      bar.classList.remove('dragging');
      const dur = Player.duration;
      if (dur) Player.seek(dragPct * dur);
    };
    bar.addEventListener('pointerup', finish);
    bar.addEventListener('pointercancel', finish);
    bar.addEventListener('keydown', (evt) => {
      if (evt.key === 'ArrowRight') { Player.seek(Player.currentTime + 5); evt.preventDefault(); }
      if (evt.key === 'ArrowLeft') { Player.seek(Player.currentTime - 5); evt.preventDefault(); }
    });
  }

  /* =========================================================== queue */
  function renderQueue() {
    const queue = Player.queue;
    if (!queue.length) {
      el.queueList.innerHTML = '<p class="side-empty" style="padding:12px 6px">재생 중인 목록이 없어요.</p>';
      return;
    }
    el.queueList.innerHTML = queue.map((t, i) => `
      <button class="queue-item ${i === Player.index ? 'on' : ''}" data-act="queue-jump" data-index="${i}">
        ${t.coverKey || t.coverUrl
          ? `<img ${t.coverUrl ? `data-cover-url="${esc(t.coverUrl)}"` : `data-cover-key="${esc(t.coverKey)}"`} alt="">`
          : '<span class="q-ph"><svg class="ico"><use href="#i-lyrics"/></svg></span>'}
        <span class="q-meta"><span class="q-title">${esc(t.title || '')}</span><span class="q-sub">${esc(t.artist || '')}</span></span>
        <span class="q-dur num">${t.duration ? fmt(t.duration) : ''}</span>
      </button>`).join('');
    hydrateMedia(el.queueList);
  }

  function openQueue() {
    renderQueue();
    if (window.innerWidth <= 900) {
      openModal(`<div class="modal-head"><div><h3>다음 순서</h3><p>${Player.queue.length}곡</p></div>
        <button class="modal-close" data-act="close-modal"><svg class="ico"><use href="#i-close"/></svg></button></div>
        <div class="queue-list" id="modalQueue" style="max-height:60vh">${el.queueList.innerHTML}</div>`);
      const mq = $('#modalQueue');
      hydrateMedia(mq);
      mq.addEventListener('click', (evt) => {
        const item = evt.target.closest('[data-act="queue-jump"]');
        if (!item) return;
        Player.setIndex(Number(item.dataset.index), true);
        closeModal();
      });
    } else {
      el.npQueue.hidden = false;
    }
  }

  /* =========================================================== media hydrate */
  async function hydrateMedia(root) {
    const nodes = $$('[data-cover-key], [data-cover-url]', root);
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      if (!node || node.tagName !== 'IMG' || node.dataset.hydrated === '1') continue;
      const key = node.getAttribute('data-cover-key');
      const url = node.getAttribute('data-cover-url');
      let src = null;
      if (url) src = url;
      else if (key) src = await SONA.Media.urlForKey(key);
      if (src) {
        node.src = src;
        node.classList.add('on');
        node.dataset.hydrated = '1';
      }
    }
  }

  /* =========================================================== track playing */
  function playFromList(id, customList) {
    const list = customList || (state.view === 'playlist' ? playlistTracks(playlistById(state.playlistId)) : visibleTracks());
    if (!list.length) return;
    const index = list.findIndex((t) => t.id === id);
    if (index < 0) return;
    Player.setQueue(list, index, true);
  }

  function togglePlay() {
    if (!state.current) {
      const list = state.view === 'playlist' ? playlistTracks(playlistById(state.playlistId)) : visibleTracks();
      if (list.length) { Player.setQueue(list, 0, true); return; }
      SONA.toast('먼저 곡을 추가해 주세요');
      return;
    }
    Player.toggle();
  }

  /* =========================================================== import files */
  function readTextSmart(file) {
    return file.arrayBuffer().then((buf) => {
      let text = new TextDecoder('utf-8').decode(buf);
      const bad = (text.match(/\uFFFD/g) || []).length;
      if (bad > Math.max(2, text.length * 0.01)) {
        try {
          const alt = new TextDecoder('euc-kr').decode(buf);
          if ((alt.match(/\uFFFD/g) || []).length < bad) text = alt;
        } catch (e) { /* euc-kr 미지원 */ }
      }
      return text;
    });
  }

  function readDuration(url) {
    return new Promise((resolve) => {
      const a = new Audio();
      let done = false;
      const finish = (v) => {
        if (done) return;
        done = true;
        a.removeAttribute('src');
        resolve(v);
      };
      const timer = setTimeout(() => finish(0), 9000);
      a.preload = 'metadata';
      a.onloadedmetadata = () => { clearTimeout(timer); finish(isFinite(a.duration) ? a.duration : 0); };
      a.onerror = () => { clearTimeout(timer); finish(0); };
      a.src = url;
    });
  }

  async function refreshCurrent() {
    if (!state.current) return;
    const fresh = byId(state.current.id);
    if (!fresh) return;
    Player.replaceCurrent(fresh);
    state.current = fresh;
    state.media = await SONA.Media.resolve(fresh);
    renderNow();
    renderTransport();
  }

  function findTrackByBase(base) {
    const b = base.toLowerCase();
    return state.tracks.find((t) => {
      if (t.source === 'cloud') return false;
      if (!t.fileName) return false;
      return SONA.baseName(t.fileName).toLowerCase() === b;
    }) || state.tracks.find((t) => (t.title || '').toLowerCase() === b);
  }

  async function importFiles(fileList) {
    if (state.importing) { SONA.toast('이미 불러오는 중이에요'); return; }
    const files = Array.from(fileList || []);
    if (!files.length) return;

    const audios = [];
    const lyrics = new Map();
    const images = new Map();
    const videos = new Map();

    files.forEach((file) => {
      const kind = SONA.kindOf(file);
      const base = SONA.baseName(file.name).toLowerCase();
      if (kind === 'audio') audios.push(file);
      else if (kind === 'lrc') lyrics.set(base, file);
      else if (kind === 'image' && !images.has(base)) images.set(base, file);
      else if (kind === 'video') videos.set(base, file);
    });

    state.importing = true;
    try {
      if (!audios.length) {
        let attached = 0;
        for (const [base, file] of lyrics) {
          const track = findTrackByBase(base);
          if (!track) continue;
          track.lrc = await readTextSmart(file);
          await DB.putTrack(track);
          attached++;
        }
        for (const [base, file] of images) {
          const track = findTrackByBase(base);
          if (!track) continue;
          await DB.putBlob(track.coverKey || (track.id + '.cover'), file);
          track.coverKey = track.coverKey || (track.id + '.cover');
          track.coverName = file.name;
          await DB.putTrack(track);
          attached++;
        }
        for (const [base, file] of videos) {
          const track = findTrackByBase(base);
          if (!track) continue;
          const key = track.videoKey || (track.id + '.video');
          await DB.putBlob(key, file);
          track.videoKey = key;
          await DB.putTrack(track);
          attached++;
        }
        state.tracks = await DB.allTracks();
        render();
        await refreshCurrent();
        SONA.toast(attached ? attached + '개 파일을 곡에 붙였어요' : '가사를 붙일 곡을 찾지 못했어요. 같은 파일명의 음악을 먼저 넣어 주세요', 3200);
        return;
      }

      let added = 0;
      let updated = 0;
      const newIds = [];

      for (let i = 0; i < audios.length; i++) {
        const file = audios[i];
        const base = SONA.baseName(file.name).toLowerCase();
        const existing = state.tracks.find((t) => t.source !== 'cloud' && t.fileName === file.name && Math.abs((t.size || 0) - file.size) < 1);

        const id = existing ? existing.id : SONA.uid('tr');
        const track = existing || {
          id,
          source: 'local',
          createdAt: Date.now() + i
        };
        const isFresh = !existing;

        let id3 = { title: '', artist: '', album: '', cover: null, lyrics: '' };
        if (SONA.ext(file.name) === 'mp3') {
          id3 = await SONA.ID3.parseFile(file);
        }

        if (isFresh || !track.title) track.title = id3.title || SONA.cleanTitle(file.name);
        if (isFresh || !track.artist) track.artist = id3.artist || '알 수 없는 아티스트';
        if (isFresh || !track.album) track.album = id3.album || '';
        track.fileName = file.name;
        track.size = file.size;
        track.updatedAt = Date.now();

        // 음원
        const audioKey = track.audioKey || (id + '.audio');
        await DB.putBlob(audioKey, file);
        track.audioKey = audioKey;

        // 가사: 파일 > ID3 내장
        if (lyrics.has(base)) {
          track.lrc = await readTextSmart(lyrics.get(base));
        } else if (!track.lrc && id3.lyrics) {
          track.lrc = id3.lyrics;
        }

        // 커버: 같은 이름 이미지 > ID3 내장
        if (images.has(base)) {
          const img = images.get(base);
          const key = track.coverKey || (id + '.cover');
          await DB.putBlob(key, img);
          track.coverKey = key;
          track.coverName = img.name;
        } else if (!track.coverKey && id3.cover) {
          const key = track.coverKey || (id + '.cover');
          await DB.putBlob(key, id3.cover.blob);
          track.coverKey = key;
          track.coverName = id3.cover.mime === 'image/png' ? 'cover.png' : 'cover.jpg';
        }

        // 영상
        if (videos.has(base)) {
          const key = track.videoKey || (id + '.video');
          await DB.putBlob(key, videos.get(base));
          track.videoKey = key;
        }

        if (!track.duration) {
          const url = await SONA.Media.urlForKey(track.audioKey);
          track.duration = url ? await readDuration(url) : 0;
        }

        await DB.putTrack(track);
        if (existing) updated++; else { added++; newIds.push(track.id); }
      }

      // 현재 플레이리스트를 보고 있었다면 새 곡을 담아 준다
      if (state.view === 'playlist' && newIds.length) {
        const pl = playlistById(state.playlistId);
        if (pl) {
          newIds.forEach((id) => { if (pl.trackIds.indexOf(id) < 0) pl.trackIds.push(id); });
          await DB.putPlaylist(pl);
        }
      }

      state.tracks = await DB.allTracks();
      render();
      await refreshCurrent();
      const bits = [];
      if (added) bits.push(added + '곡 추가');
      if (updated) bits.push(updated + '곡 업데이트');
      SONA.toast(bits.join(' · ') + '했어요', 2600);
    } catch (e) {
      console.error(e);
      SONA.toast('가져오는 중 문제가 생겼어요: ' + (e.message || e), 3600);
    } finally {
      state.importing = false;
      el.fileAny.value = '';
      el.fileFolder.value = '';
    }
  }

  /* =========================================================== modals */
  function openModal(inner) {
    el.modalRoot.innerHTML = `<div class="modal">${inner}</div>`;
    el.modalRoot.hidden = false;
    el.modalRoot.classList.add('on');
    document.body.style.overflow = 'hidden';
  }

  function closeModal() {
    el.modalRoot.classList.remove('on');
    el.modalRoot.hidden = true;
    el.modalRoot.innerHTML = '';
    document.body.style.overflow = '';
  }

  function openTrackEditor(trackOrNull) {
    const t = trackOrNull || {};
    const isNew = !trackOrNull;
    openModal(`
      <div class="modal-head">
        <div><h3>${isNew ? '곡 추가' : '곡 수정'}</h3><p>${isNew ? '음원·가사·커버·영상을 한 번에 등록해요.' : esc(t.fileName || '')}</p></div>
        <button class="modal-close" data-act="close-modal" aria-label="닫기"><svg class="ico"><use href="#i-close"/></svg></button>
      </div>
      <div class="field-row">
        <div class="field"><label for="edTitle">제목</label><input class="input" id="edTitle" value="${esc(t.title || '')}" placeholder="곡 제목"></div>
        <div class="field"><label for="edArtist">아티스트</label><input class="input" id="edArtist" value="${esc(t.artist || '')}" placeholder="아티스트"></div>
      </div>
      <div class="field"><label for="edAlbum">앨범</label><input class="input" id="edAlbum" value="${esc(t.album || '')}" placeholder="앨범 (선택)"></div>
      <div class="field">
        <label for="edLrc">가사 (LRC)</label>
        <textarea class="textarea" id="edLrc" placeholder="[00:12.30] 첫 번째 줄&#10;[00:16.02] 두 번째 줄">${esc(t.lrc || '')}</textarea>
        <p class="hint">타임코드가 없으면 가사만 표시되고, 있으면 재생 위치에 맞춰 한 줄씩 강조돼요.</p>
      </div>
      <div class="field-row">
        <div class="field"><label>커버 이미지</label>
          <div class="file-field"><input class="input" id="edCoverName" value="${esc(t.coverName || '')}" placeholder="기본 커버" readonly><button class="file-pick" data-act="pick-cover">선택</button></div>
          <input type="file" id="edCoverInput" accept="image/*" hidden>
        </div>
        <div class="field"><label>영상 (mp4)</label>
          <div class="file-field"><input class="input" id="edVideoName" value="${esc(t.videoKey ? '등록됨' : '')}" placeholder="없음" readonly><button class="file-pick" data-act="pick-video">선택</button></div>
          <input type="file" id="edVideoInput" accept="video/mp4,video/webm" hidden>
        </div>
      </div>
      <div class="modal-actions">
        ${isNew ? '' : '<button class="btn danger" data-act="delete-track">삭제</button>'}
        <button class="btn" data-act="close-modal">취소</button>
        <button class="btn primary" data-act="save-track" data-id="${t.id || ''}">저장</button>
      </div>`);
    const coverInput = $('#edCoverInput');
    const videoInput = $('#edVideoInput');
    if (coverInput) coverInput.addEventListener('change', () => {
      const f = coverInput.files && coverInput.files[0];
      if (f) $('#edCoverName').value = f.name;
    });
    if (videoInput) videoInput.addEventListener('change', () => {
      const f = videoInput.files && videoInput.files[0];
      if (f) $('#edVideoName').value = f.name;
    });
  }

  async function saveTrackEditor(id) {
    const title = $('#edTitle').value.trim();
    const artist = $('#edArtist').value.trim();
    const album = $('#edAlbum').value.trim();
    const lrc = $('#edLrc').value;
    const coverFile = ($('#edCoverInput').files || [])[0];
    const videoFile = ($('#edVideoInput').files || [])[0];
    const track = byId(id);
    if (!track) { closeModal(); return; }
    track.title = title || track.title || '제목 없음';
    track.artist = artist || '알 수 없는 아티스트';
    track.album = album;
    track.lrc = lrc;
    track.edited = true;
    track.updatedAt = Date.now();
    if (coverFile) {
      const key = track.coverKey || (track.id + '.cover');
      await DB.putBlob(key, coverFile);
      track.coverKey = key;
      track.coverName = coverFile.name;
      SONA.Media.forgetKey(key);
    }
    if (videoFile) {
      const key = track.videoKey || (track.id + '.video');
      await DB.putBlob(key, videoFile);
      track.videoKey = key;
      SONA.Media.forgetKey(key);
    }
    await DB.putTrack(track);
    closeModal();
    if (state.current && state.current.id === track.id) {
      state.current = track;
      state.media = await SONA.Media.resolve(track);
      renderNow();
      renderTransport();
    }
    render();
    SONA.toast('저장했어요');
  }

  async function deleteTrack(id) {
    const track = byId(id);
    if (!track) return;
    const ok = await confirmModal('곡을 삭제할까요?', `‘${track.title}’을(를) 이 기기에서 지웁니다.` + (track.source === 'cloud' ? ' 클라우드에 올라간 파일은 그대로예요.' : ''), '삭제');
    if (!ok) return;
    if (state.current && state.current.id === id) {
      Player.setQueue([], 0, false);
      state.current = null;
      state.media = { audio: null, cover: null, video: null };
      state.lyrics = [];
    }
    for (const key of [track.audioKey, track.coverKey, track.videoKey]) {
      if (key) {
        await DB.deleteBlob(key);
        SONA.Media.forgetKey(key);
      }
    }
    await DB.deleteTrack(id);
    state.playlists.forEach((pl) => {
      const i = pl.trackIds.indexOf(id);
      if (i >= 0) { pl.trackIds.splice(i, 1); DB.putPlaylist(pl); }
    });
    state.tracks = state.tracks.filter((t) => t.id !== id);
    render();
    SONA.toast('삭제했어요');
  }

  function confirmModal(title, desc, okLabel) {
    return new Promise((resolve) => {
      openModal(`
        <div class="modal-head"><div><h3>${esc(title)}</h3><p>${esc(desc)}</p></div>
          <button class="modal-close" data-act="close-modal"><svg class="ico"><use href="#i-close"/></svg></button></div>
        <div class="modal-actions">
          <button class="btn" data-act="close-modal">취소</button>
          <button class="btn danger" data-act="confirm-ok">${esc(okLabel || '확인')}</button>
        </div>`);
      const handler = (evt) => {
        const act = evt.target.closest('[data-act]');
        if (!act) return;
        if (act.dataset.act === 'confirm-ok') { cleanup(); closeModal(); resolve(true); }
        else if (act.dataset.act === 'close-modal') { cleanup(); resolve(false); }
      };
      const backdrop = (evt) => { if (evt.target === el.modalRoot) { cleanup(); resolve(false); } };
      function cleanup() {
        el.modalRoot.removeEventListener('click', handler);
        el.modalRoot.removeEventListener('click', backdrop);
      }
      el.modalRoot.addEventListener('click', handler);
      el.modalRoot.addEventListener('click', backdrop);
    });
  }

  function promptPlaylist(trackId) {
    const pls = state.playlists;
    openModal(`
      <div class="modal-head"><div><h3>플레이리스트에 추가</h3><p>담을 목록을 고르세요.</p></div>
        <button class="modal-close" data-act="close-modal"><svg class="ico"><use href="#i-close"/></svg></button></div>
      <div class="queue-list" style="max-height:46vh">
        ${pls.map((p) => `<button class="queue-item" data-act="add-to-playlist" data-pl="${p.id}" data-id="${trackId}">
          <span class="q-ph"><svg class="ico"><use href="#i-list"/></svg></span>
          <span class="q-meta"><span class="q-title">${esc(p.name)}</span><span class="q-sub">${p.trackIds.length}곡</span></span>
        </button>`).join('') || '<p class="side-empty">아직 플레이리스트가 없어요. 아래에서 새로 만드세요.</p>'}
      </div>
      <div class="modal-actions"><button class="btn primary" data-act="new-playlist" data-id="${trackId}"><svg class="ico"><use href="#i-plus"/></svg>새 플레이리스트</button></div>`);
  }

  function promptNewPlaylist(trackId) {
    openModal(`
      <div class="modal-head"><div><h3>새 플레이리스트</h3><p>이름을 정해 주세요.</p></div>
        <button class="modal-close" data-act="close-modal"><svg class="ico"><use href="#i-close"/></svg></button></div>
      <div class="field"><label for="plName">이름</label><input class="input" id="plName" placeholder="예: 밤 드라이브" maxlength="60"></div>
      <div class="modal-actions"><button class="btn" data-act="close-modal">취소</button>
        <button class="btn primary" data-act="create-playlist" data-id="${trackId || ''}">만들기</button></div>`);
    setTimeout(() => { const i = $('#plName'); if (i) i.focus(); }, 60);
  }

  /* =========================================================== context menu */
  function openMenu(trackId, x, y) {
    const track = byId(trackId);
    if (!track) return;
    const isCloud = track.source === 'cloud';
    const inPlaylist = state.view === 'playlist' && (() => {
      const pl = playlistById(state.playlistId);
      return !!(pl && pl.trackIds.indexOf(track.id) >= 0);
    })();
    const menu = el.contextMenu;
    menu.innerHTML = `
      <div class="cm-label">${esc(track.title)}</div>
      <button class="cm-item" data-act="play" data-id="${track.id}"><svg class="ico"><use href="#i-play"/></svg>재생</button>
      <button class="cm-item" data-act="play-next" data-id="${track.id}"><svg class="ico"><use href="#i-queue"/></svg>다음에 재생</button>
      <button class="cm-item" data-act="add-pl" data-id="${track.id}"><svg class="ico"><use href="#i-plus"/></svg>플레이리스트에 추가</button>
      ${inPlaylist ? `<button class="cm-item" data-act="remove-from-playlist" data-id="${track.id}"><svg class="ico"><use href="#i-list"/></svg>이 플레이리스트에서 빼기</button>` : ''}
      <div class="cm-sep"></div>
      <button class="cm-item" data-act="edit" data-id="${track.id}"><svg class="ico"><use href="#i-edit"/></svg>곡 정보 수정</button>
      ${state.admin ? (isCloud
        ? `<button class="cm-item" data-act="cloud-remove" data-id="${track.id}"><svg class="ico"><use href="#i-cloud"/></svg>클라우드에서 삭제</button>`
        : `<button class="cm-item" data-act="cloud-push" data-id="${track.id}"><svg class="ico"><use href="#i-upload"/></svg>클라우드로 올리기</button>`) : ''}
      <div class="cm-sep"></div>
      <button class="cm-item danger" data-act="delete" data-id="${track.id}"><svg class="ico"><use href="#i-trash"/></svg>삭제</button>`;
    menu.hidden = false;
    const rect = menu.getBoundingClientRect();
    const left = Math.min(x, window.innerWidth - rect.width - 12);
    const top = Math.min(y, window.innerHeight - rect.height - 12);
    menu.style.left = Math.max(8, left) + 'px';
    menu.style.top = Math.max(8, top) + 'px';
  }

  function closeMenu() {
    el.contextMenu.hidden = true;
  }

  /* =========================================================== cloud actions */
  function readCloudForm() {
    const owner = ($('#cloudOwner') || {}).value;
    const repo = ($('#cloudRepo') || {}).value;
    const token = ($('#cloudToken') || {}).value;
    const patch = {};
    if (owner) patch.owner = owner;
    if (repo) patch.repo = repo;
    if (token) patch.token = token;
    Cloud.saveCreds(patch);
    return Cloud.cfg();
  }

  async function cloudTest() {
    readCloudForm();
    state.cloudStatus = 'busy';
    state.cloudNote = 'GitHub에 확인 중…';
    renderContent();
    bindSettingsView();
    try {
      const info = await Cloud.test();
      state.cloudStatus = 'ok';
      state.cloudNote = (info.repo || '') + ' 연결 확인됨';
      SONA.toast('GitHub 연결됨: ' + info.repo);
    } catch (e) {
      state.cloudStatus = 'err';
      state.cloudNote = e.message || '연결 실패';
      SONA.toast('연결 실패: ' + (e.message || e), 3600);
    }
    render();
  }

  async function cloudPull(silent) {
    readCloudForm();
    state.cloudStatus = 'busy';
    state.cloudNote = '클라우드 목록 불러오는 중…';
    renderContent();
    try {
      const remote = await Cloud.pull();
      const locals = state.tracks.filter((t) => t.source !== 'cloud');
      const previous = cloudTracks();
      for (const t of previous) await DB.deleteTrack(t.id);
      for (const t of remote) await DB.putTrack(t);
      state.tracks = locals.concat(remote);
      state.cloudStatus = 'ok';
      state.cloudNote = remote.length + '곡 동기화됨';
      render();
      if (!silent) SONA.toast(remote.length + '곡을 클라우드에서 불러왔어요');
    } catch (e) {
      state.cloudStatus = 'err';
      state.cloudNote = e.message || '불러오기 실패';
      render();
      SONA.toast('클라우드 오류: ' + (e.message || e), 3600);
    }
  }

  async function cloudPushAll() {
    readCloudForm();
    const targets = localTracks().filter((t) => !t.cloudId);
    if (!targets.length) { SONA.toast('올릴 로컬 곡이 없어요'); return; }
    state.cloudStatus = 'busy';
    let done = 0;
    let failed = 0;
    for (const track of targets) {
      const blob = await DB.getBlob(track.audioKey);
      if (blob && blob.size > Cloud.MAX_BYTES) {
        failed++;
        SONA.toast('60MB가 넘어 건너뜀: ' + track.title, 2600);
        continue;
      }
      try {
        const saved = await Cloud.pushTrack(track, (msg, pct) => {
          state.cloudNote = track.title + ' — ' + msg;
          const box = $('#cloudProgress');
          if (box) box.textContent = state.cloudNote + ' (' + done + '/' + targets.length + ')';
        });
        track.cloudId = saved.cloudId;
        track.path = saved.path;
        track.coverPath = saved.coverPath;
        track.videoPath = saved.videoPath;
        await DB.putTrack(track);
        done++;
      } catch (e) {
        failed++;
        SONA.toast('업로드 실패: ' + track.title + ' — ' + (e.message || e), 3600);
      }
    }
    state.cloudStatus = failed ? 'err' : 'ok';
    state.cloudNote = done + '곡 올림' + (failed ? ' · ' + failed + '곡 실패' : '');
    render();
    SONA.toast(done + '곡을 클라우드에 올렸어요' + (failed ? ' (' + failed + '곡 실패)' : ''));
  }

  async function cloudPushOne(trackId) {
    const track = byId(trackId);
    if (!track) return;
    const blob = await DB.getBlob(track.audioKey);
    if (blob && blob.size > Cloud.MAX_BYTES) {
      SONA.toast('60MB가 넘는 파일은 올릴 수 없어요 (' + SONA.formatBytes(blob.size) + ')', 3200);
      return;
    }
    SONA.toast('클라우드에 올리는 중…', 8000);
    try {
      const saved = await Cloud.pushTrack(track);
      track.cloudId = saved.cloudId;
      track.path = saved.path;
      track.coverPath = saved.coverPath;
      track.videoPath = saved.videoPath;
      await DB.putTrack(track);
      render();
      SONA.toast('클라우드에 올렸어요 · 폰에서도 들을 수 있어요');
    } catch (e) {
      SONA.toast('업로드 실패: ' + (e.message || e), 3600);
    }
  }

  async function cloudRemove(trackId) {
    const track = byId(trackId);
    if (!track) return;
    const ok = await confirmModal('클라우드에서 삭제할까요?', '저장소에서 이 곡의 파일과 목록 항목을 지웁니다. 이 기기의 로컬 곡은 남아 있어요.', '삭제');
    if (!ok) return;
    try {
      await Cloud.remove(track);
      await DB.deleteTrack(track.id);
      state.tracks = state.tracks.filter((t) => t.id !== track.id);
      render();
      SONA.toast('클라우드에서 삭제했어요');
    } catch (e) {
      SONA.toast('삭제 실패: ' + (e.message || e), 3200);
    }
  }

  /* =========================================================== playlists */
  async function createPlaylist(name, trackId) {
    const pl = { id: SONA.uid('pl'), name: name || '새 플레이리스트', trackIds: [], createdAt: Date.now() };
    if (trackId && byId(trackId)) pl.trackIds.push(trackId);
    state.playlists.push(pl);
    await DB.putPlaylist(pl);
    closeModal();
    render();
    SONA.toast('플레이리스트를 만들었어요');
    return pl;
  }

  async function removeFromPlaylist(trackId) {
    const pl = playlistById(state.playlistId);
    if (!pl) return;
    const i = pl.trackIds.indexOf(trackId);
    if (i < 0) return;
    pl.trackIds.splice(i, 1);
    await DB.putPlaylist(pl);
    render();
    SONA.toast('플레이리스트에서 뺐어요');
  }

  async function addToPlaylist(plId, trackId) {
    const pl = playlistById(plId);
    if (!pl || !byId(trackId)) return;
    if (pl.trackIds.indexOf(trackId) >= 0) { SONA.toast('이미 담겨 있어요'); closeModal(); return; }
    pl.trackIds.push(trackId);
    await DB.putPlaylist(pl);
    closeModal();
    render();
    SONA.toast('‘' + pl.name + '’에 담았어요');
  }

  /* =========================================================== theme */
  function setTheme(theme) {
    const t = theme === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', t);
    SONA.safeStorage.set('sona.theme', t);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', t === 'light' ? '#eef1f6' : '#07090c');
    if (state.view === 'settings') renderContent();
  }

  /* =========================================================== full player */
  function openFull() {
    if (!state.current) { SONA.toast('재생 중인 곡이 없어요'); return; }
    state.fullOpen = true;
    el.fullplayer.classList.add('open');
    el.fullplayer.setAttribute('aria-hidden', 'false');
    renderTransport();
  }

  function closeFull() {
    state.fullOpen = false;
    el.fullplayer.classList.remove('open');
    el.fullplayer.setAttribute('aria-hidden', 'true');
    el.fullplayer.classList.remove('lyrics');
    state.fpTab = 'art';
  }

  function toggleFpLyrics() {
    state.fpTab = state.fpTab === 'lyrics' ? 'art' : 'lyrics';
    el.fullplayer.classList.toggle('lyrics', state.fpTab === 'lyrics');
    renderTransport();
    if (state.fpTab === 'lyrics') setTimeout(() => updateLyricLine(effectiveTime()), 60);
  }

  function effectiveTime() {
    return Player.pendingSeek != null ? Player.pendingSeek : Player.currentTime;
  }

  /* =========================================================== 좋아요 */
  function saveLikes() {
    SONA.safeStorage.set('sona.likes', JSON.stringify(Array.from(state.likes)));
  }

  function toggleLike(id) {
    if (!id) return;
    const on = state.likes.has(id);
    if (on) state.likes.delete(id); else state.likes.add(id);
    saveLikes();
    renderTransport();
    if (state.view === 'home') renderContent();
    SONA.toast(on ? '좋아요를 취소했어요' : '좋아하는 곡에 담았어요', 1800);
  }

  /* =========================================================== 관리자 게이트 */
  function openGate() {
    if (state.admin) { SONA.Admin.open(); return; }
    el.adminGate.hidden = false;
    el.adminGate.classList.add('on');
    el.adminPass.value = '';
    el.adminPassErr.hidden = true;
    el.adminGate.querySelector('.gate-card').classList.remove('is-bad');
    setTimeout(() => { try { el.adminPass.focus({ preventScroll: true }); } catch (e) { el.adminPass.focus(); } }, 70);
  }

  function closeGate() {
    el.adminGate.classList.remove('on');
    el.adminGate.hidden = true;
    state.taps = 0;
  }

  function tryGate(evt) {
    if (evt) evt.preventDefault();
    const value = (el.adminPass.value || '').trim();
    if (value === ADMIN_PASSCODE) {
      closeGate();
      unlockAdmin();
      return;
    }
    el.adminPass.value = '';
    el.adminPassErr.hidden = false;
    const card = el.adminGate.querySelector('.gate-card');
    if (card) { card.classList.remove('is-bad'); void card.offsetWidth; card.classList.add('is-bad'); }
    try { el.adminPass.focus({ preventScroll: true }); } catch (e) { el.adminPass.focus(); }
  }

  function unlockAdmin() {
    state.admin = true;
    state.taps = 0;
    document.body.classList.add('admin-on');
    SONA.Admin.open();
  }

  function lockAdmin() {
    state.admin = false;
    document.body.classList.remove('admin-on');
    SONA.Admin.close();
    render();
    SONA.toast('관리자 모드를 잠갔어요', 1800);
  }

  /* 로고 3회 터치(1.5초 안) → 관리자 비밀번호 */
  let tapCount = 0;
  let tapTimer = 0;
  function registerBrandTap() {
    tapCount += 1;
    clearTimeout(tapTimer);
    if (tapCount >= 3) {
      tapCount = 0;
      openGate();
      return;
    }
    tapTimer = setTimeout(() => { tapCount = 0; }, 1500);
  }

  /* =========================================================== events */
  function bindEvents() {
    // content delegation
    el.content.addEventListener('click', (evt) => {
      const btn = evt.target.closest('[data-act]');
      if (!btn) return;
      const act = btn.dataset.act;
      const id = btn.dataset.id;
      switch (act) {
        case 'add-file': el.fileAny.click(); break;
        case 'add-folder': el.fileFolder.click(); break;
        case 'row':
        case 'play':
          evt.preventDefault();
          playFromList(id);
          break;
        case 'menu': {
          evt.stopPropagation();
          const r = btn.getBoundingClientRect();
          openMenu(id, r.right - 210, r.bottom + 6);
          break;
        }
        case 'go-tracks': setView('tracks'); break;
        case 'go-local': setView('local'); break;
        case 'go-cloud': setView('cloud'); break;
        case 'go-playlists': setView('playlists'); break;
        case 'new-playlist': promptNewPlaylist(); break;
        case 'open-playlist': setView('playlist', { playlistId: btn.dataset.id }); break;
        case 'play-playlist': {
          const pl = playlistById(btn.dataset.id);
          const list = playlistTracks(pl);
          if (list.length) Player.setQueue(list, 0, true);
          break;
        }
        case 'rename-playlist': {
          const pl = playlistById(btn.dataset.id);
          if (!pl) break;
          openModal(`<div class="modal-head"><div><h3>이름 변경</h3></div>
            <button class="modal-close" data-act="close-modal"><svg class="ico"><use href="#i-close"/></svg></button></div>
            <div class="field"><label for="plName">이름</label><input class="input" id="plName" value="${esc(pl.name)}" maxlength="60"></div>
            <div class="modal-actions"><button class="btn" data-act="close-modal">취소</button>
            <button class="btn primary" data-act="save-playlist-name" data-id="${pl.id}">저장</button></div>`);
          break;
        }
        case 'save-playlist-name': {
          const pl = playlistById(id);
          if (pl) {
            pl.name = ($('#plName').value || '').trim() || pl.name;
            DB.putPlaylist(pl);
            closeModal();
            render();
            SONA.toast('이름을 바꿨어요');
          }
          break;
        }
        case 'delete-playlist': {
          const pl = playlistById(id);
          if (!pl) break;
          confirmModal('플레이리스트를 삭제할까요?', '곡 자체는 지워지지 않아요.', '삭제').then(async (ok) => {
            if (!ok) return;
            await DB.deletePlaylist(id);
            state.playlists = state.playlists.filter((p) => p.id !== id);
            if (state.view === 'playlist') setView('playlists');
            else render();
            SONA.toast('삭제했어요');
          });
          break;
        }
        case 'shuffle-all': {
          const list = visibleTracks();
          if (!list.length) break;
          const shuffled = list.slice().sort(() => Math.random() - 0.5);
          Player.setShuffle(true);
          Player.setQueue(shuffled, 0, true);
          break;
        }
        case 'theme': setTheme(btn.dataset.themeValue); break;
        case 'cloud-save': {
          readCloudForm();
          state.cloudStatus = 'ok';
          state.cloudNote = '저장했어요';
          render();
          SONA.toast('클라우드 설정을 저장했어요');
          break;
        }
        case 'cloud-test': cloudTest(); break;
        case 'cloud-pull': cloudPull(); break;
        case 'cloud-push-all': cloudPushAll(); break;
        case 'clear-local':
          confirmModal('로컬 데이터를 비울까요?', '이 기기에 저장된 음원·커버·플레이리스트가 모두 지워집니다. 클라우드에 올린 곡은 다시 불러올 수 있어요.', '비우기').then(async (ok) => {
            if (!ok) return;
            Player.setQueue([], 0, false);
            state.current = null;
            state.media = { audio: null, cover: null, video: null };
            state.lyrics = [];
            await DB.clearAll();
            state.tracks = [];
            state.playlists = [];
            render();
            SONA.toast('로컬 데이터를 비웠어요');
          });
          break;
        default: break;
      }
    });

    // sidebar / tab nav
    const navHandler = (evt) => {
      const b = evt.target.closest('[data-view]');
      if (!b) return;
      setView(b.dataset.view);
    };
    el.sidebar.addEventListener('click', navHandler);
    el.tabbar.addEventListener('click', navHandler);

    // side playlist click
    el.sidebar.addEventListener('click', (evt) => {
      const b = evt.target.closest('[data-act="open-playlist"]');
      if (!b) return;
      setView('playlist', { playlistId: b.dataset.id });
    });

    // search
    el.search.addEventListener('input', SONA.debounce(() => {
      state.query = el.search.value;
      el.searchClear.hidden = !state.query;
      if (['tracks', 'local', 'cloud'].indexOf(state.view) < 0) setView('tracks', { keepQuery: true });
      else renderContent();
    }, 140));
    el.searchClear.addEventListener('click', () => {
      el.search.value = '';
      state.query = '';
      el.searchClear.hidden = true;
      render();
    });
    el.search.addEventListener('keydown', (evt) => {
      if (evt.key === 'Escape') { el.search.value = ''; state.query = ''; render(); el.search.blur(); }
    });

    // filter
    $('#filterSeg').addEventListener('click', (evt) => {
      const b = evt.target.closest('[data-filter]');
      if (!b) return;
      state.filter = b.dataset.filter;
      render();
    });

    el.btnAdd.addEventListener('click', () => el.fileAny.click());
    el.btnTheme.addEventListener('click', () => setTheme(currentTheme() === 'dark' ? 'light' : 'dark'));
    el.btnSettings.addEventListener('click', () => setView('settings'));

    // 좋아요
    el.pbLike.addEventListener('click', () => { if (state.current) toggleLike(state.current.id); else SONA.toast('재생 중인 곡이 없어요'); });
    el.fpLike.addEventListener('click', () => { if (state.current) toggleLike(state.current.id); else SONA.toast('재생 중인 곡이 없어요'); });

    // 관리자: 로고 3회 터치 → 비밀번호 (한 번 누르면 홈으로)
    [el.brandHome, el.tbBrand].forEach((node) => {
      if (!node) return;
      node.addEventListener('click', () => {
        if (state.view !== 'home') setView('home');
        registerBrandTap();
      });
    });
    el.adminGateForm.addEventListener('submit', tryGate);
    el.adminGateCancel.addEventListener('click', closeGate);
    el.adminPass.addEventListener('input', () => {
      el.adminPass.value = el.adminPass.value.replace(/\D/g, '').slice(0, 4);
      el.adminPassErr.hidden = true;
      if (el.adminPass.value.length === 4) setTimeout(() => tryGate(), 80);
    });
    el.adminGate.addEventListener('click', (evt) => { if (evt.target === el.adminGate) closeGate(); });

    el.fileAny.addEventListener('change', () => importFiles(el.fileAny.files));
    el.fileFolder.addEventListener('change', () => importFiles(el.fileFolder.files));

    // transport
    el.pbPlay.addEventListener('click', togglePlay);
    el.fpPlay.addEventListener('click', togglePlay);
    el.mpPlay.addEventListener('click', (e) => { e.stopPropagation(); togglePlay(); });
    el.pbNext.addEventListener('click', () => Player.next(false));
    el.fpNext.addEventListener('click', () => Player.next(false));
    el.mpNext.addEventListener('click', (e) => { e.stopPropagation(); Player.next(false); });
    el.pbPrev.addEventListener('click', () => Player.prev());
    el.fpPrev.addEventListener('click', () => Player.prev());
    el.pbShuffle.addEventListener('click', () => Player.setShuffle(!Player.shuffle));
    el.fpShuffle.addEventListener('click', () => Player.setShuffle(!Player.shuffle));
    el.pbRepeat.addEventListener('click', cycleRepeat);
    el.fpRepeat.addEventListener('click', cycleRepeat);
    el.pbVolumeBtn.addEventListener('click', () => Player.toggleMute());
    el.pbVolume.addEventListener('input', () => Player.setVolume(Number(el.pbVolume.value)));
    el.pbQueueBtn.addEventListener('click', openQueue);
    el.fpQueueBtn.addEventListener('click', openQueue);
    $('#queueClose').addEventListener('click', () => { el.npQueue.hidden = true; });
    el.npQueueBtn.addEventListener('click', openQueue);
    el.pbExpand.addEventListener('click', openFull);
    el.pbArt.addEventListener('click', openFull);
    el.pbLyricsBtn.addEventListener('click', () => { openFull(); if (!state.fpTab || state.fpTab === 'art') toggleFpLyrics(); });
    el.mpOpen.addEventListener('click', openFull);
    el.miniplayer.addEventListener('click', (e) => { if (!e.target.closest('.mp-btn')) openFull(); });
    el.fpClose.addEventListener('click', closeFull);
    el.fpLyricsToggle.addEventListener('click', toggleFpLyrics);
    el.fpInfoBtn.addEventListener('click', () => { if (state.current) openTrackEditor(state.current); });
    el.fpMore.addEventListener('click', () => {
      if (!state.current) return;
      const r = el.fpMore.getBoundingClientRect();
      openMenu(state.current.id, r.right - 210, r.bottom + 8);
    });
    el.npMediaToggle.addEventListener('click', () => setMediaMode(state.mediaMode === 'video' ? 'cover' : 'video'));
    el.fpMediaToggle.addEventListener('click', () => setMediaMode(state.mediaMode === 'video' ? 'cover' : 'video'));

    bindBar(el.pbBar, el.pbFill, el.pbThumb);
    bindBar(el.fpBar, el.fpFill, el.fpThumb);

    // lyrics seek
    const lyricClick = (evt) => {
      const line = evt.target.closest('.lyric-line');
      if (!line) return;
      Player.seek(Number(line.dataset.time) || 0);
      if (Player.paused) Player.play();
    };
    el.npLyrics.addEventListener('click', lyricClick);
    el.fpLyrics.addEventListener('click', lyricClick);

    // queue list (desktop panel)
    el.queueList.addEventListener('click', (evt) => {
      const item = evt.target.closest('[data-act="queue-jump"]');
      if (!item) return;
      Player.setIndex(Number(item.dataset.index), true);
    });

    // modal
    el.modalRoot.addEventListener('click', (evt) => {
      if (evt.target === el.modalRoot) { closeModal(); return; }
      const btn = evt.target.closest('[data-act]');
      if (!btn) return;
      const act = btn.dataset.act;
      if (act === 'close-modal') closeModal();
      else if (act === 'pick-cover') $('#edCoverInput').click();
      else if (act === 'pick-video') $('#edVideoInput').click();
      else if (act === 'save-track') saveTrackEditor(btn.dataset.id || (state.current && state.current.id) || '');
      else if (act === 'delete-track') deleteTrack(btn.dataset.id || (state.current && state.current.id) || '');
      else if (act === 'create-playlist') {
        const name = ($('#plName').value || '').trim();
        if (!name) { SONA.toast('이름을 입력해 주세요'); return; }
        createPlaylist(name, btn.dataset.id || '');
      } else if (act === 'add-to-playlist') addToPlaylist(btn.dataset.pl, btn.dataset.id);
      else if (act === 'new-playlist') promptNewPlaylist(btn.dataset.id || '');
    });

    // context menu
    el.contextMenu.addEventListener('click', async (evt) => {
      const btn = evt.target.closest('[data-act]');
      if (!btn) return;
      const act = btn.dataset.act;
      const id = btn.dataset.id;
      closeMenu();
      if (act === 'play') playFromList(id, state.tracks.slice());
      else if (act === 'play-next') {
        const t = byId(id);
        if (t) { Player.enqueue(t, 'next'); SONA.toast('다음 곡으로 넣었어요'); }
      } else if (act === 'add-pl') promptPlaylist(id);
      else if (act === 'remove-from-playlist') removeFromPlaylist(id);
      else if (act === 'edit') openTrackEditor(byId(id));
      else if (act === 'delete') deleteTrack(id);
      else if (act === 'cloud-push') cloudPushOne(id);
      else if (act === 'cloud-remove') cloudRemove(id);
    });

    document.addEventListener('click', (evt) => {
      if (!el.contextMenu.hidden && !evt.target.closest('#contextMenu')) closeMenu();
    });
    document.addEventListener('scroll', closeMenu, true);

    // keyboard
    document.addEventListener('keydown', (evt) => {
      const tag = (evt.target.tagName || '').toLowerCase();
      const typing = tag === 'input' || tag === 'textarea' || evt.target.isContentEditable;
      if (evt.key === 'Escape') {
        if (!el.adminGate.hidden) closeGate();
        else if (state.admin && SONA.Admin.isOpen()) SONA.Admin.close();
        else if (!el.modalRoot.hidden) closeModal();
        else if (!el.contextMenu.hidden) closeMenu();
        else if (state.fullOpen) closeFull();
        else if (!el.npQueue.hidden) el.npQueue.hidden = true;
        return;
      }
      if (typing) return;
      if (evt.code === 'Space') { evt.preventDefault(); togglePlay(); }
      else if (evt.key === 'ArrowRight' && evt.shiftKey) { evt.preventDefault(); Player.next(false); }
      else if (evt.key === 'ArrowLeft' && evt.shiftKey) { evt.preventDefault(); Player.prev(); }
      else if (evt.key === 'ArrowRight') { evt.preventDefault(); Player.seek(Player.currentTime + 5); }
      else if (evt.key === 'ArrowLeft') { evt.preventDefault(); Player.seek(Player.currentTime - 5); }
      else if (evt.key.toLowerCase() === 'm') { Player.toggleMute(); }
    });

    // drag & drop
    let dragDepth = 0;
    window.addEventListener('dragenter', (evt) => {
      if (!evt.dataTransfer || Array.from(evt.dataTransfer.types || []).indexOf('Files') < 0) return;
      dragDepth++;
      el.dropzone.classList.add('on');
    });
    window.addEventListener('dragover', (evt) => {
      if (evt.dataTransfer) evt.dataTransfer.dropEffect = 'copy';
      evt.preventDefault();
    });
    window.addEventListener('dragleave', () => {
      dragDepth = Math.max(0, dragDepth - 1);
      if (!dragDepth) el.dropzone.classList.remove('on');
    });
    window.addEventListener('drop', (evt) => {
      evt.preventDefault();
      dragDepth = 0;
      el.dropzone.classList.remove('on');
      if (evt.dataTransfer && evt.dataTransfer.files) importFiles(evt.dataTransfer.files);
    });

    // player events
    Player.on('track', onTrackChange);
    Player.on('media', (media) => {
      state.media = media || state.media;
      if (state.media.video && state.mediaMode === 'video') setMediaMode('video');
    });
    Player.on('play', () => {
      renderTransport();
      if (state.mediaMode === 'video' && state.media.video) el.npVideo.play().catch(() => {});
    });
    Player.on('pause', () => {
      renderTransport();
      el.npVideo.pause();
    });
    Player.on('time', (t) => {
      updateLyricLine(t);
      if (state.mediaMode === 'video' && state.media.video && Math.abs(el.npVideo.currentTime - t) > 0.6) {
        el.npVideo.currentTime = t;
      }
    });
    Player.on('loaded', async (payload) => {
      if (payload && payload.track) {
        el.pbDur.textContent = fmt(payload.duration || 0);
        el.fpDur.textContent = fmt(payload.duration || 0);
        if (!payload.track.duration && payload.duration) {
          payload.track.duration = payload.duration;
          await DB.putTrack(payload.track);
          renderContent();
        }
      }
    });
    Player.on('error', (e) => SONA.toast(e.message || '재생 오류', 3200));
    Player.on('blocked', () => SONA.toast('재생 버튼을 한 번 더 눌러 주세요', 2600));
    Player.on('volume', () => renderTransport());
    Player.on('settings', () => {
      SONA.safeStorage.set('sona.shuffle', Player.shuffle ? '1' : '0');
      SONA.safeStorage.set('sona.repeat', Player.repeat);
      renderTransport();
    });
    Player.on('queue', () => { renderQueue(); });

    // theme + system
    if (window.matchMedia) {
      const mq = window.matchMedia('(prefers-color-scheme: light)');
      if (mq.addEventListener) mq.addEventListener('change', () => { /* 사용자가 고른 테마를 존중 */ });
    }

    window.addEventListener('beforeunload', () => { /* noop */ });
  }

  function cycleRepeat() {
    const order = ['off', 'all', 'one'];
    const i = order.indexOf(Player.repeat);
    Player.setRepeat(order[(i + 1) % order.length]);
  }

  async function onTrackChange(track) {
    state.current = track;
    state.media = { audio: null, cover: null, video: null };
    state.lyrics = [];
    state.mediaMode = 'cover';
    if (!track) {
      state.activeLine = -1;
      renderNow();
      renderTransport();
      renderContent();
      return;
    }
    renderNow();
    renderTransport();
    renderContent();
    const media = await SONA.Media.resolve(track);
    if (!state.current || state.current.id !== track.id) return;
    state.media = media;
    renderNow();
    if (media.video && state.mediaMode === 'video') setMediaMode('video');
  }

  /* =========================================================== views/nav */
  function setView(view, opts) {
    const o = opts || {};
    state.view = view;
    if (view === 'playlist') {
      state.playlistId = o.playlistId || state.playlistId;
      const pl = playlistById(state.playlistId);
      if (!pl) state.view = 'playlists';
    }
    if (!o.keepQuery) {
      // 검색어는 뷰를 옮겨도 유지하되, 검색 뷰로 강제 이동할 때만 쓴다
    }
    render();
    if (window.innerWidth <= 900) el.content.scrollTop = 0;
  }

  /* =========================================================== boot */
  function cacheEls() {
    el.sidebar = $('#sidebar');
    el.content = $('#content');
    el.viewTitle = $('#viewTitle');
    el.viewSub = $('#viewSub');
    el.search = $('#search');
    el.searchClear = $('#searchClear');
    el.btnAdd = $('#btnAdd');
    el.btnSettings = $('#btnSettings');
    el.btnTheme = $('#btnTheme');
    el.brandHome = $('#brandHome');
    el.brandMark = $('#brandMark');
    el.tbBrand = $('#tbBrand');
    el.adminGate = $('#adminGate');
    el.adminGateForm = $('#adminGateForm');
    el.adminGateCancel = $('#adminGateCancel');
    el.adminPass = $('#adminPass');
    el.adminPassErr = $('#adminPassErr');
    el.adminPanel = $('#adminPanel');
    el.pbLike = $('#pbLike');
    el.fpLike = $('#fpLike');
    el.fileAny = $('#fileAny');
    el.fileFolder = $('#fileFolder');
    el.sidePlaylists = $('#sidePlaylists');
    el.storageChip = $('#storageChip');
    el.storageText = $('#storageText');
    el.tabbar = $('#tabbar');
    el.miniplayer = $('#miniplayer');
    el.mpOpen = $('#mpOpen');
    el.mpPlay = $('#mpPlay');
    el.mpNext = $('#mpNext');
    el.mpTitle = $('#mpTitle');
    el.mpArtist = $('#mpArtist');
    el.mpArtImg = $('#mpArtImg');
    el.mpLineFill = $('#mpLineFill');
    el.npTitle = $('#npTitle');
    el.npArtist = $('#npArtist');
    el.npArt = $('#npArt');
    el.npVideo = $('#npVideo');
    el.npMediaToggle = $('#npMediaToggle');
    el.npLyrics = $('#npLyrics');
    el.npBg = $('#npBg');
    el.npQueue = $('#npQueue');
    el.npQueueBtn = $('#npQueueBtn');
    el.queueList = $('#queueList');
    el.pbTitle = $('#pbTitle');
    el.pbArtist = $('#pbArtist');
    el.pbArt = $('#pbArt');
    el.pbArtImg = $('#pbArtImg');
    el.pbPlay = $('#pbPlay');
    el.pbNext = $('#pbNext');
    el.pbPrev = $('#pbPrev');
    el.pbShuffle = $('#pbShuffle');
    el.pbRepeat = $('#pbRepeat');
    el.pbVolume = $('#pbVolume');
    el.pbVolumeBtn = $('#pbVolumeBtn');
    el.pbQueueBtn = $('#pbQueueBtn');
    el.pbLyricsBtn = $('#pbLyricsBtn');
    el.pbExpand = $('#pbExpand');
    el.pbCur = $('#pbCur');
    el.pbDur = $('#pbDur');
    el.pbBar = $('#pbBar');
    el.pbFill = $('#pbFill');
    el.pbThumb = $('#pbThumb');
    el.fullplayer = $('#fullplayer');
    el.fpBg = $('#fpBg');
    el.fpArt = $('#fpArt');
    el.fpVideo = $('#fpVideo');
    el.fpMediaToggle = $('#fpMediaToggle');
    el.fpLyrics = $('#fpLyrics');
    el.fpTitle = $('#fpTitle');
    el.fpArtist = $('#fpArtist');
    el.fpSource = $('#fpSource');
    el.fpPlay = $('#fpPlay');
    el.fpNext = $('#fpNext');
    el.fpPrev = $('#fpPrev');
    el.fpShuffle = $('#fpShuffle');
    el.fpRepeat = $('#fpRepeat');
    el.fpClose = $('#fpClose');
    el.fpMore = $('#fpMore');
    el.fpLyricsToggle = $('#fpLyricsToggle');
    el.fpQueueBtn = $('#fpQueueBtn');
    el.fpInfoBtn = $('#fpInfoBtn');
    el.fpCur = $('#fpCur');
    el.fpDur = $('#fpDur');
    el.fpBar = $('#fpBar');
    el.fpFill = $('#fpFill');
    el.fpThumb = $('#fpThumb');
    el.modalRoot = $('#modalRoot');
    el.contextMenu = $('#contextMenu');
    el.dropzone = $('#dropzone');
    el.toast = $('#toast');
    el.splash = $('#splash');
  }

  async function boot() {
    cacheEls();
    try {
      state.tracks = await DB.allTracks();
      state.playlists = await DB.allPlaylists();
    } catch (e) {
      console.error('저장소를 열지 못했어요', e);
      SONA.toast('저장소를 열지 못했어요. 시크릿 모드에서는 저장이 안 될 수 있어요.', 4000);
    }

    try {
      const raw = SONA.safeStorage.get('sona.likes', '[]');
      const arr = JSON.parse(raw || '[]');
      state.likes = new Set(Array.isArray(arr) ? arr : []);
    } catch (e) { state.likes = new Set(); }

    // 관리자 모드는 새로 열 때마다 잠김 상태로 시작한다
    state.admin = false;
    document.body.classList.remove('admin-on');

    Player.init();
    const savedVolume = parseFloat(SONA.safeStorage.get('sona.volume', '0.9'));
    if (!isNaN(savedVolume)) Player.setVolume(savedVolume);
    Player.setShuffle(SONA.safeStorage.get('sona.shuffle', '0') === '1');
    Player.setRepeat(SONA.safeStorage.get('sona.repeat', 'off'));
    Player.on('volume', () => SONA.safeStorage.set('sona.volume', String(Player.volume)));

    bindEvents();
    render();
    tick();

    // 미리 objectURL 을 만들어 두면 iPhone 에서 첫 재생이 사용자 제스처 안에서 바로 시작된다
    setTimeout(async () => {
      for (const t of state.tracks) {
        if (t.source !== 'cloud' && t.audioKey) {
          try { await SONA.Media.urlForKey(t.audioKey); } catch (e) { /* skip */ }
        }
      }
    }, 350);

    // 저장 공간 표시
    DB.usage().then((u) => {
      if (u.usage) el.storageChip.title = '이 기기 저장 공간 ' + SONA.formatBytes(u.usage);
    });

    // 스플래시
    setTimeout(() => {
      el.splash.classList.add('off');
      setTimeout(() => { el.splash.style.display = 'none'; }, 520);
    }, 420);

    registerSW();

    // 클라우드가 연결돼 있으면 조용히 목록 갱신 (실패는 무시)
    if (Cloud.isConnected()) {
      setTimeout(() => cloudPull(true), 900);
    }
  }

  function tick() {
    if (state.current && !el.pbBar.classList.contains('dragging')) {
      paintProgress(Player.currentTime, Player.duration);
      updateLyricLine(effectiveTime());
    }
    requestAnimationFrame(tick);
  }

  function registerSW() {
    if (!('serviceWorker' in navigator)) return;
    if (location.protocol !== 'https:' && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') return;
    if (/[?&]nosw=1/.test(location.search)) {
      navigator.serviceWorker.getRegistrations().then((rs) => rs.forEach((r) => r.unregister())).catch(() => {});
      return;
    }
    navigator.serviceWorker.register('./sw.js').catch(() => { /* 오프라인 캐시는 없어도 동작 */ });
  }

  document.addEventListener('DOMContentLoaded', boot);
  window.SONA_APP = {
    state,
    setTheme,
    setView,
    render,
    openModal,
    closeModal,
    openGate,
    lockAdmin,
    toggleLike,
    async syncCloud(silent) { return cloudPull(silent); },
    async reloadTracks() { state.tracks = await DB.allTracks(); render(); return state.tracks; }
  };
})();
