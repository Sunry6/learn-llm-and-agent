import { IncidentPacket } from './types';

export interface DispatchConfig {
  owner: string;
  repo: string;
  /** 需要目标仓库 actions:write 权限 */
  githubToken: string;
  workflowFile?: string; // 默认 ai-autofix.yml
  maxAttempts?: number;
}

/**
 * 将 extractJenkinsIncident() 产出的标准错误包派发给 GitHub Actions 的 AI AutoFix Harness
 * 注意：workflow_dispatch 单字段 inputs 上限为 65KB，此处自动检查并在必要时进一步裁剪 diffSummary
 */
export async function dispatchToAutoFixWorkflow(
  packet: IncidentPacket,
  config: DispatchConfig
): Promise<{ dispatched: boolean; reason?: string }> {
  if (packet.category === 'INFRA_ABORT') {
    return { dispatched: false, reason: `Aborted due to infra failure: ${packet.abortReason}` };
  }

  if (
    packet.triggerPr.targetBranch.startsWith('fix/ai-') ||
    packet.triggerPr.targetBranch.startsWith('copilot/')
  ) {
    return { dispatched: false, reason: 'Skip AI branch to avoid recursion' };
  }

  const safePacket: IncidentPacket = structuredClone(packet);
  let serialized = JSON.stringify(safePacket);

  // 保底控制 payload < 55KB，避免触发 GitHub API 65KB 限制
  if (Buffer.byteLength(serialized, 'utf8') > 55_000 && safePacket.triggerPr.diffSummary) {
    safePacket.triggerPr.diffSummary =
      safePacket.triggerPr.diffSummary.slice(0, 6000) + '\n...(diff truncated for dispatch)...';
    serialized = JSON.stringify(safePacket);
  }

  const workflow = config.workflowFile ?? 'ai-autofix.yml';
  const url = `https://api.github.com/repos/${config.owner}/${config.repo}/actions/workflows/${workflow}/dispatches`;

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.githubToken}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      ref: safePacket.triggerPr.targetBranch,
      inputs: {
        incident_json: serialized,
        max_attempts: String(config.maxAttempts ?? 3),
      },
    }),
  });

  if (!res.ok) {
    const errBody = await res.text();
    throw new Error(`Failed to dispatch ${workflow}: ${res.status} ${errBody}`);
  }

  return { dispatched: true };
}
