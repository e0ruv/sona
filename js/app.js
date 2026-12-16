/* SONA — 화면과 상호작용
   뷰 렌더 · 재생 · 플레이리스트 · 다운로드됨(오프라인) · 전체화면 플레이어
   곡은 저장소(e0ruv/sona)에 올라온 것만 다루고, 로컬/클라우드 구분은 화면에 두지 않는다. */
(function () {
  'use strict';
  const SONA = window.SONA;
  const $ = SONA.$, $$ = SONA.$$;
  const esc = SONA.escapeHTML;
  const fmt = SONA.fmtTime;
  const DB = SONA.DB, Player = SONA.Player, Cloud = SONA.Cloud, Art = SONA.Art, LRC = SONA.LRC, Offline = SONA.Offline;

  const state = {
    view: 'home',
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
    admin: false,
    likes: new Set(),
    dlPct: new Map(),
    sync: 'idle' // idle | busy | ok | err
  };

  const ADMIN_PASSCODE = '6160';

  const el = {};
  const VIEW_META = {
    home: ['지금 듣기', '내 음악을 한곳에서'],
    tracks: ['노래', '올라온 모든 곡'],
    downloads: ['다운로드됨', '오프라인에서도 들을 수 있어요'],
    playlists: ['플레이리스트', '내가 만든 목록'],
    settings: ['설정', 'SONA 환경 설정']
  };

  /* =========================================================== helpers */
  const byId = (id) => state.tracks.find((t) => t.id === id) || null;

  function matchesQuery(track, q) {
    if (!q) return true;
    const hay = (track.title + ' ' + (track.artist || '') + ' ' + (track.album || '')).toLowerCase();
    return hay.indexOf(q) >= 0;
  }

  function visibleTracks() {
    let list = state.tracks.slice();
    const q = state.query.trim().toLowerCase();
    if (q) list = list.filter((t) => matchesQuery(t, q));
    return list;
  }

  function downloadedTracks() {
    const q = state.query.trim().toLowerCase();
    let list = Offline.all().map((r) => byId(r.id)).filter(Boolean);
    if (q) list = list.filter((t) => matchesQuery(t, q));
    return list;
  }

  /* 지금 목록에 있는 곡 중 다운로드된 것 (저장소에서 사라진 곡의 기록은 세지 않는다) */
  function downloadCount() {
    return state.tracks.filter((t) => Offline.has(t.id)).length;
  }

  function currentList() {
    if (state.view === 'playlist') return playlistTracks(playlistById(state.playlistId));
    if (state.view === 'downloads') return downloadedTracks();
    return visibleTracks();
  }

  function playlistById(id) { return state.playlists.find((p) => p.id === id) || null; }

  function playlistTracks(pl) {
    if (!pl) return [];
    return pl.trackIds.map(byId).filter(Boolean);
  }

  function currentTheme() {
    return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
  }

  function emptyState(opts) {
    const o = opts || {};
    return `<div class="empty">
      <div class="big-ico"><svg class="ico"><use href="#${o.icon || 'i-grid'}"/></svg></div>
      <h3>${esc(o.title || '아직 올라온 곡이 없어요')}</h3>
      <p>${esc(o.desc || '새 곡이 올라오면 여기에 모여요.')}</p>
    </div>`;
  }

  /* 다운로드 아이콘 묶음 (행·플레이어바·지금 재생·전체화면이 같은 표기를 쓴다) */
  function dlIconHTML() {
    return '<svg class="ico dl-ico"><use href="#i-download"/></svg>'
      + '<svg class="ico done-ico"><use href="#i-check"/></svg>'
      + '<span class="dl-spin" aria-hidden="true"></span>';
  }

  /* 외부 링크(임베드) 곡 판별 · 플랫폼 배지 */
  function isEmbedTrack(track) { return !!(track && SONA.Embed && SONA.Embed.isEmbed(track)); }

  function provBadgeHTML(track) {
    const p = track.provider || '';
    const label = SONA.Embed.label(p);
    return `<span class="t-src prov-${esc(p)}" title="${esc(label)} · 외부 링크" aria-label="${esc(label)} 외부 링크">${esc(SONA.Embed.shortLabel(p))}</span>`;
  }

  /* =========================================================== render: shell */
  function render(opts) {
    const o = opts || {};
    renderShell();
    renderContent();
    renderNow();
    renderTransport();
    renderQueue();
    syncDownloadUI();
    if (o.scroll !== false) el.content.scrollTop = 0;
  }

  function renderShell() {
    const viewKey = state.view === 'playlist' ? 'playlists' : state.view;
    document.body.dataset.view = viewKey;
    $$('.nav-item[data-view]', el.sidebar).forEach((b) => b.classList.toggle('on', b.dataset.view === viewKey));
    $$('.tab', el.tabbar).forEach((b) => b.classList.toggle('on', b.dataset.view === viewKey));

    const counts = { all: state.tracks.length, downloads: downloadCount(), playlists: state.playlists.length };
    $$('[data-count]').forEach((n) => { n.textContent = String(counts[n.dataset.count] || 0); });

    const meta = state.view === 'playlist'
      ? ['플레이리스트', (playlistById(state.playlistId) || {}).name || '']
      : (VIEW_META[state.view] || VIEW_META.home);
    el.viewTitle.textContent = state.view === 'home' ? greeting() : meta[0];
    el.viewSub.textContent = meta[1];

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

  function renderContent() {
    const view = state.view;
    if (view === 'home') el.content.innerHTML = viewHome();
    else if (view === 'playlists') el.content.innerHTML = viewPlaylists();
    else if (view === 'playlist') el.content.innerHTML = viewPlaylistDetail();
    else if (view === 'downloads') el.content.innerHTML = viewDownloads();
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

  /* 애플뮤직 스타일 카드 (스퀘어클 아트 + 2줄 캡션 + 호버 시 유리 재생 버튼) */
  function amCardHTML(track, opts) {
    const o = opts || {};
    return `<button class="am-card${o.big ? ' big' : ''}" data-act="play" data-id="${track.id}" title="${esc(track.title || '')}">
      <span class="am-art">
        ${coverInner(track)}
        ${track.videoUrl || track.videoKey ? '<span class="am-vmark"><svg class="ico"><use href="#i-video"/></svg></span>' : ''}
        ${isEmbedTrack(track) ? `<span class="am-prov prov-${esc(track.provider || '')}">${esc(SONA.Embed.label(track.provider))}</span>` : ''}
        ${Offline.has(track.id) ? '<span class="am-dl"><svg class="ico"><use href="#i-check"/></svg></span>' : ''}
        <span class="am-play"><svg class="ico"><use href="#i-play"/></svg></span>
      </span>
      <span class="am-title">${esc(track.title || '제목 없음')}</span>
      <span class="am-sub">${esc(track.artist || '알 수 없는 아티스트')}</span>
    </button>`;
  }

  function plCardHTML(pl) {
    const tracks = playlistTracks(pl);
    const cover = tracks.find((t) => t.coverUrl || t.coverKey);
    return `<button class="am-card pl-card" data-act="open-playlist" data-id="${pl.id}">
      <span class="am-art pl-cover">
        ${cover ? `<img ${cover.coverUrl ? `data-cover-url="${esc(cover.coverUrl)}"` : `data-cover-key="${esc(cover.coverKey)}"`} alt="">` : '<svg class="ico"><use href="#i-list"/></svg>'}
        <span class="am-play"><svg class="ico"><use href="#i-play"/></svg></span>
      </span>
      <span class="am-title">${esc(pl.name)}</span>
      <span class="am-sub">${tracks.length}곡</span>
    </button>`;
  }

  function viewHome() {
    const recent = state.tracks.slice().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    const liked = state.tracks.filter((t) => state.likes.has(t.id));

    const head = `<div class="home-head">
      <p class="hh-eyebrow">지금 듣기</p>
      <h2 class="hh-title">${esc(greeting())}</h2>
    </div>`;

    if (!state.tracks.length) {
      return head + `<div class="home-empty">
        <div class="empty-card">
          <span class="ec-art"><svg class="ico"><use href="#i-cloud-download"/></svg></span>
          <h3>아직 올라온 곡이 없어요</h3>
          <p>새 곡이 올라오면 여기에서 바로 들을 수 있어요.</p>
        </div>
      </div>`;
    }

    const feat = `<section class="section feat-section">
      <div class="section-head"><h3>최근 추가된 음악</h3><button data-act="go-tracks">모두 보기</button></div>
      <div class="feat-row">${recent.slice(0, 8).map((t) => amCardHTML(t, { big: true })).join('')}</div>
    </section>`;

    const recentHTML = '';

    const likedHTML = liked.length ? `<section class="section">
      <div class="section-head"><h3>좋아하는 곡</h3><span class="sh-note">${liked.length}곡</span></div>
      <div class="card-grid">${liked.slice(0, 12).map((t) => amCardHTML(t)).join('')}</div>
    </section>` : '';

    const dl = Offline.all().map((r) => byId(r.id)).filter(Boolean);
    const dlHTML = dl.length ? `<section class="section">
      <div class="section-head"><h3>다운로드됨</h3><button data-act="go-downloads">모두 보기</button></div>
      <div class="card-grid">${dl.slice(0, 12).map((t) => amCardHTML(t)).join('')}</div>
    </section>` : '';

    const plHTML = `<section class="section">
      <div class="section-head"><h3>플레이리스트</h3><button data-act="go-playlists">모두 보기</button></div>
      <div class="card-grid">${state.playlists.map(plCardHTML).join('')}
        <button class="am-card is-new" data-act="new-playlist">
          <span class="am-art"><svg class="ico"><use href="#i-plus"/></svg></span>
          <span class="am-title">새 플레이리스트</span>
          <span class="am-sub">좋아하는 곡을 모아 보세요</span>
        </button>
      </div>
    </section>`;

    return head + feat + recentHTML + likedHTML + dlHTML + plHTML;
  }

  function listHeadHTML() {
    return `<div class="list-head">
      <span class="h-idx">#</span><span></span><span>제목</span><span class="h-album">앨범</span><span></span><span class="h-dur">시간</span><span></span>
    </div>`;
  }

  function viewTracks() {
    const list = visibleTracks();
    const q = state.query.trim();

    if (!list.length) {
      if (q) {
        return `<div class="empty"><div class="big-ico"><svg class="ico"><use href="#i-search"/></svg></div>
          <h3>“${esc(q)}” 검색 결과가 없어요</h3><p>다른 단어로 검색해 보세요.</p></div>`;
      }
      return emptyState({ title: '아직 올라온 곡이 없어요', desc: '새 곡이 올라오면 여기에 모여요.', icon: 'i-grid' });
    }

    const total = list.reduce((acc, t) => acc + (t.duration || 0), 0);
    return listHeadHTML() + `<div data-list="main">${trackListHTML(list)}</div>
      <p class="hint list-foot">${list.length}곡 · ${fmt(total)}</p>`;
  }

  function viewDownloads() {
    const list = downloadedTracks();
    const bytes = list.reduce((acc, t) => acc + ((Offline.record(t.id) || {}).bytes || 0), 0);
    const note = `<div class="am-note">
      <svg class="ico"><use href="#i-cloud-download"/></svg>
      <span>이 기기에 저장된 곡이에요. 오프라인에서도 그대로 재생돼요.</span>
    </div>`;

    if (!list.length) {
      if (state.query.trim()) {
        return note + `<div class="empty"><div class="big-ico"><svg class="ico"><use href="#i-search"/></svg></div>
          <h3>“${esc(state.query.trim())}” 검색 결과가 없어요</h3><p>다른 단어로 검색해 보세요.</p></div>`;
      }
      return note + emptyState({
        title: '다운로드된 곡이 없어요',
        desc: '곡 목록에서 ↓ 를 누르면 이 기기에 저장돼요. 저장한 곡은 오프라인에서도 들을 수 있어요.',
        icon: 'i-cloud-download'
      });
    }

    const total = list.reduce((acc, t) => acc + (t.duration || 0), 0);
    return note + listHeadHTML() + `<div data-list="downloads">${trackListHTML(list)}</div>
      <p class="hint list-foot">${list.length}곡 · ${fmt(total)} · ${SONA.formatBytes(bytes)}</p>`;
  }

  function trackListHTML(list, opts) {
    if (!list.length) return '';
    return list.map((t, i) => trackRowHTML(t, i, opts)).join('');
  }

  function trackRowHTML(track, index, opts) {
    const o = opts || {};
    const isCurrent = state.current && state.current.id === track.id;
    const playing = isCurrent && !Player.paused;
    const embed = isEmbedTrack(track);
    const provLabel = embed ? SONA.Embed.label(track.provider) : '';
    return `<div class="track-row ${isCurrent ? 'playing' : ''}" data-act="row" data-id="${track.id}">
      <div class="t-idx">
        <span class="t-num">${index + 1}</span>
        <button class="t-play" data-act="play" data-id="${track.id}" aria-label="재생"><svg class="ico"><use href="#i-play"/></svg></button>
        <div class="eq ${playing ? '' : 'paused'}"><i></i><i></i><i></i></div>
      </div>
      <div class="t-cover">${coverInner(track)}${!embed && (track.videoUrl || track.videoKey) ? '<span class="t-vmark"><svg class="ico"><use href="#i-video"/></svg></span>' : ''}</div>
      <div class="t-main">
        <div class="t-title">${esc(track.title || '제목 없음')}</div>
        <div class="t-sub">${esc(track.artist || '알 수 없는 아티스트')}${embed ? ` · <span class="t-sub-prov prov-${esc(track.provider || '')}">${esc(provLabel)}</span>` : ''}</div>
      </div>
      <div class="t-album">${track.album ? esc(track.album) : '<span class="t-dash">—</span>'}</div>
      ${embed
        ? provBadgeHTML(track)
        : `<button class="t-dl" data-act="dl" data-dl-id="${track.id}" data-id="${track.id}" aria-label="${esc(track.title)} 다운로드" title="다운로드">${dlIconHTML()}</button>`}
      <div class="t-dur num">${track.duration ? fmt(track.duration) : (embed ? '임베드' : '--:--')}</div>
      <button class="t-more" data-act="menu" data-id="${track.id}" aria-label="곡 메뉴"><svg class="ico"><use href="#i-more"/></svg></button>
    </div>`;
  }

  function viewPlaylists() {
    if (!state.playlists.length) {
      return `<div class="empty">
        <div class="big-ico"><svg class="ico"><use href="#i-list"/></svg></div>
        <h3>첫 플레이리스트를 만들어 보세요</h3>
        <p>곡 목록의 ⋯ 메뉴에서 ‘플레이리스트에 추가’로 모을 수 있어요.</p>
        <div class="hero-actions"><button class="glass-btn accent" data-act="new-playlist"><svg class="ico"><use href="#i-plus"/></svg><span>새 플레이리스트</span></button></div>
      </div>`;
    }

    return `<div class="section-head"><h3>내 플레이리스트</h3>
        <button data-act="new-playlist"><svg class="ico" style="width:14px;height:14px;vertical-align:-2px"><use href="#i-plus"/></svg> 새로 만들기</button></div>
      <div class="card-grid">${state.playlists.map(plCardHTML).join('')}</div>`;
  }

  function viewPlaylistDetail() {
    const pl = playlistById(state.playlistId);
    if (!pl) return emptyState({ title: '플레이리스트를 찾을 수 없어요', icon: 'i-list' });
    const tracks = playlistTracks(pl);
    const total = tracks.reduce((a, t) => a + (t.duration || 0), 0);
    const cover = tracks.find((t) => t.coverUrl || t.coverKey);

    return `
      <section class="pl-hero">
        <div class="pl-hero-art">
          ${cover ? `<img ${cover.coverUrl ? `data-cover-url="${esc(cover.coverUrl)}"` : `data-cover-key="${esc(cover.coverKey)}"`} alt="">` : '<svg class="ico"><use href="#i-list"/></svg>'}
        </div>
        <div class="pl-hero-text">
          <p class="hero-eyebrow">플레이리스트</p>
          <h2>${esc(pl.name)}</h2>
          <p class="pl-hero-meta">${tracks.length}곡 · ${fmt(total)}</p>
          <div class="hero-actions">
            <button class="glass-btn accent" data-act="play-playlist" data-id="${pl.id}"><svg class="ico"><use href="#i-play"/></svg><span>재생</span></button>
            <button class="glass-btn" data-act="rename-playlist" data-id="${pl.id}"><svg class="ico"><use href="#i-edit"/></svg><span>이름 변경</span></button>
            <button class="glass-btn" data-act="delete-playlist" data-id="${pl.id}"><svg class="ico"><use href="#i-trash"/></svg><span>삭제</span></button>
          </div>
        </div>
      </section>
      ${tracks.length
        ? listHeadHTML() + `<div data-list="playlist">${tracks.map((t, i) => trackRowHTML(t, i)).join('')}</div>`
        : emptyState({ title: '아직 곡이 없어요', desc: '곡 목록에서 ⋯ → ‘플레이리스트에 추가’로 담을 수 있어요.', icon: 'i-plus' })}`;
  }

  function viewSettings() {
    const cfg = Cloud.cfg();
    const theme = currentTheme();
    const dl = downloadCount();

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
        <div class="card-head"><svg class="ico"><use href="#i-download"/></svg><h3>오프라인 저장</h3><span class="badge gray">${dl}곡</span></div>
        <p class="desc">곡을 다운로드하면 이 기기에 저장되어 네트워크가 없어도 재생돼요.</p>
        <div class="kv"><span>다운로드된 곡</span><span>${dl}곡</span></div>
        <div class="kv"><span>다운로드 용량</span><span>${SONA.formatBytes(Offline.bytesTotal())}</span></div>
        <div class="kv"><span>이 기기 저장 공간</span><span id="usageText">계산 중…</span></div>
      </section>

      <section class="card">
        <div class="card-head"><svg class="ico"><use href="#i-download"/></svg><h3>앱으로 설치</h3></div>
        <p class="desc">폰에서는 ‘홈 화면에 추가’, 윈도우에서는 GitHub Releases의 설치 파일로 같은 앱을 쓸 수 있어요.</p>
        <div class="kv"><span>버전</span><span>1.4.0</span></div>
        <div class="kv"><span>실행 환경</span><span>${window.SONA_DESKTOP ? '데스크톱 앱' : (window.matchMedia('(display-mode: standalone)').matches ? '설치된 앱(PWA)' : '브라우저')}</span></div>
        <div class="kv"><span>바로가기</span><span>Space 재생 · ←/→ 5초 이동</span></div>
        <div class="card-actions" style="margin-top:14px">
          <a class="btn" href="https://github.com/${esc(cfg.owner)}/${esc(cfg.repo)}/releases" target="_blank" rel="noopener"><svg class="ico"><use href="#i-download"/></svg>Windows 설치 파일</a>
        </div>
      </section>

      <section class="card">
        <div class="card-head"><svg class="ico"><use href="#i-sync"/></svg><h3>음악 목록</h3></div>
        <p class="desc">곡은 ${esc(cfg.owner)}/${esc(cfg.repo)} 저장소에서 바로 불러옵니다. 새 곡이 올라오면 목록을 새로고침해 주세요.</p>
        <div class="kv"><span>올라온 곡</span><span>${state.tracks.length}곡</span></div>
        <div class="kv"><span>마지막 확인</span><span>${state.sync === 'ok' ? '방금 전' : (state.sync === 'err' ? '연결 확인 필요' : '—')}</span></div>
        <div class="card-actions" style="margin-top:14px">
          <button class="btn" data-act="sync"><svg class="ico"><use href="#i-sync"/></svg>목록 새로고침</button>
        </div>
      </section>
    </div>`;
  }

  async function bindSettingsView() {
    const usage = await DB.usage();
    const t = $('#usageText');
    if (t) t.textContent = usage.usage ? SONA.formatBytes(usage.usage) + (usage.quota ? ' / ' + SONA.formatBytes(usage.quota) : '') : '—';
  }

  /* 다운로드 상태 표시 동기화 */
  function syncDownloadUI() {
    $$('[data-dl-id]').forEach((btn) => {
      const id = btn.dataset.dlId;
      if (!id) return;
      const done = Offline.has(id) && !Offline.isBusy(id);
      const busy = Offline.isBusy(id);
      btn.classList.toggle('is-done', done);
      btn.classList.toggle('is-busy', busy);
      btn.setAttribute('aria-pressed', done ? 'true' : 'false');
      btn.title = done ? '다운로드 삭제' : (busy ? '다운로드 중…' : '다운로드');
      const label = btn.querySelector('.fp-dl-label');
      if (label) {
        const pct = state.dlPct.get(id);
        label.textContent = busy ? '다운로드 중 ' + Math.round((pct || 0) * 100) + '%' : (done ? '다운로드됨' : '다운로드');
      }
    });
    const src = state.current && Offline.has(state.current.id) ? '다운로드됨' : 'SONA';
    if (el.fpSource) {
      const cur = state.current;
      if (cur && isEmbedTrack(cur)) el.fpSource.textContent = SONA.Embed.label(cur.provider) + ' · 외부 링크';
      else el.fpSource.textContent = cur ? src : 'SONA';
    }
  }

  /* =========================================================== now playing */
  function setProvChips(embed, track) {
    const label = embed ? SONA.Embed.label(track.provider) : '';
    const url = embed ? (track.externalUrl || track.embedUrl || '') : '';
    [el.pbProv, el.npProv, el.fpProv].forEach((a) => {
      if (!a) return;
      a.hidden = !embed;
      if (!embed) return;
      a.href = url;
      a.classList.remove('prov-youtube', 'prov-soundcloud', 'prov-spotify', 'prov-apple');
      a.classList.add('prov-' + (track.provider || ''));
      const name = a.querySelector('.prov-name');
      if (name) name.textContent = label;
      a.title = label + '에서 열기';
    });
    [el.pbDl, el.npDl, el.fpDl].forEach((b) => { if (b) b.hidden = embed; });
  }

  async function renderNow() {
    const track = state.current;
    const has = !!track;
    const embed = has && isEmbedTrack(track);
    const provLabel = embed ? SONA.Embed.label(track.provider) : '';
    document.body.classList.toggle('embed-current', embed);

    el.npTitle.textContent = has ? track.title : '아직 재생 중인 곡이 없어요';
    el.npArtist.textContent = has ? (track.artist || '알 수 없는 아티스트') : '곡을 선택하면 여기서 가사를 볼 수 있어요';
    el.pbTitle.textContent = has ? track.title : '재생할 곡을 선택하세요';
    el.pbArtist.textContent = has ? (track.artist || '') : 'SONA';
    el.mpTitle.textContent = has ? track.title : '재생할 곡을 선택하세요';
    el.mpArtist.textContent = has ? (track.artist || '') : '';
    el.fpTitle.textContent = has ? track.title : '재생할 곡을 선택하세요';
    el.fpArtist.textContent = has ? (track.artist || '') : '';
    el.fpSource.textContent = has
      ? (embed ? provLabel + ' · 외부 링크' : (Offline.has(track.id) ? '다운로드됨' : 'SONA'))
      : 'SONA';

    setProvChips(embed, track);

    // 외부 링크 배지 · 임베드 안내
    el.mpProv.hidden = !embed;
    if (embed) {
      el.mpProv.textContent = provLabel;
      el.mpProv.className = 'mp-prov prov-' + (track.provider || '');
    }
    el.pbEmbedNote.hidden = !embed;
    if (embed) {
      el.pbEmbedNote.className = 'pb-embed-note prov-' + (track.provider || '');
      el.pbEmbedText.textContent = provLabel + (SONA.Embed.canControl(track.provider)
        ? ' 임베드 재생 중 · 일시정지는 재생 버튼'
        : ' 임베드 · 플레이어에서 직접 재생하세요');
    }
    el.fpEmbedNote.hidden = !embed;
    if (embed) el.fpEmbedNote.textContent = provLabel + ' 임베드 플레이어 · 직접 재생하고 일시정지하세요';

    [el.pbDl, el.npDl, el.fpDl].forEach((b) => {
      if (!b) return;
      if (has && !embed) b.dataset.dlId = track.id;
      else { delete b.dataset.dlId; b.classList.remove('is-done', 'is-busy'); }
    });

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
      el.npArtWrap.classList.remove('is-embed');
      el.fpArtWrap.classList.remove('is-embed');
      el.fullplayer.classList.remove('embed-solo');
      syncEmbed();
      renderLyrics('idle');
      return;
    }

    const media = state.media;
    const cover = embed ? (track.coverUrl || '') : (media.cover || '');
    [el.npArt, el.fpArt].forEach((img) => {
      if (cover && !embed) { img.src = cover; img.classList.add('on'); }
      else { img.removeAttribute('src'); img.classList.remove('on'); }
    });
    [el.pbArtImg, el.mpArtImg].forEach((img) => {
      if (cover) { img.src = cover; img.classList.add('on'); }
      else { img.removeAttribute('src'); img.classList.remove('on'); }
    });

    const hasVideo = !embed && !!(media.video);
    el.npMediaToggle.hidden = !hasVideo;
    el.fpMediaToggle.hidden = !hasVideo;
    if (!hasVideo) setMediaMode('cover');

    if (embed) {
      el.npArtWrap.classList.add('is-embed');
      el.fpArtWrap.classList.add('is-embed');
      el.npArtWrap.dataset.provider = track.provider || '';
      el.npArtWrap.dataset.kind = track.embedKind || '';
      el.fpArtWrap.dataset.provider = track.provider || '';
      el.fpArtWrap.dataset.kind = track.embedKind || '';
    } else {
      el.npArtWrap.classList.remove('is-embed');
      el.fpArtWrap.classList.remove('is-embed');
      el.fullplayer.classList.remove('embed-solo');
      delete el.npArtWrap.dataset.provider;
      delete el.npArtWrap.dataset.kind;
      delete el.fpArtWrap.dataset.provider;
      delete el.fpArtWrap.dataset.kind;
    }
    syncEmbed();

    // 가사
    const parsed = LRC.parse(track.lrc || '');
    state.lyrics = parsed.lines;
    state.activeLine = -1;
    renderLyrics();
    // 전체화면: 가사가 없는 임베드 곡은 플레이어 하나만 크게
    el.fullplayer.classList.toggle('embed-solo', embed && !state.lyrics.length);

    // 앨범 아트 블러 배경 + 오로라 색
    if (cover) {
      const art = await Art.prepare(cover);
      if (state.current && state.current.id === track.id && art) {
        el.npBg.style.backgroundImage = 'url(' + art.blur + ')';
        el.fpBg.style.backgroundImage = 'url(' + art.blur + ')';
        el.npBg.classList.remove('none');
        el.fpBg.classList.remove('none');
        document.documentElement.style.setProperty('--art-accent', art.accent);
        if (art.accentRgb) {
          document.documentElement.style.setProperty('--art-accent-rgb', art.accentRgb);
          document.documentElement.style.setProperty('--aura-a', 'rgba(' + art.accentRgb + ', .82)');
          document.documentElement.style.setProperty('--aura-b', 'rgba(' + art.accentRgb + ', .5)');
        }
      }
    } else {
      el.npBg.classList.add('none');
      el.fpBg.classList.add('none');
    }
  }

  /* =========================================================== 외부 링크 임베드 플레이어
     외부 링크 곡은 <audio> 대신 iframe 플레이어 하나만 살아 있게 유지한다.
     화면 위치에 따라 지금 재생 패널(데스크톱) · 전체화면 · 모바일 미니 도크 중 한 곳에만 붙는다. */
  let embedMounted = { key: '', host: null, iframe: null, provider: '', kind: '', ended: false };
  let embedMsgBound = false;

  function embedHostKind() {
    if (!state.current || !isEmbedTrack(state.current)) return null;
    if (state.fullOpen) return 'fp';
    if (window.matchMedia('(max-width: 900px)').matches) return 'dock';
    if (window.matchMedia('(min-width: 1181px)').matches) return 'np';
    return 'dock';
  }

  function clearEmbedHosts(exceptKind) {
    const hosts = { np: el.npEmbed, fp: el.fpEmbed, dock: el.miniEmbed };
    Object.keys(hosts).forEach((k) => {
      const h = hosts[k];
      if (!h) return;
      if (k !== exceptKind) h.innerHTML = '';
      h.hidden = k !== exceptKind;
    });
  }

  function syncEmbed(force) {
    const hosts = { np: el.npEmbed, fp: el.fpEmbed, dock: el.miniEmbed };
    const track = state.current;
    const embed = !!(track && isEmbedTrack(track));
    const kind = embed ? embedHostKind() : null;
    if (!embed || !kind || !hosts[kind]) {
      if (embedMounted.host) embedMounted.host.innerHTML = '';
      clearEmbedHosts(null);
      embedMounted = { key: '', host: null, iframe: null, provider: '', kind: '', ended: false };
      SONA.EmbedCtl = null;
      return;
    }
    const key = [track.id, kind, track.embedUrl].join('|');
    if (!force && embedMounted.key === key && embedMounted.host === hosts[kind]
      && embedMounted.host.querySelector('iframe') === embedMounted.iframe) {
      return;
    }
    // 이전 호스트 정리 — 한 번에 iframe 하나만 (이중 재생 방지)
    clearEmbedHosts(kind);
    const host = hosts[kind];
    const spec = SONA.Embed.frameSpec(track, {
      compact: kind === 'dock',
      theme: currentTheme(),
      origin: /^https?:$/.test(location.protocol) ? location.origin : ''
    });
    host.dataset.provider = track.provider || '';
    host.dataset.kind = track.embedKind || '';
    host.hidden = false;
    const iframe = document.createElement('iframe');
    iframe.className = 'embed-frame';
    iframe.src = spec.src;
    iframe.title = (track.title || '외부 플레이어') + ' — ' + spec.label;
    iframe.setAttribute('allow', spec.allow);
    iframe.setAttribute('allowfullscreen', '');
    iframe.setAttribute('frameborder', '0');
    iframe.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
    const box = document.createElement('div');
    box.className = 'embed-box';
    box.appendChild(iframe);
    host.appendChild(box);
    embedMounted = { key: key, host: host, iframe: iframe, provider: track.provider || '', kind: kind, ended: false };
    SONA.EmbedCtl = makeEmbedCtl(track, iframe, spec);
    bindEmbedMessages();

    if (spec.provider === 'youtube') {
      iframe.addEventListener('load', () => {
        try {
          if (iframe.contentWindow) {
            iframe.contentWindow.postMessage(JSON.stringify({ event: 'listening', id: 'sona-embed', channel: 'widget' }), 'https://www.youtube.com');
          }
        } catch (e) { /* ignore */ }
      });
    }

    // 자동재생을 지원하는 임베드(YouTube · SoundCloud)는 바로 재생 상태로, 나머지는 플레이어에서 직접 재생
    Player.setEmbedState({
      paused: !spec.controllable,
      time: 0,
      duration: Number(track.duration) || 0
    });
  }

  function makeEmbedCtl(track, iframe, spec) {
    const provider = track.provider || '';
    const post = (action, value) => {
      try {
        const win = iframe.contentWindow;
        if (!win) return;
        if (provider === 'youtube') {
          if (action === 'play') win.postMessage(JSON.stringify({ event: 'command', func: 'playVideo', args: [] }), 'https://www.youtube.com');
          else if (action === 'pause') win.postMessage(JSON.stringify({ event: 'command', func: 'pauseVideo', args: [] }), 'https://www.youtube.com');
          else if (action === 'seek') win.postMessage(JSON.stringify({ event: 'command', func: 'seekTo', args: [Number(value) || 0, true] }), 'https://www.youtube.com');
        } else if (provider === 'soundcloud') {
          const msg = action === 'play' ? { method: 'play' }
            : action === 'pause' ? { method: 'pause' }
              : action === 'seek' ? { method: 'seekTo', value: Number(value) || 0 } : null;
          if (msg) win.postMessage(JSON.stringify(msg), 'https://w.soundcloud.com');
        }
      } catch (e) { /* cross-origin — 무시 */ }
    };
    return {
      provider: provider,
      canControl: function () { return !!spec.controllable; },
      canSeek: function () { return provider === 'youtube'; },
      play: function () { post('play'); },
      pause: function () { post('pause'); },
      seek: function (t) { post('seek', t); }
    };
  }

  function bindEmbedMessages() {
    if (embedMsgBound) return;
    embedMsgBound = true;
    window.addEventListener('message', (evt) => {
      if (!embedMounted.iframe || evt.source !== embedMounted.iframe.contentWindow) return;
      let data = evt.data;
      if (typeof data === 'string') { try { data = JSON.parse(data); } catch (e) { return; } }
      if (!data || typeof data !== 'object') return;
      if (embedMounted.provider !== 'youtube') return;
      const info = (data.info && typeof data.info === 'object') ? data.info : null;
      const stateVal = info && info.playerState != null ? info.playerState
        : (typeof data.info === 'number' ? data.info : null);
      const patch = {};
      if (stateVal === 1) patch.paused = false;
      else if (stateVal === 2 || stateVal === 0) patch.paused = true;
      if (info && info.currentTime != null) patch.time = info.currentTime;
      if (info && info.duration != null && info.duration > 0) patch.duration = info.duration;
      if (Object.keys(patch).length) Player.setEmbedState(patch);

      if (stateVal === 0) {
        if (!embedMounted.ended) { embedMounted.ended = true; Player.embedEnded(); }
      } else if (stateVal === 1 || stateVal === 3) {
        embedMounted.ended = false;
      }
    });
  }

  function renderLyrics(mode) {
    if (mode === 'idle') {
      const idle = `<div class="lyrics-empty"><b>곡을 재생해 보세요</b>가사가 있는 곡은 재생 위치에 맞춰 한 줄씩 떠요. 가사 줄을 누르면 그 위치로 이동해요.</div>`;
      el.npLyrics.innerHTML = idle;
      el.fpLyrics.innerHTML = idle;
      return;
    }
    const lines = state.lyrics;
    const html = lines.length
      ? lines.map((l, i) => `<div class="lyric-line" data-act="lyric" data-time="${l.time}" data-i="${i}">${esc(l.text)}</div>`).join('')
      : `<div class="lyrics-empty"><b>가사가 없어요</b>가사가 있는 곡은 재생 위치에 맞춰 한 줄씩 떠요.</div>`;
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
        ${t.coverUrl || t.coverKey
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

  /* =========================================================== playing */
  function playFromList(id, customList) {
    const list = customList || currentList();
    if (!list.length) return;
    const index = list.findIndex((t) => t.id === id);
    if (index < 0) return;
    Player.setQueue(list, index, true);
  }

  function togglePlay() {
    if (!state.current) {
      const list = currentList();
      if (list.length) { Player.setQueue(list, 0, true); return; }
      SONA.toast('아직 올라온 곡이 없어요');
      return;
    }
    Player.toggle();
  }

  /* =========================================================== 다운로드 */
  async function toggleDownload(track) {
    if (!track) return;
    if (isEmbedTrack(track)) { SONA.toast('외부 링크 곡은 다운로드할 수 없어요', 2400); return; }
    if (Offline.isBusy(track.id)) { SONA.toast('다운로드 중이에요', 1600); return; }

    if (Offline.has(track.id)) {
      const ok = await confirmModal('다운로드 삭제', '‘' + track.title + '’의 다운로드를 이 기기에서 지웁니다. 올라온 곡은 그대로 남아 있어요.', '삭제');
      if (!ok) return;
      await Offline.remove(track.id);
      state.dlPct.delete(track.id);
      if (state.current && state.current.id === track.id) {
        state.media = await SONA.Media.resolve(state.current);
        renderNow();
      }
      render({ scroll: false });
      SONA.toast('다운로드를 삭제했어요');
      return;
    }

    state.dlPct.set(track.id, 0);
    syncDownloadUI();
    try {
      await Offline.download(track, (pct) => {
        state.dlPct.set(track.id, pct);
        syncDownloadUI();
      });
      state.dlPct.delete(track.id);
      render({ scroll: false });
      SONA.toast('다운로드했어요 · 오프라인에서도 재생돼요', 2800);
    } catch (e) {
      state.dlPct.delete(track.id);
      syncDownloadUI();
      SONA.toast('다운로드 실패: ' + (e.message || e), 3600);
    }
  }

  function toggleDownloadCurrent() {
    if (!state.current) { SONA.toast('재생 중인 곡이 없어요'); return; }
    toggleDownload(state.current);
  }

  /* =========================================================== sync (저장소) */
  async function cloudSync(silent) {
    if (state.sync === 'busy') return state.tracks;
    if (!navigator.onLine) {
      state.sync = 'err';
      if (!silent) SONA.toast('오프라인 상태예요. 다운로드된 곡은 그대로 재생돼요.', 3000);
      return state.tracks;
    }
    state.sync = 'busy';
    try {
      const remote = await Cloud.pull();
      const keep = new Set(remote.map((t) => t.id));
      // PAT 없이 이 기기에만 추가한 외부 링크 곡은 저장소 동기화에서 지우지 않는다
      const locals = state.tracks.filter((t) => t.source === 'local' && isEmbedTrack(t));
      const localIds = new Set(locals.map((t) => t.id));
      for (const t of state.tracks) {
        if (!keep.has(t.id) && !localIds.has(t.id)) await DB.deleteTrack(t.id);
      }
      for (const t of remote) await DB.putTrack(t);
      state.tracks = remote.concat(locals.filter((lt) => !remote.some((rt) => rt.id === lt.id)));
      state.sync = 'ok';
      render();
      if (!silent) SONA.toast(remote.length ? remote.length + '곡을 불러왔어요' : '올라온 곡이 없어요', 2200);
    } catch (e) {
      state.sync = 'err';
      if (!silent) SONA.toast('목록을 불러오지 못했어요: ' + (e.message || e), 3400);
      else console.warn('[SONA] sync', e);
    }
    return state.tracks;
  }

  /* 예전 버전에서 이 기기에만 있던 곡 흔적을 정리한다 (곡은 이제 저장소에서만 온다) */
  async function pruneLegacyLocal() {
    let list = [];
    try { list = await DB.allTracks(); } catch (e) { return; }
    const stale = list.filter((t) => t.source !== 'cloud' && t.sourceType !== 'embed');
    for (const t of stale) {
      for (const key of [t.audioKey, t.coverKey, t.videoKey].filter(Boolean)) {
        try { await DB.deleteBlob(key); } catch (e) { /* ignore */ }
        SONA.Media.forgetKey(key);
      }
      try { await DB.deleteTrack(t.id); } catch (e) { /* ignore */ }
    }
    return stale.length;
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
    const inPlaylist = state.view === 'playlist' && (() => {
      const pl = playlistById(state.playlistId);
      return !!(pl && pl.trackIds.indexOf(track.id) >= 0);
    })();
    const done = Offline.has(track.id);
    const embed = isEmbedTrack(track);
    const menu = el.contextMenu;
    menu.innerHTML = `
      <div class="cm-label">${esc(track.title)}</div>
      <button class="cm-item" data-act="play" data-id="${track.id}"><svg class="ico"><use href="#i-play"/></svg>재생</button>
      <button class="cm-item" data-act="play-next" data-id="${track.id}"><svg class="ico"><use href="#i-queue"/></svg>다음에 재생</button>
      <button class="cm-item" data-act="add-pl" data-id="${track.id}"><svg class="ico"><use href="#i-plus"/></svg>플레이리스트에 추가</button>
      ${inPlaylist ? `<button class="cm-item" data-act="remove-from-playlist" data-id="${track.id}"><svg class="ico"><use href="#i-list"/></svg>이 플레이리스트에서 빼기</button>` : ''}
      <div class="cm-sep"></div>
      ${embed
        ? `<button class="cm-item" data-act="open-ext" data-id="${track.id}"><svg class="ico"><use href="#i-expand"/></svg>${esc(SONA.Embed.label(track.provider))}에서 열기</button>`
        : (done
          ? `<button class="cm-item" data-act="dl-remove" data-id="${track.id}"><svg class="ico"><use href="#i-trash"/></svg>다운로드 삭제</button>`
          : `<button class="cm-item" data-act="dl" data-id="${track.id}"><svg class="ico"><use href="#i-download"/></svg>다운로드</button>`)}
      ${state.admin && track.source === 'cloud' ? `<div class="cm-sep"></div>
        <button class="cm-item" data-act="adm-edit" data-id="${track.id}"><svg class="ico"><use href="#i-edit"/></svg>곡 정보 수정</button>
        <button class="cm-item danger" data-act="adm-del" data-id="${track.id}"><svg class="ico"><use href="#i-trash"/></svg>올라온 곡 삭제</button>` : ''}`;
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
    syncDownloadUI();
    syncEmbed();
  }

  function closeFull() {
    state.fullOpen = false;
    el.fullplayer.classList.remove('open');
    el.fullplayer.setAttribute('aria-hidden', 'true');
    el.fullplayer.classList.remove('lyrics');
    state.fpTab = 'art';
    syncEmbed();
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
    tapCount = 0;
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
    tapCount = 0;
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
        case 'row':
        case 'play':
          evt.preventDefault();
          playFromList(id);
          break;
        case 'menu': {
          evt.stopPropagation();
          const r = btn.getBoundingClientRect();
          openMenu(id, r.right - 214, r.bottom + 6);
          break;
        }
        case 'dl':
          evt.stopPropagation();
          toggleDownload(byId(id));
          break;
        case 'dl-remove':
          evt.stopPropagation();
          toggleDownload(byId(id));
          break;
        case 'go-tracks': setView('tracks'); break;
        case 'go-downloads': setView('downloads'); break;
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
        case 'theme': setTheme(btn.dataset.themeValue); break;
        case 'sync': cloudSync(false); break;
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
    $('#sidePlaylistNew').addEventListener('click', (e) => { e.stopPropagation(); promptNewPlaylist(); });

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
      if (['tracks', 'downloads'].indexOf(state.view) < 0) setView('tracks', { keepQuery: true });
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

    el.btnTheme.addEventListener('click', () => setTheme(currentTheme() === 'dark' ? 'light' : 'dark'));
    el.btnSettings.addEventListener('click', () => setView('settings'));

    // 좋아요
    el.pbLike.addEventListener('click', () => { if (state.current) toggleLike(state.current.id); else SONA.toast('재생 중인 곡이 없어요'); });
    el.fpLike.addEventListener('click', () => { if (state.current) toggleLike(state.current.id); else SONA.toast('재생 중인 곡이 없어요'); });

    // 다운로드 버튼들
    [el.pbDl, el.npDl, el.fpDl].forEach((b) => {
      if (!b) return;
      b.addEventListener('click', (e) => { e.stopPropagation(); toggleDownloadCurrent(); });
    });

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
    el.fpMore.addEventListener('click', () => {
      if (!state.current) return;
      const r = el.fpMore.getBoundingClientRect();
      openMenu(state.current.id, r.right - 214, r.bottom + 8);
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
      else if (act === 'open-ext') {
        const t = byId(id);
        if (t && (t.externalUrl || t.embedUrl)) window.open(t.externalUrl || t.embedUrl, '_blank', 'noopener');
      }
      else if (act === 'dl' || act === 'dl-remove') toggleDownload(byId(id));
      else if (act === 'adm-edit') { const t = byId(id); if (t && SONA.Admin) SONA.Admin.editCloud(t.cloudId || t.id); }
      else if (act === 'adm-del') { const t = byId(id); if (t && SONA.Admin) SONA.Admin.deleteCloud(t.cloudId || t.id); }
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
    Player.on('hint', (e) => SONA.toast((e && e.message) || '임베드 플레이어에서 직접 재생을 눌러 주세요', 2600));
    Player.on('embedreplay', () => { syncEmbed(true); });
    Player.on('volume', () => renderTransport());
    Player.on('settings', () => {
      SONA.safeStorage.set('sona.shuffle', Player.shuffle ? '1' : '0');
      SONA.safeStorage.set('sona.repeat', Player.repeat);
      renderTransport();
    });
    Player.on('queue', () => { renderQueue(); });

    // 네트워크가 돌아오면 목록만 조용히 갱신
    window.addEventListener('online', () => { cloudSync(true); });
    window.addEventListener('offline', () => { SONA.toast('오프라인 · 다운로드된 곡은 그대로 재생돼요', 3000); });

    // 화면 폭이 바뀌면 임베드 플레이어를 알맞은 자리(지금 재생 · 미니 도크 · 전체화면)로 옮긴다
    window.addEventListener('resize', SONA.debounce(() => {
      if (state.current && isEmbedTrack(state.current)) syncEmbed();
    }, 180));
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
    syncDownloadUI();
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
    el.pbDl = $('#pbDl');
    el.npDl = $('#npDl');
    el.fpDl = $('#fpDl');
    el.sidePlaylists = $('#sidePlaylists');
    el.tabbar = $('#tabbar');
    el.miniplayer = $('#miniplayer');
    el.mpOpen = $('#mpOpen');
    el.mpPlay = $('#mpPlay');
    el.mpNext = $('#mpNext');
    el.mpTitle = $('#mpTitle');
    el.mpArtist = $('#mpArtist');
    el.mpProv = $('#mpProv');
    el.mpArtImg = $('#mpArtImg');
    el.mpLineFill = $('#mpLineFill');
    el.miniEmbed = $('#miniEmbed');
    el.npTitle = $('#npTitle');
    el.npArtist = $('#npArtist');
    el.npArt = $('#npArt');
    el.npArtWrap = $('#npArtWrap');
    el.npEmbed = $('#npEmbed');
    el.npProv = $('#npProv');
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
    el.pbProv = $('#pbProv');
    el.pbDl = $('#pbDl');
    el.pbEmbedNote = $('#pbEmbedNote');
    el.pbEmbedText = $('#pbEmbedText');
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
    el.fpArtWrap = $('#fpArtWrap');
    el.fpEmbed = $('#fpEmbed');
    el.fpEmbedNote = $('#fpEmbedNote');
    el.fpProv = $('#fpProv');
    el.fpDlLabel = $('#fpDlLabel');
    el.fpPlay = $('#fpPlay');
    el.fpNext = $('#fpNext');
    el.fpPrev = $('#fpPrev');
    el.fpShuffle = $('#fpShuffle');
    el.fpRepeat = $('#fpRepeat');
    el.fpClose = $('#fpClose');
    el.fpMore = $('#fpMore');
    el.fpLyricsToggle = $('#fpLyricsToggle');
    el.fpQueueBtn = $('#fpQueueBtn');
    el.fpCur = $('#fpCur');
    el.fpDur = $('#fpDur');
    el.fpBar = $('#fpBar');
    el.fpFill = $('#fpFill');
    el.fpThumb = $('#fpThumb');
    el.modalRoot = $('#modalRoot');
    el.contextMenu = $('#contextMenu');
    el.toast = $('#toast');
    el.splash = $('#splash');
  }

  async function boot() {
    cacheEls();
    try {
      await pruneLegacyLocal();
      state.tracks = await DB.allTracks();
      state.playlists = await DB.allPlaylists();
    } catch (e) {
      console.error('저장소를 열지 못했어요', e);
      SONA.toast('저장소를 열지 못했어요. 시크릿 모드에서는 저장이 안 될 수 있어요.', 4000);
    }
    await Offline.load();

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

    // 스플래시
    setTimeout(() => {
      el.splash.classList.add('off');
      setTimeout(() => { el.splash.style.display = 'none'; }, 520);
    }, 420);

    registerSW();

    // 저장소에서 목록을 조용히 새로 불러온다 (실패하면 이 기기에 남은 목록으로 동작)
    setTimeout(() => cloudSync(true), 300);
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
    // 새 버전이 이전 캐시를 이어받을 때의 새로 열기는 index.html 인라인 스크립트가 처리한다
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
    toggleDownload,
    syncCloud: cloudSync,
    async reloadTracks() { state.tracks = await DB.allTracks(); render(); return state.tracks; }
  };
})();
