---
name: bot-init
description: "Scan target directory and below to create/refresh a concise, tree-structured AGENTS.md (stack, architecture/coding rules, zero-secret config/env, dev/deploy/commit flows, safe Git init) via multi-round text questions. Use for: init project, scan repo, create AGENTS.md, bot init."
---

# /bot-init — 目录盘点、缺口追问与按需加载 AGENTS.md 初始化

目标：盘点 `<targetDir>`（默认当前目录）及以下，经多轮追问产出**简洁、目录树按需加载**的 `AGENTS.md`，将既有框架、架构与目录分布固化为后续编码硬约束。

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
   - **作用域**：扫描与产出锚定 `<targetDir>` 及以下（不存在先问创建；禁跟随逃逸软链），**严禁向上嗅探父目录规范文档**；适配单仓、Monorepo、多子仓、子项目及空白目录。
   - 凡读文件/配置可确认的事实先静默扫清，禁烦用户：
     1. **目录树与分层**：忽略 `.git`/`node_modules`/`dist`/`build`/`.next`/`.venv`/`target`/`__pycache__`；展 **1–2 层**，同级超 **12–15 项**折注 `... 等 N 项`；识别分层、公共 helper 与标杆模块；空白目录转冷启动追问。
     2. **技术栈与工具链**：语言/运行时、框架、包管理器、清单**跨切面基础库**（HTTP/ORM/校验/状态/样式/测试，防平行引入）及 Lint/Format/Typecheck 配置。
     3. **真实命令**：按配置原样摘录调试/启动/构建/Lint/Test/E2E 命令并标来源，**禁编造，禁试跑 `dev`/`deploy` 等常驻/副作用命令**。
     4. **配置与环境（尊重既有 + 零密钥入上下文）**：**尊重既有配置文件与规则，严禁另建或改写配置（除非用户要求整理）**；优先读 `.env.example`/Schema，仅有真实 `.env*` 时用终端只提 KEY 名，**严禁整文件读取、输出或落盘真实 `.env*` 值/密钥/Token**；`.env*` 未入 `.gitignore` 仅提醒。
     5. **CI/CD 与部署**：扫 `.github/workflows`、`Dockerfile`/`docker-compose*`、`vercel`/`wrangler`/`fly` 与部署脚本。
     6. **Git 与旧文档**：无 `git` 则跳过；用只读 `git -C <targetDir> rev-parse --show-toplevel` 判祖先归属（不读父规范），扫 `<targetDir>` 及 1–2 层非忽略子目录 `.git`（目录/文件）、分支、**脱敏 remote（剥 `user:token@`）**、近 10 条 commit 与 `.gitignore`；检 `AGENTS.md`/`CLAUDE.md` 软链并读旧版与 `<subproject>/AGENTS.md` 提取隐性约定作底稿；记既有 `GLOSSARY.md`/`DESIGN.md`/`docs/adr/`。
2. **缺口多轮正文追问**：
   - 先报极简扫描摘要纠偏，仅就缺口用 `❓ Qn` + `➡️ 推荐` 前沿分轮追问（**独立缺口同轮，依赖前轮留待下轮，每轮后停等，禁弹窗**，支持“全默认/其余跳过”；空白目录问定位/计划栈与目录/建库）：
     1. **架构归属**：模糊目录边界、分层落位与须复用既有模块；
     2. **编码规范与定标**：非工具化约定（命名/错误处理/测试/标杆模块，**不抄 Linter 格式细则**）；新旧混存明确 **Canonical（新代码）vs Legacy（仅维护）**；
     3. **部署与调试前置**：环境/发布/禁区、本地依赖（DB/Docker/代理/端口）与变量来源；
     4. **提交与交付**：分支模式（主干 vs PR）、Commit/Tag/发版与提交前门禁；
     5. **Git、桥接与红线**：建库/绑远端、可选 `CLAUDE.md` 指针（含备份实质旧文件）及禁改/禁跑红线。
3. **按需分层与统一预览**：
   - **根 `AGENTS.md` 严控 `≤ 100 行（建议 ≤ 80 行）`**：1–3 句留根；既有文档/Lint 只写指针；复杂专题/大子项目经确认才拆 `docs/<topic>.md` 或 `<subproject>/AGENTS.md`；空白目录计划项标 `(规划)` 且省略未验证命令。
   - **Cut List**：不另建配置/`.env.example`（除非要求整理）、`.bot-skills.json`、源码脚手架或 `GLOSSARY.md`/`DESIGN.md`/`docs/adr/`。
   - **落盘前预览**：一次列全待写/覆盖/备份（覆写已有 `.bak` 须明示）/拆分清单、预计行数与 Git 命令，**获确认后再写盘并执行 Git 动作**。
4. **安全落盘与备份**：
   - 写 `AGENTS.md`/`CLAUDE.md` 前先检软链，若是软链先解除再写常规文件（**防沿软链互覆**）；重写任何 `AGENTS.md` 先备份单一 `AGENTS.md.bak`；替换任何非指针实质 `CLAUDE.md` 为 1–2 行纯文本指针前先备份 `CLAUDE.md.bak`。
5. **受控 Git 与收尾**：
   - **双向嵌套 Git 防护**：存在祖先 `.git` 或子目录 `.git` 时**严禁 `git init`**，多子仓改在目录树注 `[git: branch · sanitized-remote]`。
   - 确无 Git 且确认后执行 `git init -b <branch>`（默认 `main`），**保留既有 `.gitignore`**（仅缺失或确认后补充，停在初始化工作区）；远端支持 `git remote add origin`，仅选 GitHub 且 `gh` 已登录时经确认建库（默认 **`private`**，禁 `--push`），否则给手动步骤；可选 `commit`/`push` 过**硬闸门 #3** 且仅 `git add` 本次涉及文件（**禁 `git add .` 误提 `.bak` 或脏改动**）。
   - 生成 `.bak` 时末尾提醒核对无误后手动删除，勿提交。

## 根 `AGENTS.md` 骨架（无则省略）

```markdown
# AGENTS.md — <项目名>（一句话定位）
## 技术栈、架构与编码规范（硬约束）
- 技术栈：运行时 / 框架 / 包管理器 / 跨切面基础库
- 架构与规范：分层落位、Canonical vs Legacy、公共模块与标杆、Lint 指针与非自动化约定；**后续编码须严格遵守既有框架、架构、约束与目录分布，优先复用既有模块，严禁破坏一致性或重复建设**
## 目录结构（按需加载，改子模块前先读指针）
- `<dir>/` — 职责（详情 `<path>`；多子仓 `[git: branch · remote]`）
## 常用命令（摘自真实配置）
- 调试启动 / 构建 / 检查测试（附前置依赖）
## 配置、部署与提交
- 既有配置与变量名来源（零密钥明文）｜环境/发布/禁区｜分支/Commit/发版
## 红线与下游指针
- 禁改/禁跑红线｜既有 `GLOSSARY.md`/`DESIGN.md`/`docs/adr/`
```
