/*
 * 放映厅侧栏 Webview — Midnight Screening。
 * 两层交互：默认片单列表；点条目进入播放视图（B 站式），网页全屏铺满侧栏；
 * 「背景」按钮直接把当前视频投到编辑器背景，不打断浏览。
 */
import { KsnCategory } from "../api/ksnnhbj";

export interface TencentViewOptions {
  patched: boolean;
  muted: boolean;
  loggedIn: boolean;
  hlsSource: string;
}

export function getTencentViewHtml(
  categories: KsnCategory[],
  options: TencentViewOptions,
): string {
  const patched = options.patched ? "true" : "false";
  const muted = options.muted ? "true" : "false";
  const loggedIn = options.loggedIn ? "true" : "false";
  const hlsSource = options.hlsSource;
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<meta http-equiv="Content-Security-Policy" content="default-src * 'unsafe-inline' 'unsafe-eval' data: blob:; media-src * data: blob:; img-src * data: blob:; connect-src * blob: data:; worker-src * blob: data:;" />
<title>放映厅</title>
<style>
  :root {
    --ink: #0b0d11;
    --panel: #15181e;
    --panel-2: #1d212a;
    --line: rgba(255,255,255,.09);
    --line-strong: rgba(255,255,255,.16);
    --fg: #e9eaee;
    --sub: #9297a3;
    --amber: #e8a45c;
    --amber-dim: rgba(232,164,92,.16);
    --radius: 9px;
    --ease: cubic-bezier(.2,.8,.2,1);
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0; padding: 0; height: 100%; overflow: hidden;
    color: var(--fg); font-size: 12px;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
    background: var(--ink);
    background-image:
      radial-gradient(110% 42% at 50% -8%, rgba(232,164,92,.09), transparent 68%),
      radial-gradient(80% 30% at 0% 100%, rgba(72,110,180,.06), transparent 70%);
  }
  button, input, select { font: inherit; color: inherit; }
  button { cursor: pointer; border: 0; background: none; }
  button:focus-visible, input:focus-visible, select:focus-visible {
    outline: 1px solid var(--amber); outline-offset: 1px;
  }
  [hidden] { display: none !important; }
  ::-webkit-scrollbar { width: 5px; height: 5px; }
  ::-webkit-scrollbar-thumb { background: rgba(255,255,255,.14); border-radius: 9px; }
  ::-webkit-scrollbar-track { background: transparent; }

  .app { display: flex; flex-direction: column; height: 100%; }
  .view { display: flex; flex-direction: column; flex: 1; min-height: 0; }

  /* ---- shared bars ---- */
  .topbar, .subbar {
    flex: none; display: flex; align-items: center; gap: 8px; padding: 11px 12px 8px;
  }
  .brand { display: flex; align-items: center; gap: 8px; min-width: 0; flex: 1; }
  .mark {
    width: 18px; height: 18px; border-radius: 5px; flex: none; position: relative;
    background: linear-gradient(145deg, #f0b77a, #d9843c);
    box-shadow: 0 2px 12px rgba(232,164,92,.28);
  }
  .mark::after {
    content: ""; position: absolute; inset: 0; margin: auto; width: 0; height: 0;
    border-left: 6px solid #1a1208; border-top: 4px solid transparent; border-bottom: 4px solid transparent;
    transform: translateX(1px);
  }
  .brand-name { font-size: 13px; font-weight: 650; letter-spacing: .06em; }
  .brand-sub { font-size: 10px; color: var(--sub); letter-spacing: .14em; text-transform: uppercase; }
  .link-btn { font-size: 10px; color: var(--amber); padding: 3px 0; }
  .link-btn:hover { text-decoration: underline; }
  .icon-btn {
    width: 25px; height: 25px; flex: none; border-radius: 6px; font-size: 13px; color: var(--sub);
    border: 1px solid var(--line);
    transition: color .18s var(--ease), border-color .18s var(--ease), background .18s var(--ease);
  }
  .icon-btn:hover, .icon-btn.on { color: var(--amber); border-color: rgba(232,164,92,.42); background: var(--amber-dim); }
  .subbar .title { flex: 1; min-width: 0; font-size: 11px; letter-spacing: .02em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

  /* ---- list view ---- */
  .auth-note {
    flex: none; padding: 0 12px 10px; margin-bottom: 9px; font-size: 10px; color: var(--sub);
    border-bottom: 1px solid var(--line);
  }
  .filters { flex: none; padding: 0 12px 8px; }
  .search {
    width: 100%; padding: 7px 11px 7px 28px; border-radius: 20px; font-size: 11px;
    outline: none; appearance: none; border: 1px solid var(--line); background: var(--panel);
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%239297a3' stroke-width='2'%3E%3Ccircle cx='11' cy='11' r='7'/%3E%3Cpath d='m20 20-4-4'/%3E%3C/svg%3E");
    background-repeat: no-repeat; background-position: 9px center;
    transition: border-color .2s var(--ease), box-shadow .2s var(--ease);
  }
  .search::placeholder { color: #6d727e; }
  .search:focus { border-color: rgba(232,164,92,.5); box-shadow: 0 0 0 3px rgba(232,164,92,.08); }
  .search-bar { display: flex; align-items: center; gap: 7px; margin-top: 7px; font-size: 10px; color: var(--sub); }
  .search-bar span { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .cats { display: flex; gap: 5px; margin-top: 9px; overflow-x: auto; padding-bottom: 2px; }
  .cat {
    flex: none; padding: 4px 10px; border-radius: 20px; font-size: 10px; white-space: nowrap;
    color: var(--sub); border: 1px solid var(--line);
    transition: color .18s var(--ease), border-color .18s var(--ease), background .18s var(--ease);
  }
  .cat:hover { color: var(--fg); border-color: var(--line-strong); }
  .cat.active { color: #1a1208; background: var(--amber); border-color: transparent; font-weight: 650; }
  .list { flex: 1; overflow-y: auto; padding: 2px 12px 12px; min-height: 60px; }
  .hint { padding: 16px 6px; font-size: 10px; color: var(--sub); line-height: 1.7; }
  .card {
    display: flex; gap: 9px; align-items: center; padding: 6px; margin-bottom: 3px;
    border-radius: 7px; cursor: pointer; border: 1px solid transparent;
    transition: background .18s var(--ease), border-color .18s var(--ease), transform .18s var(--ease);
    animation: reveal .34s var(--ease) both;
  }
  @keyframes reveal { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
  .card:hover { background: var(--panel); border-color: var(--line); transform: translateX(2px); }
  .card.active { background: var(--panel-2); border-color: rgba(232,164,92,.32); }
  .card img {
    width: 34px; height: 48px; object-fit: cover; border-radius: 4px; flex: none;
    background: var(--panel-2); transition: transform .28s var(--ease);
  }
  .card:hover img { transform: scale(1.04); }
  .card .meta { min-width: 0; flex: 1; }
  .card .name { font-size: 11px; line-height: 1.4; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .card .sub { font-size: 10px; color: var(--sub); margin-top: 4px; }
  .card .score { color: var(--amber); font-variant-numeric: tabular-nums; }
  .bgBtn {
    flex: none; padding: 4px 6px; border-radius: 5px; font-size: 9px; letter-spacing: .05em;
    color: var(--sub); border: 1px solid var(--line);
    transition: color .18s var(--ease), background .18s var(--ease), border-color .18s var(--ease);
  }
  .card:hover .bgBtn { color: var(--amber); border-color: rgba(232,164,92,.4); }
  .bgBtn:hover { background: var(--amber-dim); }

  /* ---- player view ---- */
  .stage {
    position: relative; flex: none; width: calc(100% - 24px); margin: 0 12px 9px;
    aspect-ratio: 16 / 9; border-radius: var(--radius); overflow: hidden;
    background: #050608; border: 1px solid var(--line); box-shadow: 0 10px 34px rgba(0,0,0,.46);
  }
  .stage video { display: block; width: 100%; height: 100%; object-fit: contain; background: #050608; }
  .stage-placeholder {
    position: absolute; inset: 0; display: grid; place-content: center; text-align: center; gap: 7px;
    pointer-events: none; background: radial-gradient(70% 70% at 50% 45%, rgba(232,164,92,.07), transparent 72%);
    transition: opacity .25s var(--ease);
  }
  .stage:not(.blank) .stage-placeholder { opacity: 0; visibility: hidden; }
  .stage-placeholder .ring {
    width: 42px; height: 42px; margin: 0 auto; border-radius: 50%;
    border: 1px solid rgba(232,164,92,.32); position: relative;
  }
  .stage-placeholder .ring::after {
    content: ""; position: absolute; inset: 9px; border-radius: 50%; border: 1px solid rgba(232,164,92,.16);
  }
  .stage-placeholder p { margin: 0; font-size: 11px; color: var(--sub); letter-spacing: .08em; }
  .badge {
    position: absolute; left: 8px; top: 8px; z-index: 3; padding: 3px 7px; border-radius: 4px;
    font-size: 9px; letter-spacing: .1em; color: #1a1208; background: var(--amber); font-weight: 700;
  }
  .transport {
    position: absolute; left: 0; right: 0; bottom: 0; z-index: 3; padding: 20px 9px 7px;
    background: linear-gradient(transparent, rgba(5,6,8,.86) 62%);
  }
  .seek { width: 100%; height: 3px; margin: 0; cursor: pointer; appearance: none; background: rgba(255,255,255,.2); border-radius: 3px; }
  .seek::-webkit-slider-thumb {
    appearance: none; width: 9px; height: 9px; border-radius: 50%; background: var(--amber);
    box-shadow: 0 0 0 3px rgba(232,164,92,.2); transition: transform .15s var(--ease);
  }
  .seek:hover::-webkit-slider-thumb { transform: scale(1.25); }
  .seek:disabled { opacity: .45; cursor: default; }
  .seek:disabled::-webkit-slider-thumb { opacity: 0; }
  .controls { display: flex; align-items: center; gap: 4px; margin-top: 7px; }
  .controls button {
    min-width: 25px; height: 23px; padding: 0 6px; border-radius: 5px; color: rgba(255,255,255,.86);
    font-size: 12px; border: 1px solid rgba(255,255,255,.12); background: rgba(255,255,255,.06);
    transition: color .16s var(--ease), background .16s var(--ease);
  }
  .controls button:hover { color: var(--amber); background: rgba(232,164,92,.14); }
  .controls .time { font-size: 10px; color: rgba(255,255,255,.7); font-variant-numeric: tabular-nums; }
  .controls .grow { flex: 1; }
  .stage.web-fullscreen {
    position: fixed; inset: 0; width: 100vw; height: 100vh; margin: 0; aspect-ratio: auto;
    border-radius: 0; z-index: 2147483000; border: 0;
  }
  /* 退出全屏的按钮必须放在播放器内部：全屏时它会盖住侧栏标题栏 */
  .exit-full {
    position: absolute; top: 10px; right: 10px; z-index: 6;
    display: none; align-items: center; gap: 6px;
    padding: 6px 10px; border-radius: 6px; font-size: 11px;
    color: #fff; background: rgba(12,13,17,.82);
    border: 1px solid rgba(255,255,255,.22); backdrop-filter: blur(10px);
    transition: background .18s var(--ease), color .18s var(--ease);
  }
  .stage.web-fullscreen .exit-full { display: flex; }
  .exit-full:hover { background: var(--amber); color: #1a1208; }
  /* B 站式沉浸：全屏播放时控件淡出，移入/移动鼠标或暂停时淡入 */
  .stage.web-fullscreen .transport,
  .stage.web-fullscreen .exit-full {
    opacity: 0; visibility: hidden;
    transition: opacity .22s var(--ease), visibility .22s var(--ease), background .18s var(--ease), color .18s var(--ease);
  }
  .stage.web-fullscreen.controls-visible .transport,
  .stage.web-fullscreen.controls-visible .exit-full { opacity: 1; visibility: visible; }
  .eps {
    flex: none; display: flex; flex-wrap: wrap; gap: 5px; max-height: 108px; overflow-y: auto;
    padding: 9px 12px; border-top: 1px solid var(--line); background: rgba(0,0,0,.18);
  }
  .ep {
    padding: 4px 8px; border-radius: 5px; font-size: 10px; white-space: nowrap;
    color: var(--sub); border: 1px solid var(--line);
    transition: color .18s var(--ease), background .18s var(--ease), border-color .18s var(--ease);
  }
  .ep:hover { color: var(--fg); border-color: var(--line-strong); }
  .ep.active { color: #1a1208; background: var(--amber); border-color: transparent; font-weight: 650; }
  .settings {
    flex: none; display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
    padding: 8px 12px; border-top: 1px solid var(--line); font-size: 10px; color: var(--sub);
  }
  .settings label { display: flex; align-items: center; gap: 5px; white-space: nowrap; }
  .settings select {
    padding: 3px 5px; max-width: 78px; border-radius: 5px; font-size: 10px;
    border: 1px solid var(--line); background: var(--panel); color: var(--fg); outline: none;
  }
  .settings input[type="range"] { width: 50px; accent-color: var(--amber); }
  .ghost {
    padding: 3px 7px; border-radius: 5px; font-size: 10px; color: var(--sub); border: 1px solid var(--line);
    transition: color .18s var(--ease), border-color .18s var(--ease);
  }
  .ghost:hover { color: var(--amber); border-color: rgba(232,164,92,.4); }

  #toast {
    position: fixed; left: 50%; bottom: 22px; transform: translate(-50%, 10px);
    padding: 7px 13px; border-radius: 6px; font-size: 10px; max-width: 86%; color: #fff;
    background: rgba(14,15,19,.94); border: 1px solid var(--line-strong);
    box-shadow: 0 8px 26px rgba(0,0,0,.5); opacity: 0; pointer-events: none; z-index: 2147483100;
    transition: opacity .24s var(--ease), transform .24s var(--ease);
  }
  #toast.show { opacity: 1; transform: translate(-50%, 0); }
</style>
</head>
<body>
<div class="app">
  <!-- 片单：默认视图 -->
  <div class="view" id="listView">
    <header class="topbar">
      <div class="brand">
        <span class="mark"></span><span class="brand-name">放映厅</span><span class="brand-sub">Screening</span>
      </div>
      <button id="loginBtn" class="link-btn" type="button">登录</button>
      <button id="logoutBtn" class="link-btn" type="button" hidden>退出</button>
    </header>
    <div class="auth-note" id="authStatus">未登录 · 登录后可选高清画质</div>
    <div class="filters">
      <input id="search" class="search" placeholder="搜索片名，回车确认" />
      <div class="search-bar" id="searchBar" hidden>
        <span id="searchLabel"></span>
        <button id="clearSearch" class="link-btn" type="button">返回榜单</button>
      </div>
      <div class="cats" id="cats"></div>
    </div>
    <div class="list" id="list"></div>
  </div>

  <!-- 播放：点条目后进入 -->
  <div class="view" id="playerView" hidden>
    <header class="subbar">
      <button id="backBtn" class="icon-btn" type="button" title="返回片单">←</button>
      <span class="title" id="playerTitle">放映厅</span>
      <button id="bgTargetBtn" class="icon-btn" type="button" title="投到编辑器背景">⧉</button>
      <button id="webFullBtn" class="icon-btn" type="button" title="网页全屏（铺满侧栏）">⛶</button>
    </header>
    <section class="stage blank" id="playerWrap">
      <video id="inlineVideo" playsinline></video>
      <div class="stage-placeholder">
        <div class="ring"></div><p>正在准备放映…</p>
      </div>
      <span class="badge" id="badge" hidden>背景放映中</span>
      <button id="exitFullBtn" class="exit-full" type="button" title="退出网页全屏 (Esc)">⤡ 退出全屏</button>
      <div class="transport">
        <input id="bgSeek" class="seek" type="range" min="0" max="1000" step="1" value="0" disabled />
        <div class="controls">
          <button id="bgToggleBtn" type="button" title="播放/暂停">▶</button>
          <span class="time" id="timeLabel">0:00 / 0:00</span>
          <span class="grow"></span>
          <button id="soundBtn" type="button" title="声音">♪</button>
          <button id="nextBtn" type="button" title="下一集">⏭</button>
          <button id="fsBtn" type="button" title="网页全屏">⛶</button>
        </div>
      </div>
    </section>
    <div class="eps" id="eps" hidden></div>
    <footer class="settings">
      <label>画质 <select id="qualitySel"></select></label>
      <label>背景透明 <input id="bgOpacity" type="range" min="10" max="100" /></label>
      <button id="hideBtn" class="ghost" type="button">隐藏背景</button>
      <button id="restoreBtn" class="ghost" type="button">还原编辑器</button>
    </footer>
  </div>
</div>
<div id="toast"></div>

<script>${hlsSource}</script>
<script>
  const vscode = acquireVsCodeApi();
  const PATCHED = ${patched};
  const INITIAL_MUTED = ${muted};
  const INITIAL_LOGGED_IN = ${loggedIn};
  const listView = document.getElementById('listView');
  const playerView = document.getElementById('playerView');
  const playerTitle = document.getElementById('playerTitle');
  const backBtn = document.getElementById('backBtn');
  const loginBtn = document.getElementById('loginBtn');
  const logoutBtn = document.getElementById('logoutBtn');
  const listEl = document.getElementById('list');
  const catsEl = document.getElementById('cats');
  const epsEl = document.getElementById('eps');
  const toastEl = document.getElementById('toast');
  const video = document.getElementById('inlineVideo');
  const playerWrap = document.getElementById('playerWrap');
  const badge = document.getElementById('badge');
  const webFullBtn = document.getElementById('webFullBtn');
  const exitFullBtn = document.getElementById('exitFullBtn');
  const fsBtn = document.getElementById('fsBtn');
  const bgTargetBtn = document.getElementById('bgTargetBtn');
  const toggleBtn = document.getElementById('bgToggleBtn');
  const soundBtn = document.getElementById('soundBtn');
  const categories = ${JSON.stringify(categories)};
  const pending = new Map();
  let seq = 0;
  let toastTimer = null;
  const state = {
    category: categories.length ? categories[0].id : 2,
    page: 1, vod: null, episodes: [], index: -1, keyword: '',
    currentUrl: '', currentTitle: '', bgPlaying: false,
    muted: INITIAL_MUTED, loggedIn: INITIAL_LOGGED_IN,
    sources: [], sortedSources: [],
    quality: Number(localStorage.getItem('ksn.quality') || '0'),
    progress: { current: 0, duration: 0 },
    seeking: false, seekTimer: null,
    target: 'sidebar', webFull: false, hls: null
  };

  function toast(text) {
    toastEl.textContent = text;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('show'); }, 2300);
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
  function playbackPayload(startAt) {
    return {
      url: state.currentUrl, title: state.currentTitle,
      startAt: Number(startAt) || 0, muted: state.muted,
      vodId: state.vod ? state.vod.id : 0,
      episodes: state.episodes.map(function (ep) { return { name: ep.name, nid: ep.nid }; }),
      index: Math.max(0, state.index)
    };
  }

  function showPlayerView() {
    if (state.webFull) { toggleWebFull(false); }
    listView.hidden = true;
    playerView.hidden = false;
  }
  function showListView() {
    if (state.webFull) { toggleWebFull(false); }
    playerView.hidden = true;
    listView.hidden = false;
    if (state.target === 'sidebar' && !video.paused) {
      video.pause();
      state.bgPlaying = false;
      renderPlaying();
    }
  }

  function renderAuth() {
    document.getElementById('authStatus').textContent = state.loggedIn
      ? '已登录 · 高清画质已解锁' : '未登录 · 登录后可选高清画质';
    document.getElementById('loginBtn').hidden = state.loggedIn;
    document.getElementById('logoutBtn').hidden = !state.loggedIn;
  }
  function renderSound() {
    soundBtn.textContent = state.muted ? '♪̸' : '♪';
    soundBtn.title = state.muted ? '已静音，点击开启' : '有声，点击静音';
  }
  function renderPlaying() {
    toggleBtn.textContent = state.bgPlaying ? '⏸' : '▶';
    toggleBtn.title = state.bgPlaying ? '暂停' : '播放';
  }
  function renderTarget() {
    const inBg = state.target === 'background';
    bgTargetBtn.textContent = inBg ? '↩' : '⧉';
    bgTargetBtn.title = inBg ? '回到侧栏播放' : '投到编辑器背景';
    bgTargetBtn.classList.toggle('on', inBg);
    badge.hidden = !inBg;
    webFullBtn.hidden = inBg;
  }
  let controlsTimer = null;
  function revealControls() {
    if (!state.webFull) { return; }
    clearTimeout(controlsTimer);
    playerWrap.classList.add('controls-visible');
    if (state.target === 'background' || video.paused || playerWrap.contains(document.activeElement)) { return; }
    controlsTimer = setTimeout(function () {
      if (state.webFull && !video.paused && !playerWrap.contains(document.activeElement)) {
        playerWrap.classList.remove('controls-visible');
      }
    }, 2600);
  }
  function concealControls() {
    if (!state.webFull) { return; }
    clearTimeout(controlsTimer);
    if (video.paused || playerWrap.contains(document.activeElement)) { return; }
    playerWrap.classList.remove('controls-visible');
  }
  function toggleWebFull(force) {
    if (playerWrap.hidden) { return; }
    state.webFull = typeof force === 'boolean' ? force : !state.webFull;
    playerWrap.classList.toggle('web-fullscreen', state.webFull);
    clearTimeout(controlsTimer);
    playerWrap.classList.remove('controls-visible');
    if (state.webFull) {
      revealControls();
    }
    const icon = state.webFull ? '⤡' : '⛶';
    const label = state.webFull ? '退出网页全屏 (Esc)' : '网页全屏';
    webFullBtn.textContent = icon;
    webFullBtn.title = label;
    fsBtn.textContent = icon;
    fsBtn.title = label;
  }

  window.addEventListener('message', function (event) {
    const msg = event.data || {};
    if (msg.uuid && pending.has(msg.uuid)) {
      pending.get(msg.uuid)(msg.payload || {});
      pending.delete(msg.uuid);
      return;
    }
    if (msg.command === 'TOGGLE_PLAY') void togglePlayback();
    else if (msg.command === 'WEB_FULLSCREEN') { showPlayerView(); toggleWebFull(); }
    else if (msg.command === 'NEXT_EPISODE') nextEpisode();
    else if (msg.command === 'REFRESH') location.reload();
    else if (msg.command === 'BG_PROGRESS') updateProgress(msg.payload || {});
    else if (msg.command === 'TX_AUTH_SYNC') {
      state.loggedIn = !!(msg.payload || {}).loggedIn;
      renderAuth();
      renderQuality();
    }
  });

  function formatTime(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }
  function updateProgress(payload) {
    const duration = Number(payload.duration) || 0;
    const current = Number(payload.current) || 0;
    state.progress.duration = duration;
    if (state.seeking) { return; }
    state.progress.current = current;
    const seekEl = document.getElementById('bgSeek');
    seekEl.disabled = duration <= 0;
    if (duration > 0) {
      seekEl.max = String(Math.round(duration));
      seekEl.value = String(Math.min(current, duration));
    }
    document.getElementById('timeLabel').textContent = formatTime(current) + ' / ' + formatTime(duration);
  }
  function seekVideo(value) { try { video.currentTime = value; } catch (e) {} }
  function seekTo(value, final) {
    const duration = state.progress.duration;
    if (duration <= 0) { return; }
    const target = Math.min(Math.max(0, Number(value) || 0), duration);
    state.progress.current = target;
    document.getElementById('timeLabel').textContent = formatTime(target) + ' / ' + formatTime(duration);
    clearTimeout(state.seekTimer);
    const apply = function () {
      if (state.target === 'sidebar') seekVideo(target);
      else void request('BG_SEEK', { seconds: target });
    };
    if (final) { state.seeking = false; apply(); }
    else { state.seekTimer = setTimeout(apply, 180); }
  }

  function destroyHls() {
    if (state.hls) { try { state.hls.destroy(); } catch (e) {} state.hls = null; }
  }
  function attachVideo(url, startAt) {
    if (!url) { return; }
    destroyHls();
    video.pause();
    video.removeAttribute('src');
    video.load();
    video.muted = state.muted;
    const start = Number(startAt) || 0;
    const isM3u8 = /\\.m3u8(\\?|$)/i.test(url);
    playerWrap.classList.remove('blank');
    if (isM3u8 && typeof Hls !== 'undefined' && Hls.isSupported()) {
      const hls = new Hls({ enableWorker: true });
      state.hls = hls;
      hls.on(Hls.Events.MANIFEST_PARSED, function () {
        seekVideo(start);
        void video.play().catch(function () { toast('点击画面开始播放'); });
      });
      hls.on(Hls.Events.ERROR, function (evt, data) {
        if (data && data.fatal) { toast('视频加载失败：' + (data.details || '未知错误')); }
      });
      hls.loadSource(url);
      hls.attachMedia(video);
    } else {
      video.src = url;
      video.addEventListener('loadedmetadata', function onMeta() {
        video.removeEventListener('loadedmetadata', onMeta);
        seekVideo(start);
        void video.play().catch(function () { toast('点击画面开始播放'); });
      });
    }
  }
  video.addEventListener('click', function () { void togglePlayback(); });
  video.addEventListener('dblclick', function () { toggleWebFull(); });
  video.addEventListener('timeupdate', function () {
    if (state.target !== 'sidebar') { return; }
    updateProgress({ current: video.currentTime, duration: video.duration });
  });
  video.addEventListener('play', function () { state.bgPlaying = true; renderPlaying(); revealControls(); });
  video.addEventListener('pause', function () { state.bgPlaying = false; renderPlaying(); revealControls(); });
  video.addEventListener('volumechange', function () { state.muted = video.muted; renderSound(); });
  playerWrap.addEventListener('mousemove', revealControls);
  playerWrap.addEventListener('mouseleave', concealControls);

  function renderCats() {
    catsEl.innerHTML = categories.map(function (c) {
      return '<button class="cat' + (c.id === state.category ? ' active' : '') + '" data-id="' + c.id + '" type="button">' + esc(c.name) + '</button>';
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
    listEl.innerHTML = '<div class="hint">正在加载片单…</div>';
    const res = state.keyword
      ? await request('KSN_SEARCH', { keyword: state.keyword, page: state.page })
      : await request('KSN_LIST', { categoryId: state.category, page: state.page });
    if (!res.ok) { listEl.innerHTML = '<div class="hint">' + esc(res.msg) + '</div>'; return; }
    if (!res.list.length) { listEl.innerHTML = '<div class="hint">暂无内容</div>'; return; }
    if (!PATCHED) {
      listEl.insertAdjacentHTML('afterbegin', '<div class="hint">点条目进入播放；点「背景」直接在编辑器背景播放。</div>');
    }
    listEl.innerHTML += res.list.map(function (v, i) {
      return '<div class="card" data-i="' + i + '" style="animation-delay:' + Math.min(i, 12) * 22 + 'ms">' +
        '<img loading="lazy" src="' + esc(v.pic) + '" alt="" />' +
        '<div class="meta"><div class="name">' + esc(v.name) + '</div>' +
        '<div class="sub">' + esc(v.remarks || v.year || '') +
        (v.score ? ' · <span class="score">' + esc(v.score) + '</span>' : '') + '</div></div>' +
        '<button class="bgBtn" data-i="' + i + '" type="button" title="投到编辑器背景">背景</button>' +
      '</div>';
    }).join('');
    const cards = listEl.querySelectorAll('.card');
    cards.forEach(function (el) {
      el.addEventListener('click', function () {
        cards.forEach(function (x) { x.classList.remove('active'); });
        el.classList.add('active');
        selectVod(res.list[Number(el.dataset.i)], 'sidebar');
      });
    });
    listEl.querySelectorAll('.bgBtn').forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        cards.forEach(function (x) { x.classList.remove('active'); });
        btn.closest('.card').classList.add('active');
        selectVod(res.list[Number(btn.dataset.i)], 'background');
      });
    });
  }

  function renderEpisodes() {
    epsEl.innerHTML = state.episodes.map(function (ep, i) {
      return '<button class="ep' + (i === state.index ? ' active' : '') + '" data-i="' + i + '" type="button">' + esc(ep.name) + '</button>';
    }).join('');
    epsEl.querySelectorAll('.ep').forEach(function (el) {
      el.addEventListener('click', function () { selectEpisode(Number(el.dataset.i), state.target); });
    });
  }

  async function selectVod(vod, target) {
    state.vod = vod;
    state.episodes = [];
    state.index = -1;
    epsEl.hidden = true;
    const res = await request('KSN_DETAIL', { id: vod.id });
    if (!res.ok) { toast(res.msg); return; }
    state.episodes = res.episodes || [];
    epsEl.hidden = state.episodes.length === 0;
    renderEpisodes();
    localStorage.setItem('ksn.vodId', String(vod.id));
    let startIndex = 0;
    const savedNid = Number(localStorage.getItem('ksn.nid'));
    if (savedNid) {
      const found = state.episodes.findIndex(function (ep) { return ep.nid === savedNid; });
      if (found >= 0) { startIndex = found; }
    }
    if (state.episodes.length) { await selectEpisode(startIndex, target); }
    else { toast('该剧暂无可播放剧集'); }
  }

  function renderQuality() {
    const sel = document.getElementById('qualitySel');
    state.sortedSources = (state.sources || []).slice().sort(function (a, b) { return b.resolution - a.resolution; });
    if (!state.sortedSources.length) {
      sel.innerHTML = '<option value="">无可用画质</option>';
      return;
    }
    sel.innerHTML = state.sortedSources.map(function (source, i) {
      const label = (source.resolutionName || source.resolution + 'P') +
        (source.needLogin && !state.loggedIn ? ' (需登录)' : '');
      return '<option value="' + i + '">' + esc(label) + '</option>';
    }).join('');
    const saved = state.sortedSources.findIndex(function (source) { return source.resolution === state.quality; });
    sel.value = String(saved >= 0 ? saved : 0);
  }

  async function playSource(source, startAt, target) {
    if (!source || !source.url) { toast('播放地址获取失败'); return false; }
    state.currentUrl = source.url;
    state.currentTitle = state.vod.name + ' · 第' + state.episodes[state.index].name + '集';
    playerTitle.textContent = state.currentTitle;
    playerTitle.title = state.currentTitle;
    const payload = playbackPayload(startAt);
    if (target === 'background') {
      const bg = await request('BG_PLAY', payload);
      if (!bg.ok) { toast(bg.msg || '背景投放失败'); return false; }
      video.pause();
      state.target = 'background';
      state.bgPlaying = true;
      renderTarget();
      renderPlaying();
      updateProgress({ current: startAt || 0, duration: 0 });
      toast(bg.reload ? '已注入背景，重载窗口后生效' : '已在编辑器背景播放');
      playerWrap.hidden = true;
      return true;
    }
    if (state.target === 'background') { await request('BG_PAUSE', {}); }
    playerWrap.hidden = false;
    attachVideo(source.url, startAt || 0);
    state.target = 'sidebar';
    state.bgPlaying = true;
    renderTarget();
    renderPlaying();
    updateProgress({ current: startAt || 0, duration: 0 });
    showPlayerView();
    toast('已在侧栏播放');
    return true;
  }

  async function selectEpisode(index, target) {
    if (!state.vod || index < 0 || index >= state.episodes.length) { return; }
    state.index = index;
    renderEpisodes();
    const ep = state.episodes[index];
    const res = await request('KSN_PLAY', { id: state.vod.id, nid: ep.nid });
    if (!res.ok) { toast(res.msg || '播放地址获取失败'); return; }
    state.sources = res.sources || (res.url ? [{
      url: res.url, resolution: 0, resolutionName: '默认', needLogin: false
    }] : []);
    if (!state.sources.length) { toast('播放地址获取失败'); return; }
    localStorage.setItem('ksn.nid', String(ep.nid));
    renderQuality();
    const selected = Number(document.getElementById('qualitySel').value) || 0;
    await playSource(state.sortedSources[selected] || state.sortedSources[0], 0, target || state.target);
  }

  function nextEpisode() {
    if (state.index < state.episodes.length - 1) { void selectEpisode(state.index + 1, state.target); }
    else { toast('已经是最后一集'); }
  }
  async function togglePlayback() {
    if (state.target === 'sidebar') {
      if (video.paused) {
        try { await video.play(); } catch (e) { toast('点击画面开始播放'); }
      } else { video.pause(); }
      state.bgPlaying = !video.paused;
      renderPlaying();
    } else {
      const res = await request('BG_TOGGLE', {});
      if (!res.ok) { toast(res.msg || '还没有可暂停的视频'); return; }
      state.bgPlaying = !state.bgPlaying;
      renderPlaying();
    }
  }

  backBtn.addEventListener('click', showListView);
  webFullBtn.addEventListener('click', function () { toggleWebFull(); });
  fsBtn.addEventListener('click', function () { toggleWebFull(); });
  exitFullBtn.addEventListener('click', function () { toggleWebFull(false); });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && state.webFull) { toggleWebFull(false); }
  });
  bgTargetBtn.addEventListener('click', async function () {
    if (!state.currentUrl) { toast('请先选择一个视频'); return; }
    if (state.target === 'background') {
      await request('BG_PAUSE', {});
      state.target = 'sidebar';
      playerWrap.hidden = false;
      renderTarget();
      attachVideo(state.currentUrl, state.progress.current);
      toast('已回到侧栏播放');
      return;
    }
    const bg = await request('BG_PLAY', playbackPayload(state.progress.current));
    if (!bg.ok) { toast(bg.msg || '背景投放失败'); return; }
    video.pause();
    state.target = 'background';
    state.bgPlaying = true;
    renderTarget();
    renderPlaying();
    toast(bg.reload ? '已注入背景，重载窗口后生效' : '已在编辑器背景播放');
    playerWrap.hidden = true;
  });

  toggleBtn.addEventListener('click', function () { void togglePlayback(); });
  document.getElementById('nextBtn').addEventListener('click', nextEpisode);
  soundBtn.addEventListener('click', async function () {
    const next = !state.muted;
    state.muted = next;
    video.muted = next;
    const res = await request('BG_MUTE', { muted: next });
    if (!res.ok) { toast(res.msg || '声音切换失败'); return; }
    renderSound();
    toast(next ? '已静音' : '已开启声音');
  });
  loginBtn.addEventListener('click', async function () {
    const btn = loginBtn;
    btn.disabled = true;
    btn.textContent = '登录中…';
    toast('正在打开登录窗口，请选择「短信登录」');
    const res = await request('TX_LOGIN', {});
    btn.disabled = false;
    btn.textContent = '登录';
    if (!res.ok) { toast('登录未完成，可重试'); return; }
    state.loggedIn = true;
    renderAuth();
    renderQuality();
    toast('登录成功，已解锁高清画质');
  });
  logoutBtn.addEventListener('click', async function () {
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
    await playSource(source, state.progress.current, state.target);
  });
  const seekEl = document.getElementById('bgSeek');
  seekEl.addEventListener('input', function (e) { state.seeking = true; seekTo(e.target.value, false); });
  seekEl.addEventListener('change', function (e) { seekTo(e.target.value, true); });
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
  renderPlaying();
  renderTarget();
  renderCats();
  loadList();
</script>
</body>
</html>
`;
}
