#!/usr/bin/env node
/**
 * Zero-dependency Node.js 22+ script to create a GitHub Pull Request via REST API
 * without requiring the `gh` CLI. Supports both github.com and GitHub Enterprise Server (GHES).
 *
 * Usage:
 *   GITHUB_TOKEN=... node create-pr.mjs --base <release-branch> --title "<title>" --body-file <path>
 *
 * Options:
 *   --base <branch>       Target base branch (required)
 *   --head <branch>       Source branch (default: current git branch)
 *   --title <text>        PR title (required)
 *   --body <text>         PR description text
 *   --body-file <path>    Read PR description from file
 *   --remote <name>       Git remote name (default: origin)
 *   --api-base <url>      Override GitHub API base URL (default: auto-detected from remote or GITHUB_API_URL)
 *   --draft               Create as draft PR
 *   --dry-run             Print payload and target endpoint without calling GitHub API
 *   --help                Show usage
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { pathToFileURL } from "node:url";

const PROTECTED_HEAD_BRANCHES = new Set(["main", "master", "HEAD"]);

export function parseGitRemoteUrl(remoteUrl, apiBaseOverride) {
  const trimmed = remoteUrl.trim();
  let host;
  let pathPart;

  const scpMatch = trimmed.match(/^[^@]+@([^:]+):(.+)$/);
  if (scpMatch) {
    host = scpMatch[1];
    pathPart = scpMatch[2];
  } else {
    let parsed;
    try {
      parsed = new URL(trimmed);
    } catch {
      throw new Error(`Unsupported git remote URL: ${remoteUrl}`);
    }
    host = parsed.hostname;
    pathPart = parsed.pathname.replace(/^\/+/, "");
  }

  pathPart = pathPart.replace(/\.git$/i, "").replace(/\/+$/, "");
  const segments = pathPart.split("/").filter(Boolean);
  if (segments.length < 2) {
    throw new Error(`Could not extract owner/repo from git remote URL: ${remoteUrl}`);
  }

  const owner = segments[segments.length - 2];
  const repo = segments[segments.length - 1];

  let apiBase = apiBaseOverride;
  if (!apiBase) {
    apiBase =
      host.toLowerCase() === "github.com"
        ? "https://api.github.com"
        : `https://${host}/api/v3`;
  }
  apiBase = apiBase.replace(/\/+$/, "");

  return { host, owner, repo, apiBase };
}

export function validateBranches(head, base) {
  if (!base) {
    throw new Error("Missing required --base <branch>.");
  }
  if (!head || PROTECTED_HEAD_BRANCHES.has(head)) {
    throw new Error(
      `Refusing to open a PR from "${head || "(empty)"}". Switch to a dedicated fix branch first.`
    );
  }
  if (head === base) {
    throw new Error(`Head branch "${head}" must differ from base branch "${base}".`);
  }
}

export function parseCliArgs(argv) {
  const opts = {
    base: null,
    head: null,
    title: null,
    body: "",
    bodyFile: null,
    remote: "origin",
    apiBase: process.env.GITHUB_API_URL || null,
    draft: false,
    dryRun: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      opts.help = true;
    } else if (arg === "--base") {
      opts.base = argv[++i];
    } else if (arg === "--head") {
      opts.head = argv[++i];
    } else if (arg === "--title") {
      opts.title = argv[++i];
    } else if (arg === "--body") {
      opts.body = argv[++i];
    } else if (arg === "--body-file") {
      opts.bodyFile = argv[++i];
    } else if (arg === "--remote") {
      opts.remote = argv[++i];
    } else if (arg === "--api-base") {
      opts.apiBase = argv[++i];
    } else if (arg === "--draft") {
      opts.draft = true;
    } else if (arg === "--dry-run") {
      opts.dryRun = true;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return opts;
}

function runGit(args) {
  return execFileSync("git", ["-c", "core.fsmonitor=false", ...args], {
    encoding: "utf8",
  }).trim();
}

export async function createPullRequest({
  apiBase,
  owner,
  repo,
  token,
  payload,
  fetchImpl = fetch,
}) {
  const endpoint = `${apiBase}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls`;
  const res = await fetchImpl(endpoint, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const snippet = (await res.text()).slice(0, 500);
    throw new Error(`GitHub PR creation failed (${res.status} ${res.statusText}): ${snippet}`);
  }

  const data = await res.json();
  return {
    number: data.number,
    url: data.html_url,
    state: data.state,
    draft: Boolean(data.draft),
    head: data.head?.ref ?? payload.head,
    base: data.base?.ref ?? payload.base,
  };
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  if (opts.help || !opts.base || !opts.title) {
    console.error(
      'Usage: GITHUB_TOKEN=... node create-pr.mjs --base <branch> --title "<title>" [--body-file <path> | --body "<text>"] [--head <branch>] [--remote origin] [--api-base <url>] [--draft] [--dry-run]'
    );
    process.exit(opts.help ? 0 : 1);
  }

  const head = opts.head || runGit(["rev-parse", "--abbrev-ref", "HEAD"]);
  validateBranches(head, opts.base);

  const remoteUrl = runGit(["remote", "get-url", opts.remote]);
  const repoInfo = parseGitRemoteUrl(remoteUrl, opts.apiBase);

  const body = opts.bodyFile ? fs.readFileSync(opts.bodyFile, "utf8") : opts.body;
  const payload = {
    title: opts.title,
    head,
    base: opts.base,
    body,
    draft: opts.draft,
  };

  if (opts.dryRun) {
    console.log(
      JSON.stringify(
        {
          dryRun: true,
          endpoint: `${repoInfo.apiBase}/repos/${repoInfo.owner}/${repoInfo.repo}/pulls`,
          payload,
        },
        null,
        2
      )
    );
    return;
  }

  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
  if (!token) {
    console.error("Error: GITHUB_TOKEN (or GH_TOKEN) environment variable is not set.");
    process.exit(1);
  }

  const pr = await createPullRequest({
    apiBase: repoInfo.apiBase,
    owner: repoInfo.owner,
    repo: repoInfo.repo,
    token,
    payload,
  });

  console.log(JSON.stringify(pr, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  });
}
