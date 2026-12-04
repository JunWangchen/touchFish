/*
 * @Description: 通用「可见浏览器扫码登录」模块
 * 通过 CDP 启动一个可见 Chrome 打开指定登录页，用户扫码/登录后，
 * 直接读取浏览器 Cookie 并返回，适用于需要登录态的站点等需要登录态的场景。
 */
import { ChildProcess } from "child_process";
import { mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join, resolve } from "path";
import {
  CdpClient,
  findChrome,
  getJson,
  startChrome,
  waitForSocket,
} from "./douyinBrowserFavorites";

export interface BrowserCookieLoginOptions {
  /** 打开即可看到登录入口/二维码的页面 */
  loginUrl: string;
  /** Cookie 所属域关键字，如 ["qq.com"] / ["douyin.com"] */
  domainKeywords: string[];
  /** 出现任意一个即视为已登录 */
  authCookieNames: string[];
  /** 超时时间，默认 180s */
  timeoutMs?: number;
  /** 登录态缓存：命中该 Cookie 时优先返回 */
  extraCookieFilter?: (name: string, value: string) => boolean;
}

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** 等待页面级 WebSocket 调试地址 */
const waitForPageTarget = async (debuggerUrl: string, targetId: string) => {
  const endpoint = new URL(debuggerUrl);
  const listUrl = `http://${endpoint.host}/json/list`;
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      const targets = await getJson<any[]>(listUrl);
      const target = targets.find((item) => item.id === targetId);
      if (target?.webSocketDebuggerUrl) return target;
    } catch {
      // 调试端口可能尚未就绪，继续重试
    }
    await delay(150);
  }
  throw new Error("无法连接登录页面，请重试");
};

/** 读取当前浏览器全部 Cookie */
const readCookies = async (client: CdpClient): Promise<any[]> => {
  try {
    const result = await client.send<{ cookies?: any[] }>(
      "Storage.getCookies",
      {},
    );
    if (Array.isArray(result?.cookies)) return result.cookies;
  } catch {
    // 旧版 Chrome 不支持 Storage.getCookies 时退回 Network
  }
  try {
    const result = await client.send<{ cookies?: any[] }>(
      "Network.getAllCookies",
      {},
    );
    if (Array.isArray(result?.cookies)) return result.cookies;
  } catch {
    // ignore
  }
  return [];
};

export class BrowserCookieLogin {
  constructor(private readonly options: BrowserCookieLoginOptions) {}

  private matchDomain(domain: string) {
    return this.options.domainKeywords.some((keyword) =>
      domain.includes(keyword),
    );
  }

  private hasAuthCookie(cookies: any[]) {
    return cookies.some(
      (item) =>
        this.options.authCookieNames.includes(item?.name) &&
        String(item?.value || "").length > 0 &&
        this.matchDomain(String(item?.domain || "")),
    );
  }

  private buildCookieString(cookies: any[]) {
    const map = new Map<string, string>();
    for (const item of cookies) {
      const name = String(item?.name || "");
      const domain = String(item?.domain || "");
      if (!name || !this.matchDomain(domain)) continue;
      const value = String(item?.value ?? "");
      if (!value) continue;
      if (
        this.options.extraCookieFilter &&
        !this.options.extraCookieFilter(name, value)
      ) {
        continue;
      }
      // 根域 Cookie 覆盖子域同名
      if (!map.has(name) || domain.startsWith(".")) {
        map.set(name, `${name}=${value}`);
      }
    }
    return Array.from(map.values()).join("; ");
  }

  public async login(): Promise<{ cookie: string }> {
    const executable = findChrome();
    if (!executable) {
      throw new Error("未找到 Google Chrome，无法进行扫码登录");
    }

    const timeoutMs = this.options.timeoutMs ?? 180_000;
    const profileDir = mkdtempSync(join(tmpdir(), "touchfish-login-"));
    let child: ChildProcess | undefined;
    let client: CdpClient | undefined;

    try {
      // headless=false：需要可见窗口供用户扫码
      const launched = await startChrome(executable, profileDir, false);
      child = launched.process;

      const browserSocket = await waitForSocket(launched.debuggerUrl);
      const browser = new CdpClient(browserSocket);
      let pageTarget: { webSocketDebuggerUrl: string };
      try {
        const { targetId } = await browser.send<{ targetId: string }>(
          "Target.createTarget",
          { url: "about:blank" },
        );
        pageTarget = await waitForPageTarget(launched.debuggerUrl, targetId);
      } finally {
        browser.close();
      }

      const pageSocket = await waitForSocket(pageTarget.webSocketDebuggerUrl);
      client = new CdpClient(pageSocket);
      await client.send("Network.enable");
      await client.send("Page.enable");
      await client.send("Page.navigate", { url: this.options.loginUrl });

      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        if (child.exitCode !== null || child.killed) {
          throw new Error("登录窗口已关闭，请重试");
        }
        const cookies = await readCookies(client);
        if (this.hasAuthCookie(cookies)) {
          const cookie = this.buildCookieString(cookies);
          if (cookie) return { cookie };
        }
        await delay(1500);
      }
      throw new Error("扫码登录超时，请重试");
    } finally {
      try {
        client?.close();
      } catch {
        // ignore
      }
      try {
        child?.kill();
      } catch {
        // ignore
      }
      const profile = resolve(profileDir);
      const tempRoot = resolve(tmpdir());
      if (profile.startsWith(`${tempRoot}\\touchfish-login-`)) {
        try {
          rmSync(profile, { recursive: true, force: true });
        } catch {
          // Chrome 退出时可能仍占用缓存文件，交给系统临时目录清理
        }
      }
    }
  }
}
