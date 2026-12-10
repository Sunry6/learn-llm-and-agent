import { JenkinsClientConfig } from './types';

interface WfapiStage {
  id: string;
  name: string;
  status: string;
}

interface WfapiRun {
  id: string;
  name: string;
  status: string;
  stages: WfapiStage[];
}

interface WfapiNodeDetail {
  id: string;
  name: string;
  status: string;
  stageFlowNodes?: Array<{
    id: string;
    name: string;
    status: string;
    parameterDescription?: string;
  }>;
}

interface WfapiLogResponse {
  nodeId: string;
  nodeStatus: string;
  text: string;
  hasMore?: boolean;
}

export interface JenkinsTestCase {
  className: string;
  name: string;
  status: string;
  errorDetails?: string;
  errorStackTrace?: string;
}

export interface FailedNodeResult {
  stageId: string;
  stageName: string;
  stepId: string;
  stepName: string;
  cleanedLog: string;
}

export class JenkinsClient {
  private readonly baseUrl: string;
  private readonly authHeader: string;
  private readonly timeoutMs: number;

  constructor(private readonly config: JenkinsClientConfig) {
    this.baseUrl = config.buildUrl.replace(/\/+$/, '');
    this.authHeader =
      'Basic ' + Buffer.from(`${config.username}:${config.apiToken}`).toString('base64');
    this.timeoutMs = config.timeoutMs ?? 15_000;
  }

  private async request<T>(path: string, asText = false): Promise<T | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const res = await fetch(`${this.baseUrl}${path}`, {
        headers: {
          Authorization: this.authHeader,
          Accept: asText ? 'text/plain' : 'application/json',
        },
        signal: controller.signal,
      });

      if (res.status === 404) return null;
      if (!res.ok) {
        throw new Error(`Jenkins API ${path} failed: ${res.status} ${res.statusText}`);
      }
      return (asText ? await res.text() : await res.json()) as T;
    } finally {
      clearTimeout(timer);
    }
  }

  /** 定位第一个 FAILED/UNSTABLE 的 Stage 及具体报错 Step，并拉取该 Step 日志 */
  async fetchFailedNode(): Promise<FailedNodeResult | null> {
    const run = await this.request<WfapiRun>('/wfapi/describe');
    if (!run?.stages?.length) return null;

    const failedStage =
      run.stages.find((s) => s.status === 'FAILED') ??
      run.stages.find((s) => s.status === 'UNSTABLE');

    if (!failedStage) return null;

    const detail = await this.request<WfapiNodeDetail>(
      `/execution/node/${failedStage.id}/wfapi/describe`
    );

    const failedStep =
      detail?.stageFlowNodes?.find((n) => n.status === 'FAILED') ??
      detail?.stageFlowNodes?.find((n) => n.status === 'UNSTABLE');

    const targetNodeId = failedStep?.id ?? failedStage.id;
    const logRes = await this.request<WfapiLogResponse>(
      `/execution/node/${targetNodeId}/wfapi/log`
    );

    return {
      stageId: failedStage.id,
      stageName: failedStage.name,
      stepId: targetNodeId,
      stepName: failedStep?.parameterDescription || failedStep?.name || failedStage.name,
      cleanedLog: cleanJenkinsLog(logRes?.text ?? ''),
    };
  }

  /** 优先通过 Jenkins JUnit 插件接口拉取结构化失败单测 */
  async fetchFailedTestCases(): Promise<JenkinsTestCase[]> {
    const report = await this.request<{
      suites?: Array<{ cases?: JenkinsTestCase[] }>;
    }>('/testReport/api/json?tree=suites[cases[className,name,status,errorDetails,errorStackTrace]]');

    if (!report?.suites) return [];

    const failed: JenkinsTestCase[] = [];
    for (const suite of report.suites) {
      for (const c of suite.cases ?? []) {
        if (c.status === 'FAILED' || c.status === 'REGRESSION') {
          failed.push(c);
        }
      }
    }
    return failed;
  }

  /** 拉取归档的 JSON 报告（如 Snyk JSON / ESLint JSON） */
  async fetchArtifactJson<T>(relativePath: string): Promise<T | null> {
    const cleanPath = relativePath.replace(/^\/+/, '');
    return this.request<T>(`/artifact/${cleanPath}`);
  }

  /** 当 wfapi 不可用时的兜底：仅截取 consoleText 尾部 */
  async fetchConsoleTail(maxChars = 12_000): Promise<string> {
    const raw = (await this.request<string>('/consoleText', true)) ?? '';
    const cleaned = cleanJenkinsLog(raw);
    return cleaned.length > maxChars ? cleaned.slice(-maxChars) : cleaned;
  }
}

/** 去除 wfapi/log 中的 HTML 标签、实体编码与 ANSI 颜色控制符 */
export function cleanJenkinsLog(raw: string): string {
  return raw
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    // eslint-disable-next-line no-control-regex
    .replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, '')
    .replace(/\r\n/g, '\n')
    .trim();
}
