#!/usr/bin/env node
/**
 * Zero-dependency Node.js 22+ script to fetch open issues from a Snyk project URL
 * via the Snyk REST API using SNYK_TOKEN from the environment.
 *
 * Usage:
 *   SNYK_TOKEN=... node fetch-snyk.mjs "<SNYK_PROJECT_URL>" [options]
 *
 * Options:
 *   --severity <list>     Comma-separated severities (default: high,critical; use "all" for all)
 *   --api-base <url>      Override REST API base URL (e.g. https://api.eu.snyk.io/rest)
 *   --org-id <uuid>       Skip /rest/orgs lookup if org UUID is already known
 *   --version <date>      Snyk REST API version (default: env SNYK_API_VERSION or 2025-11-05)
 *   --include-ignored     Include ignored issues (default: false)
 *   --limit <n>           Page size per API call (default: 100)
 *   --help                Show usage
 */

import { pathToFileURL } from "node:url";

const DEFAULT_API_VERSION = process.env.SNYK_API_VERSION || "2025-11-05";
const SEVERITY_ORDER = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };

export function parseSnykProjectUrl(rawUrl, apiBaseOverride) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`Invalid Snyk URL: ${rawUrl}`);
  }

  const match = parsed.pathname.match(/\/org\/([^/]+)\/project\/([0-9a-fA-F-]{36}|[^/?#]+)/);
  if (!match) {
    throw new Error(
      `Unsupported Snyk URL path "${parsed.pathname}". Expected /org/<org-slug>/project/<project-id>.`
    );
  }

  const orgSlug = decodeURIComponent(match[1]);
  const projectId = decodeURIComponent(match[2]);

  let apiBase = apiBaseOverride;
  if (!apiBase) {
    const apiHost = parsed.hostname.startsWith("app.")
      ? `api.${parsed.hostname.slice(4)}`
      : parsed.hostname;
    apiBase = `${parsed.protocol}//${apiHost}/rest`;
  }
  apiBase = apiBase.replace(/\/+$/, "");

  return { orgSlug, projectId, apiBase, sourceUrl: rawUrl };
}

export function resolveNextPageUrl(apiBase, nextLink) {
  if (!nextLink) return null;
  if (/^https?:\/\//i.test(nextLink)) return nextLink;
  const origin = new URL(apiBase).origin;
  if (nextLink.startsWith("/rest/")) {
    return `${origin}${nextLink}`;
  }
  if (nextLink.startsWith("/")) {
    return `${apiBase}${nextLink}`;
  }
  return `${apiBase}/${nextLink}`;
}

export function normalizeSnykIssue(item) {
  const attrs = item?.attributes ?? {};
  const coordinates = Array.isArray(attrs.coordinates) ? attrs.coordinates : [];

  const packages = [];
  const remedies = [];
  const seenPkgs = new Set();

  for (const coord of coordinates) {
    const reps = Array.isArray(coord?.representations) ? coord.representations : [];
    for (const rep of reps) {
      if (rep?.dependency?.package_name) {
        const key = `${rep.dependency.package_name}@${rep.dependency.package_version ?? ""}`;
        if (!seenPkgs.has(key)) {
          seenPkgs.add(key);
          packages.push({
            name: rep.dependency.package_name,
            version: rep.dependency.package_version ?? null,
            resourcePath: rep.resource_path ?? null,
          });
        }
      }
    }
    const coordRemedies = Array.isArray(coord?.remedies) ? coord.remedies : [];
    for (const remedy of coordRemedies) {
      remedies.push({
        type: remedy?.type ?? null,
        description: remedy?.description ?? null,
        upgradePackage: remedy?.details?.upgrade_package ?? null,
      });
    }
  }

  const problems = (Array.isArray(attrs.problems) ? attrs.problems : []).map((p) => ({
    id: p?.id ?? null,
    source: p?.source ?? null,
    url: p?.url ?? null,
  }));

  return {
    id: item?.id ?? null,
    key: attrs.key ?? null,
    title: attrs.title ?? "",
    type: attrs.type ?? null,
    severity: attrs.effective_severity_level ?? null,
    status: attrs.status ?? null,
    ignored: Boolean(attrs.ignored),
    createdAt: attrs.created_at ?? null,
    problems,
    packages,
    remedies,
  };
}

async function snykGetJson(url, token, fetchImpl = fetch) {
  const res = await fetchImpl(url, {
    method: "GET",
    headers: {
      Authorization: `token ${token}`,
      Accept: "application/vnd.api+json",
    },
  });

  if (!res.ok) {
    const snippet = (await res.text()).slice(0, 400);
    throw new Error(`Snyk API request failed (${res.status} ${res.statusText}): ${snippet}`);
  }
  return res.json();
}

export async function lookupOrgId({ apiBase, orgSlug, apiVersion, token, fetchImpl = fetch }) {
  let url = `${apiBase}/orgs?version=${encodeURIComponent(apiVersion)}&limit=100`;
  for (let page = 0; page < 20 && url; page += 1) {
    const body = await snykGetJson(url, token, fetchImpl);
    const orgs = Array.isArray(body?.data) ? body.data : [];
    const found = orgs.find(
      (org) => org?.attributes?.slug === orgSlug || org?.id === orgSlug
    );
    if (found?.id) return found.id;
    url = resolveNextPageUrl(apiBase, body?.links?.next);
  }
  throw new Error(
    `Organization slug "${orgSlug}" was not found under ${apiBase}/orgs. Pass --org-id <uuid> if needed.`
  );
}

export async function fetchProjectIssues({
  apiBase,
  orgId,
  projectId,
  apiVersion,
  severities,
  includeIgnored = false,
  limit = 100,
  token,
  fetchImpl = fetch,
}) {
  const params = new URLSearchParams({
    version: apiVersion,
    "scan_item.type": "project",
    "scan_item.id": projectId,
    status: "open",
    limit: String(limit),
  });
  if (severities && severities.length > 0 && !severities.includes("all")) {
    params.set("effective_severity_level", severities.join(","));
  }
  if (!includeIgnored) {
    params.set("ignored", "false");
  }

  let url = `${apiBase}/orgs/${encodeURIComponent(orgId)}/issues?${params.toString()}`;
  const issues = [];

  for (let page = 0; page < 50 && url; page += 1) {
    const body = await snykGetJson(url, token, fetchImpl);
    const items = Array.isArray(body?.data) ? body.data : [];
    for (const item of items) {
      const normalized = normalizeSnykIssue(item);
      if (!includeIgnored && normalized.ignored) continue;
      if (
        severities &&
        severities.length > 0 &&
        !severities.includes("all") &&
        normalized.severity &&
        !severities.includes(normalized.severity.toLowerCase())
      ) {
        continue;
      }
      issues.push(normalized);
    }
    url = resolveNextPageUrl(apiBase, body?.links?.next);
  }

  issues.sort((a, b) => {
    const sa = SEVERITY_ORDER[a.severity?.toLowerCase()] ?? 99;
    const sb = SEVERITY_ORDER[b.severity?.toLowerCase()] ?? 99;
    if (sa !== sb) return sa - sb;
    return a.title.localeCompare(b.title);
  });

  return issues;
}

export function parseCliArgs(argv) {
  const opts = {
    url: null,
    severity: "high,critical",
    apiBase: process.env.SNYK_API_BASE || null,
    orgId: process.env.SNYK_ORG_ID || null,
    version: DEFAULT_API_VERSION,
    includeIgnored: false,
    limit: 100,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      opts.help = true;
    } else if (arg === "--include-ignored") {
      opts.includeIgnored = true;
    } else if (arg === "--severity") {
      opts.severity = argv[++i];
    } else if (arg === "--api-base") {
      opts.apiBase = argv[++i];
    } else if (arg === "--org-id") {
      opts.orgId = argv[++i];
    } else if (arg === "--version") {
      opts.version = argv[++i];
    } else if (arg === "--limit") {
      opts.limit = Number(argv[++i]);
    } else if (!arg.startsWith("-") && !opts.url) {
      opts.url = arg;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return opts;
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  if (opts.help || !opts.url) {
    console.error(
      "Usage: SNYK_TOKEN=... node fetch-snyk.mjs <SNYK_PROJECT_URL> [--severity high,critical|all] [--api-base <url>] [--org-id <uuid>] [--version <date>] [--include-ignored]"
    );
    process.exit(opts.help ? 0 : 1);
  }

  const token = process.env.SNYK_TOKEN;
  if (!token) {
    console.error("Error: SNYK_TOKEN environment variable is not set.");
    process.exit(1);
  }

  const target = parseSnykProjectUrl(opts.url, opts.apiBase);
  const orgId =
    opts.orgId ||
    (await lookupOrgId({
      apiBase: target.apiBase,
      orgSlug: target.orgSlug,
      apiVersion: opts.version,
      token,
    }));

  const severities = opts.severity
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  const issues = await fetchProjectIssues({
    apiBase: target.apiBase,
    orgId,
    projectId: target.projectId,
    apiVersion: opts.version,
    severities,
    includeIgnored: opts.includeIgnored,
    limit: opts.limit,
    token,
  });

  const output = {
    sourceUrl: target.sourceUrl,
    apiBase: target.apiBase,
    orgSlug: target.orgSlug,
    orgId,
    projectId: target.projectId,
    apiVersion: opts.version,
    severityFilter: severities,
    totalIssues: issues.length,
    issues,
  };

  console.log(JSON.stringify(output, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  });
}
