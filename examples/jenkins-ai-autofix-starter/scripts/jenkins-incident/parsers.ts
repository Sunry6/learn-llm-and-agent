import { JenkinsTestCase } from './jenkins-client';
import {
  FailureCategory,
  FailureStageType,
  NormalizedError,
  VerificationPlan,
} from './types';

/** 1. 确定性基建报错熔断规则：命中直接跳过 AI，防止误改业务代码 */
const INFRA_PATTERNS: Array<{ reason: string; regex: RegExp }> = [
  { reason: 'Network timeout / registry unreachable', regex: /\b(ETIMEDOUT|ECONNRESET|ECONNREFUSED|EAI_AGAIN|ENOTFOUND)\b/i },
  { reason: 'Upstream HTTP 5xx error', regex: /\b(502 Bad Gateway|503 Service Unavailable|504 Gateway Timeout)\b/i },
  { reason: 'Jenkins / Registry auth failure', regex: /\b(401 Unauthorized|403 Forbidden|ENEEDAUTH|Authentication failed)\b/i },
  { reason: 'Node.js heap OOM on Jenkins Agent', regex: /JavaScript heap out of memory|FATAL ERROR:.*Allocation failed/i },
  { reason: 'Jenkins Agent disk full', regex: /ENOSPC|No space left on device/i },
  { reason: 'Jenkins Remoting channel dropped', regex: /ChannelClosedException|Agent went offline during the build/i },
];

export function detectInfraFailure(log: string): string | null {
  for (const rule of INFRA_PATTERNS) {
    if (rule.regex.test(log)) return rule.reason;
  }
  return null;
}

/** 2. 根据 Stage 名称与日志特征识别失败阶段类型 */
export function inferStageType(stageName: string, log: string): FailureStageType {
  const name = stageName.toLowerCase();
  if (/snyk|security|vuln|sca/.test(name)) return 'SNYK';
  if (/test|ut|jest|vitest|unit/.test(name)) return 'UT';
  if (/type|tsc|typecheck/.test(name)) return 'TYPECHECK';
  if (/lint|eslint|check/.test(name)) return 'LINT';
  if (/build|bundle|vite|webpack/.test(name)) return 'BUILD';
  if (/deploy|release|cd|publish|helm|k8s/.test(name)) return 'RELEASE_CD';

  if (/error TS\d{4}:/.test(log)) return 'TYPECHECK';
  if (/FAIL\s+\S+\.(test|spec)\.[jt]sx?/.test(log)) return 'UT';
  if (/snyk\.io\/vuln\/|SNYK-JS-/.test(log)) return 'SNYK';
  if (/RollupError|ERROR in |Build failed with \d+ error/.test(log)) return 'BUILD';

  return 'UNKNOWN';
}

/** 3. 解析 TypeScript 错误 */
export function parseTypeScriptErrors(log: string): NormalizedError[] {
  const errors: NormalizedError[] = [];
  const regex = /^([^\s:(]+?\.[jt]sx?)(?:\((\d+),(\d+)\)|:(\d+):(\d+))\s*-?\s*error\s+(TS\d+):\s*(.+)$/gm;

  for (const match of log.matchAll(regex)) {
    errors.push({
      source: 'TYPECHECK',
      file: match[1],
      line: Number(match[2] ?? match[4]),
      column: Number(match[3] ?? match[5]),
      code: match[6],
      severity: 'error',
      message: match[7].trim(),
    });
    if (errors.length >= 25) break;
  }
  return errors;
}

/** 4. 解析 ESLint 错误（优先 JSON 报告，兜底文本日志） */
export function parseEslintErrors(
  log: string,
  jsonReport?: Array<{
    filePath: string;
    messages: Array<{ line?: number; column?: number; severity: number; ruleId?: string; message: string }>;
  }> | null
): NormalizedError[] {
  const errors: NormalizedError[] = [];

  if (jsonReport?.length) {
    for (const fileItem of jsonReport) {
      for (const msg of fileItem.messages) {
        if (msg.severity !== 2) continue;
        errors.push({
          source: 'LINT',
          file: fileItem.filePath,
          line: msg.line,
          column: msg.column,
          code: msg.ruleId ?? 'eslint',
          severity: 'error',
          message: msg.message,
        });
        if (errors.length >= 25) return errors;
      }
    }
    return errors;
  }

  let currentFile = '';
  for (const line of log.split('\n')) {
    const trimmed = line.trim();
    if (/^(\/|\.?\.?\/|src\/).*\.[jt]sx?$/.test(trimmed)) {
      currentFile = trimmed;
      continue;
    }
    const m = trimmed.match(/^(\d+):(\d+)\s+error\s+(.+?)\s{2,}(\S+)$/);
    if (m && currentFile) {
      errors.push({
        source: 'LINT',
        file: currentFile,
        line: Number(m[1]),
        column: Number(m[2]),
        code: m[4],
        severity: 'error',
        message: m[3].trim(),
      });
      if (errors.length >= 25) break;
    }
  }
  return errors;
}

/** 5. 解析单测失败（优先 Jenkins testReport，兜底 Jest/Vitest 文本日志） */
export function parseUnitTestErrors(
  log: string,
  jenkinsCases: JenkinsTestCase[]
): NormalizedError[] {
  if (jenkinsCases.length > 0) {
    return jenkinsCases.slice(0, 15).map((c) => ({
      source: 'UT',
      file: extractTestFileFromCase(c),
      code: c.name,
      severity: 'error',
      message: (c.errorDetails || 'Unit test assertion failed').slice(0, 500),
      stackSnippet: truncateLines(c.errorStackTrace ?? '', 20),
      metadata: { className: c.className, testName: c.name },
    }));
  }

  const errors: NormalizedError[] = [];
  const failRegex = /^\s*FAIL\s+([^\s]+\.(?:test|spec)\.[jt]sx?)(.*)$/gm;
  const matches = [...log.matchAll(failRegex)];

  for (let i = 0; i < matches.length && i < 10; i++) {
    const start = matches[i].index ?? 0;
    const end = matches[i + 1]?.index ?? Math.min(start + 2500, log.length);
    const block = log.slice(start, end);
    errors.push({
      source: 'UT',
      file: matches[i][1],
      severity: 'error',
      message: matches[i][2]?.trim() || 'Test suite failed',
      stackSnippet: truncateLines(block, 25),
    });
  }
  return errors;
}

/** 6. 解析 Snyk JSON 报告并自动判定是否涉及 Major 升级 */
interface SnykVuln {
  id: string;
  title: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  packageName: string;
  version: string;
  from?: string[];
  upgradePath?: Array<boolean | string>;
  isUpgradable?: boolean;
  isPatchable?: boolean;
}

interface SnykJsonReport {
  vulnerabilities?: SnykVuln[];
}

export function parseSnykErrors(
  log: string,
  rawReport: SnykJsonReport | SnykJsonReport[] | null
): { errors: NormalizedError[]; requiresMajorUpgrade: boolean } {
  const reports = rawReport ? (Array.isArray(rawReport) ? rawReport : [rawReport]) : [];
  const seen = new Set<string>();
  const errors: NormalizedError[] = [];
  let requiresMajorUpgrade = false;

  for (const rep of reports) {
    for (const v of rep.vulnerabilities ?? []) {
      const dedupKey = `${v.id}:${v.packageName}@${v.version}`;
      if (seen.has(dedupKey)) continue;
      seen.add(dedupKey);

      const directDep = v.from?.[1];
      const directUpgrade = typeof v.upgradePath?.[1] === 'string' ? v.upgradePath[1] : null;
      const isMajor = isMajorBump(directDep, directUpgrade);
      if (isMajor || !v.isUpgradable) {
        requiresMajorUpgrade = true;
      }

      errors.push({
        source: 'SNYK',
        file: 'package.json',
        code: v.id,
        severity: v.severity,
        message: `${v.title} in ${v.packageName}@${v.version}`,
        metadata: {
          packageName: v.packageName,
          currentVersion: v.version,
          dependencyPath: v.from,
          directUpgradeTarget: directUpgrade,
          isUpgradable: Boolean(v.isUpgradable),
          isMajorUpgrade: isMajor,
        },
      });
    }
  }

  if (errors.length === 0) {
    const vulnRegex = /✗\s+(.+?)\s+\[(Low|Medium|High|Critical) Severity\]\[(https?:\/\/\S+)\]/g;
    for (const m of log.matchAll(vulnRegex)) {
      errors.push({
        source: 'SNYK',
        file: 'package.json',
        code: m[3].split('/').pop(),
        severity: m[2].toLowerCase() as NormalizedError['severity'],
        message: m[1].trim(),
        metadata: { referenceUrl: m[3] },
      });
    }
    if (errors.length > 0) requiresMajorUpgrade = true;
  }

  return { errors: errors.slice(0, 20), requiresMajorUpgrade };
}

/** 7. 解析 Vite / Rollup / Webpack 构建错误 */
export function parseBuildErrors(log: string): NormalizedError[] {
  const errors: NormalizedError[] = [];
  const markers = /(?:ERROR in|RollupError:|Build failed|Module not found:|Could not resolve)[\s\S]{0,800}/g;

  for (const m of log.matchAll(markers)) {
    const snippet = truncateLines(m[0], 15);
    const fileMatch = snippet.match(/([a-zA-Z0-9_./-]+\.[jt]sx?)(?::(\d+):(\d+))?/);
    errors.push({
      source: 'BUILD',
      file: fileMatch?.[1],
      line: fileMatch?.[2] ? Number(fileMatch[2]) : undefined,
      column: fileMatch?.[3] ? Number(fileMatch[3]) : undefined,
      severity: 'error',
      message: snippet.split('\n')[0].trim(),
      stackSnippet: snippet,
    });
    if (errors.length >= 10) break;
  }
  return errors;
}

/** 8. 根据阶段与错误生成确定性本地复现与验收命令 */
export function buildVerificationPlan(
  stageType: FailureStageType,
  errors: NormalizedError[],
  pkgManager: 'pnpm' | 'npm' | 'yarn' = 'pnpm'
): VerificationPlan | null {
  const run = pkgManager === 'npm' ? 'npm run' : pkgManager;
  const uniqueFiles = [...new Set(errors.map((e) => e.file).filter(Boolean))] as string[];

  switch (stageType) {
    case 'TYPECHECK':
      return {
        reproCommand: `${pkgManager} exec tsc --noEmit`,
        regressionCommands: [`${run} build`],
      };
    case 'LINT':
      return {
        reproCommand: uniqueFiles.length
          ? `${pkgManager} exec eslint ${uniqueFiles.slice(0, 10).join(' ')}`
          : `${run} lint`,
        regressionCommands: [`${pkgManager} exec tsc --noEmit`],
      };
    case 'UT':
      return {
        reproCommand: uniqueFiles.length
          ? `${run} test -- --run ${uniqueFiles.slice(0, 5).join(' ')}`
          : `${run} test -- --run`,
        regressionCommands: [`${pkgManager} exec tsc --noEmit`, `${run} test -- --run`],
      };
    case 'SNYK':
      return {
        reproCommand: 'snyk test --severity-threshold=high',
        regressionCommands: [`${pkgManager} exec tsc --noEmit`, `${run} test -- --run`, `${run} build`],
      };
    case 'BUILD':
      return {
        reproCommand: `${run} build`,
        regressionCommands: [`${pkgManager} exec tsc --noEmit`],
      };
    default:
      return null;
  }
}

export function determineCategory(
  stageType: FailureStageType,
  infraReason: string | null,
  snykRequiresMajor: boolean
): FailureCategory {
  if (infraReason) return 'INFRA_ABORT';
  if (stageType === 'RELEASE_CD' || stageType === 'UNKNOWN') return 'ANALYZE_ONLY';
  if (stageType === 'SNYK' && snykRequiresMajor) return 'ANALYZE_ONLY';
  return 'CODE_FIXABLE';
}

function isMajorBump(currentSpec?: string, targetSpec?: string | null): boolean {
  if (!currentSpec || !targetSpec) return false;
  const curMajor = currentSpec.match(/@(\d+)\./)?.[1];
  const tgtMajor = targetSpec.match(/@(\d+)\./)?.[1];
  return Boolean(curMajor && tgtMajor && Number(tgtMajor) > Number(curMajor));
}

function extractTestFileFromCase(c: JenkinsTestCase): string | undefined {
  const fromStack = c.errorStackTrace?.match(/([a-zA-Z0-9_./-]+\.(?:test|spec)\.[jt]sx?)/)?.[1];
  if (fromStack) return fromStack;
  return /\.[jt]sx?$/.test(c.className) ? c.className : undefined;
}

export function truncateLines(text: string, maxLines: number): string {
  const lines = text.split('\n');
  if (lines.length <= maxLines) return text.trim();
  return [...lines.slice(0, maxLines), `... (${lines.length - maxLines} more lines truncated)`].join('\n');
}
