# 视频背景层调试经验总结

> 记录时间：2026-12-03
> 目标：让 CodeBuddy IDE（VS Code 衍生）在播放视频背景时，代码区、侧栏、终端、对话框、右侧对话栏的明暗一致。

---

## 一、核心架构

| 文件 | 职责 |
|------|------|
| `src/background/bgLayerScript.ts` | 生成注入到 workbench 的 CSS 字符串 + 渲染进程运行时脚本（video/veil DOM、WebSocket 桥、诊断 `inspect()`） |
| `src/background/workbenchPatch.ts` | 把脚本追加到 `workbench.desktop.main.js` 末尾（带 `__TF_BG_START__` 标记），改 CSP，重算 checksum；`VERSION` 常量控制自动升级 |
| `src/background/backgroundController.ts` | 扩展宿主侧控制器：`play()` / `restore()` / `setVisible()` / `diagnostics()`，通过 `colorCustomizations` 处理终端透明 |
| `themes/ylw-dark-color-theme.json` | 项目自带的 ylw-dark 主题（**注意：用户实际用的不是这个主题**） |

注入目标（本机）：
- appRoot：`/Applications/CodeBuddy CN.app/Contents/Resources/app`
- JS：`out/vs/workbench/workbench.desktop.main.js`
- 元信息：`appRoot/.touchfish-bg.json`（含 `version`、备份路径、原始 checksum）

**改任何注入 CSS 后必须 bump `VERSION`**，否则 `needsUpgrade()` 返回 false，不会自动重新注入。

---

## 二、打包与验证

```bash
cd /Users/junwangchen/code/touchFish
pnpm dlx @vscode/vsce package --no-dependencies
# 产物：touchfish-17.22.3.vsix
```

- `pnpm build` 不可用：`vsce` 没在 devDependencies 里（`vsce: command not found`）。用 `pnpm dlx` 临时安装，不改 package.json。
- 装完 vsix 后 `Cmd+Shift+P` → `Reload Window`；VERSION 变化会自动重注并再重载一次。
- 验证脚本是否进 bundle：`grep -o '关键字符串' dist/extension.js | wc -l`。
- 检查实际注入到 IDE 的 CSS：
  ```bash
  JS="/Applications/CodeBuddy CN.app/Contents/Resources/app/out/vs/workbench/workbench.desktop.main.js"
  sed -n '4806p' "$JS" | grep -o 'var CSS = "[^"]*"'
  ```
- 检查是否已重载：对比 `stat` 的补丁写入时间和 `ps -ax -o lstart` 的渲染进程启动时间。

---

## 三、诊断命令

`Cmd+Shift+P` → `背景视频：诊断信息`（`touchfish.background.status`）。

**已修复**：原来用 `showInformationMessage(..., {modal:true})` 输出超长 JSON，弹窗关不掉（按 `Esc` 可临时关闭）。现在改成写入 `os.tmpdir()/touchfish-bg-<timestamp>.json` 并在编辑器标签页打开。

关键诊断字段（在 `bgLayerScript.ts` 的 `inspect()` 中）：
- `editorBg` / `panelBg` / `xtermBg` / `toastBg`：计算后的背景色
- `terminalVar`：`--vscode-terminal-background` 的值
- `stack` / `bottomStack` / `rightStack`：屏幕中心/底部/右侧的元素栈，每层含 `bg` / `blend` / `opacity` / `z`
- `iframes`：所有 iframe 的 src、位置、尺寸

**排查顺序**：先看这些计算值，确认是 CSS 没生效、还是 canvas/iframe 内部渲染的问题，再动手改 CSS。

---

## 四、逐问题解决记录

### 1. 代码区比侧栏黑 ✅ 已解决

- **初版**：`--vscode-editor-background: rgba(0,0,0,.5)`，侧栏/面板是 `.22` → 代码区明显更黑。
- **改成 `.22` 后仍不对称**：侧栏被 CSS 无条件设为 `transparent`，代码区用 `var(--vscode-editor-background)`，始终多一层黑。
- **最终解法**：代码区也设 `transparent`，所有大区域背景变量统一 `transparent`，只给 widget/hover 保留半透明黑保证文字可读。
- **参考 `shalldie/vscode-background` 源码的两个关键点**：
  1. 清掉 Monaco 内部一层背景遮挡：
     ```css
     .editor-container .overflow-guard > .monaco-scrollable-element > .monaco-editor-background { background: none; }
     ```
  2. 侧栏 class 是 `.part.sidebar`（小写），原代码写的 `.sideBar`（驼峰）根本没匹配上。
- 该插件的平衡思路：不给 UI 设半透明黑，而是在每个区域叠加同一个背景层 + 统一 `mix-blend-mode: screen`。

### 2. 终端面板不透明 ✅ 已解决

- **现象**：CSS 诊断显示 `xtermBg: rgba(0,0,0,0)`、panel 全透明，但终端仍是实心深色；"输出"等其它面板标签正常。
- **根因**：xterm 把 `terminal.background` 主题色**画进 canvas 像素**，CSS 的 `background-color` 管不到 canvas 内容。改项目自带主题的 `terminal.background` 也没用——**用户实际用的不是那个主题**。
- **最终解法**（`backgroundController.ts` 的 `applyTerminalAlpha()`）：
  通过 VS Code API 写入全局设置，覆盖当前任意主题：
  ```json
  "workbench.colorCustomizations": { "terminal.background": "#00000000" }
  ```
  在 `play()` / `restore()` / `setVisible(true)` 时应用；隐藏/清除/卸载时还原（记录原值到 `TERMINAL_ALPHA_KEY`）。
- `mix-blend-mode: screen` 对 canvas 在我这里没生效（CodeBuddy 用了独立合成层），只能作为兜底保留。
- 主题文件里也把 `terminal.background` 改成了 `#1a1c2200`（备用，但依赖用户切到该主题）。

### 3. 通知/对话框 ✅ 已解决

- 加了 `--vscode-notifications-background: rgba(0,0,0,.55)`、`--vscode-notifications-border: transparent`，以及 `.notification-list-item`、`.notifications-center` 等内部元素的半透明背景。

### 4. 右侧 CodeBuddy 对话栏 ⚠️ 待验证（VERSION 18）

诊断结果（`rightStack` / `iframes`）：
- 右侧整条链（iframe → pane-body → auxiliarybar）背景全是 `rgba(0,0,0,0)`，CSS 已全透明。
- iframe 的 class 是 `webview ready`（在 iframe 自身），src 是 `vscode-webview://...`，尺寸约 374×984。
- 之前 `blend: normal` —— 选择器写错了（写成 `.webview iframe`，把 `.webview` 当祖先）。

**VERSION 18 的改动（尚未确认效果）**：
1. 选择器修正为 `iframe.webview` / `iframe.webview.ready`。
2. workbench 的 `z-index: 2` → `auto`，视频/遮罩改用负 z-index（`-2` / `-1`）垫在最底，让 iframe 和视频处于同一 stacking context——否则 `screen` 混合碰不到视频。
3. iframe 加 `opacity: .82` 兜底：即使 screen 被合成层隔离，整体半透明也能透出视频。

**如果仍不行的下一步**：
- CodeBuddy 的 webview 可能用了独立合成层（compositing layer），CSS 层面无解。
- 备选：给整个 IDE 窗口加一层全局滤镜/透明覆盖，或接受右侧不透明。
- 再诊断时重点看 `rightStack[0].blend` 是否变成 `screen`、`opacity` 是否 `.82`。

---

## 五、踩坑清单

| 坑 | 说明 |
|----|------|
| 改主题文件没用 | 用户用的不是项目自带主题；跨主题的解法要用 `workbench.colorCustomizations` |
| CSS 透明 ≠ 视觉透明 | canvas（xterm）和 iframe（webview）内部渲染的内容，CSS 背景规则管不到 |
| `mix-blend-mode` 失效 | 需要混合的元素和目标在同一 stacking context；`z-index` 会创建隔离 |
| 选择器写反 | `iframe.webview` 而不是 `.webview iframe`；`.part.sidebar` 而不是 `.sideBar` |
| `transparent` 关键字 | xterm canvas 解析失败会回退成实心，要用显式 `rgba(0,0,0,0)` |
| 诊断弹窗卡死 | 超长 modal 弹窗关不掉，改成写临时文件打开 |
| 改动没生效 | 多半是忘了 bump `VERSION`；或装了 vsix 但没重新播放视频触发 `play()` |
| 编辑被覆盖 | 同文件多次编辑时，曾有改动未保留（video/veil 的 z-index），打包前用 grep 复核源码和 dist |

---

## 六、当前状态（VERSION 18）

- 代码区 / 侧栏 / 面板 / 终端 / 通知：已解决
- 右侧对话栏：改了层级 + 选择器 + opacity 兜底，**等待用户验证**
- 产物：`touchfish-17.22.3.vsix`（2026-12-03 23:54 打包）
