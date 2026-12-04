/*
 * @Description: 视频背景控制器。
 * 负责：注入/还原 workbench 补丁、拉起本地桥、把当前视频状态推给背景层。
 */
import * as fs from "fs";
import * as path from "path";
import * as vscode from "vscode";
import { BgBridge, BgProgress, BgState } from "./bgBridge";
import { buildLayerScript } from "./bgLayerScript";
import * as patch from "./workbenchPatch";

const RELOAD_DELAY = 700;

const DEFAULT_PORT = 31337;
const STATE_KEY = "touchfish.background.state";
const PORT_KEY = "touchfish.background.port";
const TERMINAL_ALPHA_KEY = "touchfish.background.terminalAlpha";

const EMPTY_STATE: BgState = {
  url: "",
  title: "",
  opacity: 0.6,
  playing: true,
  visible: false,
  muted: false,
};

export class BackgroundController {
  private readonly bridge = new BgBridge();
  private readonly statusBar: vscode.StatusBarItem;
  private state: BgState;
  private progressValue: BgProgress = { current: 0, duration: 0 };
  private started = false;
  private starting?: Promise<boolean>;

  public onProgress?: (progress: BgProgress) => void;

  constructor(private readonly ctx: vscode.ExtensionContext) {
    this.state = {
      ...EMPTY_STATE,
      ...(ctx.globalState.get<Partial<BgState>>(STATE_KEY) ?? {}),
    };
    this.statusBar = vscode.window.createStatusBarItem(
      vscode.StatusBarAlignment.Right,
      98,
    );
    this.statusBar.command = "touchfish.background.toggle";
    this.bridge.onInspect = () => {
      this.renderStatus();
    };
    this.bridge.onProgress = (progress) => {
      this.progressValue = progress;
      this.onProgress?.(progress);
      this.renderStatus();
    };
    this.bridge.onEvent = (event) => {
      if (event.name === "error" && event.message) {
        void vscode.window.showWarningMessage(
          `背景视频播放失败：${event.message}`,
        );
      }
      if (event.name === "playing") {
        this.state.playing = true;
        this.renderStatus();
      }
    };
    this.renderStatus();
  }

  public get current(): BgState {
    return { ...this.state };
  }

  public get progress(): BgProgress {
    return { ...this.progressValue };
  }

  /** 扩展激活时调用：如果已注入过，恢复上次的视频 */
  public async restore(): Promise<void> {
    const paths = this.paths();
    if (!paths || !patch.isPatched(paths)) {
      return;
    }
    /* 旧版背景层 CSS/定位不对，自动用新版覆盖并重载 */
    if (patch.needsUpgrade(paths)) {
      await this.install(paths);
      return;
    }
    const ok = await this.ensureBridge();
    if (ok && this.state.visible && this.state.url) {
      this.bridge.send(this.state);
      this.applyTerminalAlpha();
    }
  }

  private paths(): patch.PatchPaths | undefined {
    return patch.resolvePaths(vscode.env.appRoot ?? "");
  }

  private async ensureBridge(): Promise<boolean> {
    if (this.started) {
      return true;
    }
    if (this.starting) {
      return this.starting;
    }
    this.starting = (async () => {
      const preferred =
        this.ctx.globalState.get<number>(PORT_KEY) ?? DEFAULT_PORT;
      try {
        await this.bridge.start(preferred);
      } catch (error) {
        vscode.window.showErrorMessage(
          error instanceof Error ? error.message : "背景服务启动失败",
        );
        return false;
      }
      this.started = true;
      this.bridge.send(this.state);
      return true;
    })();
    try {
      return await this.starting;
    } finally {
      this.starting = undefined;
    }
  }

  /** 确保已注入并且桥已就绪；未注入时会自动补上并要求重载 */
  public async ensure(): Promise<boolean> {
    const paths = this.paths();
    if (!paths) {
      void vscode.window.showWarningMessage(
        "当前编辑器不支持背景层：找不到 workbench 文件（Web 版 / code-server 不支持）。",
      );
      return false;
    }
    if (!patch.isPatched(paths)) {
      return this.install(paths);
    }
    return this.ensureBridge();
  }

  /** 注入补丁（首次注入后需要重载窗口才会生效） */
  public async install(paths = this.paths()): Promise<boolean> {
    if (!paths) {
      return false;
    }
    if (!(await this.ensureBridge())) {
      return false;
    }
    let hlsSource = "";
    try {
      hlsSource = fs.readFileSync(
        path.join(this.ctx.extensionUri.fsPath, "assets", "hls.min.js"),
        "utf8",
      );
    } catch {
      hlsSource = "";
    }
    try {
      const result = patch.install(
        paths,
        buildLayerScript(this.bridge.port, hlsSource),
      );
      this.ctx.globalState.update(PORT_KEY, this.bridge.port);
      void vscode.window.showInformationMessage(
        `${result.message}，正在重载窗口以启用背景层。`,
      );
      setTimeout(() => {
        void vscode.commands.executeCommand("workbench.action.reloadWindow");
      }, RELOAD_DELAY);
      return true;
    } catch (error) {
      void vscode.window.showErrorMessage(
        error instanceof Error ? error.message : "注入失败",
      );
      return false;
    }
  }

  /** 还原编辑器（去掉注入代码与 CSP 放宽） */
  public async uninstall(): Promise<void> {
    const paths = this.paths();
    if (!paths) {
      return;
    }
    try {
      patch.uninstall(paths);
    } catch (error) {
      void vscode.window.showErrorMessage(
        error instanceof Error ? error.message : "还原失败",
      );
      return;
    }
    this.bridge.dispose();
    this.started = false;
    this.restoreTerminalAlpha();
    this.setVisible(false);
    void vscode.window
      .showInformationMessage("已还原编辑器文件，重载后生效。", "立即重载")
      .then((pick) => {
        if (pick === "立即重载") {
          void vscode.commands.executeCommand("workbench.action.reloadWindow");
        }
      });
  }

  /** 播放一个视频（url 为 m3u8 / mp4 直链，startAt 为起始秒数） */
  public async play(url: string, title: string, startAt = 0): Promise<void> {
    if (!(await this.ensure())) {
      return;
    }
    this.state = { ...this.state, url, title, visible: true, playing: true };
    this.progressValue = { current: 0, duration: 0 };
    this.persist();
    this.bridge.send(this.state);
    if (startAt > 0) {
      this.bridge.seek(startAt);
      this.progressValue.current = startAt;
    }
    this.onProgress?.({ ...this.progressValue });
    this.applyTerminalAlpha();
    this.renderStatus();
  }

  /** 跳到指定秒数，供侧栏进度条调用 */
  public seek(seconds: number): void {
    if (!this.state.url || !Number.isFinite(seconds)) {
      return;
    }
    const max = this.progressValue.duration > 0 ? this.progressValue.duration : seconds;
    const target = Math.min(Math.max(0, seconds), max);
    this.progressValue = { ...this.progressValue, current: target };
    this.onProgress?.({ ...this.progressValue });
    this.bridge.seek(target);
  }

  public async toggle(): Promise<void> {
    if (!this.state.url) {
      void vscode.window.showInformationMessage("还没有选择要播放的视频。");
      return;
    }
    this.state.playing = !this.state.playing;
    this.state.visible = true;
    this.persist();
    this.bridge.send(this.state);
    this.renderStatus();
  }

  /** 只暂停播放，不改变可见性（切换到侧栏播放时用，避免双重声音） */
  public pause(): void {
    if (!this.state.playing) {
      return;
    }
    this.state.playing = false;
    this.persist();
    this.bridge.send(this.state);
    this.renderStatus();
  }

  public setVisible(visible: boolean): void {
    this.state.visible = visible;
    this.persist();
    this.bridge.send(this.state);
    if (visible) {
      this.applyTerminalAlpha();
    } else {
      this.restoreTerminalAlpha();
    }
    this.renderStatus();
  }

  public setOpacity(opacity: number): void {
    this.state.opacity = Math.min(1, Math.max(0.05, opacity));
    this.persist();
    this.bridge.send(this.state);
  }

  /** 静音开关；默认有声，用户可随时关闭 */
  public setMuted(muted: boolean): void {
    this.state.muted = !!muted;
    this.persist();
    this.bridge.send(this.state);
    this.renderStatus();
  }

  public clear(): void {
    this.state = { ...this.state, url: "", title: "", visible: false };
    this.progressValue = { current: 0, duration: 0 };
    this.onProgress?.({ ...this.progressValue });
    this.persist();
    this.bridge.send(this.state);
    this.restoreTerminalAlpha();
    this.renderStatus();
  }

  /** 诊断信息，排查「注入成功但看不到背景」时用 */
  public diagnostics(): string {
    const paths = this.paths();
    return JSON.stringify(
      {
        appRoot: vscode.env.appRoot,
        workbenchJs: paths?.jsPath,
        workbenchHtml: paths?.htmlPath,
        patched: paths ? patch.isPatched(paths) : false,
        needsUpgrade: paths ? patch.needsUpgrade(paths) : false,
        port: this.bridge.port,
        layerConnected: this.bridge.connected,
        state: this.state,
        layer: this.bridge.inspect,
      },
      null,
      2,
    );
  }

  /** 主动向渲染进程要一次背景层 DOM 状态 */
  public async diagnosticsDetailed(): Promise<string> {
    this.bridge.requestInspect();
    await new Promise((resolve) => setTimeout(resolve, 350));
    return this.diagnostics();
  }

  private persist(): void {
    void this.ctx.globalState.update(STATE_KEY, this.state);
  }

  /**
   * 让终端背景真正透明：xterm 把主题色画进 canvas，CSS 改不到像素，
   * 只有 workbench.colorCustomizations 能让 xterm 用透明像素绘制。
   * 与主题文件无关，覆盖当前任意主题。
   */
  private applyTerminalAlpha(): void {
    const cfg = vscode.workspace.getConfiguration("workbench");
    const customizations = cfg.get<Record<string, unknown>>(
      "colorCustomizations",
      {},
    );
    const current = customizations["terminal.background"];
    if (current === "#00000000") {
      return;
    }
    /* 记住原值，close/clear 时还原 */
    if (current === undefined) {
      void this.ctx.globalState.update(TERMINAL_ALPHA_KEY, "__UNSET__");
    } else {
      void this.ctx.globalState.update(TERMINAL_ALPHA_KEY, String(current));
    }
    void cfg.update(
      "colorCustomizations",
      { ...customizations, "terminal.background": "#00000000" },
      vscode.ConfigurationTarget.Global,
    );
  }

  private restoreTerminalAlpha(): void {
    const saved = this.ctx.globalState.get<string>(TERMINAL_ALPHA_KEY);
    if (saved === undefined) {
      return;
    }
    const cfg = vscode.workspace.getConfiguration("workbench");
    const customizations = cfg.get<Record<string, unknown>>(
      "colorCustomizations",
      {},
    );
    const next = { ...customizations };
    if (saved === "__UNSET__") {
      delete next["terminal.background"];
    } else {
      next["terminal.background"] = saved;
    }
    void cfg.update(
      "colorCustomizations",
      next,
      vscode.ConfigurationTarget.Global,
    );
    void this.ctx.globalState.update(TERMINAL_ALPHA_KEY, undefined);
  }

  private renderStatus(): void {
    if (!this.state.visible || !this.state.url) {
      this.statusBar.hide();
      return;
    }
    this.statusBar.text = `${this.state.playing ? "$(play)" : "$(debug-pause)"} ${
      this.state.title || "背景"
    }`;
    this.statusBar.tooltip = "点击暂停 / 继续背景视频";
    this.statusBar.show();
  }

  public dispose(): void {
    this.bridge.dispose();
    this.statusBar.dispose();
  }
}
