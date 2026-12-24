---
name: bot-ship
order: 7
stage: 7. 交付与发布
description: "Ship workflow: sync base branch, re-run full verification, update CHANGELOG and affected docs, write evidence-backed PR, and ask approval before push/merge/deploy. Use for: ship it, create pr, merge release, bot ship."
---

# /bot-ship — 同步、文档收口与受控交付

目标：确保代码、测试、文档与变更日志同步，在所有外部副作用前严格过闸门。

{{PREAMBLE}}

## 执行步骤

1. **前置净空确认与基线同步**：
   - 确认 `/bot-review`（含 `Test-Lock` 与外科手术修复）后已在最新代码上跑通 `/bot-verify`（{{CHECK_COMMAND_HINT}} 全绿 + 零新增告警与脏文件）；
   - **特性分支 / PR 模式**：同步最新主干基线，解冲突后重跑 `/bot-verify`；**本地单仓模式**：核对 `git status` 与 commit 范围即可。
2. **文档与台账同步**：更新受影响 README / `AGENTS.md`（若目录、命令或约束变化）/ 架构文档 / `CHANGELOG.md`（仅写真实可见变化）；超范围改进记入延后待办或 {{TRACKER_HINT}}，不硬塞当前提交。
3. **证据驱动交付摘要与低信心摊牌**：简述动机与范围、附最小实测证据（命令/计数/净空/Before-After；涉 Web 按 `{{WEB_VERIFY_PATH}}`——`references/` 相对本 `SKILL.md`——附仓外截图与目检结论，Bug 必附 Before/After 路径，未真机截屏/无读图须标红人工目检），复核 `Two-way` 或 `One-way door`（后者附兼容迁移与回滚验证结论），并**原样透传 `/bot-review` 的残余四视角反思**（前提存疑点、用户可能忽略的盲区、执行短板与最没信心的 1–2 点；M/L 级必带，S 级有风险才列，禁报喜不报忧；若本轮跳过 `/bot-review` 则在此就地补做事前验尸自检，能先查清补修的先修完再摊牌）。
4. **硬闸门 #3**：`git push`、建/合 PR、发版构建或上线前，必暂停展示目标分支、证据摘要、残余低信心风险与待执行命令，获确认后再执行。

{{STAGE_RULES}}
