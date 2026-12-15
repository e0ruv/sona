/* SONA — 관리자 (로고 3회 터치 → 비밀번호 6160)
   평상시 화면에는 클라우드 업로드/관리 UI를 두지 않고, 여기서만 다룬다.
   · GitHub PAT 연결·확인
   · 클라우드(e0ruv/sona)에 새 곡 올리기 (음원·LRC·커버·영상)
   · 기존 클라우드 곡 수정 / 삭제
   · 내 기기 곡 클라우드로 올리기 */
(function () {
  'use strict';
  const SONA = window.SONA;
  const $ = SONA.$;
  const esc = SONA.escapeHTML;
  const fmt = SONA.fmtTime;
  const DB = SONA.DB;
  const Cloud = SONA.Cloud;

  const admin = {
    open: false,
    busy: false,
    status: '',
    statusKind: '',
    cloudList: null,
    cloudError: '',
    draft: { audio: null, cover: null, video: null, lrc: null }
  };

  function panel() { return $('#adminPanel'); }
  function app() { return window.SONA_APP; }

  function setStatus(msg, kind) {
    admin.status = msg || '';
    admin.statusKind = kind || '';
    const line = $('#adStatus');
    if (!line) return;
    line.classList.remove('ok', 'err');
    if (admin.statusKind) line.classList.add(admin.statusKind);
    line.querySelector('span:last-child').textContent = admin.status || '준비됨';
    const dot = line.querySelector('.status-dot');
    if (dot) {
      dot.classList.toggle('ok', admin.statusKind === 'ok');
      dot.classList.toggle('err', admin.statusKind === 'err');
    }
  }

  /* ============================================================ render */
  function render() {
    const host = panel();
    if (!host) return;
    const cfg = Cloud.cfg();
    const connected = Cloud.isConnected();
    const list = admin.cloudList;
    const locals = (app().state.tracks || []).filter((t) => t.source !== 'cloud' && !t.cloudId);

    host.innerHTML = `
      <div class="ad-inner">
        <header class="ad-head">
          <div class="ad-title">
            <img src="./icons/mark-96.png" alt="" width="38" height="38">
            <div>
              <h2>관리자</h2>
              <p>${esc(cfg.owner)}/${esc(cfg.repo)} · 클라우드 음악 관리</p>
            </div>
          </div>
          <div class="ad-tools">
            <button class="btn ad-lock" data-ad="lock"><svg class="ico"><use href="#i-check"/></svg>잠금</button>
            <button class="mini-btn" data-ad="close" aria-label="관리자 닫기"><svg class="ico"><use href="#i-close"/></svg></button>
          </div>
        </header>

        <div class="ad-grid">
          <section class="card ad-card">
            <div class="card-head"><svg class="ico"><use href="#i-cloud"/></svg><h3>GitHub 연결</h3>
              <span class="badge ${connected ? 'cloud' : 'gray'}">${connected ? '토큰 저장됨' : '토큰 없음'}</span>
            </div>
            <p class="desc">저장소의 <code>data/tracks.json</code>과 <code>data/media/</code>에 곡을 보관해요. PAT는 이 브라우저에만 저장됩니다.</p>
            <div class="field-row">
              <div class="field"><label for="adOwner">소유자</label><input class="input" id="adOwner" value="${esc(cfg.owner)}" autocomplete="off" spellcheck="false"></div>
              <div class="field"><label for="adRepo">저장소</label><input class="input" id="adRepo" value="${esc(cfg.repo)}" autocomplete="off" spellcheck="false"></div>
            </div>
            <div class="field"><label for="adToken">Personal Access Token (Contents: Read and write)</label>
              <input class="input" id="adToken" type="password" placeholder="ghp_… / github_pat_…" value="${esc(cfg.token)}" autocomplete="off" spellcheck="false">
              <p class="hint">GitHub → Settings → Developer settings → Fine-grained tokens 에서 이 저장소만 선택해 발급하세요.</p>
            </div>
            <div class="card-actions">
              <button class="btn" data-ad="save">저장</button>
              <button class="btn" data-ad="test">연결 확인</button>
              <button class="btn" data-ad="pull">목록 새로고침</button>
            </div>
          </section>

          <section class="card ad-card">
            <div class="card-head"><svg class="ico"><use href="#i-upload"/></svg><h3>새 곡 올리기</h3><span class="badge cloud">클라우드</span></div>
            <p class="desc">음원과 LRC·커버·영상을 함께 올리면 폰과 PC 어디서든 같은 곡으로 보여요.</p>
            <div class="field-row">
              <div class="field"><label>음원 파일 *</label>
                <div class="file-field"><input class="input" id="adAudioName" value="" placeholder="선택 안 함" readonly><button class="file-pick" data-ad="pick-audio">선택</button></div>
                <input type="file" id="adAudioFile" accept="audio/*,.mp3,.m4a,.wav,.flac,.ogg" hidden>
              </div>
              <div class="field"><label>커버 이미지</label>
                <div class="file-field"><input class="input" id="adCoverName" value="" placeholder="선택 안 함" readonly><button class="file-pick" data-ad="pick-cover">선택</button></div>
                <input type="file" id="adCoverFile" accept="image/*" hidden>
              </div>
            </div>
            <div class="field-row">
              <div class="field"><label>LRC 가사</label>
                <div class="file-field"><input class="input" id="adLrcName" value="" placeholder="선택 안 함" readonly><button class="file-pick" data-ad="pick-lrc">선택</button></div>
                <input type="file" id="adLrcFile" accept=".lrc,text/plain" hidden>
              </div>
              <div class="field"><label>영상 (mp4)</label>
                <div class="file-field"><input class="input" id="adVideoName" value="" placeholder="선택 안 함" readonly><button class="file-pick" data-ad="pick-video">선택</button></div>
                <input type="file" id="adVideoFile" accept="video/mp4,video/webm" hidden>
              </div>
            </div>
            <div class="field-row">
              <div class="field"><label for="adTitle">제목</label><input class="input" id="adTitle" placeholder="비우면 파일명 사용"></div>
              <div class="field"><label for="adArtist">아티스트</label><input class="input" id="adArtist" placeholder="아티스트"></div>
            </div>
            <div class="field"><label for="adAlbum">앨범</label><input class="input" id="adAlbum" placeholder="앨범 (선택)"></div>
            <div class="card-actions">
              <button class="btn primary" data-ad="upload"><svg class="ico"><use href="#i-cloud"/></svg>클라우드에 올리기</button>
              <button class="btn" data-ad="reset-form">입력 비우기</button>
            </div>
          </section>

          <section class="card ad-card ad-wide">
            <div class="card-head"><svg class="ico"><use href="#i-list"/></svg><h3>클라우드 곡 관리</h3>
              <span class="badge gray">${list ? list.length + '곡' : (admin.cloudError ? '불러오기 실패' : '—')}</span>
            </div>
            <p class="desc">올라간 곡의 정보를 고치거나 클라우드에서 지울 수 있어요.</p>
            ${list === null
              ? '<p class="side-empty">GitHub를 연결하고 ‘목록 새로고침’을 눌러 주세요.</p>'
              : (list.length
                ? `<div class="ad-list">${list.map(cloudRowHTML).join('')}</div>`
                : '<p class="side-empty">아직 클라우드에 올린 곡이 없어요.</p>')}
            ${admin.cloudError ? `<p class="hint ad-err">${esc(admin.cloudError)}</p>` : ''}
          </section>

          <section class="card ad-card ad-wide">
            <div class="card-head"><svg class="ico"><use href="#i-folder"/></svg><h3>내 기기 곡 올리기</h3><span class="badge gray">${locals.length}곡</span></div>
            <p class="desc">이 기기에만 있는 곡을 클라우드로 올리면 다른 기기에서도 같은 목록으로 들을 수 있어요.</p>
            ${locals.length
              ? `<div class="ad-list">${locals.map(localRowHTML).join('')}</div>
                 <div class="card-actions" style="margin-top:12px"><button class="btn" data-ad="push-all">내 기기 곡 모두 올리기</button></div>`
              : '<p class="side-empty">올릴 곡이 없어요. 이미 모두 클라우드에 있거나, 이 기기에 곡이 없습니다.</p>'}
          </section>

          <div class="status-line ad-status" id="adStatus">
            <span class="status-dot ${admin.statusKind}"></span><span>${esc(admin.status || '준비됨')}</span>
          </div>
        </div>
      </div>`;

    bindForm();
  }

  function cloudRowHTML(t) {
    const cover = t.coverUrl
      ? `<img src="${esc(t.coverUrl)}" alt="" loading="lazy">`
      : `<span class="ad-ph"><svg class="ico"><use href="#i-lyrics"/></svg></span>`;
    return `<div class="ad-row" data-id="${esc(t.cloudId || t.id)}">
      <span class="ad-cover">${cover}</span>
      <span class="ad-meta">
        <span class="ad-t">${esc(t.title || '제목 없음')}</span>
        <span class="ad-s">${esc(t.artist || '알 수 없는 아티스트')}${t.duration ? ' · ' + fmt(t.duration) : ''}${t.lrc ? ' · 가사' : ''}</span>
      </span>
      <button class="btn sm" data-ad="edit" data-id="${esc(t.cloudId || t.id)}">수정</button>
      <button class="btn sm danger" data-ad="del" data-id="${esc(t.cloudId || t.id)}">삭제</button>
    </div>`;
  }

  function localRowHTML(t) {
    return `<div class="ad-row" data-id="${esc(t.id)}">
      <span class="ad-cover"><span class="ad-ph"><svg class="ico"><use href="#i-lyrics"/></svg></span></span>
      <span class="ad-meta">
        <span class="ad-t">${esc(t.title || '제목 없음')}</span>
        <span class="ad-s">${esc(t.artist || '알 수 없는 아티스트')}${t.duration ? ' · ' + fmt(t.duration) : ''}</span>
      </span>
      <button class="btn sm" data-ad="push" data-id="${esc(t.id)}">올리기</button>
    </div>`;
  }

  /* ============================================================ form */
  function bindForm() {
    const audio = $('#adAudioFile');
    const pick = (inputId, nameId, key) => {
      const inp = $('#' + inputId);
      if (!inp) return;
      inp.addEventListener('change', () => {
        const f = inp.files && inp.files[0];
        admin.draft[key] = f || null;
        const name = $('#' + nameId);
        if (name) name.value = f ? f.name : '';
      });
    };
    pick('adAudioFile', 'adAudioName', 'audio');
    pick('adCoverFile', 'adCoverName', 'cover');
    pick('adVideoFile', 'adVideoName', 'video');
    pick('adLrcFile', 'adLrcName', 'lrc');
    if (audio) audio.value = '';
  }

  function readCreds() {
    const patch = {};
    const owner = ($('#adOwner') || {}).value;
    const repo = ($('#adRepo') || {}).value;
    const token = ($('#adToken') || {}).value;
    if (owner) patch.owner = owner;
    if (repo) patch.repo = repo;
    if (token) patch.token = token;
    Cloud.saveCreds(patch);
    return Cloud.cfg();
  }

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

  function readDuration(blob) {
    return new Promise((resolve) => {
      const url = URL.createObjectURL(blob);
      const a = new Audio();
      let done = false;
      const finish = (v) => {
        if (done) return;
        done = true;
        a.removeAttribute('src');
        try { URL.revokeObjectURL(url); } catch (e) { /* ignore */ }
        resolve(v);
      };
      const timer = setTimeout(() => finish(0), 8000);
      a.preload = 'metadata';
      a.onloadedmetadata = () => { clearTimeout(timer); finish(isFinite(a.duration) ? a.duration : 0); };
      a.onerror = () => { clearTimeout(timer); finish(0); };
      a.src = url;
    });
  }

  async function uploadNew() {
    if (admin.busy) return;
    const audioFile = admin.draft.audio;
    if (!audioFile) { setStatus('음원 파일을 먼저 선택하세요', 'err'); return; }
    if (!Cloud.isConnected()) { setStatus('GitHub 토큰을 저장한 뒤 연결 확인을 먼저 해 주세요', 'err'); return; }

    admin.busy = true;
    setStatus('올리는 중…');
    const id = SONA.uid('ad');
    const audioKey = id + '.audio';
    const keys = [audioKey];
    try {
      await DB.putBlob(audioKey, audioFile);
      let coverKey = null;
      let videoKey = null;
      let coverName = '';
      if (admin.draft.cover) {
        coverKey = id + '.cover';
        keys.push(coverKey);
        await DB.putBlob(coverKey, admin.draft.cover);
        coverName = admin.draft.cover.name;
      }
      if (admin.draft.video) {
        videoKey = id + '.video';
        keys.push(videoKey);
        await DB.putBlob(videoKey, admin.draft.video);
      }
      const lrc = admin.draft.lrc ? await readTextSmart(admin.draft.lrc) : '';
      const duration = await readDuration(audioFile);
      const title = (($('#adTitle') || {}).value || '').trim() || SONA.cleanTitle(audioFile.name);

      const track = {
        id: 'tr_' + id,
        source: 'local',
        title,
        artist: (($('#adArtist') || {}).value || '').trim() || '알 수 없는 아티스트',
        album: (($('#adAlbum') || {}).value || '').trim(),
        fileName: audioFile.name,
        size: audioFile.size,
        duration,
        lrc,
        audioKey,
        coverKey,
        coverName,
        videoKey,
        createdAt: Date.now(),
        updatedAt: Date.now()
      };

      const saved = await Cloud.pushTrack(track, (msg) => setStatus(msg));
      await loadCloudList(true);
      await app().syncCloud(true);
      await app().reloadTracks();
      resetForm();
      render();
      setStatus('올렸어요 · ' + (saved.title || title), 'ok');
    } catch (e) {
      setStatus('올리지 못했어요: ' + (e.message || e), 'err');
    } finally {
      for (const key of keys) {
        try { await DB.deleteBlob(key); } catch (e) { /* ignore */ }
      }
      admin.busy = false;
    }
  }

  function resetForm() {
    admin.draft = { audio: null, cover: null, video: null, lrc: null };
    ['adAudioFile', 'adCoverFile', 'adVideoFile', 'adLrcFile'].forEach((id) => {
      const el = $('#' + id);
      if (el) el.value = '';
    });
    ['adAudioName', 'adCoverName', 'adVideoName', 'adLrcName', 'adTitle', 'adArtist', 'adAlbum'].forEach((id) => {
      const el = $('#' + id);
      if (el) el.value = '';
    });
  }

  /* ============================================================ cloud */
  async function loadCloudList(silent) {
    if (!Cloud.isConnected()) {
      admin.cloudList = null;
      admin.cloudError = '';
      if (!silent) setStatus('GitHub 토큰이 없어요', 'err');
      return;
    }
    if (!silent) setStatus('클라우드 목록 불러오는 중…');
    try {
      admin.cloudList = await Cloud.pull();
      admin.cloudError = '';
      if (!silent) setStatus(admin.cloudList.length + '곡을 불러왔어요', 'ok');
    } catch (e) {
      admin.cloudList = [];
      admin.cloudError = e.message || '불러오기 실패';
      if (!silent) setStatus('불러오지 못했어요: ' + admin.cloudError, 'err');
    }
  }

  async function testConnection() {
    readCreds();
    setStatus('GitHub에 확인 중…');
    try {
      const info = await Cloud.test();
      setStatus(info.repo + ' 연결 확인됨', 'ok');
    } catch (e) {
      setStatus('연결 실패: ' + (e.message || e), 'err');
    }
    render();
    setStatus(admin.status, admin.statusKind);
  }

  async function refreshCloud(showStatus) {
    if (!Cloud.isConnected()) { setStatus('GitHub 토큰이 없어요', 'err'); return; }
    await loadCloudList();
    try { await app().syncCloud(true); } catch (e) { /* ignore */ }
    await app().reloadTracks();
    render();
    if (showStatus) setStatus(admin.status, admin.statusKind);
  }

  function findCloud(id) {
    return (admin.cloudList || []).find((t) => String(t.cloudId || t.id) === String(id)) || null;
  }

  function editCloud(id) {
    const track = findCloud(id);
    if (!track) return;
    app().openModal(`
      <div class="modal-head">
        <div><h3>클라우드 곡 수정</h3><p>${esc(track.fileName || 'song')}</p></div>
        <button class="modal-close" data-act="close-modal"><svg class="ico"><use href="#i-close"/></svg></button>
      </div>
      <div class="field-row">
        <div class="field"><label for="adEditTitle">제목</label><input class="input" id="adEditTitle" value="${esc(track.title || '')}"></div>
        <div class="field"><label for="adEditArtist">아티스트</label><input class="input" id="adEditArtist" value="${esc(track.artist || '')}"></div>
      </div>
      <div class="field"><label for="adEditAlbum">앨범</label><input class="input" id="adEditAlbum" value="${esc(track.album || '')}"></div>
      <div class="field"><label for="adEditLrc">가사 (LRC)</label><textarea class="textarea" id="adEditLrc" placeholder="[00:12.30] 첫 번째 줄">${esc(track.lrc || '')}</textarea></div>
      <div class="modal-actions">
        <button class="btn" data-act="close-modal">취소</button>
        <button class="btn primary" id="adEditSave">저장</button>
      </div>`);
    const save = $('#adEditSave');
    if (save) {
      save.addEventListener('click', async () => {
        const next = Object.assign({}, track, {
          title: $('#adEditTitle').value.trim() || track.title,
          artist: $('#adEditArtist').value.trim() || track.artist,
          album: $('#adEditAlbum').value.trim(),
          lrc: $('#adEditLrc').value
        });
        save.disabled = true;
        setStatus('수정 저장 중…');
        try {
          await Cloud.pushTrack(next);
          app().closeModal();
          await refreshCloud();
          setStatus('수정했어요 · ' + next.title, 'ok');
        } catch (e) {
          setStatus('수정 실패: ' + (e.message || e), 'err');
          save.disabled = false;
        }
      });
    }
  }

  function confirmAdmin(title, desc) {
    return new Promise((resolve) => {
      app().openModal(`
        <div class="modal-head"><div><h3>${esc(title)}</h3><p>${esc(desc)}</p></div>
          <button class="modal-close" data-act="close-modal"><svg class="ico"><use href="#i-close"/></svg></button></div>
        <div class="modal-actions">
          <button class="btn" id="adConfirmNo">취소</button>
          <button class="btn danger" id="adConfirmYes">삭제</button>
        </div>`);
      const no = $('#adConfirmNo');
      const yes = $('#adConfirmYes');
      if (no) no.addEventListener('click', () => { app().closeModal(); resolve(false); });
      if (yes) yes.addEventListener('click', () => { app().closeModal(); resolve(true); });
    });
  }

  async function deleteCloud(id) {
    const track = findCloud(id);
    if (!track) return;
    const ok = await confirmAdmin('클라우드에서 삭제할까요?', '‘' + track.title + '’의 음원·커버·영상과 목록 항목을 저장소에서 지웁니다.');
    if (!ok) return;
    setStatus('삭제 중…');
    try {
      await Cloud.remove(track);
      await refreshCloud();
      setStatus('삭제했어요 · ' + track.title, 'ok');
    } catch (e) {
      setStatus('삭제 실패: ' + (e.message || e), 'err');
    }
  }

  async function pushLocal(id) {
    const track = (app().state.tracks || []).find((t) => t.id === id);
    if (!track) return;
    if (!Cloud.isConnected()) { setStatus('GitHub 토큰을 먼저 저장하세요', 'err'); return; }
    setStatus('올리는 중… ' + track.title);
    try {
      const saved = await Cloud.pushTrack(track);
      track.cloudId = saved.cloudId;
      track.path = saved.path;
      track.coverPath = saved.coverPath;
      track.videoPath = saved.videoPath;
      await DB.putTrack(track);
      await refreshCloud();
      setStatus('올렸어요 · ' + track.title, 'ok');
    } catch (e) {
      setStatus('올리지 못했어요: ' + (e.message || e), 'err');
    }
  }

  async function pushAllLocal() {
    const list = (app().state.tracks || []).filter((t) => t.source !== 'cloud' && !t.cloudId);
    if (!list.length) { setStatus('올릴 곡이 없어요', 'err'); return; }
    if (!Cloud.isConnected()) { setStatus('GitHub 토큰을 먼저 저장하세요', 'err'); return; }
    let done = 0;
    let failed = 0;
    for (const track of list) {
      setStatus('올리는 중… (' + (done + failed + 1) + '/' + list.length + ') ' + track.title);
      try {
        const saved = await Cloud.pushTrack(track);
        track.cloudId = saved.cloudId;
        track.path = saved.path;
        track.coverPath = saved.coverPath;
        track.videoPath = saved.videoPath;
        await DB.putTrack(track);
        done++;
      } catch (e) {
        failed++;
      }
    }
    await refreshCloud();
    setStatus(done + '곡 올림' + (failed ? ' · ' + failed + '곡 실패' : ''), failed ? 'err' : 'ok');
  }

  /* ============================================================ events */
  async function onAction(evt) {
    const btn = evt.target.closest('[data-ad]');
    if (!btn) return;
    const act = btn.dataset.ad;
    const id = btn.dataset.id;
    switch (act) {
      case 'close': close(); break;
      case 'lock': app().lockAdmin(); break;
      case 'save': readCreds(); setStatus('연결 정보를 저장했어요', 'ok'); render(); setStatus('연결 정보를 저장했어요', 'ok'); break;
      case 'test': testConnection(); break;
      case 'pull': refreshCloud(); break;
      case 'pick-audio': $('#adAudioFile').click(); break;
      case 'pick-cover': $('#adCoverFile').click(); break;
      case 'pick-video': $('#adVideoFile').click(); break;
      case 'pick-lrc': $('#adLrcFile').click(); break;
      case 'reset-form': resetForm(); break;
      case 'upload': uploadNew(); break;
      case 'edit': editCloud(id); break;
      case 'del': deleteCloud(id); break;
      case 'push': pushLocal(id); break;
      case 'push-all': pushAllLocal(); break;
      default: break;
    }
  }

  function open() {
    const host = panel();
    if (!host) return;
    admin.open = true;
    host.classList.add('open');
    host.setAttribute('aria-hidden', 'false');
    document.body.classList.add('admin-open');
    render();
    if (Cloud.isConnected()) loadCloudList(true).then(() => { if (admin.open) { render(); setStatus('목록을 새로고침했어요', 'ok'); } });
  }

  function close() {
    const host = panel();
    admin.open = false;
    if (!host) return;
    host.classList.remove('open');
    host.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('admin-open');
  }

  function isOpen() { return admin.open; }

  function init() {
    const host = panel();
    if (!host) return;
    host.addEventListener('click', onAction);
  }

  SONA.Admin = { init, open, close, isOpen, render, state: admin };
  if (document.readyState !== 'loading') init();
  else document.addEventListener('DOMContentLoaded', init);
})();
