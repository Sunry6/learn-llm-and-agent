import { execSync, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const CONTEXT_DIR = '.ai-context';
const LOG_DIR = path.join(CONTEXT_DIR, 'logs');
const PACKET_PATH = path.join(CONTEXT_DIR, 'incident-packet.json');
const IMPACT_REPORT_PATH = path.join(CONTEXT_DIR, 'impact_report.md');
const LAST_ERROR_PATH = path.join(CONTEXT_DIR, 'last_error.log');
const SNYK_SKILL_PATH = '.github/skills/fix-snyk/SKILL.md';

const MAX_ATTEMPTS = Number(process.env.MAX_ATTEMPTS || 3);
const MAX_CHANGED_FILES = 10;

const FORBIDDEN_PATHS = ['.github/', 'Jenkinsfile', 'scripts/ai-autofix/', `${CONTEXT_DIR}/`];

const FORBIDDEN_DIFF_PATTERNS = [
  { name: 'Skipped test (.skip/xit/xdescribe)', regex: /\b(it|test|describe)\.skip\s*\(|\bx(it|test|describe)\s*\(/ },
  { name: 'TypeScript suppression', regex: /@ts-ignore|@ts-nocheck/ },
  { name: 'ESLint disable directive', regex: /eslint-disable(?!-next-line\s+no-console)/ },
  { name: 'Snyk policy ignore', regex: /snyk\s+ignore/i },
];

function appendStepSummary(markdown) {
  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (!summaryPath) return;
  appendFileSync(summaryPath, `${markdown}\n\n`);
}

function runShell(command, options = {}) {
  const res = spawnSync(command, {
    shell: true,
    encoding: 'utf8',
    maxBuffer: 10 * 1024 * 1024,
    ...options,
  });
  return {
    ok: res.status === 0,
    status: res.status ?? 1,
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
    status: res.status ?? 1,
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

function truncateTail(text, maxChars = 4000) {
  return text.length > maxChars ? `...(truncated)...\n${text.slice(-maxChars)}` : text;
}

function hasExistingOpenWork(branchName, fingerprint) {
  const prCheck = runBin('gh', ['pr', 'list', '--head', branchName, '--state', 'open', '--json', 'number']);
  if (prCheck.ok) {
    const prs = JSON.parse(prCheck.stdout || '[]');
    if (prs.length > 0) return `Open PR #${prs[0].number} already exists for ${branchName}`;
  }

  const issueCheck = runBin('gh', [
    'issue', 'list',
    '--search', `${fingerprint} in:title is:open`,
    '--json', 'number',
  ]);
  if (issueCheck.ok) {
    const issues = JSON.parse(issueCheck.stdout || '[]');
    if (issues.length > 0) return `Open diagnostic Issue #${issues[0].number} already exists`;
  }
  return null;
}

function buildCopilotPrompt(packet, attempt, mode) {
  const hasSnykSkill = existsSync(SNYK_SKILL_PATH);
  const snykPrefix =
    packet.stageType === 'SNYK' && hasSnykSkill
      ? `/fix-snyk 严格按照 ${SNYK_SKILL_PATH} 中定义的 Snyk 漏洞评估与修复流程执行。\n`
      : '';

  if (mode === 'ANALYZE_ONLY') {
    return [
      snykPrefix,
      `你是资深 React/TypeScript 前端工程师。当前仅需做【只读影响评估】，禁止修改任何源码文件。`,
      `1. 读取 ${PACKET_PATH} 中的报错信息、触发 PR 变更及日志摘要。`,
      `2. 结合仓库代码分析根因、受影响的组件/依赖链路、升级或修复风险等级。`,
      `3. 将结构化诊断与人工修复建议写入 ${IMPACT_REPORT_PATH}（Markdown 格式）。`,
    ].join('\n');
  }

  const retryHint =
    attempt > 1
      ? `\n这是第 ${attempt} 轮重试，上一轮未通过确定性校验，请务必先读取 ${LAST_ERROR_PATH} 定位失败原因后再修正。`
      : '';

  return [
    snykPrefix,
    `你是资深 React/TypeScript 前端工程师，正在无人值守 CI 环境中修复合入后报错。`,
    `1. 读取 ${PACKET_PATH}，结合最近一次合入改动（git diff HEAD~1..HEAD）定位根因并评估影响范围。`,
    `2. 将简明的影响评估报告写入 ${IMPACT_REPORT_PATH}，包含：根因、风险等级（Low/Medium/High）、受影响文件及修复方案。`,
    `3. 仅做最小必要代码修改来修复问题。严格禁止：跳过/删除现有单测断言、添加 @ts-ignore/@ts-nocheck/eslint-disable、修改 .github/ 或 Jenkinsfile、执行 git commit 或 git push。`,
    `4. 修改完成后，可自行运行复现命令 "${packet.verification.reproCommand}" 确认报错已消除。`,
    retryHint,
  ].join('\n');
}

function invokeCopilot(prompt, mode) {
  mkdirSync(LOG_DIR, { recursive: true });
  const { bin, prefixArgs } = resolveCopilotCommand();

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
    '--deny-tool=shell(git push:*)',
    '--deny-tool=shell(git commit:*)',
    '--deny-tool=shell(git checkout:*)',
    '--deny-tool=shell(rm:*)',
    '--deny-tool=write(.github/**)',
    '--deny-tool=write(Jenkinsfile)',
  ];

  if (mode === 'CODE_FIXABLE') {
    args.push(
      '--allow-tool=shell(pnpm:*)',
      '--allow-tool=shell(npm:*)',
      '--allow-tool=shell(npx:*)',
      '--allow-tool=shell(snyk:*)'
    );
  }

  console.log(`\n>>> Invoking Copilot CLI via "${bin}" (mode=${mode})...`);
  const res = runBin(bin, args, { stdio: 'inherit' });
  return res.ok;
}

function checkDiffGuardrails() {
  const violations = [];

  const statusRes = runShell('git status --porcelain');
  const changedFiles = statusRes.stdout
    .split('\n')
    .map((line) => line.slice(3).trim())
    .filter((f) => f && !f.startsWith(`${CONTEXT_DIR}/`));

  if (changedFiles.length === 0) {
    return { ok: false, violations: ['No source files were modified by AI.'] };
  }

  const nonLockFiles = changedFiles.filter(
    (f) => !/(pnpm-lock\.yaml|package-lock\.json|yarn\.lock)$/.test(f)
  );
  if (nonLockFiles.length > MAX_CHANGED_FILES) {
    violations.push(
      `Modified ${nonLockFiles.length} files (limit: ${MAX_CHANGED_FILES}): ${nonLockFiles.join(', ')}`
    );
  }

  for (const file of changedFiles) {
    if (FORBIDDEN_PATHS.some((prefix) => file.startsWith(prefix))) {
      violations.push(`Forbidden path modified: ${file}`);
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

function runVerificationSuite(verification) {
  const commands = [
    verification.reproCommand,
    ...(verification.regressionCommands || []).filter((c) => c !== verification.reproCommand),
  ];

  const results = [];
  for (const cmd of commands) {
    console.log(`\n>>> Verifying: ${cmd}`);
    const res = runShell(cmd);
    results.push({ cmd, ok: res.ok, output: truncateTail(res.combined, 3000) });
    if (!res.ok) {
      return { ok: false, results, failedCommand: cmd, errorLog: truncateTail(res.combined, 4000) };
    }
  }
  return { ok: true, results };
}

function createDiagnosticIssue(packet, titlePrefix, extraDetails) {
  const impactText = existsSync(IMPACT_REPORT_PATH)
    ? readFileSync(IMPACT_REPORT_PATH, 'utf8')
    : '_No impact report generated._';

  const body = [
    `## Jenkins CI Failure Diagnostic`,
    `- **Target Branch**: \`${packet.triggerPr.targetBranch}\``,
    `- **Failed Stage**: \`${packet.failedStageName}\` (\`${packet.stageType}\`)`,
    `- **Jenkins Build**: ${packet.jenkinsBuildUrl}`,
    packet.triggerPr.number ? `- **Trigger PR**: #${packet.triggerPr.number}` : '',
    `- **Fingerprint**: \`${packet.fingerprint}\``,
    '',
    `## AI Impact Analysis`,
    impactText,
    '',
    `## Harness Notes`,
    extraDetails,
  ].filter(Boolean).join('\n');

  appendStepSummary(body);

  const bodyFile = path.join(CONTEXT_DIR, 'issue_body.md');
  writeFileSync(bodyFile, body);

  runBin(
    'gh',
    [
      'issue', 'create',
      '--title', `${titlePrefix} [${packet.stageType}] ${packet.triggerPr.targetBranch} (#${packet.fingerprint})`,
      '--body-file', bodyFile,
      '--label', 'ai-autofix',
      '--label', 'needs-human',
    ],
    { stdio: 'inherit' }
  );
}

function publishDraftPR(packet, branchName, verifyResults) {
  const impactText = existsSync(IMPACT_REPORT_PATH)
    ? readFileSync(IMPACT_REPORT_PATH, 'utf8')
    : '_Impact report not provided._';

  const diffStat = runShell('git diff --stat -- . ":(exclude).ai-context"').stdout.trim();

  // 提交前仅暂存业务代码，保留 .ai-context 供末尾 upload-artifact 上传审计日志
  execSync('git config user.name "github-actions[bot]"');
  execSync('git config user.email "41898282+github-actions[bot]@users.noreply.github.com"');
  execSync('git add -- . ":(exclude).ai-context"');

  const commitMsg = `fix(ci): auto-resolve ${packet.stageType.toLowerCase()} failure (#${packet.fingerprint})`;
  runBin('git', ['commit', '-m', commitMsg], { stdio: 'inherit' });
  runBin('git', ['push', '-u', 'origin', branchName], { stdio: 'inherit' });

  const verifyTable = [
    '| Command | Result |',
    '| :--- | :--- |',
    ...verifyResults.map((r) => `| \`${r.cmd}\` | ${r.ok ? 'PASS' : 'FAIL'} |`),
  ].join('\n');

  const prBody = [
    `## Summary`,
    `Automated fix for Jenkins **${packet.failedStageName}** (\`${packet.stageType}\`) failure on \`${packet.triggerPr.targetBranch}\`.`,
    '',
    `- **Jenkins Build**: ${packet.jenkinsBuildUrl}`,
    packet.triggerPr.number ? `- **Triggered by PR**: #${packet.triggerPr.number}` : '',
    `- **Fingerprint**: \`${packet.fingerprint}\``,
    '',
    `## AI Impact Assessment`,
    impactText,
    '',
    `## Changed Files`,
    '```text',
    diffStat || '(none)',
    '```',
    '',
    `## Deterministic Verification`,
    verifyTable,
    '',
    `> Opened as **Draft PR** intentionally. Review business semantics or comment \`/ai-fix <your instruction>\` to request follow-up adjustments.`,
  ].filter(Boolean).join('\n');

  appendStepSummary(prBody);

  const prBodyFile = path.join(CONTEXT_DIR, 'pr_body.md');
  writeFileSync(prBodyFile, prBody);

  runBin(
    'gh',
    [
      'pr', 'create',
      '--draft',
      '--base', packet.triggerPr.targetBranch,
      '--head', branchName,
      '--title', `[AI AutoFix][${packet.stageType}] Fix CI failure on ${packet.triggerPr.targetBranch}`,
      '--body-file', prBodyFile,
      '--label', 'ai-autofix',
    ],
    { stdio: 'inherit' }
  );
}

async function main() {
  if (!existsSync(PACKET_PATH)) {
    throw new Error(`Missing incident packet at ${PACKET_PATH}`);
  }

  const packet = JSON.parse(readFileSync(PACKET_PATH, 'utf8'));
  const targetBranch = packet.triggerPr.targetBranch;
  const branchName = `fix/ai-${packet.fingerprint}`;

  if (targetBranch.startsWith('fix/ai-') || targetBranch.startsWith('copilot/')) {
    console.log(`Skip: target branch "${targetBranch}" is already an AI fix branch.`);
    return;
  }

  if (packet.category === 'INFRA_ABORT') {
    console.log(`Abort: Infra failure detected (${packet.abortReason}).`);
    return;
  }

  const dupReason = hasExistingOpenWork(branchName, packet.fingerprint);
  if (dupReason) {
    console.log(`Skip duplicate work: ${dupReason}`);
    return;
  }

  if (packet.category === 'ANALYZE_ONLY' || !packet.verification?.reproCommand) {
    invokeCopilot(buildCopilotPrompt(packet, 1, 'ANALYZE_ONLY'), 'ANALYZE_ONLY');
    createDiagnosticIssue(
      packet,
      '[AI Analysis Only]',
      'Categorized as `ANALYZE_ONLY` (e.g., Major dependency bump or Release CD issue). No automatic code edits were attempted.'
    );
    return;
  }

  console.log(`\n>>> Step 1: Local reproduction check: ${packet.verification.reproCommand}`);
  const repro = runShell(packet.verification.reproCommand);
  if (repro.ok) {
    console.warn('Reproduction command PASSED on Runner. Likely Jenkins environment drift; aborting AI fix.');
    createDiagnosticIssue(
      packet,
      '[CI Env Drift]',
      `Jenkins failed at \`${packet.failedStageName}\`, but running \`${packet.verification.reproCommand}\` locally on the Runner succeeded. Skipping AI code edits.`
    );
    return;
  }

  execSync(`git checkout -B ${branchName}`);

  let lastFailureReason = '';
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    console.log(`\n========== AutoFix Attempt ${attempt}/${MAX_ATTEMPTS} ==========`);
    const prompt = buildCopilotPrompt(packet, attempt, 'CODE_FIXABLE');
    invokeCopilot(prompt, 'CODE_FIXABLE');

    const guardrail = checkDiffGuardrails();
    if (!guardrail.ok) {
      lastFailureReason = `Diff Guardrail Failed:\n${guardrail.violations.join('\n')}`;
      console.error(lastFailureReason);
      writeFileSync(LAST_ERROR_PATH, lastFailureReason);
      continue;
    }

    const verification = runVerificationSuite(packet.verification);
    if (!verification.ok) {
      lastFailureReason = `Verification failed on "${verification.failedCommand}":\n${verification.errorLog}`;
      console.error(lastFailureReason);
      writeFileSync(LAST_ERROR_PATH, lastFailureReason);
      continue;
    }

    console.log('\n>>> All guardrails and verification checks PASSED! Creating Draft PR...');
    publishDraftPR(packet, branchName, verification.results);
    return;
  }

  console.error(`\n>>> Failed after ${MAX_ATTEMPTS} attempts. Falling back to diagnostic Issue.`);
  execSync('git reset --hard HEAD');
  createDiagnosticIssue(
    packet,
    '[AI AutoFix Exhausted]',
    `Auto-fix did not pass verification after ${MAX_ATTEMPTS} attempts.\n\n\`\`\`text\n${truncateTail(lastFailureReason, 3000)}\n\`\`\``
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
