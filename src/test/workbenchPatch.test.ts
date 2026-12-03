/*
 * workbenchPatch 的回归测试：不依赖 vscode，可在纯 Node 下跑。
 * 用临时目录伪造一个 app root，验证注入 / 幂等 / 还原 / 校验和。
 */
import * as assert from "assert";
import { createHash } from "crypto";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  install,
  isPatched,
  patchCsp,
  resolvePaths,
  uninstall,
} from "../background/workbenchPatch";

const JS_REL = "out/vs/workbench/workbench.desktop.main.js";
const HTML_REL = "out/vs/code/electron-browser/workbench/workbench.html";

const HTML_TEMPLATE = `<!-- test -->
<!DOCTYPE html>
<html>
<head>
<meta http-equiv="Content-Security-Policy" content="
  default-src 'none';
  media-src
    'self'
  ;
  connect-src
    'self'
    https:
    ws:
  ;
  script-src 'self' 'unsafe-eval' blob:;
"/>
</head>
<body></body>
</html>
`;

const JS_TEMPLATE = `/* workbench */\nconsole.log("wb");\n`;

function sha(buf: Buffer | string): string {
  return createHash("sha256")
    .update(buf)
    .digest("base64")
    .replace(/=+$/, "");
}

function makeFixture(): { root: string; js: string; html: string; product: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "tf-bg-"));
  const js = path.join(root, JS_REL);
  const html = path.join(root, HTML_REL);
  const product = path.join(root, "product.json");
  fs.mkdirSync(path.dirname(js), { recursive: true });
  fs.mkdirSync(path.dirname(html), { recursive: true });
  fs.writeFileSync(js, JS_TEMPLATE);
  fs.writeFileSync(html, HTML_TEMPLATE);
  fs.writeFileSync(
    product,
    JSON.stringify({
      nameShort: "Test",
      checksums: {
        "vs/workbench/workbench.desktop.main.js": sha(JS_TEMPLATE),
        "vs/code/electron-browser/workbench/workbench.html": sha(HTML_TEMPLATE),
      },
    }),
  );
  return { root, js, html, product };
}

describe("workbenchPatch", () => {
  it("定位 workbench 文件", () => {
    const f = makeFixture();
    const paths = resolvePaths(f.root);
    assert.ok(paths);
    assert.strictEqual(paths.jsPath, f.js);
    assert.strictEqual(paths.htmlPath, f.html);
    assert.strictEqual(paths.productPath, f.product);
  });

  it("注入：写入标记、放宽 CSP、更新校验和", () => {
    const f = makeFixture();
    const paths = resolvePaths(f.root)!;
    const result = install(paths, "\n;(function(){window.__x=1;})();\n");
    assert.strictEqual(result.ok, true);
    assert.strictEqual(isPatched(paths), true);

    const js = fs.readFileSync(f.js, "utf8");
    assert.ok(js.includes("__TF_BG_START__"));
    assert.ok(js.includes("window.__x=1"));

    const html = fs.readFileSync(f.html, "utf8");
    assert.ok(/media-src[^;]*https:/.test(html));
    assert.ok(/connect-src[^;]*ws:/.test(html));

    const product = JSON.parse(fs.readFileSync(f.product, "utf8"));
    assert.strictEqual(
      product.checksums["vs/workbench/workbench.desktop.main.js"],
      sha(js),
    );
    assert.strictEqual(
      product.checksums["vs/code/electron-browser/workbench/workbench.html"],
      sha(html),
    );
  });

  it("重复注入是幂等的（不会叠加注入代码）", () => {
    const f = makeFixture();
    const paths = resolvePaths(f.root)!;
    install(paths, "\n;(function(){window.__a=1;})();\n");
    const once = fs.readFileSync(f.js, "utf8");
    install(paths, "\n;(function(){window.__a=1;})();\n");
    const twice = fs.readFileSync(f.js, "utf8");
    assert.strictEqual(twice, once);
    assert.strictEqual(twice.split("__TF_BG_START__").length - 1, 1);
    assert.strictEqual(twice.split("__TF_BG_END__").length - 1, 1);
  });

  it("升级：用新的注入码重建，不残留旧代码", () => {
    const f = makeFixture();
    const paths = resolvePaths(f.root)!;
    install(paths, "\n;(function(){window.__v=1;})();\n");
    install(paths, "\n;(function(){window.__v=2;})();\n");
    const js = fs.readFileSync(f.js, "utf8");
    assert.ok(js.includes("window.__v=2"));
    assert.ok(!js.includes("window.__v=1"));
  });

  it("还原：文件与校验和都回到原样", () => {
    const f = makeFixture();
    const paths = resolvePaths(f.root)!;
    const originalProduct = fs.readFileSync(f.product, "utf8");
    install(paths, "\n;(function(){window.__x=1;})();\n");
    uninstall(paths);

    assert.strictEqual(fs.readFileSync(f.js, "utf8"), JS_TEMPLATE);
    assert.strictEqual(fs.readFileSync(f.html, "utf8"), HTML_TEMPLATE);
    assert.strictEqual(fs.readFileSync(f.product, "utf8"), originalProduct);
    assert.strictEqual(isPatched(paths), false);
    assert.strictEqual(fs.existsSync(path.join(f.root, ".touchfish-bg.json")), false);
  });

  it("patchCsp 幂等且不破坏其他指令", () => {
    const once = patchCsp(HTML_TEMPLATE);
    const twice = patchCsp(once);
    assert.strictEqual(twice, once);
    assert.ok(once.includes("script-src 'self' 'unsafe-eval' blob:;"));
    assert.strictEqual(once.split("media-src").length - 1, 1);
  });
});
