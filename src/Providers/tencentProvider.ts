/*
 * @Description: 腾讯视频 WebviewView Provider
 * 采用内嵌 HTML（原生 JS）实现：不依赖构建产物，开箱即用。
 * 支持：官方播放器嵌入播放、透明融入编辑器背景、透明度调节、快捷键播放/暂停、扫码登录。
 */
import { ExtensionContext, WebviewView, WebviewViewProvider } from "vscode";
import * as vscode from "vscode";
import { BrowserCookieLogin } from "../api/browserCookieLogin";
import { setConfigByKey } from "../core/config";

interface TencentMessage<T = any> {
  command: string;
  payload?: T;
  uuid?: string;
}

const getTencentHtml = () => `
<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta http-equiv="Content-Security-Policy" content="default-src * 'unsafe-inline' 'unsafe-eval' data: blob:; media-src * data: blob:; img-src * data: blob:; connect-src * blob: data:; frame-src * https:; script-src * 'unsafe-inline' 'unsafe-eval' blob:; worker-src * blob: data:;" />
  <title>腾讯视频</title>
  <style>
    :root { --txt: var(--vscode-foreground); --desc: var(--vscode-descriptionForeground); --border: var(--vscode-panel-border, rgba(128,128,128,.35)); --accent: #ff5c00; }
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; height: 100%; background: transparent; color: var(--txt); font-family: "Microsoft YaHei", var(--vscode-font-family, sans-serif); }
    .wrap { display: flex; flex-direction: column; height: 100%; background: transparent; }
    .bar { display: flex; flex-wrap: wrap; gap: 6px; padding: 8px; align-items: center; }
    .bar input[type="text"] { flex: 1 1 120px; min-width: 0; padding: 6px 8px; border-radius: 6px; border: 1px solid var(--border); background: var(--vscode-input-background, rgba(0,0,0,.2)); color: var(--vscode-input-foreground, var(--txt)); outline: none; font-size: 12px; }
    .btn { padding: 6px 10px; border-radius: 6px; border: 1px solid var(--border); background: var(--vscode-button-secondaryBackground, rgba(128,128,128,.18)); color: var(--vscode-button-secondaryForeground, var(--txt)); cursor: pointer; font-size: 12px; white-space: nowrap; }
    .btn.primary { background: var(--accent); border-color: var(--accent); color: #fff; }
    .btn:hover { filter: brightness(1.1); }
    .row { display: flex; align-items: center; gap: 8px; padding: 0 8px 8px; font-size: 12px; color: var(--desc); }
    .row input[type="range"] { flex: 1; accent-color: var(--accent); }
    .stage { position: relative; flex: 1; min-height: 160px; background: transparent; transition: opacity .15s ease; }
    #player, #player iframe { width: 100%; height: 100%; border: 0; display: block; }
    .hint { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; color: var(--desc); font-size: 13px; text-align: center; padding: 20px; }
    .modal { position: fixed; inset: 0; display: none; align-items: center; justify-content: center; background: rgba(0,0,0,.45); z-index: 50; }
    .modal.open { display: flex; }
    .modal-card { width: min(320px, 90%); background: var(--vscode-editor-background, #1e1e1e); border: 1px solid var(--border); border-radius: 10px; padding: 18px; text-align: center; }
    .modal-card h3 { margin: 0 0 10px; font-size: 14px; }
    .modal-card p { margin: 6px 0; font-size: 12px; color: var(--desc); line-height: 1.5; }
    .spinner { width: 28px; height: 28px; margin: 8px auto; border: 3px solid var(--border); border-top-color: var(--accent); border-radius: 50%; animation: spin 1s linear infinite; }
    .err { color: #ff6b6b; }
    @keyframes spin { to { transform: rotate(360deg); } }
    .auth { font-size: 11px; color: var(--desc); }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="bar">
      <input id="url" type="text" placeholder="粘贴腾讯视频链接或 VID" />
      <button class="btn primary" id="play">播放</button>
      <button class="btn" id="toggle">暂停</button>
      <button class="btn" id="login">扫码登录</button>
    </div>
    <div class="row">
      <span>透明度</span>
      <input id="opacity" type="range" min="30" max="100" value="100" />
      <span id="opacityVal">100%</span>
      <span class="auth" id="authState"></span>
    </div>
    <div class="stage" id="stage">
      <div class="hint" id="hint">粘贴腾讯视频链接或 VID 后点击「播放」，即可在此观看（背景已透明，可调透明度融入编辑器）</div>
      <div id="player"></div>
    </div>
  </div>

  <div class="modal" id="modal">
    <div class="modal-card">
      <h3>腾讯视频扫码登录</h3>
      <div id="modalBody">
        <div class="spinner"></div>
        <p>已打开腾讯视频登录窗口，请使用微信/QQ 扫码登录</p>
        <p>登录成功后会自动保存登录信息</p>
      </div>
      <button class="btn" id="modalClose" style="margin-top:10px;">关闭</button>
    </div>
  </div>

  <script>
    const vscode = acquireVsCodeApi();
    let seq = 0;
    const pending = new Map();
    function call(command, payload) {
      return new Promise((resolve) => {
        const id = String(++seq);
        pending.set(id, resolve);
        vscode.postMessage({ command, payload, uuid: id });
      });
    }
    window.addEventListener('message', (event) => {
      const data = event.data || {};
      if (data.uuid && pending.has(data.uuid)) {
        pending.get(data.uuid)(data.payload);
        pending.delete(data.uuid);
      }
      if (data.command === 'TX_TOGGLE_PLAY') togglePlay();
      if (data.command === 'TX_AUTH_SYNC') setAuth(Boolean(data.payload && data.payload.isLoggedIn));
    });

    const $ = (id) => document.getElementById(id);
    const stage = $('stage');
    const playerBox = $('player');
    const hint = $('hint');

    let player = null;          // 官方 SDK 实例
    let iframeMode = false;     // 兜底 iframe 模式
    let playing = false;
    let currentVid = '';
    let scriptPromise = null;

    function loadSdk() {
      if (scriptPromise) return scriptPromise;
      scriptPromise = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = 'https://vm.gtimg.cn/tencentvideo/txp/js/txplayer.js';
        s.onload = () => resolve(Boolean(window.Txplayer || window.TxpPlayer));
        s.onerror = () => reject(new Error('播放器 SDK 加载失败'));
        document.head.appendChild(s);
      });
      return scriptPromise;
    }

    function parseVid(input) {
      const text = (input || '').trim();
      if (!text) return '';
      const q = text.match(/[?&]vid=([\w]+)/i);
      if (q) return q[1];
      const page = text.match(/\/x\/(?:cover|page)\/[^/]*\/([\w]+)\.html/i);
      if (page) return page[1];
      if (/^[\w]{8,}$/.test(text)) return text;
      return '';
    }

    function clearPlayer() {
      try { if (player && typeof player.destroy === 'function') player.destroy(); } catch (e) {}
      player = null;
      iframeMode = false;
      playing = false;
      playerBox.innerHTML = '';
    }

    async function playVid(vid) {
      if (!vid) { hint.style.display = 'flex'; hint.textContent = '未能识别视频 ID，请粘贴正确链接或 VID'; return; }
      currentVid = vid;
      clearPlayer();
      hint.style.display = 'none';

      try {
        const ok = await loadSdk();
        const Ctor = window.Txplayer || window.TxpPlayer;
        if (!ok || typeof Ctor !== 'function') throw new Error('播放器 SDK 不可用');
        player = new Ctor({
          container: playerBox,
          vid: vid,
          autoplay: true,
          width: '100%',
          height: '100%',
        });
        if (typeof player.on === 'function') {
          try {
            player.on('timeupdate', () => { playing = true; syncBtn(); });
            player.on('playing', () => { playing = true; syncBtn(); });
            player.on('pause', () => { playing = false; syncBtn(); });
            player.on('ended', () => { playing = false; syncBtn(); });
          } catch (e) {}
        }
        playing = true;
        syncBtn();
        return;
      } catch (e) {
        // 兜底：官方 iframe 播放器（快捷键不可用）
        iframeMode = true;
        playerBox.innerHTML = '';
        const iframe = document.createElement('iframe');
        iframe.src = 'https://v.qq.com/txp/iframe/player.html?vid=' + encodeURIComponent(vid) + '&autoplay=1';
        iframe.allow = 'autoplay; fullscreen; encrypted-media';
        iframe.setAttribute('allowfullscreen', 'true');
        playerBox.appendChild(iframe);
        hint.style.display = 'flex';
        hint.style.opacity = '0.7';
        hint.textContent = '当前为内嵌播放模式（快捷键不可用，请使用播放器自带控制条）';
        setTimeout(() => { hint.style.display = 'none'; }, 3500);
      }
    }

    function togglePlay() {
      if (iframeMode) {
        const iframe = playerBox.querySelector('iframe');
        try { iframe && iframe.contentWindow && iframe.contentWindow.postMessage({ type: 'toggle' }, '*'); } catch (e) {}
        return;
      }
      if (!player) return;
      try {
        if (playing) { typeof player.pause === 'function' && player.pause(); playing = false; }
        else { typeof player.play === 'function' && player.play(); playing = true; }
        syncBtn();
      } catch (e) {}
    }

    function syncBtn() {
      $('toggle').textContent = playing ? '暂停' : '播放';
    }

    // 透明度
    const opacityEl = $('opacity');
    const savedOpacity = Number(localStorage.getItem('tencent.opacity') || '100');
    opacityEl.value = String(savedOpacity);
    function applyOpacity(v) {
      stage.style.opacity = String(v / 100);
      $('opacityVal').textContent = v + '%';
      localStorage.setItem('tencent.opacity', String(v));
    }
    applyOpacity(savedOpacity);
    opacityEl.addEventListener('input', () => applyOpacity(Number(opacityEl.value)));

    // 登录态
    function setAuth(isLoggedIn) {
      $('authState').textContent = isLoggedIn ? '已登录（Cookie 已保存）' : '未登录';
    }
    setAuth(false);
    call('TX_GET_AUTH_STATE').then((res) => setAuth(Boolean(res && res.isLoggedIn))).catch(() => setAuth(false));

    // 扫码登录
    async function doLogin() {
      const modal = $('modal');
      const body = $('modalBody');
      modal.classList.add('open');
      body.innerHTML = '<div class="spinner"></div><p>已打开腾讯视频登录窗口，请使用微信/QQ 扫码登录</p><p>登录成功后会自动保存登录信息</p>';
      const res = await call('TX_QR_LOGIN');
      const modal2 = $('modal');
      if (res && res.success) {
        modal2.classList.remove('open');
        setAuth(true);
        hint.style.display = 'flex';
        hint.style.opacity = '0.8';
        hint.textContent = '登录信息已保存';
        setTimeout(() => { hint.style.display = 'none'; }, 2000);
      } else {
        body.innerHTML = '<p class="err">' + ((res && res.message) || '扫码登录失败') + '</p>';
      }
    }

    // 事件
    $('play').addEventListener('click', () => playVid(parseVid($('url').value)));
    $('toggle').addEventListener('click', togglePlay);
    $('login').addEventListener('click', doLogin);
    $('modalClose').addEventListener('click', () => $('modal').classList.remove('open'));

    // 页面内空格快捷键
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Space' && document.activeElement !== $('url')) {
        e.preventDefault();
        togglePlay();
      }
    });

    // 恢复上次地址
    const savedUrl = localStorage.getItem('tencent.lastInput');
    if (savedUrl) { $('url').value = savedUrl; }
    $('url').addEventListener('change', () => localStorage.setItem('tencent.lastInput', $('url').value));
  </script>
</body>
</html>
`;

export class TencentProvider implements WebviewViewProvider {
  public static readonly viewType = "tencent";

  private _webviewView?: WebviewView;

  private readonly browserLogin = new BrowserCookieLogin({
    loginUrl: "https://v.qq.com/",
    domainKeywords: ["qq.com"],
    authCookieNames: ["vqq_access_token", "vqq_vusession", "p_skey"],
  });

  constructor(private readonly _context: ExtensionContext) {}

  public resolveWebviewView(webviewView: WebviewView) {
    this._webviewView = webviewView;

    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [this._context.extensionUri],
    };
    webviewView.webview.html = getTencentHtml();

    webviewView.webview.onDidReceiveMessage(async (message: TencentMessage) => {
      const { command, uuid } = message;
      try {
        switch (command) {
          case "TX_GET_AUTH_STATE": {
            const cookie =
              vscode.workspace
                .getConfiguration("touchfish")
                .get<string>("tencentCookie") || "";
            webviewView.webview.postMessage({
              payload: { isLoggedIn: Boolean(cookie.trim()) },
              uuid,
            });
            break;
          }
          case "TX_QR_LOGIN": {
            try {
              const result = await vscode.window.withProgress(
                {
                  location: vscode.ProgressLocation.Notification,
                  title: "等待腾讯视频扫码登录…",
                  cancellable: false,
                },
                () => this.browserLogin.login(),
              );
              await setConfigByKey("tencentCookie", result.cookie);
              webviewView.webview.postMessage({
                payload: { success: true },
                uuid,
              });
              webviewView.webview.postMessage({
                command: "TX_AUTH_SYNC",
                payload: { isLoggedIn: true },
              });
            } catch (error: any) {
              webviewView.webview.postMessage({
                payload: {
                  success: false,
                  message: error?.message || "扫码登录失败",
                },
                uuid,
              });
            }
            break;
          }
          case "TX_LOGOUT": {
            await setConfigByKey("tencentCookie", "");
            webviewView.webview.postMessage({
              payload: { success: true },
              uuid,
            });
            webviewView.webview.postMessage({
              command: "TX_AUTH_SYNC",
              payload: { isLoggedIn: false },
            });
            break;
          }
        }
      } catch (error: any) {
        webviewView.webview.postMessage({
          payload: { success: false, message: error?.message || "请求失败" },
          uuid,
        });
      }
    });
  }

  /** 供快捷键调用：切换播放/暂停 */
  public togglePlay() {
    this._webviewView?.webview.postMessage({ command: "TX_TOGGLE_PLAY" });
  }
}
