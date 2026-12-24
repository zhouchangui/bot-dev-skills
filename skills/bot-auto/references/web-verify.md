# Web 页面真机验证、截图目检与 Bug 前后对比规程（仅涉及 Web 页面时按需加载）

> 适用：浏览器可访问的 Web / H5 / 前端项目。纯后端/CLI 勿读。**若项目 `AGENTS.md` 已指定专属验收入口或禁开浏览器（如桌面 App/客户端/小程序），一律以项目规则最高优先。**

---

## 1. 工具优先级与四级降级阶梯

`/bot-init` 初始化（或增量刷新）识别 Web 项目时探测并记入 `AGENTS.md`；未初始化项目跑 `/bot-verify` 按同阶梯自动探测：

1. **既有浏览器 E2E 优先**：项目已配且可跑通 `@playwright/test` / Cypress / Puppeteer 时优先复用（或按需并行用 `playwright-cli`）；
2. **推荐首选 `playwright-cli`（`@playwright/cli`）**：
   - 探测：`command -v playwright-cli`（Windows 用 `where`）+ `playwright-cli --version`；
   - 未装时**先明示两步成本再征询明确同意**（不改目标项目 `package.json`）：① `npm i -g @playwright/cli`；② 若缺浏览器内核需联网下载（数百 MB）：`playwright-cli install-browser chromium`；
   - 装完做最小探活确认可执行再写 `AGENTS.md`；**用户拒绝或因网络/权限失败时平滑落入第 3/4 级，不卡死初始化**；
3. **退而求其次**：使用宿主内置浏览器/MCP（Browser Subagent、Chrome DevTools MCP、Playwright MCP）或临时无头脚本；
4. **最终兜底（诚实红线）**：均不可用或被拒时，跑构建/单测 + 输出精确复现 URL 与人工检查清单，在 `/bot-verify` 与 `/bot-ship` **显式标红“未完成真实浏览器截图验收（需人工目检）”**（按此标红允许放行至 `/bot-ship`，擅自跳过或假报绿则判 P0）。

---

## 2. 稳态驱动纪律（Dev Server / 隔离 / 鉴权 / 防假图）

- **Dev Server & 本地 HTTP**：先探项目约定端口是否已监听（已跑直接复用，禁强杀用户服务）；未跑才后台拉起并等 HTTP 就绪（静态 HTML 勿用被禁的 `file://`，改起本地 HTTP 服务），收尾**只关自己启动的临时服务**。
- **独立会话隔离**：调用 `playwright-cli` 统一带 `-s=<session>`，自启会话结束跑 `playwright-cli -s=<session> close`，`attach` 接管的既有浏览器用 `detach`（不关用户浏览器），**禁 `close-all`/`kill-all`/`pkill` 误杀他人进程**。
- **稳态命令**（参数差异以 `playwright-cli --help` 为准）：
  - `playwright-cli -s=<sid> open <url> [--headed]` / `resize <w> <h>` / `snapshot` / `click <ref>` / `fill <ref> <text>`
  - `playwright-cli -s=<sid> screenshot --filename <abs-path> [--full-page]`
  - `playwright-cli -s=<sid> console` / `requests` / `set-reduced-motion reduce` / `set-color-scheme dark`
- **鉴权页面**：优先复用 `AGENTS.md` 测试态或本地非入库 `state-load <file>`（**禁 cookie/storageState/凭证入库**）；遇验证码/扫码/强鉴权墙用 `--headed` 打开可见窗口（或 `attach`）暂停交用户人工完成，禁绕过或截登录页充数。
- **防骨架屏假图与运行态联动**：截前必经 `snapshot` 确主内容渲染就绪（无骨架屏/加载态）；同步查 `console` 与 `requests` 零新增错误与异常 4xx/5xx。
- **生产禁写红线**：严禁对线上生产 URL 执行写入/提交/删改类副作用交互。

---

## 3. 强制截图目检、Bug 前后对比与净空管理

- **页面改动（`/bot-verify`）**：新页面/大改布局必截桌面+移动端（如 `1440×900` & `390×844`）及关键交互态；局部小改至少截当前视口+交互触发态。
- **页面 Bug（`/bot-debug` → `/bot-verify` → `/bot-ship`）**：**动代码前必截 `before-*.png` 复现图**（记 URL/视口/主题/步骤）；**修后在同 URL/视口/步骤/数据态截 `after-*.png`** 逐项比对，确认原症状消失且无周边回归。
- **必看图 & 无读图能力诚实降级**：支持读图时**必须实际读图目检**再下结论（禁只存图不看图）；无读图能力时如实输出截图路径 + DOM `snapshot` + `console`/`requests`，**明示“当前模型无法看图，请用户打开截图目检”**（诚实标明允许放行交付），禁编造视觉结论。
- **临时落盘与净空**：截图统一存仓外 `/tmp/bot-verify/<project>/`（或已 gitignore 的 `.scratch/screenshots/`），交付附绝对路径，**禁落源码目录或入库**。
