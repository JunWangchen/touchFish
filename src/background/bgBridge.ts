/*
 * @Description: 扩展宿主 ↔ workbench 背景层 的 WebSocket 桥。
 * 只监听 127.0.0.1，随机端口（在补丁里写死），不对外暴露。
 * 允许多个本地客户端连接，便于从外部读取诊断信息而不挤掉渲染进程。
 */
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { WebSocket, WebSocketServer } from "ws";

export interface BgState {
  url: string;
  title: string;
  opacity: number;
  playing: boolean;
  visible: boolean;
  /** true 表示静音；默认有声播放 */
  muted?: boolean;
}

export interface BgEvent {
  name: string;
  message: string;
}

export interface BgProgress {
  current: number;
  duration: number;
}

const INSPECT_FILE = path.join(os.tmpdir(), "touchfish-bg-inspect.json");
const INSPECT_TRIGGER = path.join(os.tmpdir(), "touchfish-bg-inspect-request");

export class BgBridge {
  private wss?: WebSocketServer;
  private clients = new Set<WebSocket>();
  private latest?: BgState;
  private _port = 0;
  private inspectPayload?: Record<string, unknown>;
  private inspectTimer?: ReturnType<typeof setInterval>;

  public onEvent?: (event: BgEvent) => void;
  public onInspect?: (payload: Record<string, unknown>) => void;
  public onProgress?: (progress: BgProgress) => void;

  public get port(): number {
    return this._port;
  }

  public get connected(): boolean {
    for (const client of this.clients) {
      if (client.readyState === WebSocket.OPEN) {
        return true;
      }
    }
    return false;
  }

  /** 在 preferred..preferred+n 之间找一个可用端口 */
  public async start(preferred: number, tries = 8): Promise<number> {
    for (let i = 0; i < tries; i += 1) {
      const server = await this.tryListen(preferred + i);
      if (server) {
        this.wss = server;
        this._port = preferred + i;
        this.inspectTimer = setInterval(() => {
          if (!fs.existsSync(INSPECT_TRIGGER)) {
            return;
          }
          try {
            fs.unlinkSync(INSPECT_TRIGGER);
          } catch {
            /* ignore */
          }
          this.requestInspect();
        }, 400);
        return this._port;
      }
    }
    throw new Error(
      `背景服务端口被占用（${preferred}~${preferred + tries - 1}）`,
    );
  }

  private tryListen(port: number): Promise<WebSocketServer | undefined> {
    return new Promise((resolve) => {
      const server = new WebSocketServer({ host: "127.0.0.1", port });
      const fail = () => {
        server.removeAllListeners();
        try {
          server.close();
        } catch {
          /* ignore */
        }
        resolve(undefined);
      };
      server.once("error", fail);
      server.once("listening", () => {
        server.removeListener("error", fail);
        this.wire(server);
        resolve(server);
      });
    });
  }

  private wire(server: WebSocketServer): void {
    server.on("connection", (socket) => {
      this.clients.add(socket);
      socket.on("message", (raw) => {
        let message: {
          type?: string;
          name?: string;
          message?: string;
          payload?: Record<string, unknown>;
        };
        try {
          message = JSON.parse(String(raw));
        } catch {
          return;
        }
        if (message.type === "hello" && this.latest) {
          this.send(this.latest);
          return;
        }
        if (message.type === "inspect") {
          this.requestInspect();
          return;
        }
        if (message.type === "inspectResult") {
          const payload = message.payload;
          if (payload) {
            this.inspectPayload = payload;
            try {
              fs.writeFileSync(INSPECT_FILE, JSON.stringify(payload, null, 2));
            } catch {
              /* ignore */
            }
            this.onInspect?.(payload);
            this.broadcast({ type: "inspectResult", payload });
          }
          return;
        }
        if (message.type === "progress") {
          const payload = message.payload;
          const current = Number(payload?.current);
          const duration = Number(payload?.duration);
          if (Number.isFinite(current) && Number.isFinite(duration)) {
            this.onProgress?.({ current, duration });
          }
          return;
        }
        if (message.type === "event" && message.name) {
          this.onEvent?.({
            name: message.name,
            message: message.message ?? "",
          });
        }
      });
      socket.on("close", () => {
        this.clients.delete(socket);
      });
      socket.on("error", () => {
        /* ignore */
      });
      if (this.latest) {
        this.send(this.latest);
      }
    });
  }

  private broadcast(message: Record<string, unknown>): void {
    const text = JSON.stringify(message);
    for (const client of this.clients) {
      if (client.readyState !== WebSocket.OPEN) {
        continue;
      }
      try {
        client.send(text);
      } catch {
        /* ignore */
      }
    }
  }

  public send(state: BgState): void {
    this.latest = state;
    this.broadcast({ type: "state", payload: state });
  }

  /** 让背景层跳到指定秒数；元数据未就绪时由背景层缓存 */
  public seek(seconds: number): void {
    this.broadcast({ type: "seek", payload: { seconds } });
  }

  /** 请求渲染进程回报背景层实际 DOM 状态 */
  public requestInspect(): void {
    this.broadcast({ type: "inspect" });
  }

  public get inspect(): Record<string, unknown> | undefined {
    return this.inspectPayload;
  }

  public dispose(): void {
    if (this.inspectTimer) {
      clearInterval(this.inspectTimer);
      this.inspectTimer = undefined;
    }
    for (const client of this.clients) {
      try {
        client.terminate();
      } catch {
        /* ignore */
      }
    }
    this.clients.clear();
    try {
      this.wss?.close();
    } catch {
      /* ignore */
    }
    this.wss = undefined;
    this._port = 0;
  }
}
