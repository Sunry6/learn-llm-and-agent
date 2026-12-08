import assert from "node:assert/strict";
import test from "node:test";
import {
  fetchProjectIssues,
  lookupOrgId,
  normalizeSnykIssue,
  parseSnykProjectUrl,
  resolveNextPageUrl,
} from "./fetch-snyk.mjs";
import {
  compareSemver,
  parseExpectArg,
  verifyLockfileObject,
} from "./verify-lockfile.mjs";
import {
  createPullRequest,
  parseGitRemoteUrl,
  validateBranches,
} from "./create-pr.mjs";

test("parseSnykProjectUrl handles US, EU, history paths, and custom apiBase", () => {
  const us = parseSnykProjectUrl(
    "https://app.snyk.io/org/insurance-fe/project/11111111-2222-3333-4444-555555555555?tab=issues"
  );
  assert.equal(us.orgSlug, "insurance-fe");
  assert.equal(us.projectId, "11111111-2222-3333-4444-555555555555");
  assert.equal(us.apiBase, "https://api.snyk.io/rest");

  const eu = parseSnykProjectUrl(
    "https://app.eu.snyk.io/org/team-a/project/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee/history/999"
  );
  assert.equal(eu.apiBase, "https://api.eu.snyk.io/rest");

  const custom = parseSnykProjectUrl(
    "https://snyk.corp.local/org/my-org/project/proj-123",
    "https://api.snyk.corp.local/rest/"
  );
  assert.equal(custom.apiBase, "https://api.snyk.corp.local/rest");
});

test("resolveNextPageUrl resolves relative and absolute pagination links", () => {
  assert.equal(
    resolveNextPageUrl("https://api.snyk.io/rest", "/rest/orgs/1/issues?starting_after=abc"),
    "https://api.snyk.io/rest/orgs/1/issues?starting_after=abc"
  );
  assert.equal(
    resolveNextPageUrl("https://api.snyk.io/rest", "/orgs/1/issues?starting_after=abc"),
    "https://api.snyk.io/rest/orgs/1/issues?starting_after=abc"
  );
  assert.equal(
    resolveNextPageUrl("https://api.snyk.io/rest", "https://api.snyk.io/rest/orgs/1/issues?page=2"),
    "https://api.snyk.io/rest/orgs/1/issues?page=2"
  );
});

test("lookupOrgId and fetchProjectIssues paginate and normalize Snyk JSON:API payloads", async () => {
  const mockResponses = new Map([
    [
      "https://api.snyk.io/rest/orgs?version=2025-11-05&limit=100",
      {
        data: [{ id: "org-uuid-1", attributes: { slug: "other-org" } }],
        links: { next: "/rest/orgs?version=2025-11-05&limit=100&starting_after=p2" },
      },
    ],
    [
      "https://api.snyk.io/rest/orgs?version=2025-11-05&limit=100&starting_after=p2",
      {
        data: [{ id: "org-uuid-2", attributes: { slug: "insurance-fe" } }],
      },
    ],
  ]);

  const mockFetch = async (url, init) => {
    assert.equal(init.headers.Authorization, "token secret-test-token");
    if (mockResponses.has(url)) {
      return { ok: true, json: async () => mockResponses.get(url) };
    }
    if (url.includes("/orgs/org-uuid-2/issues")) {
      return {
        ok: true,
        json: async () => ({
          data: [
            {
              id: "issue-2",
              attributes: {
                key: "SNYK-JS-AXIOS-1",
                title: "Server-Side Request Forgery",
                type: "package_vulnerability",
                effective_severity_level: "high",
                status: "open",
                ignored: false,
                problems: [{ id: "CVE-2025-0001", source: "CVE" }],
                coordinates: [
                  {
                    representations: [
                      {
                        dependency: { package_name: "axios", package_version: "1.6.0" },
                        resource_path: "[,1.7.4)",
                      },
                    ],
                    remedies: [
                      {
                        type: "indeterminate",
                        description: "Upgrade axios to 1.7.4",
                        details: { upgrade_package: "axios@1.7.4" },
                      },
                    ],
                  },
                ],
              },
            },
            {
              id: "issue-ignored",
              attributes: {
                title: "Ignored Critical",
                effective_severity_level: "critical",
                status: "open",
                ignored: true,
              },
            },
            {
              id: "issue-1",
              attributes: {
                key: "SNYK-JS-LODASH-1",
                title: "Prototype Pollution",
                type: "package_vulnerability",
                effective_severity_level: "critical",
                status: "open",
                ignored: false,
                coordinates: [
                  {
                    representations: [
                      { dependency: { package_name: "lodash", package_version: "4.17.20" } },
                    ],
                  },
                ],
              },
            },
          ],
        }),
      };
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const orgId = await lookupOrgId({
    apiBase: "https://api.snyk.io/rest",
    orgSlug: "insurance-fe",
    apiVersion: "2025-11-05",
    token: "secret-test-token",
    fetchImpl: mockFetch,
  });
  assert.equal(orgId, "org-uuid-2");

  const issues = await fetchProjectIssues({
    apiBase: "https://api.snyk.io/rest",
    orgId,
    projectId: "proj-1",
    apiVersion: "2025-11-05",
    severities: ["high", "critical"],
    token: "secret-test-token",
    fetchImpl: mockFetch,
  });

  assert.equal(issues.length, 2);
  assert.equal(issues[0].severity, "critical");
  assert.equal(issues[0].packages[0].name, "lodash");
  assert.equal(issues[1].severity, "high");
  assert.equal(issues[1].remedies[0].upgradePackage, "axios@1.7.4");

  const emptyNorm = normalizeSnykIssue({ id: "x", attributes: {} });
  assert.equal(emptyNorm.id, "x");
  assert.deepEqual(emptyNorm.packages, []);
});

test("verifyLockfileObject detects nested vulnerable transitive copies and removed packages", () => {
  assert.equal(compareSemver("1.7.4", "1.7.4-rc.1"), 1);
  assert.equal(compareSemver("1.7.3", "1.7.4"), -1);
  assert.deepEqual(parseExpectArg("@babel/traverse=7.23.2"), {
    name: "@babel/traverse",
    minVersion: "7.23.2",
  });

  const lockfile = {
    lockfileVersion: 3,
    packages: {
      "": { name: "micro-app", version: "1.0.0" },
      "node_modules/axios": { version: "1.7.4" },
      "node_modules/legacy-sdk/node_modules/axios": { version: "1.6.2" },
      "node_modules/@babel/traverse": { version: "7.24.0" },
    },
  };

  const failReport = verifyLockfileObject(lockfile, [
    { name: "axios", minVersion: "1.7.4" },
    { name: "@babel/traverse", minVersion: "7.23.2" },
    { name: "removed-pkg", minVersion: "2.0.0" },
  ]);

  assert.equal(failReport.ok, false);
  assert.equal(failReport.results[0].status, "vulnerable_copy_found");
  assert.equal(failReport.results[0].failingCopies.length, 1);
  assert.equal(
    failReport.results[0].failingCopies[0].path,
    "node_modules/legacy-sdk/node_modules/axios"
  );
  assert.equal(failReport.results[1].status, "pass");
  assert.equal(failReport.results[2].status, "removed_from_lockfile");
  assert.equal(failReport.results[2].ok, true);

  const strictMissing = verifyLockfileObject(
    lockfile,
    [{ name: "removed-pkg", minVersion: "2.0.0" }],
    { requirePresent: true }
  );
  assert.equal(strictMissing.ok, false);
  assert.equal(strictMissing.results[0].status, "missing");
});

test("parseGitRemoteUrl, validateBranches, and createPullRequest handle github.com and GHES", async () => {
  const ghSsh = parseGitRemoteUrl("git@github.com:org-x/react-child.git");
  assert.deepEqual(ghSsh, {
    host: "github.com",
    owner: "org-x",
    repo: "react-child",
    apiBase: "https://api.github.com",
  });

  const ghesHttps = parseGitRemoteUrl("https://git.corp.internal/insurance/uw-mfe.git");
  assert.deepEqual(ghesHttps, {
    host: "git.corp.internal",
    owner: "insurance",
    repo: "uw-mfe",
    apiBase: "https://git.corp.internal/api/v3",
  });

  assert.throws(() => validateBranches("main", "release/1.2"));
  assert.throws(() => validateBranches("release/1.2", "release/1.2"));
  assert.doesNotThrow(() => validateBranches("fix/snyk-axios", "release/1.2"));

  let calledUrl = null;
  const pr = await createPullRequest({
    apiBase: ghesHttps.apiBase,
    owner: ghesHttps.owner,
    repo: ghesHttps.repo,
    token: "gh-secret",
    payload: {
      title: "fix(security): bump axios",
      head: "fix/snyk-axios",
      base: "release/1.2",
      body: "Details",
      draft: false,
    },
    fetchImpl: async (url, init) => {
      calledUrl = url;
      assert.equal(init.method, "POST");
      assert.equal(init.headers.Authorization, "Bearer gh-secret");
      return {
        ok: true,
        json: async () => ({
          number: 88,
          html_url: "https://git.corp.internal/insurance/uw-mfe/pull/88",
          state: "open",
          draft: false,
          head: { ref: "fix/snyk-axios" },
          base: { ref: "release/1.2" },
        }),
      };
    },
  });

  assert.equal(calledUrl, "https://git.corp.internal/api/v3/repos/insurance/uw-mfe/pulls");
  assert.equal(pr.number, 88);
  assert.equal(pr.url, "https://git.corp.internal/insurance/uw-mfe/pull/88");
});
