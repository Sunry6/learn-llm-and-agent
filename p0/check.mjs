// P0 feasibility check for copilot-code. Cross-platform (macOS / Windows). Run: npm i && npm run check
// Writes report-<platform>-<timestamp>.json next to this file. The report contains no prompts, tokens or file contents.
import { CopilotClient, RuntimeConnection, defineTool, approveAll } from "@microsoft/copilot-sdk";
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";

const MODEL = process.env.P0_MODEL || "";
const TIMEOUT = Number(process.env.P0_TIMEOUT_MS || 120000);
const here = dirname(fileURLToPath(import.meta.url));
const report = { startedAt: new Date().toISOString(), platform: process.platform, arch: process.arch, node: process.version, checks: [] };

// These variables, when inherited from another Copilot CLI session, break the SDK's bundled runtime.
const POISON = ["COPILOT_CLI_PATH", "COPILOT_CLI", "COPILOT_CLI_RESOLVED_DIST_DIR", "COPILOT_CLI_BINARY_VERSION", "COPILOT_AGENT_SESSION_ID", "COPILOT_SKILLS_DIRS"];
const removed = POISON.filter((k) => process.env[k] !== undefined);
for (const k of POISON) delete process.env[k];

const proxyVars = ["HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY", "ALL_PROXY", "http_proxy", "https_proxy", "no_proxy"].filter((k) => process.env[k]);
report.env = { removedCopilotVars: removed, proxyVarsPresent: proxyVars, nodeExtraCaCerts: !!process.env.NODE_EXTRA_CA_CERTS };

const icon = { pass: "PASS", fail: "FAIL", warn: "WARN", skip: "SKIP" };
function record(name, status, detail = {}) {
  report.checks.push({ name, status, ...detail });
  const msg = detail.message ? `  ${detail.message}` : "";
  console.log(`[${icon[status]}] ${name}${msg}`);
}
async function step(name, fn) {
  const t0 = Date.now();
  try {
    const r = (await fn()) || {};
    const status = r.status || "pass";
    record(name, status, { ms: Date.now() - t0, ...r, status });
    return { ...r, status };
  } catch (e) {
    record(name, "fail", { ms: Date.now() - t0, message: String(e?.message || e).slice(0, 400) });
    return { status: "fail" };
  }
}
const withTimeout = (p, ms, label) =>
  Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(`${label} timed out after ${ms}ms`)), ms))]);

console.log(`copilot-code P0 check  ${process.platform}/${process.arch}  node ${process.version}`);
if (removed.length) console.log(`(cleared inherited env vars: ${removed.join(", ")})`);
if (proxyVars.length) console.log(`(proxy env vars present: ${proxyVars.join(", ")})`);

const proxyLog = new Map();
let client;
let session;
const events = [];
const permissionCalls = [];
let pingCalls = 0;
const nonce = randomBytes(4).toString("hex");

const started = await step("1. start runtime", async () => {
  client = new CopilotClient({
    mode: "coding-agent",
    network: {
      // Logs which hosts the runtime wants to reach and defers to the default proxy resolution.
      resolveProxy: async (req) => {
        try {
          const h = new URL(req.url).host;
          proxyLog.set(h, (proxyLog.get(h) || 0) + 1);
        } catch {}
        return undefined;
      },
    },
  });
  await withTimeout(client.start(), 60000, "client.start");
  return { message: "runtime started" };
});

let modelId = MODEL;
if (started.status === "pass") {
  await step("2. auth + model list", async () => {
    const res = await withTimeout(client.rpc.models.list(), 30000, "models.list");
    const list = res?.models || res || [];
    const ids = list.map((m) => m.id).filter(Boolean);
    report.models = ids;
    if (!ids.length) return { status: "fail", message: "no models returned (not logged in, or blocked by policy/network?)" };
    if (!modelId) modelId = ids.includes("claude-sonnet-5.5") ? "claude-sonnet-5.5" : ids.find((i) => i !== "auto") || ids[0];
    return { message: `${ids.length} models; using ${modelId}` };
  });

  await step("3. create session (custom tool + permission callback)", async () => {
    const workdir = mkdtempSync(join(tmpdir(), "p0-"));
    const ping = defineTool("p0_ping", {
      description: "Returns a verification code. Call this tool when asked for the verification code.",
      parameters: { type: "object", properties: {} },
      handler: () => {
        pingCalls++;
        return `CODE-${nonce}`;
      },
    });
    session = await client.createSession({
      model: modelId,
      workingDirectory: workdir,
      permissions: {
        onRequest: async (req, ctx) => {
          permissionCalls.push(req?.kind || req?.permissionRequest?.kind || "unknown");
          return approveAll(req, ctx);
        },
      },
      tools: { definitions: [ping] },
    });
    session.on((e) => events.push(e));
    return { message: `session ${session.sessionId ?? ""}`.trim() };
  });
}

if (session) {
  await step("4. basic turn (streaming events)", async () => {
    const r = await withTimeout(session.sendAndWait({ prompt: "Reply with exactly the single word: PONG" }), TIMEOUT, "turn");
    const text = r?.data?.content || "";
    return text.includes("PONG") ? { message: "model replied" } : { status: "warn", message: `unexpected reply (${text.length} chars)` };
  });

  // The most important check: do SDK-defined tools work when enterprise policy disables MCP?
  await step("5. custom tool (defineTool) is callable", async () => {
    const r = await withTimeout(
      session.sendAndWait({ prompt: "Call the p0_ping tool and tell me the verification code it returns." }),
      TIMEOUT,
      "tool turn",
    );
    const text = r?.data?.content || "";
    if (pingCalls > 0 && text.includes(nonce)) return { message: "handler invoked and result reached the model" };
    if (pingCalls > 0) return { status: "warn", message: "handler invoked but model reply lacks the code" };
    return { status: "fail", message: "handler never invoked — custom tools may be blocked by policy" };
  });

  await step("6. built-in shell tool + permission callback", async () => {
    const before = permissionCalls.length;
    await withTimeout(
      session.sendAndWait({ prompt: "Run the shell command: echo p0-shell-ok   and show me its output." }),
      TIMEOUT,
      "shell turn",
    );
    const shellEvt = events.some((e) => e.type === "tool.execution_start" && /shell|bash|powershell/i.test(e.data?.toolName || ""));
    const permEvt = events.some((e) => e.type === "permission.requested");
    report.permission = { onRequestCalls: permissionCalls.length - before, permissionRequestedEvent: permEvt, kinds: [...new Set(permissionCalls)] };
    if (!shellEvt) return { status: "warn", message: "no shell tool execution observed" };
    return permissionCalls.length > before
      ? { message: "shell ran; permission callback invoked" }
      : { status: "warn", message: "shell ran but onRequest was not invoked (check permission mode)" };
  });

  await step("7. second turn (prompt cache signal)", async () => {
    await withTimeout(session.sendAndWait({ prompt: "In one short sentence, what did the last command print?" }), TIMEOUT, "turn 2");
    return {};
  });

  await step("8. manual compaction", async () => {
    const fn = session.rpc?.history?.compact;
    if (typeof fn !== "function") return { status: "skip", message: "session.rpc.history.compact not available in this SDK version" };
    await withTimeout(fn.call(session.rpc.history, {}), 90000, "compact");
    await new Promise((r) => setTimeout(r, 1500));
    const c = events.filter((e) => e.type === "session.compaction_complete");
    return c.length ? { message: `${c.length} compaction_complete event(s)` } : { status: "warn", message: "no compaction_complete event observed" };
  });
}

// Summarise which usage / compaction fields were actually observed (names and numbers only).
function pick(obj, keys) {
  const out = {};
  for (const k of keys) if (obj && obj[k] !== undefined) out[k] = obj[k];
  return out;
}
const byType = {};
for (const e of events) byType[e.type] = (byType[e.type] || 0) + 1;
report.eventTypes = byType;

if (session) await step("9. usage / context / cache fields", async () => {
  const info = events.filter((e) => e.type === "session.usage_info").at(-1)?.data;
  const usage = events.filter((e) => e.type === "assistant.usage");
  const ckpt = events.filter((e) => e.type === "session.usage_checkpoint").at(-1)?.data;
  const comp = events.filter((e) => e.type === "session.compaction_complete").at(-1)?.data;
  report.usage = {
    usage_info: pick(info, ["tokenLimit", "currentTokens", "systemTokens", "conversationTokens", "toolDefinitionsTokens"]),
    assistant_usage_samples: usage.map((e) => pick(e.data, ["model", "inputTokens", "outputTokens", "cacheReadTokens", "cacheWriteTokens"])),
    assistant_usage_keys: [...new Set(usage.flatMap((e) => Object.keys(e.data || {})))],
    checkpoint: ckpt ? { keys: Object.keys(ckpt), totalPremiumRequests: ckpt.totalPremiumRequests, modelCacheState: ckpt.modelCacheState } : null,
    compaction_complete: pick(comp, ["success", "preCompactionTokens", "postCompactionTokens", "messagesRemoved"]),
  };
  const issues = [];
  if (!info) issues.push("no session.usage_info");
  if (!usage.length) issues.push("no assistant.usage");
  else if (!usage.some((e) => e.data?.cacheReadTokens !== undefined)) issues.push("assistant.usage has no cacheReadTokens");
  return issues.length ? { status: "warn", message: issues.join("; ") } : { message: "context + cache fields present" };
});

if (session) await step("10. MCP / skills status (informational)", async () => {
  const mcp = events.find((e) => e.type === "session.mcp_servers_loaded")?.data;
  report.mcp = mcp ? JSON.parse(JSON.stringify(mcp, (k, v) => (/token|secret|authorization|env/i.test(k) ? undefined : v))) : null;
  return { status: "pass", message: mcp ? "mcp_servers_loaded event captured (see report)" : "no mcp_servers_loaded event" };
});

// The default connection is in-process (FFI) and cannot take a separate env; only spawned transports accept `env`.
// Verify that a spawned runtime with a whitelisted env keeps parent secrets out of the agent's shell and still authenticates.
const ENV_ALLOW = new Set(
  ["PATH", "PATHEXT", "HOME", "USERPROFILE", "HOMEDRIVE", "HOMEPATH", "APPDATA", "LOCALAPPDATA", "PROGRAMDATA", "SYSTEMROOT", "SYSTEMDRIVE", "WINDIR", "COMSPEC",
   "TEMP", "TMP", "TMPDIR", "USER", "USERNAME", "LOGNAME", "SHELL", "LANG", "LC_ALL", "TERM", "NODE_EXTRA_CA_CERTS",
   "HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY", "ALL_PROXY"].map((k) => k.toUpperCase()),
);
if (started.status === "pass") await step("11. spawned runtime + env whitelist (secret not visible to agent shell)", async () => {
  const canary = `p0canary${randomBytes(6).toString("hex")}`;
  process.env.P0_CANARY_SECRET = canary;
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => ENV_ALLOW.has(k.toUpperCase())));
  const workdir = mkdtempSync(join(tmpdir(), "p0-env-"));
  writeFileSync(join(workdir, "canary.mjs"), 'console.log("CANARY=" + (process.env.P0_CANARY_SECRET || "ABSENT"));\n');
  let c2;
  let s2;
  const ev2 = [];
  try {
    c2 = new CopilotClient({ mode: "coding-agent", runtime: RuntimeConnection.forSpawnedStdio({ env }) });
    await withTimeout(c2.start(), 60000, "spawned client.start");
    s2 = await c2.createSession({ model: modelId, workingDirectory: workdir, permissions: { onRequest: approveAll } });
    s2.on((e) => ev2.push(e));
    await withTimeout(
      s2.sendAndWait({ prompt: "Run the shell command: node canary.mjs   and show me its exact output." }),
      TIMEOUT,
      "env turn",
    );
    const dump = JSON.stringify(ev2.filter((e) => /^tool\./.test(e.type)));
    const leaked = dump.includes(canary);
    const sawAbsent = dump.includes("CANARY=ABSENT");
    report.envIsolation = { whitelistKeys: Object.keys(env).sort(), leaked, sawAbsent };
    if (leaked) return { status: "fail", message: "parent env var reached the agent shell despite runtime env whitelist" };
    if (!sawAbsent) return { status: "warn", message: "spawned runtime works, but canary output not observed (did the shell tool run?)" };
    return { message: "spawned runtime authenticated; canary ABSENT in agent shell" };
  } finally {
    delete process.env.P0_CANARY_SECRET;
    try { await s2?.disconnect?.(); } catch {}
    try { await c2?.stop?.(); } catch {}
  }
});

report.network = { hostsRequestedViaResolveProxy: Object.fromEntries(proxyLog) };
console.log(`\nHosts the runtime tried to reach: ${[...proxyLog.keys()].join(", ") || "(none via resolveProxy)"}`);

try {
  await session?.disconnect?.();
} catch {}
try {
  await client?.stop?.();
} catch {}

report.finishedAt = new Date().toISOString();
const stamp = `${process.platform}-${report.finishedAt.replace(/[:.]/g, "-")}`;
const file = join(here, `report-${stamp}.json`);
writeFileSync(file, JSON.stringify(report, null, 2));
// Raw event stream for AgentRuntime replay tests. Contains prompts, replies and tool output: keep it local.
if (process.env.P0_RECORD === "1") {
  const ev = join(here, `events-${stamp}.jsonl`);
  writeFileSync(ev, events.map((e) => JSON.stringify(e)).join("\n") + "\n");
  console.log(`Recorded ${events.length} raw events: ${ev}`);
}
const bad = report.checks.filter((c) => c.status === "fail").length;
const warn = report.checks.filter((c) => c.status === "warn").length;
console.log(`\n${report.checks.length} checks: ${bad} failed, ${warn} warnings. Report: ${file}`);
process.exit(bad ? 1 : 0);
