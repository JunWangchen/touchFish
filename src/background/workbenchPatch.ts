/*
 * @Description: 把视频背景层注入 VS Code 衍生编辑器的 workbench。
 *
 * 原理（与 shalldie/vscode-background 同一路线）：
 *   1. 在 out/vs/workbench/workbench.desktop.main.js 末尾追加一段 IIFE（带标记，可精确回滚）
 *   2. 修改 workbench.html 的 CSP：media-src 增加 https: blob: data:，
 *      否则 <video src="https://..."> 会被 "media-src 'self'" 直接拦截
 *   3. 重算两个文件的 sha256(base64, 去掉 '=')，写回 product.json 的 checksums，
 *      避免编辑器启动时弹「安装似乎损坏」
 *
 * 所有原文件都备份在旁边（*.tf-bg-backup），卸载时原样写回。
 */
import { createHash } from "crypto";
import * as fs from "fs";
import * as path from "path";

/** workbench 主 JS 候选路径（按新→旧） */
const JS_CANDIDATES = [
  "out/vs/workbench/workbench.desktop.main.js",
  "out/vs/code/electron-sandbox/workbench/workbench.desktop.main.js",
  "out/vs/workbench/workbench.main.js",
];

/** workbench.html 候选路径（按新→旧） */
const HTML_CANDIDATES = [
  "out/vs/code/electron-browser/workbench/workbench.html",
  "out/vs/code/electron-sandbox/workbench/workbench.html",
];

const MARK_START = "/*__TF_BG_START__*/";
const MARK_END = "/*__TF_BG_END__*/";
const META_NAME = ".touchfish-bg.json";
const VERSION = "18";

export interface PatchPaths {
  appRoot: string;
  jsPath: string;
  htmlPath: string;
  productPath: string;
}

interface PatchMeta extends PatchPaths {
  jsBackup: string;
  htmlBackup: string;
  /** 被修改的 checksums key → 原始值，用于卸载时还原 */
  originals: Record<string, string>;
  patchedAt: string;
  version?: string;
}

export class PatchError extends Error {}

function sha256Base64(buf: Buffer): string {
  return createHash("sha256").update(buf).digest("base64").replace(/=+$/, "");
}

function exists(p: string): boolean {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

function readMeta(appRoot: string): PatchMeta | undefined {
  try {
    return JSON.parse(
      fs.readFileSync(path.join(appRoot, META_NAME), "utf8"),
    ) as PatchMeta;
  } catch {
    return undefined;
  }
}

function writeMeta(appRoot: string, meta: PatchMeta): void {
  fs.writeFileSync(
    path.join(appRoot, META_NAME),
    JSON.stringify(meta, null, 2),
    "utf8",
  );
}

function removeMeta(appRoot: string): void {
  try {
    fs.unlinkSync(path.join(appRoot, META_NAME));
  } catch {
    /* ignore */
  }
}

/** 定位当前编辑器的 workbench 文件；找不到返回 undefined（例如 Web 版 / code-server） */
export function resolvePaths(appRoot: string): PatchPaths | undefined {
  if (!appRoot) {
    return undefined;
  }
  const jsRel = JS_CANDIDATES.find((rel) => exists(path.join(appRoot, rel)));
  const htmlRel = HTML_CANDIDATES.find((rel) => exists(path.join(appRoot, rel)));
  if (!jsRel || !htmlRel) {
    return undefined;
  }
  const productPath = path.join(appRoot, "product.json");
  return {
    appRoot,
    jsPath: path.join(appRoot, jsRel),
    htmlPath: path.join(appRoot, htmlRel),
    productPath: exists(productPath) ? productPath : "",
  };
}

/** 当前安装是否已经打过补丁 */
export function isPatched(paths: PatchPaths): boolean {
  try {
    return fs
      .readFileSync(paths.jsPath, "utf8")
      .includes(MARK_START);
  } catch {
    return false;
  }
}

/** 已注入的是旧版本背景层，需要重新注入 */
export function needsUpgrade(paths: PatchPaths): boolean {
  if (!isPatched(paths)) {
    return false;
  }
  return readMeta(paths.appRoot)?.version !== VERSION;
}

function hasBackup(meta: PatchMeta | undefined): meta is PatchMeta {
  return !!meta && exists(meta.jsBackup) && exists(meta.htmlBackup);
}

/** 备份文件是否存在（用于「修复」场景判断） */
export function backupState(paths: PatchPaths): {
  patched: boolean;
  hasBackup: boolean;
} {
  const meta = readMeta(paths.appRoot);
  return { patched: isPatched(paths), hasBackup: hasBackup(meta) };
}

/**
 * 在 CSP 里放开视频加载。
 * 只动 media-src / connect-src 两个指令，且幂等。
 */
export function patchCsp(html: string): string {
  return html
    .replace(/media-src([\s\S]*?);/, (whole, inner: string) => {
      if (/\bhttps:/.test(inner)) {
        return whole;
      }
      return `media-src${inner} https: blob: data:;`;
    })
    .replace(/connect-src([\s\S]*?);/, (whole, inner: string) => {
      if (/\bws:/.test(inner)) {
        return whole;
      }
      return `connect-src${inner} ws:;`;
    });
}

/** 去掉尾部空白，返回可安全追加的原始 JS */
function stripPatch(js: string): string {
  const start = js.indexOf(MARK_START);
  if (start < 0) {
    return js;
  }
  const end = js.indexOf(MARK_END, start);
  const tail = end < 0 ? "" : js.slice(end + MARK_END.length);
  return js.slice(0, start) + tail;
}

function writeFileGuarded(file: string, data: string | Buffer): void {
  try {
    fs.writeFileSync(file, data);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "EACCES" || code === "EPERM") {
      throw new PatchError(
        `没有写入权限：${file}\n请退出编辑器后，用管理员权限重新打开再试。`,
      );
    }
    throw error;
  }
}

export interface InstallResult {
  ok: boolean;
  message: string;
}

/**
 * 安装 / 更新补丁。
 * @param layerJs 需要注入的 IIFE 源码（由 bgLayerScript 生成）
 */
export function install(paths: PatchPaths, layerJs: string): InstallResult {
  const meta = readMeta(paths.appRoot);

  let pristineJs: string;
  let pristineHtml: string;
  let jsBackup: string;
  let htmlBackup: string;
  let originals: Record<string, string> = {};

  if (hasBackup(meta) && isPatched(paths)) {
    // 已安装：以备份为基底重新生成，实现幂等升级
    pristineJs = fs.readFileSync(meta.jsBackup, "utf8");
    pristineHtml = fs.readFileSync(meta.htmlBackup, "utf8");
    jsBackup = meta.jsBackup;
    htmlBackup = meta.htmlBackup;
    originals = meta.originals;
  } else {
    // 未安装（或编辑器升级后文件被替换）：当前文件视为原始文件
    pristineJs = stripPatch(fs.readFileSync(paths.jsPath, "utf8"));
    pristineHtml = fs.readFileSync(paths.htmlPath, "utf8");
    jsBackup = `${paths.jsPath}.tf-bg-backup`;
    htmlBackup = `${paths.htmlPath}.tf-bg-backup`;
    writeFileGuarded(jsBackup, pristineJs);
    writeFileGuarded(htmlBackup, pristineHtml);
    originals = {};
  }

  const patchedJs =
    pristineJs.replace(/\s+$/, "") +
    "\n" +
    MARK_START +
    layerJs +
    MARK_END +
    "\n";
  const patchedHtml = patchCsp(pristineHtml);

  writeFileGuarded(paths.jsPath, patchedJs);
  writeFileGuarded(paths.htmlPath, patchedHtml);
  updateChecksums(paths, [
    { file: paths.jsPath, backup: jsBackup, originalIn: originals },
    { file: paths.htmlPath, backup: htmlBackup, originalIn: originals },
  ]);

  writeMeta(paths.appRoot, {
    ...paths,
    jsBackup,
    htmlBackup,
    originals,
    patchedAt: new Date().toISOString(),
    version: VERSION,
  });

  return { ok: true, message: "背景层已注入" };
}

/**
 * 把改后文件的校验和写回 product.json，同时记录原始值。
 * 找不到对应 key 时静默跳过（旧版本可能没有 checksums）。
 */
function updateChecksums(
  paths: PatchPaths,
  entries: { file: string; backup: string; originalIn: Record<string, string> }[],
): void {
  if (!paths.productPath) {
    return;
  }
  let product: { checksums?: Record<string, string> };
  try {
    product = JSON.parse(fs.readFileSync(paths.productPath, "utf8"));
  } catch {
    return;
  }
  const checksums = product.checksums;
  if (!checksums) {
    return;
  }

  let dirty = false;
  for (const entry of entries) {
    const originalHash = sha256Base64(fs.readFileSync(entry.backup));
    // 通过「原始内容的哈希」反查 key，比猜路径稳
    const key =
      Object.keys(checksums).find((k) => checksums[k] === originalHash) ??
      Object.keys(checksums).find((k) =>
        entry.file.replace(/\\/g, "/").endsWith(k),
      );
    if (!key) {
      continue;
    }
    if (!(key in entry.originalIn)) {
      entry.originalIn[key] = checksums[key];
    }
    const patchedHash = sha256Base64(fs.readFileSync(entry.file));
    if (checksums[key] !== patchedHash) {
      checksums[key] = patchedHash;
      dirty = true;
    }
  }

  if (dirty) {
    try {
      writeFileGuarded(paths.productPath, JSON.stringify(product));
    } catch {
      /* 改不了 product.json 也只影响「损坏」提示，不阻断功能 */
    }
  }
}

/** 卸载补丁并还原校验和 */
export function uninstall(paths: PatchPaths): InstallResult {
  const meta = readMeta(paths.appRoot);

  if (!hasBackup(meta)) {
    // 没有备份：只能去掉注入段，CSP 无法精确还原
    const js = stripPatch(fs.readFileSync(paths.jsPath, "utf8"));
    writeFileGuarded(paths.jsPath, js);
    removeMeta(paths.appRoot);
    return {
      ok: true,
      message: "已移除注入代码（无备份，CSP 保持放宽状态）",
    };
  }

  writeFileGuarded(paths.jsPath, fs.readFileSync(meta.jsBackup));
  writeFileGuarded(paths.htmlPath, fs.readFileSync(meta.htmlBackup));

  if (paths.productPath && Object.keys(meta.originals).length) {
    try {
      const product = JSON.parse(fs.readFileSync(paths.productPath, "utf8"));
      if (product.checksums) {
        Object.assign(product.checksums, meta.originals);
        writeFileGuarded(paths.productPath, JSON.stringify(product));
      }
    } catch {
      /* ignore */
    }
  }

  for (const file of [meta.jsBackup, meta.htmlBackup]) {
    try {
      fs.unlinkSync(file);
    } catch {
      /* ignore */
    }
  }
  removeMeta(paths.appRoot);
  return { ok: true, message: "背景层已还原，重载窗口后生效" };
}
