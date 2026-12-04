/*
 * @Description: 生成注入到 workbench 里的「视频背景层」代码。
 *
 * 该段代码运行在渲染进程（可以操作 DOM），通过 WebSocket 与扩展宿主通信：
 *   ← { type: 'state', payload: { url, title, opacity, playing, visible } }
 *   ← { type: 'seek', payload: { seconds } }
 *   → { type: 'event', name: 'playing' | 'paused' | 'error', message }
 *   → { type: 'progress', payload: { current, duration } }
 *   → { type: 'inspectResult', payload } 用于诊断背景层是否真的挂上了
 *
 * 注意：CSP 的 media-src 必须在注入时一并放宽，见 workbenchPatch.patchCsp。
 */

const PORT_TOKEN = "__TF_BG_PORT__";

const CSS = [
  /* 根元素透明，视频才能从 workbench 后面透出来 */
  "html,body{background:transparent !important;}",
  /* 参考 shalldie.background：大区域一律透明，明暗统一交给底层视频/遮罩；
     widget 保留半透明黑，保证悬浮层文字可读 */
  ":root,.monaco-workbench{",
  "--vscode-editor-background:transparent !important;",
  "--vscode-panel-background:transparent !important;",
  "--vscode-sideBar-background:transparent !important;",
  "--vscode-activityBar-background:transparent !important;",
  "--vscode-statusBar-background:transparent !important;",
  "--vscode-titleBar-activeBackground:transparent !important;",
  "--vscode-titleBar-inactiveBackground:transparent !important;",
  "--vscode-editorGutter-background:transparent !important;",
  "--vscode-editorGroupHeader-tabsBackground:transparent !important;",
  "--vscode-editorGroupHeader-noTabsBackground:transparent !important;",
  "--vscode-tab-activeBackground:transparent !important;",
  "--vscode-tab-inactiveBackground:transparent !important;",
  "--vscode-panelTitle-activeBackground:transparent !important;",
  "--vscode-panelTitle-inactiveBackground:transparent !important;",
  "--vscode-sideBarSectionHeader-background:transparent !important;",
  /* xterm 用 canvas 绘制背景，transparent 关键字解析失败会回退成实心，必须用显式 rgba */
  "--vscode-terminal-background:rgba(0,0,0,0) !important;",
  "--vscode-editorWidget-background:rgba(0,0,0,.28) !important;",
  "--vscode-editorHoverWidget-background:rgba(0,0,0,.35) !important;",
  "}",
  /* workbench 不设 z-index，避免创建独立 stacking context 隔离 iframe 的 screen 混合；
     视频/遮罩用负 z-index 垫在最底，内容仍在其上 */
  ".monaco-workbench{position:relative !important;z-index:auto !important;background:transparent !important;}",
  ".monaco-workbench .part{background-color:transparent !important;}",
  ".monaco-workbench .part>.content{background-color:transparent !important;}",
  ".monaco-workbench .part.editor .editor-group-container,",
  ".monaco-workbench .part.editor .editor-group,",
  ".monaco-workbench .part.editor .editor-instance,",
  ".monaco-workbench .part.editor .editor-container,",
  ".monaco-workbench .part.editor .extension-editor,",
  ".monaco-workbench .part.editor .extension-editor .content,",
  ".monaco-workbench .part.editor .extension-editor .header,",
  ".monaco-workbench .part.editor .webview,",
  ".monaco-workbench .part.editor .webview iframe",
  "{background-color:transparent !important;}",
  ".monaco-workbench .part.editor>.content>.editor-group-container,",
  ".monaco-workbench .part.editor>.content>.editor-group-container>.editor-container,",
  ".monaco-workbench .editor-group-header,",
  ".monaco-workbench .tabs-container,",
  ".monaco-workbench .tab,",
  ".monaco-workbench .part.panel,",
  ".monaco-workbench .part.panel .content,",
  ".monaco-workbench .panel-view,",
  ".monaco-workbench .pane-view-container,",
  ".monaco-workbench .pane-view,",
  ".monaco-workbench .part.panel .pane,",
  ".monaco-workbench .terminal-outer-container,",
  ".monaco-workbench .terminal-instance,",
  ".monaco-workbench .terminal-wrapper,",
  ".monaco-workbench .xterm,",
  ".monaco-workbench .xterm-viewport,",
  ".monaco-workbench .xterm-screen,",
  ".monaco-workbench .panel-switcher-container,",
  ".monaco-workbench .part.auxiliarybar,",
  ".monaco-workbench .part.auxiliarybar .content,",
  ".monaco-workbench .chat-view,",
  /* VS Code 侧栏实际 class 是 .part.sidebar（小写），原来的 .sideBar 没匹配上 */
  ".monaco-workbench .part.sidebar,",
  ".monaco-workbench .activitybar,",
  ".monaco-workbench .statusbar,",
  ".monaco-workbench .titlebar",
  "{background-color:transparent !important;}",
  /* 原生对话框/通知：保留一层半透明黑，既透出视频又保证文字可读 */
  ".monaco-workbench .notifications-toasts,",
  ".monaco-workbench .notification-toast,",
  ".monaco-workbench .notification-list,",
  ".monaco-workbench .monaco-dialog-box,",
  ".monaco-workbench .quick-input-widget",
  "{background-color:rgba(0,0,0,.55) !important;}",
  /* 通知弹窗的背景也由主题变量驱动，浅色主题下会盖掉上面的半透明黑 */
  ":root,.monaco-workbench{",
  "--vscode-notifications-background:rgba(0,0,0,.55) !important;",
  "--vscode-notifications-border:transparent !important;",
  "}",
  ".monaco-workbench .notification-list-item,",
  ".monaco-workbench .notifications-center,",
  ".monaco-workbench .notification-list-item-container",
  "{background-color:rgba(0,0,0,.55) !important;}",
  /* 代码区与侧栏一样透明，明暗完全由底层视频/遮罩决定，避免代码区偏黑 */
  ".monaco-workbench .part.editor .editor-instance>.monaco-editor,",
  ".monaco-workbench .part.editor .monaco-editor-background,",
  ".monaco-workbench .part.editor .margin,",
  ".monaco-workbench .part.editor .minimap",
  "{background-color:transparent !important;}",
  /* 参考 shalldie.background：清掉 Monaco 内部这层背景遮挡 */
  ".monaco-workbench .part.editor .editor-container .overflow-guard>.monaco-scrollable-element>.monaco-editor-background",
  "{background:none !important;}",
  /* xterm 把 terminal.background 画进 canvas，CSS 改不到像素；
     真正的解法是主题里 terminal.background 带 alpha（#1a1c2200），
     这里保留 screen 兜底，让不支持 alpha 的渲染器也能透掉深底 */
  ".monaco-workbench .xterm-screen canvas,",
  ".monaco-workbench .xterm .xterm-screen",
  "{mix-blend-mode:screen !important;}",
  /* 终端覆盖层/滚动条等残留的实色块 */
  ".monaco-workbench .part.panel .xterm .xterm-decoration,",
  ".monaco-workbench .xterm .xterm-scrollable-element",
  "{background:transparent !important;}",
  /* 右侧 CodeBuddy 对话栏是 webview iframe，内部独立文档 CSS 管不到；
     screen 混合让 iframe 深底透掉、浅色文字保留 */
  ".monaco-workbench iframe.webview,",
  ".monaco-workbench iframe.webview.ready",
  "{mix-blend-mode:screen !important;opacity:.82 !important;}",
  /* iframe 容器自身的实色底也要清掉 */
  ".monaco-workbench .part.auxiliarybar .webview,",
  ".monaco-workbench .part.auxiliarybar .content,",
  ".monaco-workbench .chat-view .chat-message,",
  ".monaco-workbench .chat-view .chat-input-container",
  "{background:transparent !important;}",
  /* 视频铺满整个窗口；遮罩压暗保证文字可读 */
  "#tf-bg-video{position:fixed;inset:0;width:100%;height:100%;object-fit:cover;",
  "z-index:-2;pointer-events:none;opacity:0;transition:opacity .45s ease;background:#000;display:block;}",
  "#tf-bg-veil{position:fixed;inset:0;z-index:-1;pointer-events:none;opacity:0;",
  "transition:opacity .45s ease;background:#000;}",
].join("");

const RUNTIME = `
(function () {
  "use strict";
  if (window.__TF_BG__) { return; }
  var PORT = ${PORT_TOKEN};
  var CSS = ${JSON.stringify(CSS)};
  var video = null;
  var veil = null;
  var eventsWired = false;
  var pendingSeek = 0;
  var lastProgressAt = 0;

  function install() {
    if (!document.documentElement || !document.body) { return false; }
    if (!document.getElementById("tf-bg-style")) {
      var style = document.createElement("style");
      style.id = "tf-bg-style";
      style.textContent = CSS;
      document.head.appendChild(style);
    }
    if (!document.getElementById("tf-bg-video")) {
      veil = document.createElement("div");
      veil.id = "tf-bg-veil";
      video = document.createElement("video");
      video.id = "tf-bg-video";
      video.loop = true;
      video.autoplay = true;
      video.playsInline = true;
      video.setAttribute("playsinline", "");
      video.setAttribute("disableremoteplayback", "");
      document.body.appendChild(veil);
      document.body.appendChild(video);
    }
    video = document.getElementById("tf-bg-video");
    veil = document.getElementById("tf-bg-veil");
    if (video && !eventsWired) {
      wireVideoEvents();
      eventsWired = true;
    }
    return !!video;
  }

  var socket = null;
  var attempt = 0;
  var hls = null;
  var curUrl = "";
  var state = { url: "", title: "", opacity: 0.6, playing: true, visible: false, muted: false };

  function send(payload) {
    if (socket && socket.readyState === 1) {
      try { socket.send(JSON.stringify(payload)); } catch (e) {}
    }
  }
  function report(name, message) {
    send({ type: "event", name: name, message: message || "" });
  }
  function reportProgress(force) {
    if (!video) return;
    var now = Date.now();
    if (!force && now - lastProgressAt < 500) return;
    lastProgressAt = now;
    var duration = video.duration;
    send({
      type: "progress",
      payload: {
        current: Number.isFinite(video.currentTime) ? video.currentTime : 0,
        duration: Number.isFinite(duration) && duration > 0 ? duration : 0
      }
    });
  }
  function applySeek(seconds) {
    var target = Number(seconds);
    if (!Number.isFinite(target) || target < 0) return;
    pendingSeek = target;
    if (!video || video.readyState < 1) return;
    var duration = video.duration;
    var max = Number.isFinite(duration) && duration > 0 ? duration : target;
    try { video.currentTime = Math.min(target, max); } catch (e) { return; }
    pendingSeek = 0;
    reportProgress(true);
  }
  function wireVideoEvents() {
    video.addEventListener("ended", function () {
      if (state.visible && state.playing) {
        try { video.currentTime = 0; } catch (e) {}
        playVideo();
      }
    });
    video.addEventListener("playing", function () { report("playing"); reportProgress(true); });
    video.addEventListener("pause", function () { report("paused"); });
    video.addEventListener("error", function () {
      report("error", (video.error && video.error.message) || "video element error");
    });
    video.addEventListener("loadedmetadata", function () {
      if (pendingSeek > 0) { applySeek(pendingSeek); }
      else { reportProgress(true); }
    });
    video.addEventListener("durationchange", function () { reportProgress(true); });
    video.addEventListener("timeupdate", function () { reportProgress(false); });
    video.addEventListener("seeked", function () { reportProgress(true); });
  }

  function setSource(url) {
    curUrl = url;
    pendingSeek = 0;
    lastProgressAt = 0;
    if (hls) { try { hls.destroy(); } catch (e) {} hls = null; }
    video.pause();
    video.removeAttribute("src");
    try { video.load(); } catch (e) {}
    if (!url) { return; }
    var isHls = /\\.m3u8(\\?|$)/i.test(url);
    if (isHls && window.Hls && window.Hls.isSupported()) {
      hls = new window.Hls({
        enableWorker: false,
        lowLatencyMode: false,
        capLevelToPlayerSize: true,
        maxBufferLength: 30
      });
      hls.loadSource(url);
      hls.attachMedia(video);
      hls.on(window.Hls.Events.ERROR, function (_evt, data) {
        if (data && data.fatal) { report("error", data.type); }
      });
    } else {
      video.src = url;
    }
  }

  function playVideo() {
    video.play().catch(function (err) {
      if (!state.muted && err && err.name === "NotAllowedError") {
        report("error", "浏览器阻止了有声自动播放，请点击侧栏的静音按钮后再试");
      }
    });
  }
  function apply(next) {
    state = next || state;
    if (!install()) { return; }
    var show = state.visible && !!state.url;
    if (state.url !== curUrl) { setSource(state.url); }
    video.muted = !!state.muted;
    video.style.opacity = show ? String(state.opacity) : "0";
    veil.style.opacity = show ? "0.28" : "0";
    if (show && state.playing) {
      playVideo();
    } else {
      video.pause();
    }
  }

  function desc(el) {
    if (!el) { return null; }
    var cs = getComputedStyle(el);
    return {
      tag: el.tagName,
      id: el.id || "",
      cls: typeof el.className === "string" ? el.className.slice(0, 120) : "",
      bg: cs.backgroundColor,
      blend: cs.mixBlendMode,
      opacity: cs.opacity,
      z: cs.zIndex
    };
  }

  function inspect() {
    var workbench = document.querySelector(".monaco-workbench");
    var editor = document.querySelector(".monaco-workbench .part.editor .monaco-editor");
    var cx = Math.floor(window.innerWidth / 2);
    var cy = Math.floor(window.innerHeight / 2);
    var stack = document.elementsFromPoint(cx, cy).slice(0, 10).map(desc);
    var panel = document.querySelector(".monaco-workbench .part.panel");
    var xterm = document.querySelector(".monaco-workbench .xterm-screen");
    var toast = document.querySelector(".monaco-workbench .notification-toast");
    var bx = Math.floor(window.innerWidth / 2);
    var by = Math.floor(window.innerHeight * 0.8);
    var rx = Math.floor(window.innerWidth * 0.9);
    var ry = Math.floor(window.innerHeight * 0.4);
    var iframes = Array.prototype.slice.call(document.querySelectorAll("iframe")).map(function (f) {
      var r = f.getBoundingClientRect();
      return {
        id: f.id || "",
        cls: String(f.className || "").slice(0, 100),
        src: String(f.src || "").slice(0, 80),
        x: Math.round(r.x), w: Math.round(r.width), h: Math.round(r.height),
        parent: f.parentElement ? f.parentElement.className : ""
      };
    });
    return {
      style: !!document.getElementById("tf-bg-style"),
      video: !!document.getElementById("tf-bg-video"),
      state: state,
      opacity: video ? video.style.opacity : null,
      paused: video ? video.paused : null,
      muted: video ? video.muted : null,
      readyState: video ? video.readyState : null,
      currentSrc: video ? String(video.currentSrc || "").slice(0, 160) : "",
      hls: !!hls,
      bodyBg: getComputedStyle(document.body).backgroundColor,
      workbenchBg: workbench ? getComputedStyle(workbench).backgroundColor : null,
      editorBg: editor ? getComputedStyle(editor).backgroundColor : null,
      panelBg: panel ? getComputedStyle(panel).backgroundColor : null,
      xtermBg: xterm ? getComputedStyle(xterm).backgroundColor : null,
      toastBg: toast ? getComputedStyle(toast).backgroundColor : null,
      terminalVar: getComputedStyle(document.documentElement).getPropertyValue("--vscode-terminal-background"),
      editorCount: document.querySelectorAll(".monaco-editor").length,
      webviewCount: document.querySelectorAll(".webview, iframe.webview").length,
      center: desc(document.elementFromPoint(cx, cy)),
      stack: stack,
      bottom: desc(document.elementFromPoint(bx, by)),
      bottomStack: document.elementsFromPoint(bx, by).slice(0, 10).map(desc),
      right: desc(document.elementFromPoint(rx, ry)),
      rightStack: document.elementsFromPoint(rx, ry).slice(0, 12).map(desc),
      iframes: iframes,
      connected: !!socket && socket.readyState === 1
    };
  }

  function connect() {
    try { socket = new WebSocket("ws://127.0.0.1:" + PORT); }
    catch (e) { schedule(); return; }
    socket.onopen = function () { attempt = 0; send({ type: "hello" }); };
    socket.onmessage = function (evt) {
      try {
        var msg = JSON.parse(evt.data);
        if (!msg) { return; }
        if (msg.type === "state") { apply(msg.payload || {}); }
        else if (msg.type === "seek") { applySeek((msg.payload || {}).seconds); }
        else if (msg.type === "inspect") { send({ type: "inspectResult", payload: inspect() }); }
      } catch (e) {}
    };
    socket.onclose = function () { schedule(); };
    socket.onerror = function () {};
  }

  function schedule() {
    attempt = Math.min(attempt + 1, 12);
    setTimeout(connect, Math.min(attempt, 6) * 800);
  }

  /* body 可能晚于脚本创建，监听根节点变化确保一定能挂上 */
  install();
  if (document.documentElement) {
    var mo = new MutationObserver(function () {
      if (!document.getElementById("tf-bg-video")) {
        install();
        apply(state);
      }
    });
    mo.observe(document.documentElement, { childList: true, subtree: false });
  }
  document.addEventListener("visibilitychange", function () {
    if (!state.visible || !video) { return; }
    if (document.hidden) { video.pause(); }
    else if (state.playing) { playVideo(); }
  });

  window.__TF_BG__ = {
    apply: apply,
    inspect: inspect,
    seek: applySeek,
    get state() { return state; },
    setPort: function (p) { PORT = p; }
  };

  connect();
})();
`;

/**
 * @param port 扩展宿主监听的本地端口
 * @param hlsSource hls.min.js 全文（内联，避免再被 CSP 拦一次）
 */
export function buildLayerScript(port: number, hlsSource: string): string {
  const runtime = RUNTIME.replace(PORT_TOKEN, String(port));
  const hls = hlsSource.trim();
  return `\n;${hls}\n;${runtime}\n`;
}
