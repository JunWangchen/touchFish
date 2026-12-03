/*
 * @Description: 抖音扫码登录
 * 通过 CDP 启动一个可见的 Chrome 窗口打开抖音登录页，用户手机扫码后，
 * 直接从浏览器读取登录 Cookie 并返回。避免依赖 sso 的 _signature/fp 等签名。
 */
import { ChildProcess } from "child_process";
import { existsSync, mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join, resolve } from "path";
import {
  CdpClient,
  findChrome,
  getJson,
  startChrome,
  waitForSocket,
} from "./douyinBrowserFavorites";

// 登录入口：先用抖音首页，页面上的「登录」按钮会自动点开扫码弹窗
const LOGIN_PAGE = "https://www.douyin.com/?recommend=1";

// 自动点开登录入口 / 扫码登录按钮，避免用户再手动找按钮
const LOGIN_CLICK_SCRIPT = `(() => {
  if (window.__tfLoginClicked) return true;
  const norm = (el) => String(el.textContent || '').replace(/\\s+/g, '');
  const visible = (el) => {
    const rect = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return rect.width > 2 && rect.height > 2 && style.visibility !== 'hidden' && style.display !== 'none';
  };
  const attrText = (el) => {
    const parts = [];
    let node = el;
    for (let i = 0; i < 4 && node; i += 1, node = node.parentElement) {
      if (typeof node.className === 'string') parts.push(node.className);
      if (node.getAttribute) {
        parts.push(node.getAttribute('data-e2e') || '');
        parts.push(node.getAttribute('id') || '');
      }
    }
    return parts.join(' ').toLowerCase();
  };
  const nodes = Array.from(document.querySelectorAll('button,[role="button"],a,span,div'));
  const candidates = nodes.filter((el) => {
    if (el.firstElementChild) return false;
    const text = norm(el);
    if (!text || text.length > 7) return false;
    return text === '扫码登录' || text === '二维码登录' || text === '登录' || text === '立即登录' || text === '登录/注册';
  });
  if (candidates.some((el) => norm(el).indexOf('扫码') >= 0 && visible(el))) {
    window.__tfLoginClicked = true;
    return true;
  }
  const target = candidates.find((el) => {
    if (!visible(el)) return false;
    return /login|passport|signin/.test(attrText(el));
  });
  if (target) {
    window.__tfLoginClicked = true;
    target.click();
    return true;
  }
  // 兜底：页面上只有一个可见的「登录」时直接点它
  const plain = candidates.filter((el) => norm(el) === '登录' && visible(el));
  if (plain.length === 1) {
    window.__tfLoginClicked = true;
    plain[0].click();
    return true;
  }
  return false;
})()`;

// 判断 Cookie 是否已处于登录态
const isLoggedInCookie = (cookies: any[]) =>
  cookies.some(
    (item) =>
      (item?.name === "sessionid" ||
        item?.name === "sessionid_ss" ||
        item?.name === "sid_tt") &&
      String(item?.value || "").length > 0,
  );

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface DouyinLoginResult {
  cookie: string;
  nickname?: string;
}

/**
 * 等待页面级 WebSocket 调试地址
 */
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
  throw new Error("无法连接抖音登录页面，请重试");
};

/**
 * 读取当前浏览器全部 Cookie
 */
const readCookies = async (client: CdpClient): Promise<any[]> => {
  try {
    const result = await client.send<{ cookies?: any[] }>("Storage.getCookies", {});
    if (Array.isArray(result?.cookies)) return result.cookies;
  } catch {
    // 旧版 Chrome 可能不支持 Storage.getCookies，退回 Network
  }
  try {
    const result = await client.send<{ cookies?: any[] }>("Network.getAllCookies", {});
    if (Array.isArray(result?.cookies)) return result.cookies;
  } catch {
    // ignore
  }
  return [];
};

/**
 * 把 CDP Cookie 数组拼装成请求头用的 Cookie 字符串
 */
const buildCookieString = (cookies: any[]) => {
  const map = new Map<string, string>();
  for (const item of cookies) {
    const name = String(item?.name || "");
    const domain = String(item?.domain || "");
    if (!name) continue;
    if (!domain.includes("douyin.com")) continue;
    const value = String(item?.value ?? "");
    if (!value) continue;
    // 根域 Cookie 覆盖子域同名
    if (!map.has(name) || domain.startsWith(".")) {
      map.set(name, `${name}=${value}`);
    }
  }
  return Array.from(map.values()).join("; ");
};

export class DouyinBrowserLogin {
  public async login(timeoutMs = 300_000): Promise<DouyinLoginResult> {
    const executable = findChrome();
    if (!executable) {
      throw new Error("未找到 Google Chrome，无法进行扫码登录");
    }

    const profileDir = mkdtempSync(join(tmpdir(), "touchfish-douyin-login-"));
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
      await client.send("Page.navigate", { url: LOGIN_PAGE });
      try {
        await client.send("Page.bringToFront");
      } catch {
        // 旧版 Chrome 不支持时忽略
      }

      const deadline = Date.now() + timeoutMs;
      let loginEntryOpened = false;

      while (Date.now() < deadline) {
        if (child.exitCode !== null || child.killed) {
          throw new Error("登录窗口已关闭，请重试");
        }
        const cookies = await readCookies(client);
        if (isLoggedInCookie(cookies)) {
          const cookie = buildCookieString(cookies);
          if (cookie) return { cookie };
        }

        // 页面就绪前自动点开登录入口，失败就下一轮重试
        if (!loginEntryOpened) {
          try {
            const result = await client.send<{
              result?: { value?: boolean };
            }>("Runtime.evaluate", {
              expression: LOGIN_CLICK_SCRIPT,
              returnByValue: true,
            });
            loginEntryOpened = Boolean(result?.result?.value);
          } catch {
            // 页面还在加载或已跳转，继续等待
          }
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
      if (profile.startsWith(`${tempRoot}\\touchfish-douyin-login-`)) {
        try {
          rmSync(profile, { recursive: true, force: true });
        } catch {
          // Chrome 退出时可能仍占用缓存文件，交给系统临时目录清理
        }
      }
    }
  }

  public static isAvailable() {
    return Boolean(findChrome()) && existsSync(findChrome());
  }
}
