import { createHash } from 'node:crypto';
import { JenkinsClient } from './jenkins-client';
import {
  buildVerificationPlan,
  detectInfraFailure,
  determineCategory,
  inferStageType,
  parseBuildErrors,
  parseEslintErrors,
  parseSnykErrors,
  parseTypeScriptErrors,
  parseUnitTestErrors,
} from './parsers';
import {
  IncidentPacket,
  JenkinsClientConfig,
  NormalizedError,
  TriggerPRContext,
} from './types';

export interface ExtractIncidentOptions {
  jenkins: JenkinsClientConfig;
  triggerPr: TriggerPRContext;
  pkgManager?: 'pnpm' | 'npm' | 'yarn';
}

export async function extractJenkinsIncident(
  options: ExtractIncidentOptions
): Promise<IncidentPacket> {
  const client = new JenkinsClient(options.jenkins);
  const failedNode = await client.fetchFailedNode();

  const stageName = failedNode?.stageName ?? 'Unknown Stage';
  const stepName = failedNode?.stepName;
  const rawLog = failedNode?.cleanedLog || (await client.fetchConsoleTail());

  const infraReason = detectInfraFailure(rawLog);
  const stageType = inferStageType(stageName, rawLog);

  let errors: NormalizedError[] = [];
  let snykRequiresMajor = false;

  if (!infraReason) {
    switch (stageType) {
      case 'UT': {
        const cases = await client.fetchFailedTestCases();
        errors = parseUnitTestErrors(rawLog, cases);
        break;
      }
      case 'SNYK': {
        const snykPath = options.jenkins.artifactPaths?.snykJson ?? 'snyk-report.json';
        const snykReport = await client.fetchArtifactJson<any>(snykPath);
        const parsed = parseSnykErrors(rawLog, snykReport);
        errors = parsed.errors;
        snykRequiresMajor = parsed.requiresMajorUpgrade;
        break;
      }
      case 'TYPECHECK': {
        errors = parseTypeScriptErrors(rawLog);
        break;
      }
      case 'LINT': {
        const eslintPath = options.jenkins.artifactPaths?.eslintJson ?? 'eslint-report.json';
        const eslintReport = await client.fetchArtifactJson<any>(eslintPath);
        errors = parseEslintErrors(rawLog, eslintReport);
        break;
      }
      case 'BUILD': {
        errors = parseBuildErrors(rawLog);
        break;
      }
      default:
        break;
    }
  }

  const category = determineCategory(stageType, infraReason, snykRequiresMajor);
  const verification =
    category === 'CODE_FIXABLE'
      ? buildVerificationPlan(stageType, errors, options.pkgManager ?? 'pnpm')
      : null;

  const fingerprintSeed = [
    options.triggerPr.targetBranch,
    stageType,
    ...errors.slice(0, 5).map((e) => `${e.file ?? ''}:${e.code ?? e.message.slice(0, 40)}`),
  ].join('|');

  const fingerprint = createHash('sha256').update(fingerprintSeed).digest('hex').slice(0, 12);
  const buildSegment = options.jenkins.buildUrl.replace(/\/+$/, '').split('/').slice(-2).join('-');

  return {
    schemaVersion: '1.0',
    incidentId: `${buildSegment}-${fingerprint.slice(0, 6)}`,
    fingerprint,
    generatedAt: new Date().toISOString(),
    jenkinsBuildUrl: options.jenkins.buildUrl,
    failedStageName: stageName,
    failedStepName: stepName,
    stageType,
    category,
    abortReason: infraReason ?? undefined,
    triggerPr: options.triggerPr,
    errors,
    rawLogExcerpt: rawLog.slice(-4000),
    verification,
  };
}
