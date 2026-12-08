#!/usr/bin/env node
/**
 * Zero-dependency Node.js 22+ script to deterministically verify that every installed
 * copy of target packages in package-lock.json meets the minimum safe semver version.
 *
 * Usage:
 *   node verify-lockfile.mjs --expect axios=1.7.4 --expect @babel/traverse=7.23.2
 *
 * Options:
 *   --lockfile <path>     Path to package-lock.json (default: ./package-lock.json)
 *   --expect <pkg>=<ver>  Minimum safe semver version (repeatable)
 *   --require-present     Fail if an expected package is no longer present in lockfile
 *                         (default: removed transitive package counts as pass)
 *   --help                Show usage
 */

import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

export function parseSemver(raw) {
  const match = String(raw)
    .trim()
    .replace(/^v/, "")
    .match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/);
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ? match[4].split(".") : [],
  };
}

export function compareSemver(aRaw, bRaw) {
  const a = parseSemver(aRaw);
  const b = parseSemver(bRaw);
  if (!a || !b) {
    throw new Error(`Cannot compare non-semver versions: "${aRaw}" vs "${bRaw}"`);
  }
  for (const key of ["major", "minor", "patch"]) {
    if (a[key] !== b[key]) return a[key] > b[key] ? 1 : -1;
  }
  const aPre = a.prerelease;
  const bPre = b.prerelease;
  if (aPre.length === 0 && bPre.length === 0) return 0;
  if (aPre.length === 0) return 1;
  if (bPre.length === 0) return -1;

  const len = Math.max(aPre.length, bPre.length);
  for (let i = 0; i < len; i += 1) {
    if (aPre[i] === undefined) return -1;
    if (bPre[i] === undefined) return 1;
    const aNum = /^\d+$/.test(aPre[i]) ? Number(aPre[i]) : null;
    const bNum = /^\d+$/.test(bPre[i]) ? Number(bPre[i]) : null;
    if (aNum !== null && bNum !== null) {
      if (aNum !== bNum) return aNum > bNum ? 1 : -1;
    } else if (aNum !== null) {
      return -1;
    } else if (bNum !== null) {
      return 1;
    } else if (aPre[i] !== bPre[i]) {
      return aPre[i] > bPre[i] ? 1 : -1;
    }
  }
  return 0;
}

export function extractPackageName(lockPath, entry) {
  if (entry?.name) return entry.name;
  const marker = "node_modules/";
  const idx = lockPath.lastIndexOf(marker);
  if (idx === -1) return null;
  return lockPath.slice(idx + marker.length) || null;
}

export function verifyLockfileObject(lockfile, expectations, { requirePresent = false } = {}) {
  const packagesMap = lockfile?.packages;
  if (!packagesMap || typeof packagesMap !== "object") {
    throw new Error(
      "Unsupported lockfile format: missing top-level `packages` map (requires npm lockfileVersion 2 or 3)."
    );
  }

  const installedByName = new Map();
  for (const [lockPath, entry] of Object.entries(packagesMap)) {
    if (!lockPath || !entry?.version) continue;
    const pkgName = extractPackageName(lockPath, entry);
    if (!pkgName) continue;
    if (!installedByName.has(pkgName)) installedByName.set(pkgName, []);
    installedByName.get(pkgName).push({
      path: lockPath,
      version: entry.version,
    });
  }

  const results = expectations.map(({ name, minVersion }) => {
    const copies = installedByName.get(name) ?? [];
    if (copies.length === 0) {
      return {
        package: name,
        minVersion,
        ok: !requirePresent,
        status: requirePresent ? "missing" : "removed_from_lockfile",
        copies: [],
        failingCopies: [],
      };
    }

    const failingCopies = copies.filter((copy) => compareSemver(copy.version, minVersion) < 0);
    return {
      package: name,
      minVersion,
      ok: failingCopies.length === 0,
      status: failingCopies.length === 0 ? "pass" : "vulnerable_copy_found",
      copies,
      failingCopies,
    };
  });

  return {
    lockfileVersion: lockfile.lockfileVersion ?? null,
    ok: results.every((r) => r.ok),
    results,
  };
}

export function parseExpectArg(spec) {
  const idx = spec.indexOf("=");
  if (idx <= 0 || idx === spec.length - 1) {
    throw new Error(`Invalid --expect format "${spec}". Use <pkg>=<min-semver>, e.g. axios=1.7.4`);
  }
  const name = spec.slice(0, idx).trim();
  const minVersion = spec.slice(idx + 1).trim();
  if (!parseSemver(minVersion)) {
    throw new Error(`Invalid semver version "${minVersion}" in --expect "${spec}".`);
  }
  return { name, minVersion };
}

export function parseCliArgs(argv) {
  const opts = {
    lockfile: "package-lock.json",
    expectations: [],
    requirePresent: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      opts.help = true;
    } else if (arg === "--lockfile") {
      opts.lockfile = argv[++i];
    } else if (arg === "--expect") {
      opts.expectations.push(parseExpectArg(argv[++i]));
    } else if (arg === "--require-present") {
      opts.requirePresent = true;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return opts;
}

function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  if (opts.help || opts.expectations.length === 0) {
    console.error(
      "Usage: node verify-lockfile.mjs [--lockfile package-lock.json] --expect <pkg>=<min-semver> [--expect ...] [--require-present]"
    );
    process.exit(opts.help ? 0 : 1);
  }

  const lockfilePath = path.resolve(opts.lockfile);
  if (!fs.existsSync(lockfilePath)) {
    console.error(`Error: lockfile not found at ${lockfilePath}`);
    process.exit(1);
  }

  const lockfile = JSON.parse(fs.readFileSync(lockfilePath, "utf8"));
  const report = verifyLockfileObject(lockfile, opts.expectations, {
    requirePresent: opts.requirePresent,
  });

  console.log(JSON.stringify({ lockfile: lockfilePath, ...report }, null, 2));
  if (!report.ok) {
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (err) {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  }
}
