---
name: bot-init
description: "Scan targetDir and below to create/refresh a concise tree-structured AGENTS.md (stack, entrypoint/flow, coding rules, tiered tests, zero-secret env, Gotchas, safe Git/private exclude) via multi-round text Q&A. Use for: init project, scan repo, create/refresh AGENTS.md, bot init."
---

# /bot-init — 目录盘点、缺口追问与 AGENTS.md 初始化

目标：盘点 `<targetDir>`（默认当前目录）及以下，经追问产出或刷新**简洁、按需加载**的 `AGENTS.md`，固化架构与目录约束。

## 通用流控与极简铁律

1. **澄清全正文，闸门可点选**：每题附默认推荐与理由，按**交互性质**分流：
   - **需求澄清与多轮追问（不限阶段/题数）**：一律用**正文分组编号清单**（`❓ Qn` + `➡️ 推荐`，支持回“全默认，仅改第 N 题”），输出后**立即停下等回复**，**严禁调用交互式提问弹窗**，严禁自问自答或代拍板；
   - **仅三道硬闸门与最终方案拍板**：这类 1–2 项离散确认点可用宿主交互多选工具（无工具则用正文）。
2. **三道硬暂停闸门（未获明确同意严禁执行）**：
   - **重大决策**：架构路线、公开契约/Schema、不可逆 `One-way door`、删核心范围、新依赖；
   - **建分支 / worktree**：`git checkout -b` / `git switch -c` / `git worktree add` 前确认分支名与基线；
   - **发布与合并**：`git push`、建/合 PR、发版构建或上线前。
   其余探索、测试、局部重构与修 bug 连续推进。
3. **极简与反退化四铁律**：
   - **复用阶梯**：`仓库既有 helper/模式 → 语言标准库 → 平台原生特性 → 已安装依赖`，高位能解即止步，禁擅加新包；
   - **三次法则（Rule of Three）**：同一逻辑 `< 3` 次且无第二真实调用方时不抽工厂/策略/包装层；
   - **零纯转发**：禁写透传参数的 Middle Man 与不可能状态的冗余兜底；
   - **反静默退化**：边界入参显式窄化，内部不变量损坏 Fail-Fast；**禁类型逃逸（`as any` / `as unknown as T` / `@ts-ignore` / `# type: ignore`）与假默认值投毒（`?? 0` / `?? ''` / `?? []` 掩盖契约断裂）**。
4. **宿主工具**：采用宿主中立表达：读取/编辑文件、执行终端命令、代码库检索；交互式多选工具仅用于硬闸门与最终方案拍板，所有需求澄清与追问一律正文输出。

## 执行步骤

1. **作用域与 6 类静默盘点**：
   - **作用域**：锚定 `<targetDir>` 及以下（不存在先问创建；禁跟逃逸软链），**严禁向上嗅探父目录规范文档**；适配单仓/Monorepo/多子仓/子项目/空白目录。
   - 可读文件确认的事实静默扫清：
     1. **目录树与入口**：忽略依赖/缓存；展 **1–2 层**，超 **12–15 项**折注 `... 等 N 项`；识别**主链路入口**、分层、helper 与标杆；空白转冷启动。
     2. **技术栈与工具链**：运行时/框架/包管理器、**跨切面基础库**（HTTP/ORM/校验/状态/样式/测试）及 Lint/Format/Typecheck 配置。
     3. **真实命令与测试分层**：原样摘录启动/构建/Lint/Test/E2E 并标来源，区分**离线快测 vs 需 DB/Docker/外网慢测**；Web 项目顺查 `playwright-cli`/既有 E2E；**禁编造或试跑常驻/副作用命令**。
     4. **配置与环境（零密钥入上下文）**：**尊重既有配置文件与规则，禁另建/改写（除非整理）**；优先读 `.env.example`/Schema，仅有 `.env*` 终端只提 KEY，**严禁整文件读取或输出/落盘密钥/Token**；未忽略仅提醒。
     5. **CI/CD 与部署**：扫 `.github/workflows`、`Dockerfile`/`docker-compose*`、`vercel`/`wrangler`/`fly` 及部署脚本。
     6. **Git 与既有规则**：无 `git` 跳过；只读 `git -C <targetDir> rev-parse --show-toplevel` 判祖先归属，扫 `<targetDir>` 及 1–2 层子目录 `.git`、分支、**脱敏 remote（剥 `user:token@`）**、近 10 commit 与 `.gitignore`；检 `AGENTS.md`/`CLAUDE.md` 软链，只读吸收旧版、子项目 `AGENTS.md`、`CONTRIBUTING.md`/`.cursor/rules/`/`.cursorrules`/`copilot-instructions.md`/`GEMINI.md`/`.editorconfig`（不改原文件，并存提示对齐）；记 `GLOSSARY.md`/`DESIGN.md`/`docs/adr/`。**已有 `AGENTS.md` 切增量刷新**：先报**漂移清单**（失效路径/新增目录/变更命令或依赖）。
2. **缺口多轮正文追问**：
   - 先报摘要/漂移清单及**预计轮次与题数**；仅问缺口/增量（`❓ Qn` + `➡️ 推荐`），支持“全默认/跳过”及**“不熟/帮我推断”**（据 commit/代码推断标 `(推断，待确认)`；空白问定位/栈/建库）：
     1. **架构归属**：模糊目录、主链路落位与须复用模块；
     2. **编码规范**：非工具约定（命名/错误/测试分层/标杆，**不抄 Linter 细则**）；新旧混存明示 **Canonical（新代码）vs Legacy（仅维护）**；
     3. **部署与调试**：环境/发布/禁区、本地依赖（DB/Docker/代理/端口）与变量来源；Web 页面项目按 `references/web-verify.md`（`references/` 相对本 `SKILL.md`）征询安装 `playwright-cli` 或定降级写入 `AGENTS.md`（刷新补查缺失项）；
     4. **提交交付**：主干 vs PR、Commit/Tag/发版与门禁；
     5. **Git、归属与 Gotchas**：无库问建库/远端；既有库问**团队入库 vs 个人私有（写 `.git/info/exclude`，不动 `.gitignore`）**；可选 `CLAUDE.md` 指针；追问红线与**1–2 个反直觉坑（Gotchas）**。
3. **按需分层与完整预览**：
   - **根 `AGENTS.md` 严控 `≤ 100 行（建议 ≤ 80 行）`**：1–3 句留根；既有文档/Lint 只写指针；复杂专题/大子项目经确认拆 `docs/<topic>.md` 或 `<subproject>/AGENTS.md`；空白项标 `(规划)` 省未验命令。
   - **Cut List**：不另建配置/`.env.example`（除非整理）、`.bot-skills.json`、脚手架或下游文档。
   - **落盘前完整预览**：列写/备（覆写 `.bak` 明示）/拆清单、行数、Git 命令、**`AGENTS.md` 完整正文**（刷新附**保留/增删对照**）及 1–2 行**最没把握或前提存疑之处**，**确认后执行**。
4. **安全落盘与备份**：
   - 写 `AGENTS.md`/`CLAUDE.md` 前检软链，若是软链先解除再写文件（**防沿软链互覆**）；重写先备 `AGENTS.md.bak`；替换实质 `CLAUDE.md` 为指针前备 `CLAUDE.md.bak`。
5. **受控 Git 与收尾**：
   - **双向嵌套 Git 防护**：存在祖先或子目录 `.git` 时**严禁 `git init`**，多子仓改注 `[git: branch · sanitized-remote]`。
   - 选**个人私有**将 `AGENTS.md`（及可选 `CLAUDE.md`）追加至 `.git/info/exclude`（含 worktree）；无 Git 确认后 `git init -b <branch>`（默认 `main`），**保留既有 `.gitignore`**；远端支持 `git remote add origin`，GitHub 且 `gh` 已登录可确认建 **private** 库（禁 `--push`），否则给步骤；`commit`/`push` 过**硬闸门 #3** 且仅 add 本次文件（**禁 `git add .`**）。有 `.bak` 提醒核对后删。

## 根 `AGENTS.md` 骨架（无则省略）

```markdown
# AGENTS.md — <项目名>（一句话定位）
## 技术栈、架构与编码规范（硬约束）
- 技术栈：运行时/框架/包管理器/跨切面基础库
- 架构与规范：主链路入口、分层、Canonical vs Legacy、公共模块与标杆、Lint 指针与非自动化约定；**后续编码须严格遵守既有框架、架构、约束与目录分布，优先复用既有模块，严禁破坏一致性或重复建设**
## 目录结构（按需加载，改子模块前先读指针）
- `<dir>/` — 职责（详情 `<path>`；多子仓 `[git: branch · remote]`）
## 常用命令（摘自真实配置）
- 调试启动 / 构建 / 离线快测 / 慢测与页面验证方式（附前置依赖）
## 配置、部署与提交
- 既有配置与变量名来源（零密钥明文）｜环境/发布/禁区｜分支/Commit/发版
## 红线、Gotchas 与下游指针
- 禁改/禁跑红线与反直觉坑｜既有 `GLOSSARY.md`/`DESIGN.md`/`docs/adr/`
```
