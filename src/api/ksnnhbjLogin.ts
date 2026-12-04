/*
 * @Description: 金牌影院「手机号 + 短信验证码」登录。
 * 打开可见 Chrome，用户在页面里用手机号验证码登录，扩展通过 CDP 读取
 * localStorage 中的 token 并保存，用户无需手动复制 Cookie / Token。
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

const LOGIN_URL = "https://m.ksnnhbj.com";

/** 页面就绪后尽量把登录弹窗打开，用户只需选择「短信登录」 */
const OPEN_LOGIN_SCRIPT = `(() => {
  try {
    var box = document.querySelector('[class*="login__LoginBox"]');
    if (box) { box.click(); return true; }
    var nodes = document.querySelectorAll('div,span,a,button');
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      var text = (el.textContent || '').replace(/\\s+/g, '');
      if (el.children.length === 0 && (text === '登录' || text === '登录/注册')) {
        el.click();
        return true;
      }
    }
  } catch (e) {}
  return false;
})()`;

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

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

/** 读取站点登录 token（站点把它存在 localStorage.token） */
const readToken = async (client: CdpClient): Promise<string> => {
  try {
    const result = await client.send<{ result?: { value?: string } }>(
      "Runtime.evaluate",
      {
        expression: "localStorage.getItem('token') || ''",
        returnByValue: true,
      },
    );
    return String(result?.result?.value || "").trim();
  } catch {
    return "";
  }
};

export interface KsnLoginResult {
  token: string;
}

/** 用可见浏览器完成短信登录，自动取回 token */
export class KsnSmsLogin {
  public async login(timeoutMs = 300_000): Promise<KsnLoginResult> {
    const executable = findChrome();
    if (!executable) {
      throw new Error("未找到 Google Chrome，无法打开登录窗口");
    }

    const profileDir = mkdtempSync(join(tmpdir(), "touchfish-ksn-login-"));
    let child: ChildProcess | undefined;
    let client: CdpClient | undefined;

    try {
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
      await client.send("Page.navigate", { url: LOGIN_URL });
      try {
        await client.send("Page.bringToFront");
      } catch {
        // 旧版 Chrome 不支持时忽略
      }

      const deadline = Date.now() + timeoutMs;
      let entryOpened = false;
      while (Date.now() < deadline) {
        if (child.exitCode !== null || child.killed) {
          throw new Error("登录窗口已关闭，请重试");
        }
        const token = await readToken(client);
        if (token) {
          return { token };
        }
        if (!entryOpened) {
          try {
            const result = await client.send<{
              result?: { value?: boolean };
            }>("Runtime.evaluate", {
              expression: OPEN_LOGIN_SCRIPT,
              returnByValue: true,
            });
            entryOpened = Boolean(result?.result?.value);
          } catch {
            // 页面还在加载，下一轮再试
          }
        }
        await delay(1500);
      }
      throw new Error("登录超时，请在浏览器窗口中选择「短信登录」并完成验证");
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
      if (profile.startsWith(`${tempRoot}\\touchfish-ksn-login-`)) {
        try {
          rmSync(profile, { recursive: true, force: true });
        } catch {
          // Chrome 退出时可能仍占用缓存文件，交给系统临时目录清理
        }
      }
    }
  }

  public static isAvailable(): boolean {
    const executable = findChrome();
    return Boolean(executable);
  }
}
