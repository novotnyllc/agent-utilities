// App-server restart: target selection, the turn gate, exact signalling,
// replacement verification and the after-turn handoff.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { EXIT_CODES } from "./lib/constants.mjs";
import { readRolloutTurn } from "./lib/desktop-activity.mjs";
import { signalExactPid } from "./lib/reap.mjs";
import { sleepSync } from "./lib/process-evidence.mjs";
import {
  findDesktopServers,
  parseArgs,
  readRestartReceipt,
  restartAppServers,
  runHandoff,
  scheduleAfterTurn,
  spawnDetached,
  writeRestartReceipt,
} from "./restart-app-servers.mjs";
import { NOW, inventory, processRecord } from "./test-support.mjs";

const CHATGPT = "/Applications/ChatGPT.app";
const CODEX = "/Applications/Codex.app";
const CHATGPT_SERVER = CHATGPT + "/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex";
const CODEX_SERVER = CODEX + "/Contents/Resources/codex";
const HELPER = CHATGPT + "/Contents/Frameworks/Codex Framework.framework/Helpers/Codex (Aperitif).app/Contents/MacOS/Codex (Aperitif)";
const BOOT = "2026-08-02T10:00:00.000Z";

const record = (pid, parentPid, executable, rawCommand = executable, extra = {}) => processRecord({
  pid, parentPid, processGroupId: extra.processGroupId ?? pid, startTime: extra.startTime ?? BOOT,
  executable, rawCommand, ...extra,
});

// ChatGPT (main 561, helper 664, bundled server 671) and Codex (800, server
// 810), beside servers that must never be touched: a user project binary
// under the ChatGPT helper, a detached daemon, a VS Code-hosted server and
// an OpenCodex-hosted server. The caller (9001) runs under a terminal.
function world({ selfParent = 9000 } = {}) {
  const processes = new Map([
    record(561, 1, CHATGPT + "/Contents/MacOS/ChatGPT"),
    record(664, 561, CHATGPT + "/Contents/Frameworks/Codex", HELPER + " --type=utility", { processGroupId: 561 }),
    record(671, 664, CHATGPT_SERVER, CHATGPT_SERVER + " -c features.code_mode_host=true app-server --analytics-default-enabled", { processGroupId: 561 }),
    record(680, 664, "/Users/dev/project/target/codex", "/Users/dev/project/target/codex app-server", { processGroupId: 561 }),
    record(800, 1, CODEX + "/Contents/MacOS/Codex"),
    record(810, 800, CODEX_SERVER, CODEX_SERVER + " app-server", { processGroupId: 800 }),
    record(900, 1, "/Users/dev/.local/bin/codex", "/Users/dev/.local/bin/codex app-server"),
    record(940, 1, "/Applications/Visual Studio Code.app/Contents/MacOS/Electron"),
    record(950, 940, "/Users/dev/.vscode/extensions/openai/bin/codex", "/Users/dev/.vscode/extensions/openai/bin/codex app-server"),
    record(960, 1, "/Applications/OpenCodex.app/Contents/MacOS/opencodex-desktop"),
    record(970, 960, "/Applications/OpenCodex.app/Contents/Resources/codex", "/Applications/OpenCodex.app/Contents/Resources/codex app-server"),
    record(9000, 1, "/System/Applications/Utilities/Terminal.app/Contents/MacOS/Terminal"),
    record(9001, selfParent, "/usr/local/bin/node", "/usr/local/bin/node restart-app-servers.mjs"),
  ].map((item) => [item.pid, item]));
  return processes;
}

const SERVERS = [671, 680, 810, 900, 950, 970];
const IDLE = { complete: true, latestActivityMs: NOW - 3_600_000, openTurns: [], frontmostBundleId: "com.openai.codex" };
const OPEN = { ...IDLE, openTurns: [{ threadId: "t1", title: "Working", since: null, rollout: "/tmp/r" }] };
const UNKNOWN = { complete: false, unknown: "desktop-rollout-unreadable", openTurns: [] };

function harness({
  selfParent, respawn = true, respawnPid = null, respawnStart = null, extraServer = false, ignoreTerm = false, activity = () => IDLE, readIdentity = null,
  lateEvidence = [], writeReceipt = null,
} = {}) {
  const processes = world({ selfParent });
  const calls = { signals: [], lock: 0, receipts: [], spawned: [] };
  const files = new Map();
  let clock = NOW;
  let nextPid = 20_000;
  const deps = {
    uid: 501,
    selfPid: 9001,
    platform: "darwin",
    timing: { quietMs: 30_000, turnWaitMs: 60_000, respawnMs: 10_000, pollMs: 1_000, handoffPollMs: 15_000 },
    collectInventory: () => inventory({
      processes: [...processes.values()].map((item) => ({ ...item })),
      descriptors: Object.fromEntries(SERVERS.map((pid) => [pid, { complete: true, count: 10, highest: 12 }])
        .concat([...processes.keys()].filter((pid) => (pid >= 20_000 && !(lateEvidence.includes(pid) && !calls.signals.length)) || pid === respawnPid).map((pid) => [pid, { complete: true, count: 10, highest: 12 }]))),
      controlSockets: { complete: true, items: [{ path: "/tmp/codex/app-server-control.sock", ownerPid: 900 }] },
    }),
    readIdentity: readIdentity ?? ((pid) => {
      const item = processes.get(pid);
      if (!item) return { state: "absent" };
      const { rawCommand, ...identity } = item;
      return { state: "present", identity };
    }),
    readBundleIdentifier: () => "com.openai.codex",
    readDesktopActivity: (context) => activity(context, clock),
    signal(pid, signal) {
      calls.signals.push([pid, signal]);
      if (ignoreTerm) return;
      const old = processes.get(pid);
      processes.delete(pid);
      // The host app notices its stdio server exited and starts another.
      if (respawn) {
        const pidNew = respawnPid ?? nextPid++;
        processes.set(pidNew, { ...old, pid: pidNew, startTime: respawnStart ?? new Date(clock + 1_000).toISOString() });
        if (extraServer) processes.set(pidNew + 1, { ...old, pid: pidNew + 1, startTime: new Date(clock + 1_000).toISOString() });
      }
    },
    sleep: (ms) => { clock += ms; },
    now: () => clock,
    lock: { acquire: () => { calls.lock += 1; return () => {}; } },
    receiptDirectory: () => "/private/receipts",
    writeReceipt: (file, receipt) => {
      writeReceipt?.(receipt);
      calls.receipts.push(structuredClone(receipt));
      files.set(file, structuredClone(receipt));
    },
    readReceipt: (file) => structuredClone(files.get(file)),
    spawnHandoff: (token) => { calls.spawned.push(token); return { pid: 4242 }; },
  };
  return { deps, calls, processes };
}

test("selection keeps only each app's own bundled stdio server", () => {
  const { deps } = harness();
  const { hosts } = findDesktopServers(deps.collectInventory(), { uid: 501, now: NOW });
  assert.deepEqual(hosts.map((entry) => [entry.kind, entry.host.pid, entry.server?.pid]), [["chatgpt", 561, 671], ["codex", 800, 810]]);
  assert.deepEqual(hosts[0].skipped, [{ pid: 680, reasons: ["not-bundle-executable"] }]);
});

test("a dry run reports both hosts and signals nothing", () => {
  const { deps, calls } = harness();
  const { result, exitCode } = restartAppServers({ host: "all", platform: "darwin" }, deps);
  assert.equal(exitCode, EXIT_CODES.healthy, JSON.stringify(result.verification));
  assert.deepEqual(result.hosts.map((entry) => entry.server.pid), [671, 810]);
  assert.deepEqual(calls.signals, []);
  assert.equal(calls.lock, 0);
});

test("apply restarts only the selected host's server and verifies a fresh replacement", () => {
  const { deps, calls, processes } = harness();
  const { result, exitCode } = restartAppServers({ host: "chatgpt", apply: true, platform: "darwin" }, deps);
  assert.equal(exitCode, EXIT_CODES.healthy, JSON.stringify(result.verification));
  assert.deepEqual(calls.signals, [[671, "SIGTERM"]]);
  assert.equal(result.hosts[0].outcome.status, "restarted");
  assert.equal(result.hosts[0].outcome.server.pid, 20_000);
  for (const pid of [561, 664, 680, 800, 810, 900, 950, 970]) assert.ok(processes.has(pid), "untouched " + pid);
});

test("apply with both hosts restarts each server in turn", () => {
  const { deps, calls } = harness();
  const { result, exitCode } = restartAppServers({ host: "all", apply: true, platform: "darwin" }, deps);
  assert.equal(exitCode, EXIT_CODES.healthy, JSON.stringify(result.verification));
  assert.deepEqual(calls.signals, [[671, "SIGTERM"], [810, "SIGTERM"]]);
  assert.deepEqual(result.hosts.map((entry) => entry.outcome.status), ["restarted", "restarted"]);
});

test("a reused PID with a new birth counts as the replacement", () => {
  const { deps } = harness({ respawnPid: 671 });
  const { result, exitCode } = restartAppServers({ host: "chatgpt", apply: true, platform: "darwin" }, deps);
  assert.equal(exitCode, EXIT_CODES.healthy, JSON.stringify(result.verification));
  assert.equal(result.hosts[0].outcome.server.pid, 671);
  assert.notEqual(result.hosts[0].outcome.server.startTime, BOOT);
});

for (const [name, activity, code] of [
  ["an open turn", () => OPEN, "desktop-busy"],
  ["unknown activity", () => UNKNOWN, "desktop-busy"],
  ["recent activity", (context, now) => ({ ...IDLE, latestActivityMs: now - 1_000 }), "desktop-busy"],
]) {
  test(name + " refuses without signalling", () => {
    const { deps, calls } = harness({ activity });
    const { result, exitCode } = restartAppServers({ host: "all", apply: true, platform: "darwin" }, deps);
    assert.equal(exitCode, EXIT_CODES.refused);
    assert.deepEqual(result.verification.missingEvidence, [code]);
    assert.deepEqual(calls.signals, []);
  });
}

test("one busy peer stops every host before any signal", () => {
  const { deps, calls } = harness({ activity: ({ serverPid }) => (serverPid === 810 ? OPEN : IDLE) });
  const { result, exitCode } = restartAppServers({ host: "all", apply: true, platform: "darwin" }, deps);
  assert.equal(exitCode, EXIT_CODES.refused);
  assert.deepEqual(result.verification.missingEvidence, ["desktop-busy"]);
  assert.deepEqual(result.hosts[1].gate.openThreads, ["t1"]);
  assert.ok(!JSON.stringify(result).includes("Working"), "thread titles stay out of results");
  assert.deepEqual(calls.signals, []);
});

test("a stale or ambiguous replacement is not a refresh", () => {
  for (const [options, status] of [[{ respawnStart: "2026-08-02T12:00:00.000Z" }, "replacement-not-fresh"], [{ extraServer: true }, "replacement-ambiguous"]]) {
    const { deps } = harness(options);
    const { result, exitCode } = restartAppServers({ host: "chatgpt", apply: true, platform: "darwin" }, deps);
    assert.equal(exitCode, EXIT_CODES.failed);
    assert.equal(result.hosts[0].outcome.status, status);
    assert.match(result.advice[0], /quit and reopen/);
  }
});

test("work that starts while other hosts are probed stops every signal", () => {
  // A write lands on ChatGPT's home after its full read, seen by the final latest-write read.
  const late = harness({ activity: (context, now) => (context.latestOnly && context.serverPid === 671 ? { ...IDLE, latestActivityMs: now } : IDLE) });
  let outcome = restartAppServers({ host: "all", apply: true, platform: "darwin" }, late.deps);
  assert.deepEqual(outcome.result.verification.missingEvidence, ["desktop-busy"]);
  assert.deepEqual(late.calls.signals, []);
  // A remote proxy attaches to ChatGPT's server while Codex is probed.
  let proxied = null;
  proxied = harness({ activity: (context) => {
    if (!context.latestOnly && context.serverPid === 810) proxied.processes.set(990, record(990, 671, "/usr/bin/ssh", "/usr/bin/ssh -L 9000:localhost:9000 host"));
    return IDLE;
  } });
  outcome = restartAppServers({ host: "all", apply: true, platform: "darwin" }, proxied.deps);
  assert.deepEqual(outcome.result.verification.missingEvidence, ["restart-target-changed"]);
  assert.deepEqual(proxied.calls.signals, []);
  // A second eligible server appears in the final process list.
  let doubled = null;
  doubled = harness({ activity: (context) => {
    if (!context.latestOnly) doubled.processes.set(20_500, { ...doubled.processes.get(671), pid: 20_500, startTime: new Date(NOW).toISOString() });
    return IDLE;
  } });
  outcome = restartAppServers({ host: "chatgpt", apply: true, platform: "darwin" }, doubled.deps);
  assert.deepEqual(outcome.result.verification.missingEvidence, ["restart-target-changed"]);
  assert.deepEqual(doubled.calls.signals, []);
});

test("a server born before the signal is never the replacement, even in the same second", () => {
  // 20500 exists before the signal but its evidence is incomplete until after it.
  let fixture = null;
  fixture = harness({ respawn: false, lateEvidence: [20_500] });
  fixture.processes.set(20_500, { ...fixture.processes.get(671), pid: 20_500, startTime: new Date(NOW).toISOString() });
  const { result, exitCode } = restartAppServers({ host: "chatgpt", apply: true, platform: "darwin" }, fixture.deps);
  assert.equal(exitCode, EXIT_CODES.failed);
  assert.equal(result.hosts[0].outcome.status, "replacement-not-fresh");
});

test("a running app without an app-server is reported, not skipped", () => {
  const { deps, processes, calls } = harness();
  processes.delete(810);
  const all = restartAppServers({ host: "all", apply: true, platform: "darwin" }, deps);
  assert.deepEqual(all.result.verification.missingEvidence, ["server-not-found"]);
  assert.match(all.result.advice[0], /^codex: no app-server to restart.*quit and reopen/);
  assert.deepEqual(calls.signals, []);
  assert.equal(restartAppServers({ host: "chatgpt", apply: true, platform: "darwin" }, deps).exitCode, EXIT_CODES.healthy);
});

test("a write just inside the quiet window stays busy however long the probe runs", () => {
  // The reader stops early on a 29.9 s old write; the probe itself takes 200 ms.
  const probing = (fixture, flagged) => (context) => {
    fixture.deps.sleep(200);
    return { complete: true, latestActivityMs: context.nowMs - 29_900, openTurns: [], recentWrite: flagged && !context.latestOnly };
  };
  // Unflagged, only the shared evaluation time keeps it busy.
  for (const [apply, flagged] of [[true, true], [false, true], [true, false], [false, false]]) {
    const fixture = {};
    Object.assign(fixture, harness({ activity: (context) => probing(fixture, flagged)(context) }));
    const { result, exitCode } = restartAppServers({ host: "chatgpt", apply, platform: "darwin" }, fixture.deps);
    assert.equal(exitCode, EXIT_CODES.refused, apply + " " + flagged);
    assert.deepEqual(result.verification.missingEvidence, ["desktop-busy"]);
    assert.ok(result.hosts[0].gate.reasons.includes("codex-activity-recent"));
    assert.deepEqual(fixture.calls.signals, []);
  }
  // A write after the pass began is busy too, even when not flagged.
  const later = harness({ activity: (context, now) => ({ ...IDLE, latestActivityMs: context.latestOnly ? now + 5 : IDLE.latestActivityMs }) });
  assert.deepEqual(restartAppServers({ host: "chatgpt", apply: true, platform: "darwin" }, later.deps).result.verification.missingEvidence, ["desktop-busy"]);
  assert.deepEqual(later.calls.signals, []);
});

test("a caller under the target server must use the after-turn handoff", () => {
  const { deps, calls } = harness({ selfParent: 671 });
  const applied = restartAppServers({ host: "chatgpt", apply: true, platform: "darwin" }, deps);
  assert.deepEqual(applied.result.verification.missingEvidence, ["restart-inside-app-server"]);
  const dry = restartAppServers({ host: "chatgpt", platform: "darwin" }, deps);
  assert.match(dry.result.advice[0], /--after-turn/);
  assert.deepEqual(calls.signals, []);
});

test("a server whose birth changed before the signal is left alone", () => {
  const base = harness();
  const { deps, calls } = harness({
    readIdentity: (pid) => {
      const observed = base.deps.readIdentity(pid);
      return pid === 671 ? { state: "present", identity: { ...observed.identity, startTime: "2026-08-02T11:00:00.000Z" } } : observed;
    },
  });
  const { result, exitCode } = restartAppServers({ host: "chatgpt", apply: true, platform: "darwin" }, deps);
  assert.equal(exitCode, EXIT_CODES.refused);
  assert.deepEqual(result.verification.missingEvidence, ["restart-target-changed"]);
  assert.deepEqual(calls.signals, []);
});

test("no replacement within the bound fails with recovery advice", () => {
  const { deps } = harness({ respawn: false });
  const { result, exitCode } = restartAppServers({ host: "chatgpt", apply: true, platform: "darwin" }, deps);
  assert.equal(exitCode, EXIT_CODES.failed);
  assert.equal(result.hosts[0].outcome.status, "replacement-missing");
  assert.match(result.advice[0], /quit and reopen/);
});

test("a server that ignores SIGTERM is reported, never force-killed", () => {
  const { deps, calls } = harness({ ignoreTerm: true });
  const { result, exitCode } = restartAppServers({ host: "chatgpt", apply: true, platform: "darwin" }, deps);
  assert.equal(exitCode, EXIT_CODES.failed);
  assert.equal(result.hosts[0].outcome.status, "old-server-survived");
  assert.deepEqual(calls.signals, [[671, "SIGTERM"]]);
});

function scheduled(options = {}) {
  const fixture = harness(options);
  const { result, exitCode } = scheduleAfterTurn({ host: "chatgpt", platform: "darwin" }, fixture.deps);
  assert.equal(exitCode, EXIT_CODES.healthy, JSON.stringify(result.verification));
  assert.equal(result.status, "scheduled");
  assert.equal(fixture.calls.receipts[0].status, "waiting");
  const token = fixture.calls.spawned[0];
  assert.deepEqual(Object.keys(token).sort(), ["nonce", "receipt"]);
  return { ...fixture, handoff: token };
}

test("the after-turn handoff waits for the caller's turn to end, then restarts", () => {
  let polls = 0;
  const { deps, calls, handoff } = scheduled({ selfParent: 671, activity: (context, now) => (polls++ < 3 ? OPEN : { ...IDLE, latestActivityMs: now - 60_000 }) });
  assert.deepEqual(calls.signals, []);
  // The handoff runs detached: reparented to launchd, outside the server tree.
  deps.collectInventory = ((collect) => () => {
    const snapshot = collect();
    snapshot.processes.find((item) => item.pid === 9001).parentPid = 1;
    return snapshot;
  })(deps.collectInventory);
  const outcome = runHandoff(handoff, deps);
  assert.equal(outcome.status, "restarted", JSON.stringify(outcome));
  assert.deepEqual(calls.signals, [[671, "SIGTERM"]]);
  assert.equal(calls.receipts.at(-1).status, "restarted");
  assert.ok(calls.receipts.slice(1).every((receipt) => !("nonce" in receipt)), "the claim drops the nonce");
  assert.equal(runHandoff(handoff, deps).status, "invalid-handoff", "a token runs once");
});

test("the handoff skips a target that changed and times out while busy or unknown", () => {
  const changed = scheduled();
  changed.processes.delete(671);
  assert.equal(runHandoff(changed.handoff, changed.deps).status, "skipped-target-changed");
  for (const activity of [() => OPEN, () => UNKNOWN]) {
    const busy = scheduled({ activity });
    assert.equal(runHandoff(busy.handoff, busy.deps).status, "skipped-busy-timeout");
    assert.deepEqual(busy.calls.signals, []);
  }
  const unclaimed = scheduled({ writeReceipt: (receipt) => { if (receipt.status === "running") throw new Error("EACCES"); } });
  assert.equal(runHandoff(unclaimed.handoff, unclaimed.deps).status, "receipt-claim-failed");
  assert.deepEqual(unclaimed.calls.signals, []);
  const unrecorded = scheduled({ writeReceipt: (receipt) => { if (receipt.status === "restarted") throw new Error("ENOSPC"); } });
  assert.equal(runHandoff(unrecorded.handoff, unrecorded.deps).status, "receipt-write-failed");
  const forged = scheduled();
  assert.equal(runHandoff({ ...forged.handoff, receipt: "/tmp/elsewhere/restart-x.json" }, forged.deps).status, "invalid-handoff");
  assert.equal(runHandoff({ ...forged.handoff, nonce: "0".repeat(32) }, forged.deps).status, "invalid-handoff");
  assert.deepEqual(forged.calls.signals, []);
});

test("the handoff deadline counts from the receipt and is rechecked before acting", () => {
  const late = scheduled();
  late.deps.sleep(60_000);
  assert.equal(runHandoff(late.handoff, late.deps).status, "skipped-busy-timeout");
  assert.deepEqual(late.calls.signals, []);
  let polls = 0;
  const overslept = scheduled({ activity: () => (polls++ ? IDLE : OPEN) });
  overslept.deps.timing = { ...overslept.deps.timing, turnWaitMs: 10_000, handoffPollMs: 15_000 };
  assert.equal(runHandoff(overslept.handoff, overslept.deps).status, "skipped-busy-timeout");
  assert.deepEqual(overslept.calls.signals, []);
  const expired = harness();
  const { result } = restartAppServers({ host: "chatgpt", apply: true, platform: "darwin", deadlineMs: NOW - 1 }, expired.deps);
  assert.deepEqual(result.verification.missingEvidence, ["handoff-deadline-passed"]);
  assert.deepEqual(expired.calls.signals, []);
});

test("the handoff is one detached process with no stdio, and receipts are private", () => {
  const seen = [];
  const handle = spawnDetached({ receipt: "x" }, {
    execPath: "/usr/local/bin/node",
    spawnProcess: (file, args, options) => { seen.push({ file, args, options }); return { pid: 77, on() {}, unref() { seen.push("unref"); } }; },
  });
  assert.equal(handle.pid, 77);
  assert.deepEqual(seen[0].options, { detached: true, stdio: "ignore" });
  assert.deepEqual(seen[0].args.slice(1, 3), ["--apply", "--handoff"]);
  assert.equal(seen[1], "unref");
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "restart-receipt-"));
  try {
    const file = path.join(directory, "restarts", "restart-a.json");
    writeRestartReceipt(file, { status: "waiting" });
    writeRestartReceipt(file, { status: "restarted" });
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    assert.equal(fs.statSync(path.dirname(file)).mode & 0o777, 0o700);
    assert.equal(readRestartReceipt(file).status, "restarted");
    fs.chmodSync(file, 0o644);
    assert.throws(() => readRestartReceipt(file), /restart-receipt-unsafe/);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("arguments: --after-turn needs --apply and hosts are closed", () => {
  assert.match(parseArgs(["--after-turn"]).error, /requires --apply/);
  assert.match(parseArgs(["--handoff", "{}"]).error, /requires --apply/);
  assert.match(parseArgs(["--host", "vscode"]).error, /--host/);
  assert.equal(parseArgs(["--apply", "--after-turn", "--host", "codex"]).host, "codex");
});

test("a long turn past the first rollout tail still reads as open or closed", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "restart-rollout-"));
  try {
    const event = (type) => JSON.stringify({ type: "event_msg", timestamp: new Date(NOW).toISOString(), payload: { type } });
    const call = (id) => JSON.stringify({ type: "response_item", payload: { type: "function_call", call_id: id, arguments: "x".repeat(2_000) } })
      + "\n" + JSON.stringify({ type: "response_item", payload: { type: "function_call_output", call_id: id } });
    const filler = Array.from({ length: 400 }, (_, index) => call("c" + index)).join("\n");
    for (const [name, lines, state] of [["open", [event("task_started"), filler], "open"], ["closed", [event("task_started"), filler, event("task_complete"), filler], "closed"]]) {
      const file = path.join(directory, name + ".jsonl");
      fs.writeFileSync(file, lines.join("\n") + "\n");
      assert.ok(fs.statSync(file).size > 512 * 1024);
      assert.equal(readRolloutTurn(fs, { path: file, size: fs.statSync(file).size }).state, state);
    }
    // One record longer than the first tail: the read widens until it finds the turn start.
    const longCall = JSON.stringify({ type: "response_item", payload: { type: "function_call", call_id: "big", arguments: "y".repeat(300_000) } });
    const output = JSON.stringify({ type: "response_item", payload: { type: "function_call_output", call_id: "big" } });
    for (const [name, lines] of [["long-open", [event("task_started"), longCall]], ["long-answered", [event("task_started"), longCall, output]]]) {
      const file = path.join(directory, name + ".jsonl");
      fs.writeFileSync(file, lines.join("\n") + "\n");
      assert.equal(readRolloutTurn(fs, { path: file, size: fs.statSync(file).size }).state, "open", name);
    }
    // A short read is never taken as the tail.
    const file = path.join(directory, "long-open.jsonl");
    const shortFs = { ...fs, openSync: fs.openSync, closeSync: fs.closeSync, readSync: (fd, buffer, offset, length, position) => fs.readSync(fd, buffer, offset, length - 1, position) };
    assert.throws(() => readRolloutTurn(shortFs, { path: file, size: fs.statSync(file).size }), /rollout-short-read/);
    assert.throws(() => readRolloutTurn(fs, { path: file, size: fs.statSync(file).size + 10 }), /rollout-short-read/);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

// A disposable supervisor standing in for the app: it keeps one child
// running, starts another when that child exits, and records the current
// child PID. The real SIGTERM goes to the child only; the supervisor must
// survive and its replacement must be found. The live app is never used.
const SUPERVISOR = String.raw`
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const file = process.argv[1];
const start = () => {
  const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
  fs.writeFileSync(file + ".tmp", String(child.pid));
  fs.renameSync(file + ".tmp", file);
  child.on("exit", start);
};
start();
setInterval(() => {}, 1000);
`;

test("a real supervised child is replaced after an exact SIGTERM", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "restart-supervisor-"));
  const pidFile = path.join(directory, "child.pid");
  const supervisor = spawn(process.execPath, ["-e", SUPERVISOR, pidFile], { stdio: "ignore" });
  const births = new Map();
  const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
  const childPid = () => { try { return Number(fs.readFileSync(pidFile, "utf8")); } catch { return null; } };
  try {
    for (let waited = 0; !childPid() && waited < 5_000; waited += 20) sleepSync(20);
    const first = childPid();
    assert.ok(first > 0, "supervisor started a child");
    let clock = Date.now();
    const identity = (pid, parentPid, executable) => {
      if (!births.has(pid)) births.set(pid, new Date(Math.floor(clock / 1000) * 1000 + births.size).toISOString());
      return { pid, parentPid, processGroupId: supervisor.pid, uid: 501, startTime: births.get(pid), executable };
    };
    const hostIdentity = () => identity(supervisor.pid, 1, CHATGPT + "/Contents/MacOS/ChatGPT");
    const serverIdentity = (pid) => identity(pid, supervisor.pid, CHATGPT_SERVER);
    const current = () => {
      const pid = childPid();
      return pid && alive(pid) ? pid : null;
    };
    const deps = {
      uid: 501,
      selfPid: process.pid,
      timing: { quietMs: 0, turnWaitMs: 1_000, respawnMs: 5_000, pollMs: 25, handoffPollMs: 25 },
      collectInventory: () => {
        const pid = current();
        const server = pid ? [{ ...serverIdentity(pid), rawCommand: CHATGPT_SERVER + " app-server" }] : [];
        return inventory({
          processes: [
            { ...hostIdentity(), rawCommand: CHATGPT + "/Contents/MacOS/ChatGPT" },
            ...server,
            processRecord({ pid: process.pid, parentPid: 1, processGroupId: process.pid, executable: process.execPath, rawCommand: process.execPath }),
          ],
          descriptors: pid ? { [pid]: { complete: true, count: 3, highest: 3 } } : {},
        });
      },
      readIdentity: (pid) => {
        if (pid === supervisor.pid) return alive(pid) ? { state: "present", identity: hostIdentity() } : { state: "absent" };
        if (pid === process.pid) return { state: "present", identity: identity(pid, 1, process.execPath) };
        return current() === pid ? { state: "present", identity: serverIdentity(pid) } : { state: "absent" };
      },
      readBundleIdentifier: () => "com.openai.codex",
      readDesktopActivity: () => ({ complete: true, latestActivityMs: 1, openTurns: [], frontmostBundleId: null }),
      signal: signalExactPid,
      sleep: (ms) => { sleepSync(ms); clock = Date.now(); },
      now: () => Date.now(),
      lock: { acquire: () => () => {} },
    };
    const { result, exitCode } = restartAppServers({ host: "chatgpt", apply: true, platform: "darwin" }, deps);
    assert.equal(exitCode, EXIT_CODES.healthy, JSON.stringify(result.hosts[0].outcome) + JSON.stringify(result.verification));
    const replacement = result.hosts[0].outcome.server.pid;
    assert.notEqual(replacement, first);
    assert.equal(alive(first), false);
    assert.equal(alive(supervisor.pid), true);
    assert.equal(alive(replacement), true);
  } finally {
    const last = childPid();
    supervisor.kill("SIGKILL");
    if (last) try { process.kill(last, "SIGKILL"); } catch {}
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
