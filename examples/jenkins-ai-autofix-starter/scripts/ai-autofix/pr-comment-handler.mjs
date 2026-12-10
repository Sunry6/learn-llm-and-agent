import { execSync, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const CONTEXT_DIR = '.ai-context';
const LOG_DIR = path.join(CONTEXT_DIR, 'logs');
const REPLY_SUMMARY_PATH = path.join(CONTEXT_DIR, 'followup_summary.md');
const LAST_ERROR_PATH = path.join(CONTEXT_DIR, 'last_error.log');
const SNYK_SKILL_PATH = '.github/skills/fix-snyk/SKILL.md';

const PR_NUMBER = process.env.PR_NUMBER;
const COMMENT_BODY = (process.env.COMMENT_BODY || '').trim();
const COMMENT_AUTHOR = process.env.COMMENT_AUTHOR || 'reviewer';
const RUN_URL = process.env.RUN_URL || '';
const MAX_ATTEMPTS = 2;
const MAX_CHANGED_FILES = 12;

const FORBIDDEN_PATHS = ['.github/', 'Jenkinsfile', 'scripts/ai-autofix/', `${CONTEXT_DIR}/`];
const FORBIDDEN_DIFF_PATTERNS = [
  { name: 'Skipped test (.skip/xit/xdescribe)', regex: /\b(it|test|describe)\.skip\s*\(|\bx(it|test|describe)\s*\(/ },
  { name: 'TypeScript suppression', regex: /@ts-ignore|@ts-nocheck/ },
  { name: 'ESLint disable directive', regex: /eslint-disable(?!-next-line\s+no-console)/ },
  { name: 'Snyk policy ignore', regex: /snyk\s+ignore/i },
];

function appendStepSummary(md) {
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${md}\n\n`);
  }
}

function runShell(command) {
  const res = spawnSync(command, {
    shell: true,
    encoding: 'utf8',
    maxBuffer: 10 * 1024 * 1024,
  });
  return {
    ok: res.status === 0,
    stdout: res.stdout || '',
    stderr: res.stderr || '',
    combined: `${res.stdout || ''}\n${res.stderr || ''}`.trim(),
  };
}

function runBin(bin, args, options = {}) {
  const res = spawnSync(bin, args, {
    encoding: 'utf8',
    maxBuffer: 10 * 1024 * 1024,
    ...options,
  });
  return {
    ok: res.status === 0,
    stdout: res.stdout || '',
    stderr: res.stderr || '',
    combined: `${res.stdout || ''}\n${res.stderr || ''}`.trim(),
  };
}

function resolveCopilotCommand() {
  const check = runShell('command -v copilot');
  if (check.ok) return { bin: 'copilot', prefixArgs: [] };
  return { bin: 'npx', prefixArgs: ['-y', '@github/copilot'] };
}

function postPrComment(markdown) {
  mkdirSync(CONTEXT_DIR, { recursive: true });
  const file = path.join(CONTEXT_DIR, 'pr_reply.md');
  writeFileSync(file, markdown);
  runBin('gh', ['pr', 'comment', String(PR_NUMBER), '--body-file', file], { stdio: 'inherit' });
  appendStepSummary(markdown);
}

function checkDiffGuardrails() {
  const violations = [];
  const statusRes = runShell('git status --porcelain');
  const changedFiles = statusRes.stdout
    .split('\n')
    .map((line) => line.slice(3).trim())
    .filter((f) => f && !f.startsWith(`${CONTEXT_DIR}/`));

  if (changedFiles.length === 0) {
    return { ok: false, violations: ['No source files were changed.'] };
  }

  const nonLockFiles = changedFiles.filter(
    (f) => !/(pnpm-lock\.yaml|package-lock\.json|yarn\.lock)$/.test(f)
  );
  if (nonLockFiles.length > MAX_CHANGED_FILES) {
    violations.push(`Modified ${nonLockFiles.length} files (limit: ${MAX_CHANGED_FILES}).`);
  }

  for (const f of changedFiles) {
    if (FORBIDDEN_PATHS.some((prefix) => f.startsWith(prefix))) {
      violations.push(`Forbidden path modified: ${f}`);
    }
  }

  const diffRes = runShell('git diff -U0 -- . ":(exclude).ai-context"');
  const addedLines = diffRes.stdout
    .split('\n')
    .filter((line) => line.startsWith('+') && !line.startsWith('+++'));

  for (const line of addedLines) {
    for (const rule of FORBIDDEN_DIFF_PATTERNS) {
      if (rule.regex.test(line)) {
        violations.push(`Guardrail violation [${rule.name}]: ${line.slice(0, 140)}`);
      }
    }
  }

  return { ok: violations.length === 0, violations, changedFiles };
}

function runBaselineVerification(changedFiles) {
  const checks = ['pnpm exec tsc --noEmit', 'pnpm test -- --run'];
  // 如果改到了 package.json / 锁文件，额外复跑 snyk 与 build
  if (changedFiles.some((f) => /package\.json|lock/.test(f))) {
    checks.push('snyk test --severity-threshold=high', 'pnpm build');
  }

  const results = [];
  for (const cmd of checks) {
    console.log(`\n>>> Verifying: ${cmd}`);
    const res = runShell(cmd);
    results.push({ cmd, ok: res.ok });
    if (!res.ok) {
      return { ok: false, results, failedCommand: cmd, errorLog: res.combined.slice(-3500) };
    }
  }
  return { ok: true, results };
}

async function main() {
  mkdirSync(LOG_DIR, { recursive: true });

  const instruction = COMMENT_BODY.replace(/^\/ai-fix\b/i, '').trim();
  if (!instruction) {
    postPrComment(
      `@${COMMENT_AUTHOR} 请在 \`/ai-fix\` 后附上具体修改指令，例如：\n> \`/ai-fix 不要升大版本，改为通过 pnpm overrides 修复漏洞并补充单测\``
    );
    return;
  }

  // 安全确认：默认只允许对带 ai-autofix 标签或 fix/ai- 分支的 PR 生效（可按需放开）
  const prMetaRes = runBin('gh', ['pr', 'view', String(PR_NUMBER), '--json', 'headRefName,labels,title,body']);
  const prMeta = prMetaRes.ok ? JSON.parse(prMetaRes.stdout) : { headRefName: '', labels: [], title: '' };
  const isAiPr =
    prMeta.headRefName?.startsWith('fix/ai-') ||
    (prMeta.labels || []).some((l) => l.name === 'ai-autofix');

  if (!isAiPr) {
    postPrComment(
      `@${COMMENT_AUTHOR} 为控制权限边界，当前 \`/ai-fix\` 仅对带 \`ai-autofix\` 标签或 \`fix/ai-*\` 分支的 PR 生效。如需启用，请先给该 PR 加上 \`ai-autofix\` 标签后重试。`
    );
    return;
  }

  const mentionSnyk = /snyk|漏洞|依赖|override|package\.json/i.test(instruction) && existsSync(SNYK_SKILL_PATH);
  const { bin, prefixArgs } = resolveCopilotCommand();

  let lastFailure = '';
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const prompt = [
      mentionSnyk ? `/fix-snyk 请结合 ${SNYK_SKILL_PATH} 的规范处理本次反馈。` : '',
      `你正在处理 PR #${PR_NUMBER}（${prMeta.title}）上来自 @${COMMENT_AUTHOR} 的人工 Review 返工指令。`,
      `【人工修改指令】：`,
      instruction,
      '',
      `要求：`,
      `1. 先查看当前分支已有改动（git log -n 3 -p / git status），严格按人工指令做最小必要修改。`,
      `2. 严禁跳过/删除已有断言、添加 @ts-ignore/@ts-nocheck/eslint-disable、修改 .github/ 或 Jenkinsfile、执行 git commit 或 git push。`,
      `3. 将简明的改动说明写入 ${REPLY_SUMMARY_PATH}。`,
      attempt > 1 ? `\n上一轮未通过校验，请先查看 ${LAST_ERROR_PATH} 修正问题。` : '',
    ].filter(Boolean).join('\n');

    const args = [
      ...prefixArgs,
      '-p', prompt,
      '--no-ask-user',
      '--add-dir', '.',
      '--log-dir', LOG_DIR,
      '--log-level', 'debug',
      '--allow-tool=read',
      '--allow-tool=write',
      '--allow-tool=skill',
      '--allow-tool=shell(git diff:*)',
      '--allow-tool=shell(git status:*)',
      '--allow-tool=shell(git log:*)',
      '--allow-tool=shell(pnpm:*)',
      '--allow-tool=shell(npm:*)',
      '--allow-tool=shell(npx:*)',
      '--allow-tool=shell(snyk:*)',
      '--deny-tool=shell(git push:*)',
      '--deny-tool=shell(git commit:*)',
      '--deny-tool=shell(rm:*)',
      '--deny-tool=write(.github/**)',
      '--deny-tool=write(Jenkinsfile)',
    ];

    console.log(`\n========== PR #${PR_NUMBER} Follow-up Attempt ${attempt}/${MAX_ATTEMPTS} ==========`);
    runBin(bin, args, { stdio: 'inherit' });

    const guardrail = checkDiffGuardrails();
    if (!guardrail.ok) {
      lastFailure = `Diff Guardrail Failed:\n${guardrail.violations.join('\n')}`;
      writeFileSync(LAST_ERROR_PATH, lastFailure);
      continue;
    }

    const verify = runBaselineVerification(guardrail.changedFiles);
    if (!verify.ok) {
      lastFailure = `Verification failed on \`${verify.failedCommand}\`:\n${verify.errorLog}`;
      writeFileSync(LAST_ERROR_PATH, lastFailure);
      continue;
    }

    // 校验全绿 -> 提交并推送到当前 PR 分支
    execSync('git config user.name "github-actions[bot]"');
    execSync('git config user.email "41898282+github-actions[bot]@users.noreply.github.com"');
    execSync('git add -- . ":(exclude).ai-context"');
    runBin('git', ['commit', '-m', `fix(ai): address PR #${PR_NUMBER} review feedback`], { stdio: 'inherit' });
    runBin('git', ['push'], { stdio: 'inherit' });

    const shortSha = runShell('git rev-parse --short HEAD').stdout.trim();
    const summaryText = existsSync(REPLY_SUMMARY_PATH)
      ? readFileSync(REPLY_SUMMARY_PATH, 'utf8')
      : '_Changes applied per instruction._';

    const verifyTable = [
      '| Verification Command | Result |',
      '| :--- | :--- |',
      ...verify.results.map((r) => `| \`${r.cmd}\` | ${r.ok ? 'PASS' : 'FAIL'} |`),
    ].join('\n');

    postPrComment(
      [
        `@${COMMENT_AUTHOR} 已按指令完成修改并推送提交 \`${shortSha}\`（[Workflow Run](${RUN_URL})）。`,
        '',
        `### Changes Summary`,
        summaryText,
        '',
        `### Verification`,
        verifyTable,
      ].join('\n')
    );
    return;
  }

  // 失败回滚，不把半成品推上分支
  execSync('git reset --hard HEAD');
  postPrComment(
    [
      `@${COMMENT_AUTHOR} 尝试按指令修改了 ${MAX_ATTEMPTS} 轮但未通过安全护栏或验证测试，已回滚本地改动（[Workflow Run](${RUN_URL})）。`,
      '',
      '```text',
      lastFailure.slice(-2500),
      '```',
    ].join('\n')
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
