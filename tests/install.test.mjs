import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  buildSkillsDistribution,
  checkSkills,
  compileSkills,
  compileSkillsDistribution,
  computeSourceVersion,
  installSkills,
  safetyGuard,
} from '../lib/compiler.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const srcRoot = path.resolve(here, '..');

function makeTempDir(prefix = 'bot-skills-test-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('compileSkills builds all 10 bot-* skills + 1 router in pipeline order without hand-synced drift', () => {
  const result = compileSkills({
    sourceDir: srcRoot,
    hosts: ['dsh', 'agents', 'claude'],
    projectConfig: {
      tracker: '.scratch',
      checkCommand: 'pnpm check',
      verifyCommand: 'pnpm test:local',
      rules: {
        global: ['禁止直接启动未打品牌的 DSH shell'],
        perStage: {
          'bot-init': ['默认标注子仓远端与构建入口'],
          'bot-verify': ['桌面验收走 叩问.app，禁止浏览器加载 DSH Web UI'],
        },
      },
    },
  });

  assert.equal(result.skills.length, 10);
  assert.deepEqual(
    result.skills.map((s) => s.name),
    ['bot-init', 'bot-auto', 'bot-think', 'bot-plan', 'bot-build', 'bot-debug', 'bot-review', 'bot-verify', 'bot-ship', 'bot-retro'],
  );

  // Check host-specific stage path resolution inside bot-auto
  const dshAuto = result.outputs.find((o) => o.relPath === '.dsh/bot-stages/bot-auto/SKILL.md');
  const agentsAuto = result.outputs.find((o) => o.relPath === '.agents/skills/bot-auto/SKILL.md');
  assert.match(dshAuto.content, /\.dsh\/bot-stages\/<skill>\/SKILL\.md/);
  assert.match(agentsAuto.content, /\.agents\/skills\/<skill>\/SKILL\.md/);

  // Check DSH router references all 10 stages inside .dsh/bot-stages/ with /bot-init first
  const dshRouter = result.outputs.find((o) => o.relPath === '.dsh/skills/bot/SKILL.md');
  assert.ok(dshRouter, 'dsh router must exist');
  assert.match(dshRouter.content, /10 个阶段：\/bot-init → \/bot-auto/);
  assert.match(dshRouter.content, /\| Pre\. 项目初始化 \| `\/bot-init` \|/);
  for (const skill of result.skills) {
    assert.match(dshRouter.content, new RegExp(`\\.dsh/bot-stages/${skill.name}/SKILL\\.md`));
  }

  // Check perStage rule and global rule injected into bot-init and bot-verify
  const agentsInit = result.outputs.find((o) => o.relPath === '.agents/skills/bot-init/SKILL.md');
  const dshInit = result.outputs.find((o) => o.relPath === '.dsh/bot-stages/bot-init/SKILL.md');
  const agentsVerify = result.outputs.find((o) => o.relPath === '.agents/skills/bot-verify/SKILL.md');
  assert.ok(agentsInit && dshInit && agentsVerify);
  assert.match(agentsInit.content, /默认标注子仓远端与构建入口/);
  assert.match(dshInit.content, /默认标注子仓远端与构建入口/);
  assert.match(agentsVerify.content, /禁止直接启动未打品牌的 DSH shell/);
  assert.match(agentsVerify.content, /桌面验收走 叩问\.app/);
  assert.match(agentsVerify.content, /pnpm test:local/);
  assert.match(agentsVerify.content, /pnpm check/);

  // Check agents/openai.yaml emitted alongside SKILL.md (including Pre. prefix stripped for bot-init)
  const agentsYaml = result.outputs.find((o) => o.relPath === '.agents/skills/bot-verify/agents/openai.yaml');
  const initYaml = result.outputs.find((o) => o.relPath === '.agents/skills/bot-init/agents/openai.yaml');
  assert.ok(agentsYaml && initYaml);
  assert.match(agentsYaml.content, /display_name:/);
  assert.match(initYaml.content, /display_name: "bot-init · 项目初始化"/);
});

test('compileSkills rejects unknown hosts and description exceeding 1024 chars', () => {
  assert.throws(
    () => compileSkills({ sourceDir: srcRoot, hosts: ['unknown-host'] }),
    /Unknown host/i,
  );

  const tmpSrc = makeTempDir('bot-src-longdesc-');
  try {
    fs.cpSync(srcRoot, tmpSrc, { recursive: true });
    const badSkillPath = path.join(tmpSrc, 'templates', 'bot-think', 'SKILL.tmpl.md');
    const orig = fs.readFileSync(badSkillPath, 'utf8');
    const longDesc = 'x'.repeat(1025);
    fs.writeFileSync(badSkillPath, orig.replace(/description: ".*"/, `description: "${longDesc}"`));

    assert.throws(
      () => compileSkills({ sourceDir: tmpSrc, hosts: ['agents'] }),
      /1024/,
    );
  } finally {
    fs.rmSync(tmpSrc, { recursive: true, force: true });
  }

  // Missing declared shared reference template must fail fast instead of emitting dangling paths
  const tmpMissingRef = makeTempDir('bot-src-missing-ref-');
  try {
    fs.cpSync(srcRoot, tmpMissingRef, { recursive: true });
    fs.unlinkSync(path.join(tmpMissingRef, 'templates', 'web-verify.md'));
    assert.throws(
      () => compileSkills({ sourceDir: tmpMissingRef, hosts: ['agents'] }),
      /Missing shared reference template/,
    );
  } finally {
    fs.rmSync(tmpMissingRef, { recursive: true, force: true });
  }
});

test('safetyGuard blocks writes into protected system DSH/tianji paths including symlinks', () => {
  const home = os.homedir();
  const protectedTargets = [
    path.join(home, '.dsh'),
    path.join(home, '.dsh', 'profiles', 'desktop'),
    path.join(home, '.tianji'),
  ];

  for (const bad of protectedTargets) {
    assert.throws(() => safetyGuard(bad), /protected/i);
  }

  // Symlink pointing to ~/.dsh must also be blocked if ~/.dsh exists
  const dshDir = path.join(home, '.dsh');
  if (fs.existsSync(dshDir)) {
    const tmp = makeTempDir('bot-symlink-guard-');
    try {
      const linkPath = path.join(tmp, 'alias-dsh');
      fs.symlinkSync(dshDir, linkPath);
      assert.throws(() => safetyGuard(path.join(linkPath, 'skills')), /protected/i);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }
});

test('installSkills preserves existing non-bot skills, manages .claude/skills symlinks, and updates .git/info/exclude', () => {
  const repo = makeTempDir('bot-repo-');
  try {
    // Fake git repo with .git/info and an existing local custom skill + real .claude/skills dir
    fs.mkdirSync(path.join(repo, '.git', 'info'), { recursive: true });
    fs.mkdirSync(path.join(repo, '.agents', 'skills', 'custom-local-skill'), { recursive: true });
    fs.writeFileSync(path.join(repo, '.agents', 'skills', 'custom-local-skill', 'SKILL.md'), '# keep me\n');
    fs.mkdirSync(path.join(repo, '.agents', 'skills', 'bot-stale-old'), { recursive: true });
    fs.writeFileSync(path.join(repo, '.agents', 'skills', 'bot-stale-old', 'SKILL.md'), '# stale\n');
    fs.mkdirSync(path.join(repo, '.claude', 'skills'), { recursive: true });
    fs.symlinkSync('../../.agents/skills/custom-local-skill', path.join(repo, '.claude', 'skills', 'custom-local-skill'));

    fs.writeFileSync(
      path.join(repo, '.bot-skills.json'),
      JSON.stringify({
        tracker: '.scratch',
        checkCommand: 'pnpm check',
        verifyCommand: 'pnpm test:local',
        rules: { global: ['rule-1'], perStage: {} },
      }),
    );

    const summary = installSkills({
      sourceDir: srcRoot,
      targetDir: repo,
      hosts: ['dsh', 'agents', 'claude'],
    });

    assert.equal(summary.dryRun, false);
    assert.ok(fs.existsSync(path.join(repo, '.agents', 'skills', 'custom-local-skill', 'SKILL.md')));
    assert.equal(fs.existsSync(path.join(repo, '.agents', 'skills', 'bot-stale-old')), false);
    assert.ok(fs.existsSync(path.join(repo, '.dsh', 'skills', 'bot', 'SKILL.md')));
    assert.ok(fs.existsSync(path.join(repo, '.dsh', 'bot-stages', 'bot-build', 'SKILL.md')));

    // .claude/skills/bot-build must be a symlink to ../../.agents/skills/bot-build
    const claudeLink = path.join(repo, '.claude', 'skills', 'bot-build');
    assert.equal(fs.lstatSync(claudeLink).isSymbolicLink(), true);
    assert.equal(fs.readlinkSync(claudeLink), '../../.agents/skills/bot-build');
    assert.equal(fs.readlinkSync(path.join(repo, '.claude', 'skills', 'custom-local-skill')), '../../.agents/skills/custom-local-skill');

    // .git/info/exclude must ignore .dsh/bot-stages/
    const excludeText = fs.readFileSync(path.join(repo, '.git', 'info', 'exclude'), 'utf8');
    assert.match(excludeText, /\.dsh\/bot-stages\//);
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
});

test('installSkills --claude-copy refuses when .claude/skills itself is a directory symlink', () => {
  const repo = makeTempDir('bot-claude-symlink-');
  try {
    fs.mkdirSync(path.join(repo, '.agents', 'skills'), { recursive: true });
    fs.mkdirSync(path.join(repo, '.claude'), { recursive: true });
    fs.symlinkSync('../.agents/skills', path.join(repo, '.claude', 'skills'));

    assert.throws(
      () =>
        installSkills({
          sourceDir: srcRoot,
          targetDir: repo,
          hosts: ['agents', 'claude'],
          claudeCopy: true,
        }),
      /symlink/i,
    );
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
});

test('CLI install.mjs --dry-run writes nothing to disk and reports planned outputs', () => {
  const repo = makeTempDir('bot-cli-dryrun-');
  try {
    const stdout = execFileSync(
      process.execPath,
      [path.join(srcRoot, 'scripts', 'install.mjs'), '--target', repo, '--hosts', 'dsh,agents', '--dry-run'],
      { encoding: 'utf8' },
    );
    assert.match(stdout, /DRY RUN/i);
    assert.equal(fs.existsSync(path.join(repo, '.agents')), false);
    assert.equal(fs.existsSync(path.join(repo, '.dsh')), false);
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
});

test('rendered skills are self-contained with zero leaked external skill references', () => {
  const result = compileSkills({
    sourceDir: srcRoot,
    hosts: ['dsh', 'agents', 'claude'],
    claudeCopy: true,
  });

  const forbidden = /\b(gstack|mattpocock|ponytail|grill-me|grill-with-docs|improve-codebase-architecture|plan-eng-review|plan-design-review|design-review|design-consultation|to-spec|to-tickets|codebase-design|document-release|diagnosing-bugs|office-hours|TODOS\.md|taste-skill|impeccable|emil-design-eng|frontend-design|ui-ux-pro-max|modern-web-guidance)\b/i;
  for (const out of result.outputs) {
    assert.equal(
      forbidden.test(out.content),
      false,
      `Found leaked external skill reference in ${out.relPath}: ${out.content.match(forbidden)?.[0]}`,
    );
  }

  const agentsThink = result.outputs.find((o) => o.relPath === '.agents/skills/bot-think/SKILL.md');
  const agentsPlan = result.outputs.find((o) => o.relPath === '.agents/skills/bot-plan/SKILL.md');
  const agentsBuild = result.outputs.find((o) => o.relPath === '.agents/skills/bot-build/SKILL.md');
  const agentsReview = result.outputs.find((o) => o.relPath === '.agents/skills/bot-review/SKILL.md');
  const agentsAuto = result.outputs.find((o) => o.relPath === '.agents/skills/bot-auto/SKILL.md');
  const dshBuild = result.outputs.find((o) => o.relPath === '.dsh/bot-stages/bot-build/SKILL.md');
  const claudeReview = result.outputs.find((o) => o.relPath === '.claude/skills/bot-review/SKILL.md');
  const agentsUiCraft = result.outputs.find((o) => o.relPath === '.agents/skills/bot-auto/references/ui-craft.md');
  const dshUiCraft = result.outputs.find((o) => o.relPath === '.dsh/bot-stages/bot-auto/references/ui-craft.md');
  const claudeUiCraft = result.outputs.find((o) => o.relPath === '.claude/skills/bot-auto/references/ui-craft.md');
  const agentsWebVerify = result.outputs.find((o) => o.relPath === '.agents/skills/bot-auto/references/web-verify.md');
  const dshWebVerify = result.outputs.find((o) => o.relPath === '.dsh/bot-stages/bot-auto/references/web-verify.md');
  const claudeWebVerify = result.outputs.find((o) => o.relPath === '.claude/skills/bot-auto/references/web-verify.md');

  const dshThink = result.outputs.find((o) => o.relPath === '.dsh/bot-stages/bot-think/SKILL.md');
  const claudeThink = result.outputs.find((o) => o.relPath === '.claude/skills/bot-think/SKILL.md');
  const dshRouter = result.outputs.find((o) => o.relPath === '.dsh/skills/bot/SKILL.md');

  assert.ok(
    agentsUiCraft &&
      dshUiCraft &&
      claudeUiCraft &&
      agentsWebVerify &&
      dshWebVerify &&
      claudeWebVerify &&
      dshThink &&
      claudeThink &&
      dshRouter,
  );
  assert.match(agentsWebVerify.content, /@playwright\/cli/);
  assert.match(agentsWebVerify.content, /playwright-cli install-browser chromium/);
  assert.match(agentsWebVerify.content, /四级降级阶梯/);
  assert.match(agentsWebVerify.content, /-s=<session>/);
  assert.match(agentsWebVerify.content, /--headed/);
  assert.match(agentsWebVerify.content, /detach/);
  assert.match(agentsWebVerify.content, /file:\/\//);
  assert.match(agentsWebVerify.content, /state-load/);
  assert.match(agentsWebVerify.content, /before-\*\.png/);
  assert.match(agentsWebVerify.content, /after-\*\.png/);
  assert.match(agentsWebVerify.content, /当前模型无法看图/);
  assert.match(agentsWebVerify.content, /\/tmp\/bot-verify\//);
  assert.match(agentsWebVerify.content, /线上生产 URL/);
  assert.match(agentsUiCraft.content, /Skeleton Test/);
  assert.match(agentsUiCraft.content, /卡片套卡片/);
  assert.match(agentsUiCraft.content, /cubic-bezier\(0\.23, 1, 0\.32, 1\)/);
  assert.match(agentsThink.content, /\.agents\/skills\/bot-auto\/references\/ui-craft\.md/);
  assert.match(agentsThink.content, /DESIGN\.md/);
  assert.match(agentsThink.content, /第一眼记忆点/);
  assert.match(agentsThink.content, /第一性原理必要性审查/);
  assert.match(agentsThink.content, /必要性拆刀（Cut List）/);
  assert.match(agentsThink.content, /Option 0（不做/);
  assert.match(agentsThink.content, /澄清全正文，闸门可点选/);
  assert.match(agentsThink.content, /严禁调用交互式提问弹窗/);
  assert.match(agentsThink.content, /正文分组编号清单/);
  assert.match(claudeThink.content, /`AskUserQuestion` 仅用于硬闸门与最终方案拍板/);
  assert.match(dshThink.content, /多选项确认工具仅用于硬闸门与最终方案拍板/);
  assert.match(dshRouter.content, /澄清全正文，闸门可点选/);
  assert.match(dshRouter.content, /极简反退化四铁律/);
  assert.match(agentsPlan.content, /\.agents\/skills\/bot-auto\/references\/ui-craft\.md/);
  assert.match(agentsPlan.content, /DESIGN\.md/);
  assert.match(agentsPlan.content, /交互五态/);
  assert.match(agentsPlan.content, /Necessity \/ Why/);
  assert.match(agentsPlan.content, /Out of Scope \(Cut List\)/);
  assert.match(agentsBuild.content, /\.agents\/skills\/bot-auto\/references\/ui-craft\.md/);
  assert.match(dshBuild.content, /\.dsh\/bot-stages\/bot-auto\/references\/ui-craft\.md/);
  assert.match(claudeReview.content, /\.claude\/skills\/bot-auto\/references\/ui-craft\.md/);
  assert.match(agentsReview.content, /维度 D：UI 与交互审计/);
  assert.match(agentsReview.content, /独特性判词/);
  assert.match(agentsReview.content, /目标验收矩阵/);
  assert.match(agentsReview.content, /Out of Scope \(Cut List\)/);
  assert.match(agentsReview.content, /P0 \/ P1 \/ P2/);
  assert.match(agentsReview.content, /M\/L 级改动默认派干净上下文独立子代理/);
  assert.match(agentsAuto.content, /UI 影响面强制激活/);
  assert.match(agentsAuto.content, /第一性原理必要性速审/);
  assert.match(agentsAuto.content, /质量收敛闭环/);
  assert.match(agentsAuto.content, /S 级 ≤ 2 轮、M\/L 级 ≤ 3 轮/);
  assert.match(agentsAuto.content, /硬退出门槛（Exit Gate）/);
  assert.match(agentsAuto.content, /双熔断/);
});

test('installSkills works cleanly on a completely empty brand-new directory and git worktree', () => {
  const blankRepo = makeTempDir('bot-blank-repo-');
  const worktreeRepo = makeTempDir('bot-worktree-repo-');
  const realGitDir = makeTempDir('bot-real-gitdir-');
  try {
    const blankRes = installSkills({
      sourceDir: srcRoot,
      targetDir: blankRepo,
      hosts: ['dsh', 'agents', 'claude'],
    });
    assert.equal(blankRes.outputs.length, 35);
    assert.equal(blankRes.symlinks.length, 10);
    assert.ok(fs.existsSync(path.join(blankRepo, '.dsh', 'skills', 'bot', 'SKILL.md')));
    assert.ok(fs.existsSync(path.join(blankRepo, '.dsh', 'bot-stages', 'bot-init', 'SKILL.md')));
    assert.ok(fs.existsSync(path.join(blankRepo, '.dsh', 'bot-stages', 'bot-auto', 'references', 'ui-craft.md')));
    assert.ok(fs.existsSync(path.join(blankRepo, '.dsh', 'bot-stages', 'bot-auto', 'references', 'web-verify.md')));
    assert.ok(fs.existsSync(path.join(blankRepo, '.agents', 'skills', 'bot-init', 'SKILL.md')));
    assert.equal(fs.lstatSync(path.join(blankRepo, '.claude', 'skills', 'bot-init')).isSymbolicLink(), true);
    assert.equal(fs.readlinkSync(path.join(blankRepo, '.claude', 'skills', 'bot-init')), '../../.agents/skills/bot-init');
    assert.ok(fs.existsSync(path.join(blankRepo, '.agents', 'skills', 'bot-auto', 'SKILL.md')));
    assert.ok(fs.existsSync(path.join(blankRepo, '.agents', 'skills', 'bot-auto', 'references', 'ui-craft.md')));
    assert.ok(fs.existsSync(path.join(blankRepo, '.agents', 'skills', 'bot-auto', 'references', 'web-verify.md')));
    assert.ok(fs.existsSync(path.join(blankRepo, '.claude', 'skills', 'bot-auto', 'references', 'ui-craft.md')));
    assert.ok(fs.existsSync(path.join(blankRepo, '.claude', 'skills', 'bot-auto', 'references', 'web-verify.md')));
    assert.ok(fs.existsSync(path.join(blankRepo, '.agents', 'skills', 'bot-think', 'SKILL.md')));
    assert.equal(fs.lstatSync(path.join(blankRepo, '.claude', 'skills', 'bot-think')).isSymbolicLink(), true);

    fs.mkdirSync(path.join(realGitDir, 'info'), { recursive: true });
    fs.writeFileSync(path.join(worktreeRepo, '.git'), `gitdir: ${realGitDir}\n`);
    installSkills({ sourceDir: srcRoot, targetDir: worktreeRepo, hosts: ['dsh'] });
    const excludeText = fs.readFileSync(path.join(realGitDir, 'info', 'exclude'), 'utf8');
    assert.match(excludeText, /\.dsh\/bot-stages\//);
  } finally {
    fs.rmSync(blankRepo, { recursive: true, force: true });
    fs.rmSync(worktreeRepo, { recursive: true, force: true });
    fs.rmSync(realGitDir, { recursive: true, force: true });
  }
});

test('installSkills into homedir prefixes stage and ui-craft paths with ~/ and still blocks ~/.dsh', () => {
  const home = os.homedir();
  const res = installSkills({
    sourceDir: srcRoot,
    targetDir: home,
    hosts: ['agents'],
    dryRun: true,
  });

  const agentsAuto = res.outputs.find((o) => o.relPath === '.agents/skills/bot-auto/SKILL.md');
  const agentsBuild = res.outputs.find((o) => o.relPath === '.agents/skills/bot-build/SKILL.md');
  const agentsVerify = res.outputs.find((o) => o.relPath === '.agents/skills/bot-verify/SKILL.md');
  const agentsInit = res.outputs.find((o) => o.relPath === '.agents/skills/bot-init/SKILL.md');
  assert.ok(agentsAuto && agentsBuild && agentsVerify && agentsInit);
  assert.match(agentsAuto.content, /~\/\.agents\/skills\/<skill>\/SKILL\.md/);
  assert.match(agentsAuto.content, /~\/\.agents\/skills\/bot-auto\/references\/ui-craft\.md/);
  assert.match(agentsAuto.content, /~\/\.agents\/skills\/bot-auto\/references\/web-verify\.md/);
  assert.match(agentsBuild.content, /~\/\.agents\/skills\/bot-auto\/references\/ui-craft\.md/);
  assert.match(agentsVerify.content, /~\/\.agents\/skills\/bot-auto\/references\/web-verify\.md/);
  assert.match(agentsInit.content, /~\/\.agents\/skills\/bot-auto\/references\/web-verify\.md/);

  assert.throws(
    () => installSkills({ sourceDir: srcRoot, targetDir: home, hosts: ['dsh'], dryRun: true }),
    /protected/i,
  );
});

test('installSkills refuses to write through a skill directory symlink escaping targetDir', () => {
  const repo = makeTempDir('bot-escape-repo-');
  const external = makeTempDir('bot-external-global-');
  try {
    fs.mkdirSync(path.join(repo, '.agents', 'skills'), { recursive: true });
    fs.mkdirSync(path.join(external, 'bot-think'), { recursive: true });
    fs.writeFileSync(path.join(external, 'bot-think', 'SKILL.md'), '# global skill\n');
    fs.symlinkSync(path.join(external, 'bot-think'), path.join(repo, '.agents', 'skills', 'bot-think'));

    assert.throws(
      () => installSkills({ sourceDir: srcRoot, targetDir: repo, hosts: ['agents'] }),
      /escaping targetDir/i,
    );
    assert.equal(fs.readFileSync(path.join(external, 'bot-think', 'SKILL.md'), 'utf8'), '# global skill\n');
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
    fs.rmSync(external, { recursive: true, force: true });
  }
});

test('skills.sh distribution in skills/ is in sync with templates/ and self-contained with zero unrendered placeholders', () => {
  const expected = compileSkillsDistribution({ sourceDir: srcRoot });
  assert.equal(expected.skills.length, 10);

  // Verify no raw SKILL.md exists inside templates/ so skills.sh scanners never discover raw templates
  const templatesDir = path.join(srcRoot, 'templates');
  for (const entry of fs.readdirSync(templatesDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    assert.equal(fs.existsSync(path.join(templatesDir, entry.name, 'SKILL.md')), false);
    assert.equal(fs.existsSync(path.join(templatesDir, entry.name, 'SKILL.tmpl.md')), true);
  }

  // Verify every compiled file matches disk byte-for-byte with zero unrendered placeholders
  const expectedRelPaths = new Set(expected.outputs.map((o) => o.relPath));
  for (const out of expected.outputs) {
    const absPath = path.join(srcRoot, out.relPath);
    assert.ok(fs.existsSync(absPath), `Missing built skills.sh file: ${out.relPath} (run "npm run build:skills")`);
    const actual = fs.readFileSync(absPath, 'utf8');
    assert.equal(actual, out.content, `Out-of-date skills.sh file: ${out.relPath} (run "npm run build:skills")`);
    assert.equal(/\{\{[A-Z0-9_]+\}\}/.test(actual), false, `Unrendered placeholder in ${out.relPath}`);
  }

  // Verify no stale extra files exist under skills/
  const walkFiles = (dir, base = '') => {
    const list = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const rel = base ? `${base}/${entry.name}` : entry.name;
      if (entry.isDirectory()) list.push(...walkFiles(path.join(dir, entry.name), rel));
      else list.push(rel);
    }
    return list;
  };
  const actualFiles = walkFiles(path.join(srcRoot, 'skills')).map((f) => `skills/${f}`);
  assert.deepEqual(actualFiles.sort(), [...expectedRelPaths].sort());

  // Verify portable paths in skills.sh build (works in both local and global installs + single-skill installs)
  const autoSkill = expected.outputs.find((o) => o.relPath === 'skills/bot-auto/SKILL.md');
  const thinkSkill = expected.outputs.find((o) => o.relPath === 'skills/bot-think/SKILL.md');
  const verifySkill = expected.outputs.find((o) => o.relPath === 'skills/bot-verify/SKILL.md');
  assert.match(autoSkill.content, /\.\.\/<skill>\/SKILL\.md/);
  assert.match(autoSkill.content, /`references\/ui-craft\.md`/);
  assert.match(autoSkill.content, /`references\/web-verify\.md`/);
  assert.match(thinkSkill.content, /`references\/ui-craft\.md`/);
  assert.match(verifySkill.content, /`references\/web-verify\.md`/);
  for (const uiSkill of ['bot-auto', 'bot-think', 'bot-plan', 'bot-build', 'bot-review']) {
    assert.ok(expectedRelPaths.has(`skills/${uiSkill}/references/ui-craft.md`));
  }
  for (const webSkill of ['bot-init', 'bot-auto', 'bot-debug', 'bot-verify', 'bot-review', 'bot-ship']) {
    assert.ok(expectedRelPaths.has(`skills/${webSkill}/references/web-verify.md`));
  }

  // Verify buildSkillsDistribution cleans stale bot-* directories and stale skill reference files cleanly
  const tmpSrc = makeTempDir('bot-dist-build-');
  try {
    fs.cpSync(srcRoot, tmpSrc, { recursive: true });
    fs.mkdirSync(path.join(tmpSrc, 'skills', 'bot-stale-old'), { recursive: true });
    fs.writeFileSync(path.join(tmpSrc, 'skills', 'bot-stale-old', 'SKILL.md'), '# stale\n');
    fs.mkdirSync(path.join(tmpSrc, 'skills', 'bot-retro', 'references'), { recursive: true });
    fs.writeFileSync(path.join(tmpSrc, 'skills', 'bot-retro', 'references', 'web-verify.md'), '# stale ref\n');
    fs.writeFileSync(path.join(tmpSrc, 'skills', 'bot-verify', 'references', 'orphan.md'), '# orphan\n');
    buildSkillsDistribution({ sourceDir: tmpSrc });
    assert.equal(fs.existsSync(path.join(tmpSrc, 'skills', 'bot-stale-old')), false);
    assert.equal(fs.existsSync(path.join(tmpSrc, 'skills', 'bot-retro', 'references')), false);
    assert.equal(fs.existsSync(path.join(tmpSrc, 'skills', 'bot-verify', 'references', 'orphan.md')), false);
    assert.equal(fs.existsSync(path.join(tmpSrc, 'skills', 'bot-verify', 'references', 'web-verify.md')), true);
  } finally {
    fs.rmSync(tmpSrc, { recursive: true, force: true });
  }
});

test('workflow refinements, 6 quality guardrails, frontier grilling, and modern native Web rules are rendered', () => {
  const result = compileSkills({
    sourceDir: srcRoot,
    hosts: ['dsh', 'agents', 'claude'],
    claudeCopy: true,
  });

  const init = result.outputs.find((o) => o.relPath === '.agents/skills/bot-init/SKILL.md');
  const claudeInit = result.outputs.find((o) => o.relPath === '.claude/skills/bot-init/SKILL.md');
  const auto = result.outputs.find((o) => o.relPath === '.agents/skills/bot-auto/SKILL.md');
  const think = result.outputs.find((o) => o.relPath === '.agents/skills/bot-think/SKILL.md');
  const plan = result.outputs.find((o) => o.relPath === '.agents/skills/bot-plan/SKILL.md');
  const build = result.outputs.find((o) => o.relPath === '.agents/skills/bot-build/SKILL.md');
  const debug = result.outputs.find((o) => o.relPath === '.agents/skills/bot-debug/SKILL.md');
  const review = result.outputs.find((o) => o.relPath === '.agents/skills/bot-review/SKILL.md');
  const verify = result.outputs.find((o) => o.relPath === '.agents/skills/bot-verify/SKILL.md');
  const ship = result.outputs.find((o) => o.relPath === '.agents/skills/bot-ship/SKILL.md');
  const uiCraft = result.outputs.find((o) => o.relPath === '.agents/skills/bot-auto/references/ui-craft.md');

  // bot-init directory scanning, tech stack/coding rules, zero-secret/remote sanitization, symlink/bak & bidirectional nested Git guardrails
  assert.ok(init && claudeInit);
  assert.match(claudeInit.content, /`AskUserQuestion` 仅用于硬闸门与最终方案拍板/);
  assert.match(init.content, /严禁向上嗅探父目录规范文档/);
  assert.match(init.content, /跨切面基础库/);
  assert.match(init.content, /Canonical（新代码）vs Legacy/);
  assert.match(init.content, /严格遵守既有框架、架构、约束与目录分布/);
  assert.match(init.content, /重复建设/);
  assert.match(init.content, /尊重既有配置文件与规则/);
  assert.match(init.content, /零密钥入上下文/);
  assert.match(init.content, /严禁整文件读取/);
  assert.match(init.content, /user:token@/);
  assert.match(init.content, /若是软链先解除/);
  assert.match(init.content, /AGENTS\.md\.bak/);
  assert.match(init.content, /CLAUDE\.md\.bak/);
  assert.match(init.content, /双向嵌套 Git 防护/);
  assert.match(init.content, /rev-parse --show-toplevel/);
  assert.match(init.content, /保留既有 `\.gitignore`/);
  assert.match(init.content, /禁 `git add \.`/);
  assert.match(init.content, /❓ Qn/);
  assert.match(init.content, /主链路入口/);
  assert.match(init.content, /离线快测/);
  assert.match(init.content, /CONTRIBUTING\.md/);
  assert.match(init.content, /\.cursor\/rules\//);
  assert.match(init.content, /增量刷新/);
  assert.match(init.content, /漂移清单/);
  assert.match(init.content, /预计轮次与题数/);
  assert.match(init.content, /推断，待确认/);
  assert.match(init.content, /\.git\/info\/exclude/);
  assert.match(init.content, /Gotchas/);
  assert.match(init.content, /完整正文/);
  assert.match(init.content, /保留\/增删对照/);
  assert.match(init.content, /最没把握或前提存疑之处/);
  assert.match(auto.content, /可按需先跑 `\/bot-init`/);
  assert.match(plan.content, /对照 `AGENTS\.md`/);
  assert.match(build.content, /先读 `AGENTS\.md`/);
  assert.match(review.content, /对照 `AGENTS\.md`/);

  // Web page verification, playwright-cli onboarding/fallback, screenshot visual inspection & Bug Before/After comparison
  assert.match(init.content, /playwright-cli/);
  assert.match(init.content, /\.agents\/skills\/bot-auto\/references\/web-verify\.md/);
  assert.match(auto.content, /\.agents\/skills\/bot-auto\/references\/web-verify\.md/);
  assert.match(debug.content, /before-\*\.png/);
  assert.match(debug.content, /after-\*\.png/);
  assert.match(debug.content, /\.agents\/skills\/bot-auto\/references\/web-verify\.md/);
  assert.match(verify.content, /强制截图并实际读图目检/);
  assert.match(verify.content, /Before\/After/);
  assert.match(verify.content, /\.agents\/skills\/bot-auto\/references\/web-verify\.md/);
  assert.match(review.content, /Web 擅自跳过截图\/Before-After（含降级未标红）/);
  assert.match(review.content, /涉 Web 页面另对照 `\.agents\/skills\/bot-auto\/references\/web-verify\.md`/);
  assert.match(ship.content, /Before\/After 路径/);
  assert.match(ship.content, /\.agents\/skills\/bot-auto\/references\/web-verify\.md/);

  // Runtime four-angle reflection protocol (anti-sycophancy premise falsification, blind spots, execution gaps, lowest confidence)
  assert.ok(ship);
  assert.match(think.content, /拍板前反思（反迎合与低信心交底）/);
  assert.match(think.content, /前提证伪/);
  assert.match(review.content, /交付前四视角反思（事前验尸）/);
  assert.match(review.content, /前提证伪（反迎合）/);
  assert.match(review.content, /禁把偷懒包装成风险甩给用户/);
  assert.match(ship.content, /证据驱动交付摘要与低信心摊牌/);
  assert.match(ship.content, /原样透传 `\/bot-review` 的残余四视角反思/);
  assert.match(ship.content, /若本轮跳过 `\/bot-review` 则在此就地补做事前验尸自检/);
  assert.match(ship.content, /`AGENTS\.md`/);

  // Architectural consistency, Deep-Module Deletion Test, 4-tier seam strategy & Locality Guard
  assert.match(build.content, /同构一致性侦察/);
  assert.match(build.content, /跨过其他模块的公开入口/);
  assert.match(build.content, /公开接口即测试面/);
  assert.match(build.content, /删除检验（Deletion Test）/);
  assert.match(plan.content, /按四档依赖性质定接缝策略/);
  assert.match(debug.content, /浅模块泥潭信号/);
  assert.match(review.content, /架构同构一致性与封装边界/);

  // Multi-round Design Tree Frontier grilling in bot-think
  assert.match(think.content, /Design Tree \+ Frontier Rounds/);
  assert.match(think.content, /挑刺概念边界/);
  assert.match(build.content, /生产实现 \+ 测试替身/);
  assert.match(review.content, /生产实现 \+ 测试替身/);
  assert.match(think.content, /主动构造极端反例/);
  assert.match(think.content, /全程禁用提问弹窗/);
  assert.match(think.content, /❓ \*\*Q1/);
  assert.match(think.content, /➡️ 推荐：/);
  assert.match(think.content, /零静默假设/);

  // Workflow resilience & UI modes
  assert.match(auto.content, /断点续跑嗅探（Resume First）/);
  assert.match(auto.content, /Touched Paths/);
  assert.match(auto.content, /单装兜底/);
  assert.match(plan.content, /One-way door/);
  assert.match(plan.content, /Touched Paths:/);
  assert.match(review.content, /开放代码库只读检索/);
  assert.match(review.content, /不可逆变更保护（One-way door）/);
  assert.match(uiCraft.content, /Mode A: Marketing \/ Persuade/);
  assert.match(uiCraft.content, /Mode B: App \/ Workbench/);

  // 6 Modification Quality Control Guardrails
  assert.match(build.content, /as unknown as T/);
  assert.match(build.content, /假默认值投毒/);
  assert.match(build.content, /真实往返契约测试/);
  assert.match(auto.content, /Test-Lock then Fix/);
  assert.match(auto.content, /Surgical Fix Budget/);
  assert.match(review.content, /热路径复杂度与 I\/O 放大/);
  assert.match(verify.content, /Zero Net-New Warnings & Diff Hygiene/);
  assert.match(verify.content, /git status --untracked-files=all/);
  assert.match(verify.content, /node --check/);
  assert.match(auto.content, /跨多仓\/大范围改造时，未明确批准方案与分支前不得凭简短回复提前建分支或提交/);

  // Modern Web Platform native primitives & anti-legacy hacks
  assert.match(uiCraft.content, /Baseline Widely Available/);
  assert.match(uiCraft.content, /showModal\(\)/);
  assert.match(uiCraft.content, /popovertarget/);
  assert.match(uiCraft.content, /isComposing/);
  assert.match(uiCraft.content, /:user-invalid/);
  assert.match(uiCraft.content, /field-sizing: content/);
  assert.match(uiCraft.content, /interpolate-size: allow-keywords/);
  assert.match(uiCraft.content, /light-dark\(\)/);
  assert.match(uiCraft.content, /fetchpriority="high"/);
  assert.match(review.content, /现代原生 Web 反模式检查/);
});

test('checkSkills and CLI --check detect clean sync, outdated files, stale dirs, and auto-detect partial hosts', () => {
  const repoFull = makeTempDir('bot-check-full-');
  const repoDshOnly = makeTempDir('bot-check-dsh-');
  const externalAgents = makeTempDir('bot-check-ext-agents-');
  try {
    const ver1 = computeSourceVersion(srcRoot);
    assert.match(ver1.stamp, /^v\d+\.\d+\.\d+\+[0-9a-f]{12}$/);

    installSkills({ sourceDir: srcRoot, targetDir: repoFull, hosts: ['dsh', 'agents', 'claude'] });
    const cleanReport = checkSkills({ sourceDir: srcRoot, targetDir: repoFull });
    assert.equal(cleanReport.ok, true);
    assert.deepEqual(cleanReport.hosts.sort(), ['agents', 'claude', 'dsh']);
    assert.equal(cleanReport.issues.length, 0);

    // Explicit --hosts claude check on a default symlink-mode repo should check symlinks without throwing
    const claudeOnlyReport = checkSkills({ sourceDir: srcRoot, targetDir: repoFull, hosts: ['claude'] });
    assert.equal(claudeOnlyReport.ok, true);
    assert.equal(claudeOnlyReport.claudeCopy, false);
    assert.equal(claudeOnlyReport.checkedFiles, 0);
    assert.equal(claudeOnlyReport.checkedSymlinks, 10);

    // Partial install (dsh only, while .agents/skills is a symlink to external global skills like knock-marketing)
    installSkills({ sourceDir: srcRoot, targetDir: repoDshOnly, hosts: ['dsh'] });
    fs.mkdirSync(path.join(repoDshOnly, '.agents'), { recursive: true });
    fs.symlinkSync(externalAgents, path.join(repoDshOnly, '.agents', 'skills'));
    const dshOnlyReport = checkSkills({ sourceDir: srcRoot, targetDir: repoDshOnly });
    assert.equal(dshOnlyReport.ok, true);
    assert.deepEqual(dshOnlyReport.hosts, ['dsh']);

    // CLI --check passes across multiple targets when in sync
    const cliOk = execFileSync(
      process.execPath,
      [path.join(srcRoot, 'scripts', 'install.mjs'), '--check', '--target', repoFull, '--target', repoDshOnly],
      { encoding: 'utf8' },
    );
    assert.match(cliOk, /\[OK\]/);

    // Simulate 9->10 upgrade drift (missing bot-init on an otherwise synced repo)
    fs.rmSync(path.join(repoFull, '.agents', 'skills', 'bot-init'), { recursive: true, force: true });
    fs.unlinkSync(path.join(repoFull, '.claude', 'skills', 'bot-init'));
    const upgradeDrift = checkSkills({ sourceDir: srcRoot, targetDir: repoFull });
    assert.equal(upgradeDrift.ok, false);
    assert.ok(upgradeDrift.issues.some((i) => i.kind === 'missing' && i.relPath === '.agents/skills/bot-init/SKILL.md'));
    assert.ok(upgradeDrift.issues.some((i) => i.kind === 'missing' && i.relPath === '.claude/skills/bot-init'));
    installSkills({ sourceDir: srcRoot, targetDir: repoFull, hosts: ['dsh', 'agents', 'claude'] });

    // Verify claudeCopy: true install + checkSkills round-trip (including reference drift detection)
    const repoClaudeCopy = makeTempDir('bot-check-claudecopy-');
    try {
      installSkills({ sourceDir: srcRoot, targetDir: repoClaudeCopy, hosts: ['claude'], claudeCopy: true });
      const copyReport = checkSkills({ sourceDir: srcRoot, targetDir: repoClaudeCopy });
      assert.equal(copyReport.ok, true);
      assert.equal(copyReport.claudeCopy, true);
      assert.deepEqual(copyReport.hosts, ['claude']);
      assert.equal(copyReport.checkedFiles, 12);
      assert.equal(copyReport.checkedSymlinks, 0);

      fs.unlinkSync(path.join(repoClaudeCopy, '.claude', 'skills', 'bot-auto', 'references', 'web-verify.md'));
      const missingRefReport = checkSkills({ sourceDir: srcRoot, targetDir: repoClaudeCopy });
      assert.equal(missingRefReport.ok, false);
      assert.ok(
        missingRefReport.issues.some(
          (i) => i.kind === 'missing' && i.relPath === '.claude/skills/bot-auto/references/web-verify.md',
        ),
      );
    } finally {
      fs.rmSync(repoClaudeCopy, { recursive: true, force: true });
    }

    // Verify checkSkills catches missing/tampered web-verify.md on dsh and agents
    fs.unlinkSync(path.join(repoFull, '.dsh', 'bot-stages', 'bot-auto', 'references', 'web-verify.md'));
    fs.appendFileSync(path.join(repoFull, '.agents', 'skills', 'bot-auto', 'references', 'web-verify.md'), '\n<!-- drift -->\n');
    const refDrift = checkSkills({ sourceDir: srcRoot, targetDir: repoFull });
    assert.equal(refDrift.ok, false);
    assert.ok(
      refDrift.issues.some((i) => i.kind === 'missing' && i.relPath === '.dsh/bot-stages/bot-auto/references/web-verify.md'),
    );
    assert.ok(
      refDrift.issues.some((i) => i.kind === 'outdated' && i.relPath === '.agents/skills/bot-auto/references/web-verify.md'),
    );
    installSkills({ sourceDir: srcRoot, targetDir: repoFull, hosts: ['dsh', 'agents', 'claude'] });

    // Introduce drift (tampered file + stale bot-* directory + broken symlink including missing bot-auto)
    fs.appendFileSync(path.join(repoFull, '.agents', 'skills', 'bot-auto', 'SKILL.md'), '\n<!-- drift -->\n');
    fs.mkdirSync(path.join(repoFull, '.agents', 'skills', 'bot-legacy-removed'), { recursive: true });
    fs.unlinkSync(path.join(repoFull, '.claude', 'skills', 'bot-auto'));
    fs.unlinkSync(path.join(repoFull, '.claude', 'skills', 'bot-review'));

    const driftReport = checkSkills({ sourceDir: srcRoot, targetDir: repoFull });
    assert.equal(driftReport.ok, false);
    assert.equal(driftReport.claudeCopy, false);
    assert.ok(driftReport.issues.some((i) => i.kind === 'outdated' && i.relPath === '.agents/skills/bot-auto/SKILL.md'));
    assert.ok(driftReport.issues.some((i) => i.kind === 'stale' && i.relPath === '.agents/skills/bot-legacy-removed'));
    assert.ok(driftReport.issues.some((i) => i.kind === 'missing' && i.relPath === '.claude/skills/bot-auto'));
    assert.ok(driftReport.issues.some((i) => i.kind === 'missing' && i.relPath === '.claude/skills/bot-review'));

    // Explicit --hosts claude check still detects missing symlinks even when bot-auto symlink is absent
    const claudeDrift = checkSkills({ sourceDir: srcRoot, targetDir: repoFull, hosts: ['claude'] });
    assert.equal(claudeDrift.ok, false);
    assert.equal(claudeDrift.claudeCopy, false);
    assert.ok(claudeDrift.issues.some((i) => i.kind === 'missing' && i.relPath === '.claude/skills/bot-auto'));

    assert.throws(
      () =>
        execFileSync(
          process.execPath,
          [path.join(srcRoot, 'scripts', 'install.mjs'), '--check', '--target', repoFull],
          { encoding: 'utf8' },
        ),
      /Command failed/i,
    );
  } finally {
    fs.rmSync(repoFull, { recursive: true, force: true });
    fs.rmSync(repoDshOnly, { recursive: true, force: true });
    fs.rmSync(externalAgents, { recursive: true, force: true });
  }
});

test('rendered skills enforce token/size budgets and single-source UI/modern-Web rules without internal leaks', () => {
  const preambleBytes = fs.statSync(path.join(srcRoot, 'templates', 'preamble.md')).size;
  const uiCraftBytes = fs.statSync(path.join(srcRoot, 'templates', 'ui-craft.md')).size;
  const webVerifyBytes = fs.statSync(path.join(srcRoot, 'templates', 'web-verify.md')).size;
  assert.ok(preambleBytes <= 1900, `templates/preamble.md too large (${preambleBytes}B > 1900B)`);
  assert.ok(uiCraftBytes <= 7500, `templates/ui-craft.md too large (${uiCraftBytes}B > 7500B)`);
  assert.ok(webVerifyBytes <= 4500, `templates/web-verify.md too large (${webVerifyBytes}B > 4500B)`);

  const dist = compileSkillsDistribution({ sourceDir: srcRoot });
  const skillDocs = dist.outputs.filter((o) => o.relPath.endsWith('/SKILL.md'));
  assert.equal(skillDocs.length, 10);

  let totalSkillBytes = 0;
  const duplicatedRefSyntax = /(field-sizing: content|interpolate-size: allow-keywords|max-height: 9999px|keyCode === 229|卡片套卡片|\bpreamble\b|playwright-cli install-browser|state-load|-s=<session>|\/tmp\/bot-verify\/)/;
  for (const doc of skillDocs) {
    const bytes = Buffer.byteLength(doc.content, 'utf8');
    totalSkillBytes += bytes;
    assert.ok(bytes <= 8500, `${doc.relPath} exceeds 8500B token budget (${bytes}B)`);
    assert.equal(
      duplicatedRefSyntax.test(doc.content),
      false,
      `${doc.relPath} duplicates reference syntax or leaks internal wording: ${doc.content.match(duplicatedRefSyntax)?.[0]}`,
    );
  }
  assert.ok(totalSkillBytes <= 60000, `Total compiled 10 skills exceed 60000B budget (${totalSkillBytes}B)`);

  // Enforce single-skill 8500B budget across ALL hosts (including dsh's longer toolNotes and claudeCopy)
  const allHosts = compileSkills({ sourceDir: srcRoot, hosts: ['dsh', 'agents', 'claude'], claudeCopy: true });
  for (const out of allHosts.outputs) {
    if (!out.relPath.endsWith('/SKILL.md') || out.relPath === '.dsh/skills/bot/SKILL.md') continue;
    const bytes = Buffer.byteLength(out.content, 'utf8');
    assert.ok(bytes <= 8500, `${out.relPath} exceeds 8500B all-host token budget (${bytes}B)`);
  }
});
