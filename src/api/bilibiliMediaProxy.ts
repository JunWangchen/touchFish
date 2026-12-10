/*
 * @Description: B 站媒体代理
 *
 * B 站视频/直播 CDN 会校验 Referer：
 *   - 无 Referer 或 vscode-webview:// 来源 → 403
 *   - Referer 为 https://www.bilibili.com/ → 200/206
 * 而 webview 里的 <video> 无法自定义 Referer，所以通过本地 HTTP 代理转发并注入 Referer。
 */
import axios from "axios";
import { randomBytes, randomUUID } from "crypto";
import * as http from "http";

const BILIBILI_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

// 只允许代理 B 站官方媒体域名，避免被当作任意代理使用
// 番剧/直播可能使用不同 CDN（akamaized、szbdyd 等），这里覆盖常见域名
const ALLOWED_HOST_SUFFIXES = [
  "bilivideo.com",
  "bilivideo.cn",
  "bilivideo.com.cn",
  "bilibili.com",
  "bilibili.co",
  "acgvideo.com",
  "hdslb.com",
  "akamaized.net",
  "szbdyd.com",
  "biliapi.net",
  "biliapi.com",
];

const FORWARDED_HEADERS = [
  "accept-ranges",
  "cache-control",
  "content-length",
  "content-range",
  "content-type",
] as const;

interface MediaSource {
  url: string;
  referer: string;
  lastUsed: number;
}

export class BilibiliMediaProxy {
  private readonly token = randomBytes(24).toString("hex");
  private readonly sources = new Map<string, MediaSource>();
  private readonly server: http.Server;
  private startPromise?: Promise<number>;

  constructor() {
    this.server = http.createServer((request, response) => {
      void this.handleRequest(request, response);
    });
  }

  public async createUrl(
    upstreamUrl: string,
    referer = "https://www.bilibili.com/",
  ) {
    const parsed = new URL(upstreamUrl);
    if (
      !["http:", "https:"].includes(parsed.protocol) ||
      !this.isAllowedHost(parsed.hostname)
    ) {
      throw new Error("不允许代理非 B 站官方媒体地址");
    }

    const now = Date.now();
    for (const [id, source] of this.sources) {
      if (now - source.lastUsed > 2 * 60 * 60 * 1000) this.sources.delete(id);
    }
    // m3u8 分片较多，上限放宽，避免播放中途把仍在使用的地址清掉
    while (this.sources.size >= 1000) {
      const oldest = this.sources.keys().next().value;
      if (!oldest) break;
      this.sources.delete(oldest);
    }

    const id = randomUUID();
    this.sources.set(id, { url: upstreamUrl, referer, lastUsed: now });
    const port = await this.ensureStarted();
    // 保留扩展名，供播放器判断 m3u8 / flv
    const ext = parsed.pathname.match(/\.(mp4|m4s|flv|m3u8|ts)$/i)?.[0] ?? "";
    return `http://127.0.0.1:${port}/${this.token}/${id}${ext}`;
  }

  public dispose() {
    this.sources.clear();
    if (this.server.listening) this.server.close();
  }

  private isAllowedHost(hostname: string) {
    const host = hostname.toLowerCase();
    return ALLOWED_HOST_SUFFIXES.some(
      (suffix) => host === suffix || host.endsWith(`.${suffix}`),
    );
  }

  private ensureStarted() {
    if (!this.startPromise) {
      this.startPromise = new Promise<number>((resolve, reject) => {
        const handleError = (error: Error) => {
          this.startPromise = undefined;
          reject(error);
        };
        this.server.once("error", handleError);
        this.server.listen(0, "127.0.0.1", () => {
          this.server.off("error", handleError);
          this.server.unref();
          const address = this.server.address();
          if (!address || typeof address === "string") {
            this.startPromise = undefined;
            reject(new Error("无法启动 B 站媒体代理"));
            return;
          }
          resolve(address.port);
        });
      });
    }
    return this.startPromise;
  }

  private async handleRequest(
    request: http.IncomingMessage,
    response: http.ServerResponse,
  ) {
    response.setHeader("Access-Control-Allow-Origin", "*");
    response.setHeader("Access-Control-Allow-Headers", "Range");
    response.setHeader(
      "Access-Control-Expose-Headers",
      "Accept-Ranges, Content-Length, Content-Range, Content-Type",
    );
    if (request.method === "OPTIONS") {
      response.statusCode = 204;
      response.end();
      return;
    }

    const parts = (request.url || "").split("?")[0].split("/").filter(Boolean);
    if (parts.length !== 2 || parts[0] !== this.token) {
      response.statusCode = 404;
      response.end();
      return;
    }
    // 代理 URL 末尾可能带 .mp4/.m3u8 等扩展名，用于播放器识别
    const id = parts[1].split(".")[0];
    const source = this.sources.get(id);
    if (!source) {
      response.statusCode = 404;
      response.end();
      return;
    }
    source.lastUsed = Date.now();

    try {
      const upstream = await axios.request({
        url: source.url,
        method: request.method === "HEAD" ? "HEAD" : "GET",
        headers: {
          "User-Agent": BILIBILI_UA,
          Referer: source.referer,
          ...(request.headers.range ? { Range: request.headers.range } : {}),
        },
        responseType: "stream",
        maxRedirects: 5,
        validateStatus: (status) => status >= 200 && status < 400,
      });

      // m3u8：需要把清单内的分片/密钥地址也改写成代理地址，否则分片仍会被 CDN 403
      const contentType = String(upstream.headers["content-type"] || "");
      const isM3u8 =
        /mpegurl/i.test(contentType) ||
        /\.m3u8$/i.test(new URL(source.url).pathname);
      if (isM3u8 && request.method !== "HEAD") {
        const chunks: Buffer[] = [];
        for await (const chunk of upstream.data) {
          chunks.push(Buffer.from(chunk));
        }
        const text = Buffer.concat(chunks).toString("utf8");
        const rewritten = await this.rewriteM3u8(
          text,
          source.url,
          source.referer,
        );
        response.statusCode = 200;
        response.setHeader("Content-Type", "application/vnd.apple.mpegurl");
        response.setHeader("Cache-Control", "no-store");
        response.end(rewritten);
        return;
      }

      response.statusCode = upstream.status;
      for (const name of FORWARDED_HEADERS) {
        const value = upstream.headers[name];
        if (value != null) response.setHeader(name, value);
      }
      if (request.method === "HEAD") {
        response.end();
        upstream.data?.destroy?.();
        return;
      }
      response.on("close", () => upstream.data?.destroy?.());
      upstream.data.on("error", () => response.destroy());
      upstream.data.pipe(response);
    } catch (error: any) {
      if (response.headersSent) {
        response.destroy();
        return;
      }
      response.statusCode = error?.response?.status || 502;
      response.end();
    }
  }

  /** 把 m3u8 里的分片、子清单、密钥地址替换为代理地址 */
  private async rewriteM3u8(
    text: string,
    baseUrl: string,
    referer: string,
  ) {
    const lines = text.split(/\r?\n/);
    const output: string[] = [];
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) {
        output.push(line);
        continue;
      }
      if (trimmed.startsWith("#")) {
        output.push(await this.rewriteUriAttributes(trimmed, baseUrl, referer));
        continue;
      }
      try {
        const absolute = new URL(trimmed, baseUrl).href;
        output.push(await this.createUrl(absolute, referer));
      } catch {
        output.push(line);
      }
    }
    return output.join("\n");
  }

  /** 处理 #EXT-X-KEY / #EXT-X-MAP 等标签中的 URI="..." */
  private async rewriteUriAttributes(
    line: string,
    baseUrl: string,
    referer: string,
  ) {
    const regex = /URI="([^"]+)"/g;
    let output = "";
    let lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(line))) {
      output += line.slice(lastIndex, match.index);
      try {
        const absolute = new URL(match[1], baseUrl).href;
        output += `URI="${await this.createUrl(absolute, referer)}"`;
      } catch {
        output += match[0];
      }
      lastIndex = match.index + match[0].length;
    }
    output += line.slice(lastIndex);
    return output;
  }
}
