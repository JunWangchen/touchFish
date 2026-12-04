/*
 * 腾讯视频侧栏 Webview：栏目 / 搜索 / 剧集选择 / 手机号验证码登录，
 * 播放交给编辑器背景层（见 src/background）。
 */
import { KsnCategory } from "../api/ksnnhbj";

export interface TencentViewOptions {
  patched: boolean;
  muted: boolean;
  loggedIn: boolean;
}

export function getTencentViewHtml(
  categories: KsnCategory[],
  options: TencentViewOptions,
): string {
  const patched = options.patched ? "true" : "false";
  const muted = options.muted ? "true" : "false";
  const loggedIn = options.loggedIn ? "true" : "false";
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: http: data:; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src https: http:;" />
  <title>腾讯视频</title>
  <style>
    * { box-sizing: border-box; }
    html, body {
      margin: 0; padding: 0; height: 100%; overflow: hidden;
      background: transparent; color: var(--vscode-foreground, #ddd);
      font-family: var(--vscode-font-family, sans-serif);
      font-size: var(--vscode-font-size, 12px);
    }
    .wrap { display: flex; flex-direction: column; height: 100%; }
    .brand {
      padding: 8px 9px 5px; font-weight: 600; letter-spacing: .4px;
      color: var(--vscode-textLink-foreground, #4ea1ff);
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }
    .auth {
      display: flex; align-items: center; gap: 5px; flex-wrap: wrap;
      padding: 0 8px 6px; font-size: 10px;
      color: var(--vscode-descriptionForeground, #999);
    }
    .auth [hidden] { display: none; }
    .auth .status { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .cats { display: flex; flex-wrap: wrap; gap: 4px; padding: 0 8px 6px; }
    .cat {
      padding: 2px 7px; border-radius: 10px; cursor: pointer; font-size: 11px;
      border: 1px solid var(--vscode-panel-border, rgba(128,128,128,.35));
      color: var(--vscode-descriptionForeground, #bbb);
    }
    .cat.active {
      background: var(--vscode-button-background, #0e639c);
      color: var(--vscode-button-foreground, #fff); border-color: transparent;
    }
    .search {
      margin: 0 8px 6px; padding: 4px 6px; width: calc(100% - 16px);
      border-radius: 4px; outline: none; font-size: 11px;
      border: 1px solid var(--vscode-input-border, rgba(128,128,128,.35));
      background: var(--vscode-input-background, rgba(255,255,255,.08));
      color: var(--vscode-input-foreground, inherit);
    }
    .search-bar {
      display: flex; align-items: center; gap: 6px; padding: 0 8px 6px;
      font-size: 10px; color: var(--vscode-descriptionForeground, #bbb);
    }
    .search-bar[hidden] { display: none; }
    .search-bar span { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .list { flex: 1; overflow-y: auto; padding: 0 4px 6px; }
    .list::-webkit-scrollbar, .eps::-webkit-scrollbar { width: 5px; }
    .list::-webkit-scrollbar-thumb, .eps::-webkit-scrollbar-thumb { background: rgba(128,128,128,.4); border-radius: 3px; }
    .card {
      display: flex; gap: 6px; align-items: center; padding: 5px 4px;
      border-radius: 5px; cursor: pointer;
    }
    .card:hover, .card.active { background: rgba(128,128,128,.2); }
    .card img { width: 30px; height: 44px; object-fit: cover; border-radius: 3px; background: #222; flex: none; }
    .card .meta { min-width: 0; flex: 1; }
    .card .name { font-size: 11px; line-height: 1.3; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .card .sub { font-size: 10px; color: var(--vscode-descriptionForeground, #999); margin-top: 3px; }
    .eps {
      display: flex; flex-wrap: wrap; gap: 4px; padding: 6px 8px;
      max-height: 116px; overflow-y: auto;
      border-top: 1px solid var(--vscode-panel-border, rgba(128,128,128,.3));
    }
    .eps[hidden] { display: none; }
    .ep {
      padding: 2px 6px; border-radius: 4px; cursor: pointer; font-size: 10px;
      border: 1px solid var(--vscode-panel-border, rgba(128,128,128,.35));
      color: var(--vscode-descriptionForeground, #bbb);
    }
    .ep.active {
      background: var(--vscode-button-background, #0e639c);
      color: var(--vscode-button-foreground, #fff); border-color: transparent;
    }
    .foot {
      display: flex; align-items: center; gap: 5px; flex-wrap: wrap;
      padding: 6px 8px; border-top: 1px solid var(--vscode-panel-border, rgba(128,128,128,.3));
    }
    .foot label { display: flex; align-items: center; gap: 3px; font-size: 10px; white-space: nowrap; }
    .foot input[type="range"] { width: 48px; accent-color: var(--vscode-focusBorder, #007fd4); }
    .foot select {
      font-size: 10px; padding: 1px 3px; max-width: 76px; border-radius: 4px;
      border: 1px solid var(--vscode-panel-border, rgba(128,128,128,.35));
      background: var(--vscode-input-background, rgba(255,255,255,.08)); color: inherit;
    }
    .playbar {
      display: flex; align-items: center; gap: 6px; padding: 5px 8px;
      border-top: 1px solid var(--vscode-panel-border, rgba(128,128,128,.3));
    }
    .playbar input[type="range"] { flex: 1; min-width: 0; accent-color: var(--vscode-focusBorder, #007fd4); }
    .playbar .time {
      font-size: 10px; white-space: nowrap; font-variant-numeric: tabular-nums;
      color: var(--vscode-descriptionForeground, #bbb);
    }
    button {
      padding: 2px 7px; font-size: 10px; cursor: pointer; border-radius: 4px;
      border: 1px solid var(--vscode-panel-border, rgba(128,128,128,.35));
      background: var(--vscode-button-secondaryBackground, rgba(128,128,128,.18));
      color: inherit;
    }
    button:hover { filter: brightness(1.15); }
    .hint { padding: 8px; font-size: 10px; color: var(--vscode-descriptionForeground, #999); line-height: 1.6; }
    #toast {
      position: absolute; left: 50%; bottom: 44px; transform: translateX(-50%);
      padding: 4px 10px; border-radius: 5px; font-size: 11px; max-width: 90%;
      background: rgba(0,0,0,.75); color: #fff; opacity: 0;
      transition: opacity .2s; pointer-events: none;
    }
    #toast.show { opacity: 1; }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="brand">腾讯视频 · 背景播放</div>
    <div class="auth">
      <button id="loginBtn" type="button">手机号验证码登录</button>
      <span class="status" id="authStatus">未登录 · 登录后可选高清画质</span>
      <button id="logoutBtn" type="button" hidden>退出登录</button>
    </div>
    <div class="cats" id="cats"></div>
    <input id="search" class="search" placeholder="搜索片名后回车" />
    <div class="search-bar" id="searchBar" hidden>
      <span id="searchLabel"></span>
      <button id="clearSearch" type="button">返回榜单</button>
    </div>
    <div class="list" id="list"></div>
    <div class="eps" id="eps" hidden></div>
    <div class="playbar">
      <input id="bgSeek" type="range" min="0" max="1000" step="1" value="0" disabled />
      <span class="time" id="timeLabel">0:00 / 0:00</span>
    </div>
    <div class="foot">
      <button id="bgToggleBtn" type="button">暂停/继续</button>
      <button id="nextBtn" type="button">下一集</button>
      <button id="soundBtn" type="button">声音：开</button>
      <label>画质 <select id="qualitySel"></select></label>
      <button id="hideBtn" type="button">隐藏背景</button>
      <label>透明 <input id="bgOpacity" type="range" min="10" max="100" /></label>
      <button id="restoreBtn" type="button">还原编辑器</button>
    </div>
  </div>
  <div id="toast"></div>
  <script>
    const vscode = acquireVsCodeApi();
    const PATCHED = ${patched};
    const INITIAL_MUTED = ${muted};
    const INITIAL_LOGGED_IN = ${loggedIn};
    const listEl = document.getElementById('list');
    const catsEl = document.getElementById('cats');
    const epsEl = document.getElementById('eps');
    const toastEl = document.getElementById('toast');
    const categories = ${JSON.stringify(categories)};
    const pending = new Map();
    let seq = 0;
    let toastTimer = null;
    const state = {
      category: categories.length ? categories[0].id : 2,
      page: 1, vod: null, episodes: [], index: -1, keyword: '',
      currentUrl: '', currentTitle: '', bgPlaying: true,
      muted: INITIAL_MUTED, loggedIn: INITIAL_LOGGED_IN,
      sources: [], sortedSources: [],
      quality: Number(localStorage.getItem('ksn.quality') || '0'),
      progress: { current: 0, duration: 0 },
      seeking: false, seekTimer: null
    };

    function toast(text) {
      toastEl.textContent = text;
      toastEl.classList.add('show');
      clearTimeout(toastTimer);
      toastTimer = setTimeout(function () { toastEl.classList.remove('show'); }, 2400);
    }
    function esc(text) {
      return String(text == null ? '' : text).replace(/[&<>"']/g, function (c) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
      });
    }
    function request(command, payload) {
      return new Promise(function (resolve) {
        const uuid = 'k' + (++seq);
        pending.set(uuid, resolve);
        vscode.postMessage({ command: command, payload: payload || {}, uuid: uuid });
      });
    }

    function renderAuth() {
      document.getElementById('authStatus').textContent = state.loggedIn
        ? '已登录 · 可选高清画质'
        : '未登录 · 登录后可选高清画质';
      document.getElementById('loginBtn').hidden = state.loggedIn;
      document.getElementById('logoutBtn').hidden = !state.loggedIn;
    }
    function applyAuthState(payload) {
      state.loggedIn = !!payload.loggedIn;
      renderAuth();
      renderQuality();
    }
    function renderSound() {
      document.getElementById('soundBtn').textContent = state.muted ? '声音：关' : '声音：开';
    }

    window.addEventListener('message', function (event) {
      const msg = event.data || {};
      if (msg.uuid && pending.has(msg.uuid)) {
        pending.get(msg.uuid)(msg.payload || {});
        pending.delete(msg.uuid);
        return;
      }
      if (msg.command === 'TOGGLE_PLAY') toggleBackground();
      else if (msg.command === 'NEXT_EPISODE') nextEpisode();
      else if (msg.command === 'REFRESH') location.reload();
      else if (msg.command === 'BG_PROGRESS') updateProgress(msg.payload || {});
      else if (msg.command === 'TX_AUTH_SYNC') applyAuthState(msg.payload || {});
    });

    function formatTime(sec) {
      var s = Math.max(0, Math.floor(Number(sec) || 0));
      return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
    }
    function updateProgress(payload) {
      var duration = Number(payload.duration) || 0;
      var current = Number(payload.current) || 0;
      state.progress.duration = duration;
      if (state.seeking) { return; }
      state.progress.current = current;
      var seekEl = document.getElementById('bgSeek');
      seekEl.disabled = duration <= 0;
      if (duration > 0) {
        seekEl.max = String(Math.round(duration));
        seekEl.value = String(Math.min(current, duration));
      }
      document.getElementById('timeLabel').textContent =
        formatTime(current) + ' / ' + formatTime(duration);
    }
    function seekTo(value, final) {
      var duration = state.progress.duration;
      if (duration <= 0) { return; }
      var target = Math.min(Math.max(0, Number(value) || 0), duration);
      state.progress.current = target;
      document.getElementById('timeLabel').textContent =
        formatTime(target) + ' / ' + formatTime(duration);
      clearTimeout(state.seekTimer);
      if (final) {
        state.seeking = false;
        void request('BG_SEEK', { seconds: target });
      } else {
        state.seekTimer = setTimeout(function () {
          void request('BG_SEEK', { seconds: target });
        }, 180);
      }
    }

    function renderCats() {
      catsEl.innerHTML = categories.map(function (c) {
        return '<span class="cat' + (c.id === state.category ? ' active' : '') + '" data-id="' + c.id + '">' + esc(c.name) + '</span>';
      }).join('');
      catsEl.querySelectorAll('.cat').forEach(function (el) {
        el.addEventListener('click', function () {
          state.category = Number(el.dataset.id);
          state.page = 1;
          state.keyword = '';
          document.getElementById('searchBar').hidden = true;
          localStorage.setItem('ksn.category', String(state.category));
          renderCats();
          loadList();
        });
      });
    }

    async function loadList(page) {
      state.page = page || 1;
      listEl.innerHTML = '<div class="hint">加载中...</div>';
      const res = state.keyword
        ? await request('KSN_SEARCH', { keyword: state.keyword, page: state.page })
        : await request('KSN_LIST', { categoryId: state.category, page: state.page });
      if (!res.ok) { listEl.innerHTML = '<div class="hint">' + esc(res.msg) + '</div>'; return; }
      if (!res.list.length) { listEl.innerHTML = '<div class="hint">暂无内容</div>'; return; }
      if (!PATCHED) {
        listEl.insertAdjacentHTML('afterbegin', '<div class="hint">首次播放会注入编辑器背景层，需要重载窗口一次。</div>');
      }
      listEl.innerHTML += res.list.map(function (v, i) {
        return '<div class="card" data-i="' + i + '">' +
          '<img loading="lazy" src="' + esc(v.pic) + '" alt="" />' +
          '<div class="meta"><div class="name">' + esc(v.name) + '</div>' +
          '<div class="sub">' + esc(v.remarks || v.year || '') + (v.score ? ' · ' + v.score : '') + '</div></div>' +
        '</div>';
      }).join('');
      const cards = listEl.querySelectorAll('.card');
      cards.forEach(function (el) {
        el.addEventListener('click', function () {
          cards.forEach(function (x) { x.classList.remove('active'); });
          el.classList.add('active');
          selectVod(res.list[Number(el.dataset.i)]);
        });
      });
    }

    async function selectVod(vod) {
      state.vod = vod;
      state.episodes = [];
      state.index = -1;
      epsEl.hidden = true;
      const res = await request('KSN_DETAIL', { id: vod.id });
      if (!res.ok) { toast(res.msg); return; }
      state.episodes = res.episodes || [];
      epsEl.hidden = state.episodes.length === 0;
      epsEl.innerHTML = state.episodes.map(function (ep, i) {
        return '<span class="ep" data-i="' + i + '">' + esc(ep.name) + '</span>';
      }).join('');
      epsEl.querySelectorAll('.ep').forEach(function (el) {
        el.addEventListener('click', function () { selectEpisode(Number(el.dataset.i)); });
      });
      localStorage.setItem('ksn.vodId', String(vod.id));
      if (state.episodes.length) { await selectEpisode(0); }
      else { toast('该剧暂无可播放剧集'); }
    }

    function renderQuality() {
      const sel = document.getElementById('qualitySel');
      state.sortedSources = (state.sources || []).slice().sort(function (a, b) {
        return b.resolution - a.resolution;
      });
      if (!state.sortedSources.length) {
        sel.innerHTML = '<option value="">无可用画质</option>';
        return;
      }
      sel.innerHTML = state.sortedSources.map(function (source, i) {
        const label = (source.resolutionName || source.resolution + 'P') +
          (source.needLogin && !state.loggedIn ? ' (需登录)' : '');
        return '<option value="' + i + '">' + esc(label) + '</option>';
      }).join('');
      const saved = state.sortedSources.findIndex(function (source) {
        return source.resolution === state.quality;
      });
      sel.value = String(saved >= 0 ? saved : 0);
    }

    async function playSource(source, startAt) {
      if (!source || !source.url) { toast('播放地址获取失败'); return false; }
      state.currentUrl = source.url;
      state.currentTitle = state.vod.name + ' · 第' + state.episodes[state.index].name + '集';
      const bg = await request('BG_PLAY', {
        url: source.url, title: state.currentTitle, startAt: startAt || 0
      });
      if (!bg.ok) { toast(bg.msg || '背景投放失败'); return false; }
      state.bgPlaying = true;
      updateProgress({ current: startAt || 0, duration: 0 });
      toast(bg.reload ? '已注入背景，重载窗口后生效' : '已投放到编辑器背景');
      return true;
    }

    async function selectEpisode(index) {
      if (!state.vod || index < 0 || index >= state.episodes.length) { return; }
      state.index = index;
      const ep = state.episodes[index];
      epsEl.querySelectorAll('.ep').forEach(function (el, i) { el.classList.toggle('active', i === index); });
      const res = await request('KSN_PLAY', { id: state.vod.id, nid: ep.nid });
      if (!res.ok) { toast(res.msg || '播放地址获取失败'); return; }
      state.sources = res.sources || (res.url ? [{
        url: res.url, resolution: 0, resolutionName: '默认', needLogin: false
      }] : []);
      if (!state.sources.length) { toast('播放地址获取失败'); return; }
      localStorage.setItem('ksn.nid', String(ep.nid));
      renderQuality();
      const selected = Number(document.getElementById('qualitySel').value) || 0;
      await playSource(state.sortedSources[selected] || state.sortedSources[0], 0);
    }

    function nextEpisode() {
      if (state.index < state.episodes.length - 1) { selectEpisode(state.index + 1); }
      else { toast('已经是最后一集'); }
    }
    async function toggleBackground() {
      const res = await request('BG_TOGGLE', {});
      if (!res.ok) { toast(res.msg || '还没有可暂停的视频'); return; }
      state.bgPlaying = !state.bgPlaying;
    }

    document.getElementById('bgToggleBtn').addEventListener('click', function () { void toggleBackground(); });
    document.getElementById('nextBtn').addEventListener('click', nextEpisode);
    document.getElementById('soundBtn').addEventListener('click', async function () {
      const next = !state.muted;
      const res = await request('BG_MUTE', { muted: next });
      if (!res.ok) { toast(res.msg || '声音切换失败'); return; }
      state.muted = next;
      renderSound();
      toast(next ? '已静音' : '已开启声音');
    });
    document.getElementById('loginBtn').addEventListener('click', async function (e) {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = '登录中…';
      toast('正在打开登录窗口，请选择「短信登录」');
      const res = await request('TX_LOGIN', {});
      btn.disabled = false;
      btn.textContent = '手机号验证码登录';
      if (!res.ok) { toast('登录未完成，可重试'); return; }
      state.loggedIn = true;
      renderAuth();
      renderQuality();
      toast('登录成功，已解锁高清画质');
    });
    document.getElementById('logoutBtn').addEventListener('click', async function () {
      await request('TX_LOGOUT', {});
      state.loggedIn = false;
      renderAuth();
      renderQuality();
      toast('已退出登录');
    });
    document.getElementById('qualitySel').addEventListener('change', async function (e) {
      const source = state.sortedSources[Number(e.target.value)];
      if (!source) { return; }
      state.quality = source.resolution;
      localStorage.setItem('ksn.quality', String(source.resolution));
      await playSource(source, state.progress.current);
    });
    const seekEl = document.getElementById('bgSeek');
    seekEl.addEventListener('input', function (e) {
      state.seeking = true;
      seekTo(e.target.value, false);
    });
    seekEl.addEventListener('change', function (e) {
      seekTo(e.target.value, true);
    });
    document.getElementById('hideBtn').addEventListener('click', async function () {
      await request('BG_HIDE', {});
      toast('背景已隐藏');
    });
    document.getElementById('restoreBtn').addEventListener('click', function () {
      vscode.postMessage({ command: 'BG_UNINSTALL', payload: {} });
    });
    document.getElementById('search').addEventListener('keydown', function (e) {
      if (e.key !== 'Enter') { return; }
      const keyword = e.target.value.trim();
      if (!keyword) { return; }
      state.keyword = keyword;
      state.page = 1;
      document.getElementById('searchLabel').textContent = '搜索：' + keyword;
      document.getElementById('searchBar').hidden = false;
      loadList(1);
    });
    document.getElementById('clearSearch').addEventListener('click', function () {
      state.keyword = '';
      state.page = 1;
      document.getElementById('search').value = '';
      document.getElementById('searchBar').hidden = true;
      loadList(1);
    });

    const bgOpacityEl = document.getElementById('bgOpacity');
    let bgTimer = null;
    bgOpacityEl.value = String(Number(localStorage.getItem('ksn.bgOpacity') || '60'));
    bgOpacityEl.addEventListener('input', function () {
      localStorage.setItem('ksn.bgOpacity', bgOpacityEl.value);
      clearTimeout(bgTimer);
      bgTimer = setTimeout(function () {
        void request('BG_OPACITY', { value: Number(bgOpacityEl.value) / 100 });
      }, 120);
    });
    void request('BG_OPACITY', { value: Number(bgOpacityEl.value) / 100 });

    const savedCategory = Number(localStorage.getItem('ksn.category'));
    if (categories.some(function (c) { return c.id === savedCategory; })) { state.category = savedCategory; }
    renderAuth();
    renderSound();
    renderCats();
    loadList().then(async function () {
      const vodId = Number(localStorage.getItem('ksn.vodId'));
      const nid = Number(localStorage.getItem('ksn.nid'));
      if (!vodId || !nid) { return; }
      const res = await request('KSN_DETAIL', { id: vodId });
      if (!res.ok) { return; }
      const found = (res.episodes || []).findIndex(function (ep) { return ep.nid === nid; });
      await selectVod({ id: vodId, name: res.name, pic: res.pic, remarks: res.remarks });
      if (found >= 0 && state.episodes[found]) { await selectEpisode(found); }
    });
  </script>
</body>
</html>
`;
}
