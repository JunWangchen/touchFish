/*
 * @Description: 腾讯视频 WebviewView Provider
 * 侧栏保留内联播放器，同时把当前视频投到编辑器背景层（见 src/background）。
 */
import {
  ExtensionContext,
  ProgressLocation,
  WebviewView,
  WebviewViewProvider,
  env,
  window,
} from "vscode";
import {
  KSN_CATEGORIES,
  getKsnPlaySources,
  getKsnVideoDetail,
  getKsnVideoList,
  searchKsnVideos,
  setKsnAuthToken,
} from "../api/ksnnhbj";
import { KsnSmsLogin } from "../api/ksnnhbjLogin";
import { getConfigByKey, setConfigByKey } from "../core/config";
import { BackgroundController } from "../background/backgroundController";
import * as patch from "../background/workbenchPatch";
import { getTencentViewHtml } from "./tencentViewHtml";

interface WebviewMessage {
  command?: string;
  payload?: Record<string, any>;
  uuid?: string;
}

export class TencentProvider implements WebviewViewProvider {
  public static readonly viewType = "tencent";

  private _webviewView?: WebviewView;

  constructor(
    private readonly _context: ExtensionContext,
    private readonly _background: BackgroundController,
  ) {
    setKsnAuthToken(getConfigByKey("tencentToken") || "");
    this._background.onProgress = (progress) => {
      void this._webviewView?.webview.postMessage({
        command: "BG_PROGRESS",
        payload: progress,
      });
    };
  }

  public resolveWebviewView(webviewView: WebviewView) {
    this._webviewView = webviewView;

    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [this._context.extensionUri],
    };

    webviewView.webview.onDidReceiveMessage((message: WebviewMessage) => {
      void this._handleMessage(message, webviewView);
    });

    const paths = patch.resolvePaths(env.appRoot ?? "");
    webviewView.webview.html = getTencentViewHtml(KSN_CATEGORIES, {
      patched: !!paths && patch.isPatched(paths),
      muted: !!this._background.current.muted,
      loggedIn: !!getConfigByKey("tencentToken"),
    });
  }

  private async _handleMessage(
    message: WebviewMessage,
    webviewView: WebviewView,
  ) {
    const uuid = message.uuid;
    const payload = message.payload || {};
    try {
      switch (message.command) {
        case "KSN_LIST": {
          const { list, totalPage } = await getKsnVideoList(
            Number(payload.categoryId) || 2,
            Number(payload.page) || 1,
          );
          this._reply(webviewView, uuid, { ok: 1, list, totalPage });
          return;
        }
        case "KSN_SEARCH": {
          const { list, totalPage } = await searchKsnVideos(
            String(payload.keyword || "").trim(),
            Number(payload.page) || 1,
          );
          this._reply(webviewView, uuid, { ok: 1, list, totalPage });
          return;
        }
        case "KSN_DETAIL": {
          const detail = await getKsnVideoDetail(Number(payload.id));
          this._reply(webviewView, uuid, { ok: 1, ...detail });
          return;
        }
        case "KSN_PLAY": {
          const sources = await getKsnPlaySources(
            Number(payload.id),
            Number(payload.nid),
          );
          this._reply(webviewView, uuid, {
            ok: 1,
            url: sources[0]?.url || "",
            sources,
          });
          return;
        }
        case "BG_PLAY": {
          const url = String(payload.url || "");
          const title = String(payload.title || "");
          if (!url) {
            this._reply(webviewView, uuid, { ok: 0, msg: "没有可用的播放地址" });
            return;
          }
          const paths = patch.resolvePaths(env.appRoot ?? "");
          const willPatch = !paths || !patch.isPatched(paths);
          const startAt = Number(payload.startAt) || 0;
          await this._background.play(url, title, startAt);
          this._reply(webviewView, uuid, { ok: 1, reload: willPatch });
          return;
        }
        case "BG_SEEK": {
          this._background.seek(Number(payload.seconds) || 0);
          this._reply(webviewView, uuid, { ok: 1 });
          return;
        }
        case "BG_TOGGLE": {
          if (!this._background.current.url) {
            this._reply(webviewView, uuid, { ok: 0, msg: "还没有可暂停的视频" });
            return;
          }
          await this._background.toggle();
          this._reply(webviewView, uuid, { ok: 1 });
          return;
        }
        case "BG_HIDE": {
          this._background.setVisible(false);
          this._reply(webviewView, uuid, { ok: 1 });
          return;
        }
        case "BG_OPACITY": {
          this._background.setOpacity(Number(payload.value) || 0.6);
          this._reply(webviewView, uuid, { ok: 1 });
          return;
        }
        case "BG_MUTE": {
          this._background.setMuted(Boolean(payload.muted));
          this._reply(webviewView, uuid, { ok: 1 });
          return;
        }
        case "TX_LOGIN": {
          const token = await this.loginByPhone();
          this._reply(webviewView, uuid, { ok: token ? 1 : 0 });
          return;
        }
        case "TX_LOGOUT": {
          await setConfigByKey("tencentToken", "");
          setKsnAuthToken("");
          this._reply(webviewView, uuid, { ok: 1 });
          return;
        }
        case "BG_UNINSTALL": {
          const pick = await window.showWarningMessage(
            "将把 workbench 文件还原成原样（去掉背景功能），需要重载窗口。",
            { modal: true },
            "还原",
          );
          if (pick === "还原") {
            await this._background.uninstall();
          }
          return;
        }
        default:
          this._reply(webviewView, uuid, {
            ok: 0,
            msg: `未知命令: ${message.command}`,
          });
      }
    } catch (error) {
      this._reply(webviewView, uuid, {
        ok: 0,
        msg: error instanceof Error ? error.message : "请求失败",
      });
    }
  }

  private _reply(
    webviewView: WebviewView,
    uuid: string | undefined,
    payload: Record<string, unknown>,
  ): void {
    void webviewView.webview.postMessage({ uuid, payload });
  }

  /**
   * 手机号 + 短信验证码登录：打开可见浏览器，用户自行完成验证，
   * 扩展自动取回 token，无需手动复制 Cookie。
   */
  public async loginByPhone(): Promise<string> {
    try {
      const result = await window.withProgress(
        {
          location: ProgressLocation.Notification,
          title: "腾讯视频：请在浏览器窗口用手机号验证码登录…",
          cancellable: false,
        },
        () => new KsnSmsLogin().login(),
      );
      await setConfigByKey("tencentToken", result.token);
      setKsnAuthToken(result.token);
      void window.showInformationMessage("腾讯视频登录成功");
      void this._webviewView?.webview.postMessage({
        command: "TX_AUTH_SYNC",
        payload: { loggedIn: true },
      });
      return result.token;
    } catch (error) {
      const message = error instanceof Error ? error.message : "登录失败";
      void window.showWarningMessage(`腾讯视频登录失败：${message}`);
      return "";
    }
  }

  /** 播放/暂停（alt+t）：只控制编辑器背景 */
  public togglePlay() {
    void this._background.toggle();
  }

  /** 下一集 */
  public nextEpisode() {
    void this._webviewView?.webview.postMessage({ command: "NEXT_EPISODE" });
  }

  /** 刷新页面 */
  public reload() {
    void this._webviewView?.webview.postMessage({ command: "REFRESH" });
  }
}
