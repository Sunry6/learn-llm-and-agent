export type FailureCategory =
  | 'CODE_FIXABLE'  // TS/Lint/UT/Minor Snyk/打包路径错误 -> 可直接触发 AI 自动修复
  | 'ANALYZE_ONLY'  // Major 依赖升级 / CD 配置异常 -> 仅让 AI 输出影响分析报告，不自动改代码
  | 'INFRA_ABORT';  // 网络抖动 / OOM / 凭证失效 -> 直接熔断，走重试或人工告警，不调 AI

export type FailureStageType =
  | 'UT'
  | 'SNYK'
  | 'TYPECHECK'
  | 'LINT'
  | 'BUILD'
  | 'RELEASE_CD'
  | 'UNKNOWN';

export interface JenkinsClientConfig {
  /** 完整的 Build URL，兼容 Multibranch，如 https://jenkins.internal/job/web/job/main/142 */
  buildUrl: string;
  username: string;
  apiToken: string;
  /** 可选：归档在 Jenkins Artifact 中的报告相对路径 */
  artifactPaths?: {
    snykJson?: string;   // 默认 "snyk-report.json"
    eslintJson?: string; // 默认 "eslint-report.json"
  };
  timeoutMs?: number;
}

export interface TriggerPRContext {
  number?: number;
  title?: string;
  targetBranch: string;
  mergeCommit: string;
  changedFiles: string[];
  /** 截断后的 git diff，建议控制在 6KB-10KB 以内 */
  diffSummary?: string;
}

export interface NormalizedError {
  source: FailureStageType;
  file?: string;
  line?: number;
  column?: number;
  code?: string;       // 如 TS2322 / react-hooks/exhaustive-deps / SNYK-JS-xxx
  severity?: 'low' | 'medium' | 'high' | 'critical' | 'error';
  message: string;
  stackSnippet?: string;
  metadata?: Record<string, unknown>;
}

export interface VerificationPlan {
  reproCommand: string;
  regressionCommands: string[];
}

export interface IncidentPacket {
  schemaVersion: '1.0';
  incidentId: string;
  /** 用于查重，避免同一报错反复创建 PR / Issue */
  fingerprint: string;
  generatedAt: string;
  jenkinsBuildUrl: string;
  failedStageName: string;
  failedStepName?: string;
  stageType: FailureStageType;
  category: FailureCategory;
  abortReason?: string;
  triggerPr: TriggerPRContext;
  errors: NormalizedError[];
  /** 清洗并截断后的失败节点关键日志，供 AI 补充上下文 */
  rawLogExcerpt: string;
  verification: VerificationPlan | null;
}
