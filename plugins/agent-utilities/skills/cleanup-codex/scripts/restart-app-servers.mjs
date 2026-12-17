#!/usr/bin/env node
/**
 * Restart the app-server a ChatGPT or Codex desktop app hosts, so it reloads
 * changed MCP servers and config, without quitting the app.
 *
 * Only the exact bundle-owned app-server under each selected app is sent
 * SIGTERM. The app owns that server's stdio and must start a replacement
 * itself; this script never starts one, never signals the app or a process
 * group, and refuses while any turn is open. Dry run by default.
 */

import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { EXIT_CODES, MAIN_APP_BUNDLE } from "./lib/constants.mjs";
import { desktopBusyReasons, readDesktopActivity } from "./lib/desktop-activity.mjs";
import { desktopServerEvidenceGap, processAncestry, readBundleIdentifier } from "./lib/desktop.mjs";
import { hookStateDirectory } from "./lib/hook-receipts.mjs";
import { classifyInventory, collectExactProcessIdentity, collectMacOSInventory, mainAppBundlePath } from "./lib/inventory.mjs";
import {
  CleanupRefusal,
  REVALIDATED_IDENTITY_FIELDS,
  callerUid,
  defaultRunner,
  identityDifferences,
  refuse,
  sleepSync,
  validObservedIdentity,
} from "./lib/process-evidence.mjs";
import { signalExactPid } from "./lib/reap.mjs";
import { createMutationLock, observeBirth } from "./lib/snapshot.mjs";
import { runMutation } from "./lib/transaction.mjs";

// Fixed bounds: quiet time before a restart, how long a handoff waits for
// turns to end, and how long the app gets to start a replacement.
export const RESTART_TIMING = Object.freeze({
  quietMs: 30_000,
  turnWaitMs: 15 * 60_000,
  respawnMs: 60_000,
  pollMs: 1_000,
  // A waiting handoff rereads activity this often, not every poll.
  handoffPollMs: 15_000,
});
export const RESTART_RECEIPT_SCHEMA = "cleanup-codex-app-server-restart-v1";
const SERVER_FIELDS = ["pid", "parentPid", "processGroupId", "uid", "startTime", "executable"];
const HOST_KINDS = new Set(["chatgpt", "codex"]);

const pick = (record, fields) => Object.fromEntries(fields.map((field) => [field, record[field]]));
const hostKind = (bundlePath) => (path.basename(bundlePath).toLowerCase() === "chatgpt.app" ? "chatgpt" : "codex");

// Every link from the server up to the host app is this user's process
// inside the same bundle: the app's own helpers, nothing launched elsewhere.
function ancestryInsideBundle(server, hostPid, byPid, bundlePath, uid) {
  const seen = new Set();
  for (let pid = server.parentPid; pid !== hostPid;) {
    const record = byPid.get(pid);
    if (!record || seen.has(pid) || record.uid !== uid) return false;
    if (!String(record.executable || record.rawCommand || "").startsWith(bundlePath + "/")) return false;
    seen.add(pid);
    pid = record.parentPid;
  }
  return true;
}

function serverReasons(server, record, host, byPid, uid) {
  const reasons = [];
  if (server.missingEvidence.length) reasons.push("server-evidence-incomplete");
  if (server.uid !== uid || host.record.uid !== uid) reasons.push("foreign-user");
  if (!server.executable?.startsWith(host.bundlePath + "/Contents/")) reasons.push("not-bundle-executable");
  // A listening or remote server has clients beyond the app's stdio.
  if (/(?:^|\s)--(?:listen|remote)(?:[=\s]|$)/.test(record?.rawCommand ?? "")) reasons.push("not-stdio-server");
  if (server.remoteProxyClients.length) reasons.push("remote-clients");
  if (!ancestryInsideBundle(server, host.record.pid, byPid, host.bundlePath, uid)) reasons.push("ancestry-outside-bundle");
  return reasons;
}

/**
 * Each running ChatGPT/Codex app and the one app-server it owns. A host is
 * eligible only with exactly one main process and exactly one qualifying
 * server; everything else is reported and never touched.
 */
export function findDesktopServers(inventory, { uid, now = Date.now() }) {
  const classified = classifyInventory(inventory, { now });
  const { verification } = classified.result;
  const gap = desktopServerEvidenceGap(verification);
  if (gap) return { gap, hosts: [] };
  const processes = inventory.processes ?? [];
  const byPid = new Map(processes.map((record) => [record.pid, record]));
  const hosts = new Map();
  for (const server of verification.servers) {
    if (server.classification !== "gui") continue;
    const host = classified.hosts.get(server.pid);
    if (!host) continue;
    const entry = hosts.get(host.bundlePath) ?? {
      kind: hostKind(host.bundlePath),
      bundlePath: host.bundlePath,
      host: pick(host.record, SERVER_FIELDS),
      reasons: [],
      candidates: [],
      skipped: [],
    };
    hosts.set(host.bundlePath, entry);
    if (entry.host.pid !== host.record.pid) entry.reasons.push("host-ambiguous");
    const reasons = serverReasons(server, byPid.get(server.pid), host, byPid, uid);
    if (reasons.length) entry.skipped.push({ pid: server.pid, reasons });
    else entry.candidates.push(pick(server, SERVER_FIELDS));
  }
  // A running app with no qualifying server is reported, never skipped silently.
  for (const record of processes) {
    const bundlePath = mainAppBundlePath(record.executable);
    if (!bundlePath || record.uid !== uid || hosts.has(bundlePath)) continue;
    hosts.set(bundlePath, { kind: hostKind(bundlePath), bundlePath, host: pick(record, SERVER_FIELDS), reasons: [], candidates: [], skipped: [] });
  }
  for (const entry of hosts.values()) {
    if (processes.filter((record) => record.executable === entry.host.executable).length !== 1) entry.reasons.push("host-ambiguous");
    if (entry.candidates.length !== 1) entry.reasons.push(entry.candidates.length ? "server-ambiguous" : "server-not-found");
    entry.reasons = [...new Set(entry.reasons)];
    entry.server = entry.reasons.length ? null : entry.candidates[0];
  }
  return { gap: null, hosts: [...hosts.values()] };
}

function exactlyPresent(expected, readIdentity, fields) {
  let observation;
  try {
    observation = readIdentity(expected.pid);
  } catch {
    return false;
  }
  return observation?.state === "present" && validObservedIdentity(observation.identity)
    && identityDifferences(expected, observation.identity, fields).length === 0;
}

// The server's Codex activity at evaluation time `at`: a full read (open
// turns, rollouts), or with `latestOnly` just the newest write. Recent writes
// short-circuit either. One `at` per pass, fixed before its first read, is
// shared with `gate`, so a write after it is busy and a probe's own run time
// cannot age a recent write into quiet.
function readActivity(deps, target, at, latestOnly = false) {
  try {
    return deps.readDesktopActivity({ serverPid: target.server.pid, nowMs: at, busyWithinMs: deps.timing.quietMs, latestOnly });
  } catch {
    return null;
  }
}

// The turn gate at `at`: unknown activity, an open turn, recent writes or a
// recent server child is busy, and so is a full read that stopped early on
// a recent write. The app stays open, so its being frontmost does not matter.
function gate(deps, target, activity, inventory, at) {
  const reasons = desktopBusyReasons({
    activity, inventory, serverPid: target.server.pid, bundleId: null, nowMs: at, idleMs: deps.timing.quietMs,
  });
  if (activity?.recentWrite && !reasons.includes("codex-activity-recent")) reasons.push("codex-activity-recent");
  target.gate = {
    reasons,
    unknown: activity?.complete ? null : activity?.unknown ?? "desktop-activity-unavailable",
    // Thread ids only: titles stay out of output and receipts.
    openThreads: (activity?.openTurns ?? []).map((turn) => turn.threadId ?? null),
  };
  return reasons;
}

const NO_PROCESSES = Object.freeze({ processes: [] });

function emptyResult(mode) {
  return {
    schemaVersion: 1,
    action: "restart-app-servers",
    mode,
    status: "refused",
    hosts: [],
    advice: [],
    receipt: null,
    verification: { mutationAttempted: false, complete: false, missingEvidence: [] },
  };
}

// The hosts to act on: every running supported app, or the one named. An
// app that is not running is reported, never opened.
function plan(deps, options, result) {
  if ((options.platform ?? process.platform) !== "darwin") refuse("unsupported-platform");
  if (options.host !== "all" && !HOST_KINDS.has(options.host)) refuse("invalid-host");
  const inventory = deps.collectInventory();
  const found = findDesktopServers(inventory, { uid: deps.uid, now: deps.now() });
  if (found.gap) refuse(found.gap);
  const hosts = found.hosts.filter((entry) => options.host === "all" || entry.kind === options.host);
  result.hosts = hosts.map(({ candidates, ...entry }) => {
    let bundleId = null;
    try {
      bundleId = deps.readBundleIdentifier(entry.bundlePath);
    } catch {}
    return { ...entry, bundleId };
  });
  if (!hosts.length) refuse("desktop-host-not-running");
  const ineligible = result.hosts.filter((entry) => entry.reasons.length);
  for (const entry of ineligible) {
    result.advice.push(entry.kind + ": no app-server to restart (" + entry.reasons.join(", ") + "); quit and reopen the app, or choose another --host");
  }
  if (ineligible.length) refuse(ineligible[0].reasons[0]);
  const chain = processAncestry(deps.selfPid, new Map((inventory.processes ?? []).map((record) => [record.pid, record])));
  return { inventory, inside: !chain || result.hosts.some((entry) => chain.includes(entry.server.pid)) };
}

function sameTargets(planned, expected) {
  return planned.length === expected.length && expected.every((want) => planned.some((entry) => (
    entry.bundlePath === want.bundlePath
    && !identityDifferences(entry.server, want.server, SERVER_FIELDS).length
    && !identityDifferences(entry.host, want.host, SERVER_FIELDS).length
  )));
}

// One look at the host after the signal. Only a single, verified server
// that started at or after the signal, under the same host birth with no
// ambiguity, is a refresh.
function replacementState(deps, target, signalAtMs, before) {
  if (!exactlyPresent(target.host, deps.readIdentity, REVALIDATED_IDENTITY_FIELDS)) return { status: "host-exited" };
  const oldState = observeBirth(target.server, deps.readIdentity);
  if (oldState === "present") return { status: "old-server-survived" };
  if (oldState !== "gone") return { status: "old-server-unverified" };
  let entry = null;
  try {
    entry = findDesktopServers(deps.collectInventory(), { uid: deps.uid, now: deps.now() }).hosts
      .find((item) => item.bundlePath === target.bundlePath) ?? null;
  } catch {}
  if (!entry || entry.reasons.includes("server-not-found")) return { status: "replacement-missing" };
  if (entry.reasons.length || identityDifferences(entry.host, target.host, SERVER_FIELDS).length) {
    return { status: "replacement-ambiguous" };
  }
  // Any birth seen before the signal is not a replacement, and ps start
  // times have one-second resolution.
  if (before.has(entry.server.pid + "@" + entry.server.startTime)
    || Date.parse(entry.server.startTime) < Math.floor(signalAtMs / 1000) * 1000) return { status: "replacement-not-fresh" };
  if (!exactlyPresent(entry.server, deps.readIdentity, SERVER_FIELDS)) return { status: "replacement-unverified" };
  return { status: "restarted", server: entry.server };
}

function awaitReplacement(deps, target, before) {
  const signalAtMs = Date.parse(target.signalled.at);
  const deadline = deps.now() + deps.timing.respawnMs;
  for (;;) {
    const outcome = replacementState(deps, target, signalAtMs, before);
    if (["restarted", "host-exited"].includes(outcome.status) || deps.now() >= deadline) return outcome;
    deps.sleep(deps.timing.pollMs);
  }
}

const REOPEN = "quit and reopen the app to restore a known-good app-server";
const ADVICE = {
  "replacement-missing": "no new app-server appeared; " + REOPEN,
  "replacement-ambiguous": "the app's app-servers could not be told apart; " + REOPEN,
  "replacement-not-fresh": "no app-server newer than the signal appeared; " + REOPEN,
  "replacement-unverified": "the new app-server's identity could not be confirmed; " + REOPEN,
  "old-server-survived": "the old app-server ignored SIGTERM and was not force-killed; " + REOPEN,
  "old-server-unverified": "whether the old app-server exited could not be read; " + REOPEN,
  "host-exited": "the app itself exited; reopen it",
};

// Under the mutation lock. Every selected host passes the full activity
// read first, so one busy peer stops them all. After those slow reads come
// the latest writes once more and one final process list, reclassified,
// that every signal relies on. Exact identities are read last, and each
// signal follows its own check at once. Replacements are awaited after.
function restartLocked(deps, result, txn, deadlineMs) {
  const targets = result.hosts;
  const at = deps.now();
  for (const target of targets) {
    if (gate(deps, target, readActivity(deps, target, at), NO_PROCESSES, at).length) refuse("desktop-busy");
  }
  const latest = targets.map((target) => readActivity(deps, target, at, true));
  const inventory = deps.collectInventory();
  const again = findDesktopServers(inventory, { uid: deps.uid, now: deps.now() });
  const selected = again.hosts.filter((entry) => targets.some((target) => target.bundlePath === entry.bundlePath));
  if (again.gap || selected.some((entry) => entry.reasons.length) || !sameTargets(selected, targets)) refuse("restart-target-changed");
  if (targets.some((target, index) => gate(deps, target, latest[index], inventory, at).length)) refuse("desktop-busy");
  const chain = processAncestry(deps.selfPid, new Map((inventory.processes ?? []).map((record) => [record.pid, record])));
  if (!chain || targets.some((target) => chain.includes(target.server.pid))) refuse("restart-inside-app-server");
  if (Number.isFinite(deadlineMs) && deps.now() >= deadlineMs) refuse("handoff-deadline-passed");
  const before = new Set((inventory.processes ?? []).map((record) => record.pid + "@" + record.startTime));
  for (const target of targets) {
    try {
      if (!exactlyPresent(target.host, deps.readIdentity, REVALIDATED_IDENTITY_FIELDS)
        || !exactlyPresent(target.server, deps.readIdentity, SERVER_FIELDS)) refuse("restart-target-changed");
      const pid = target.server.pid;
      if (pid <= 1 || pid === target.host.pid || pid === deps.selfPid) refuse("signal-target-invalid");
      txn.attempted();
      target.signalled = { pid, signal: "SIGTERM", at: new Date(deps.now()).toISOString() };
      try {
        deps.signal(pid, "SIGTERM");
      } catch (error) {
        if (error?.code !== "ESRCH") throw new CleanupRefusal("signal-failed");
      }
    } catch (error) {
      const code = error instanceof CleanupRefusal ? error.code : "restart-evidence-failed";
      target.outcome = { status: "not-restarted", reason: code };
      if (!txn.hasAttempted) throw error;
      txn.fail(code);
    }
  }
  for (const target of targets.filter((item) => item.signalled && !item.outcome)) {
    target.outcome = awaitReplacement(deps, target, before);
    if (target.outcome.status !== "restarted") {
      txn.fail(target.outcome.status);
      result.advice.push(target.kind + ": " + ADVICE[target.outcome.status]);
    }
  }
}

/** Dry run (default) or --apply. */
export function restartAppServers(options, deps) {
  const result = emptyResult(options.apply ? "apply" : "dry-run");
  if (!options.apply) {
    try {
      const at = deps.now();
      const { inventory, inside } = plan(deps, options, result);
      const busy = result.hosts.filter((target) => gate(deps, target, readActivity(deps, target, at), inventory, at).length);
      if (inside) result.advice.push("this process runs under a target app-server; from inside the app use --apply --after-turn");
      result.status = busy.length ? "refused" : "healthy";
      if (busy.length) result.verification.missingEvidence.push("desktop-busy");
      else result.verification.complete = true;
    } catch (error) {
      result.verification.missingEvidence.push(error instanceof CleanupRefusal ? error.code : "restart-evidence-failed");
    }
    return { result, exitCode: EXIT_CODES[result.status] };
  }
  return runMutation(result, { lock: deps.lock }, {
    unexpected: { code: "restart-evidence-failed", status: "refused" },
    prepare: () => {
      const planned = plan(deps, options, result);
      if (options.expected && !sameTargets(result.hosts, options.expected)) refuse("restart-target-changed");
      if (planned.inside) refuse("restart-inside-app-server");
      return planned;
    },
    mutate: (_planned, txn) => restartLocked(deps, result, txn, options.deadlineMs),
  });
}

export function restartReceiptDirectory(env = process.env) {
  return path.join(hookStateDirectory(env), "restarts");
}

const RECEIPT_NAME = /^restart-[\w-]+\.json$/;
const MAX_RECEIPT_BYTES = 1024 * 1024;

// The receipt directory must be this user's own 0700 directory.
function privateDirectory(fsApi, directory, uid) {
  const state = fsApi.lstatSync(directory);
  if (state.isSymbolicLink() || !state.isDirectory() || state.uid !== uid || (state.mode & 0o077) !== 0) {
    throw new Error("restart-receipt-directory-unsafe");
  }
}

// A private receipt: a 0600 file this user owns, replaced atomically.
export function writeRestartReceipt(file, receipt, { fsApi = fs, uid = callerUid() } = {}) {
  const directory = path.dirname(file);
  fsApi.mkdirSync(directory, { recursive: true, mode: 0o700 });
  privateDirectory(fsApi, directory, uid);
  const temporary = path.join(directory, "." + path.basename(file) + "." + randomBytes(6).toString("hex") + ".tmp");
  const { O_WRONLY, O_CREAT, O_EXCL, O_NOFOLLOW } = fsApi.constants;
  const descriptor = fsApi.openSync(temporary, O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW, 0o600);
  try {
    fsApi.writeFileSync(descriptor, JSON.stringify(receipt, null, 2) + "\n", "utf8");
    fsApi.fsyncSync(descriptor);
  } finally {
    fsApi.closeSync(descriptor);
  }
  fsApi.renameSync(temporary, file);
  return file;
}

// Read a receipt only if it is still that private file.
export function readRestartReceipt(file, { fsApi = fs, uid = callerUid() } = {}) {
  privateDirectory(fsApi, path.dirname(file), uid);
  const before = fsApi.lstatSync(file);
  if (before.isSymbolicLink() || !before.isFile() || before.uid !== uid || before.nlink !== 1
    || (before.mode & 0o777) !== 0o600 || before.size > MAX_RECEIPT_BYTES) throw new Error("restart-receipt-unsafe");
  const descriptor = fsApi.openSync(file, fsApi.constants.O_RDONLY | fsApi.constants.O_NOFOLLOW);
  try {
    const opened = fsApi.fstatSync(descriptor);
    if (opened.dev !== before.dev || opened.ino !== before.ino) throw new Error("restart-receipt-changed");
    return JSON.parse(fsApi.readFileSync(descriptor, "utf8"));
  } finally {
    fsApi.closeSync(descriptor);
  }
}

/**
 * --apply --after-turn: plan now, write a private receipt holding the
 * targets and a one-time nonce, and start one detached handoff that knows
 * only the receipt path and nonce. It returns at once.
 */
export function scheduleAfterTurn(options, deps) {
  const result = emptyResult("after-turn");
  try {
    plan(deps, options, result);
    const stamp = new Date(deps.now()).toISOString().replace(/[:.]/g, "-");
    const file = path.join(deps.receiptDirectory(), "restart-" + stamp + "-" + randomBytes(4).toString("hex") + ".json");
    const targets = result.hosts.map(({ kind, bundlePath, host, server }) => ({ kind, bundlePath, host, server }));
    const handoff = { host: options.host, targets };
    const nonce = randomBytes(16).toString("hex");
    const createdAt = new Date(deps.now()).toISOString();
    deps.writeReceipt(file, { schema: RESTART_RECEIPT_SCHEMA, status: "waiting", nonce, createdAt, updatedAt: createdAt, handoff });
    result.receipt = file;
    let child = null;
    try {
      child = deps.spawnHandoff({ receipt: file, nonce });
    } catch {}
    if (!Number.isInteger(child?.pid) || child.pid <= 0) {
      deps.writeReceipt(file, { schema: RESTART_RECEIPT_SCHEMA, status: "handoff-spawn-failed", handoff });
      refuse("handoff-spawn-failed");
    }
    result.handoffPid = child.pid;
    result.status = "scheduled";
    result.verification.complete = true;
    return { result, exitCode: EXIT_CODES.healthy };
  } catch (error) {
    result.verification.missingEvidence.push(error instanceof CleanupRefusal ? error.code : "restart-evidence-failed");
    return { result, exitCode: EXIT_CODES.refused };
  }
}

function validTargets(handoff) {
  return (handoff?.host === "all" || HOST_KINDS.has(handoff?.host))
    && Array.isArray(handoff.targets) && handoff.targets.length > 0
    && handoff.targets.every((target) => MAIN_APP_BUNDLE.test(target?.bundlePath ?? "")
      && validObservedIdentity(target.host) && validObservedIdentity(target.server));
}

/**
 * The detached handoff. It acts only on a private, still-waiting receipt
 * whose nonce matches, and must claim it (dropping the nonce, so the same
 * token cannot run twice) before anything else. It waits on the cheap
 * latest-write read until every target is quiet, then runs the locked
 * restart, which does the full reads; a busy refusal there waits on. The
 * deadline counts from the receipt's creation. Every outcome is written to
 * the receipt, and a failed write is itself a failure.
 */
export function runHandoff(token, deps) {
  const file = token?.receipt;
  if (typeof file !== "string" || path.dirname(file) !== deps.receiptDirectory() || !RECEIPT_NAME.test(path.basename(file))
    || typeof token.nonce !== "string" || !token.nonce) return { status: "invalid-handoff" };
  let stored = null;
  try {
    stored = deps.readReceipt(file);
  } catch {}
  const createdMs = Date.parse(stored?.createdAt ?? "");
  if (stored?.schema !== RESTART_RECEIPT_SCHEMA || stored.status !== "waiting" || stored.nonce !== token.nonce
    || !Number.isFinite(createdMs) || !validTargets(stored.handoff)) return { status: "invalid-handoff" };
  const handoff = stored.handoff;
  const write = (status, extra) => {
    try {
      deps.writeReceipt(file, {
        schema: RESTART_RECEIPT_SCHEMA, status, createdAt: stored.createdAt, updatedAt: new Date(deps.now()).toISOString(),
        handoffPid: deps.selfPid, handoff, ...extra,
      });
      return true;
    } catch {
      return false;
    }
  };
  const finish = (status, extra = {}) => (write(status, extra) ? { status, ...extra } : { status: "receipt-write-failed", outcome: status, ...extra });
  if (!write("running", {})) return { status: "receipt-claim-failed" };
  const deadline = createdMs + deps.timing.turnWaitMs;
  let reasons = [];
  for (;;) {
    if (deps.now() >= deadline) return finish("skipped-busy-timeout", { reasons });
    const changed = handoff.targets.some((target) => (
      !exactlyPresent(target.host, deps.readIdentity, REVALIDATED_IDENTITY_FIELDS)
      || !exactlyPresent(target.server, deps.readIdentity, SERVER_FIELDS)
    ));
    if (changed) return finish("skipped-target-changed");
    const at = deps.now();
    reasons = [...new Set(handoff.targets.flatMap((target) => gate(deps, { ...target }, readActivity(deps, target, at, true), NO_PROCESSES, at)))];
    if (!reasons.length) {
      const { result } = restartAppServers({
        apply: true, host: handoff.host, expected: handoff.targets, deadlineMs: deadline, platform: deps.platform,
      }, deps);
      const { mutationAttempted, missingEvidence } = result.verification;
      if (mutationAttempted || !missingEvidence.includes("desktop-busy")) {
        return finish(result.status === "healthy" ? "restarted" : result.status, { result });
      }
      reasons = [...new Set(result.hosts.flatMap((target) => target.gate?.reasons ?? []))];
    }
    deps.sleep(deps.timing.handoffPollMs);
  }
}

export function spawnDetached(token, { spawnProcess = spawn, execPath = process.execPath } = {}) {
  const child = spawnProcess(execPath, [fileURLToPath(import.meta.url), "--apply", "--handoff", JSON.stringify(token)], {
    detached: true,
    stdio: "ignore",
  });
  child.on?.("error", () => {});
  child.unref?.();
  return { pid: child.pid ?? null };
}

export function defaultRestartDeps({ runner = defaultRunner, uid = callerUid(), env = process.env } = {}) {
  return {
    uid,
    selfPid: process.pid,
    // The handoff's platform check uses this, never a receipt or argv value.
    platform: process.platform,
    timing: RESTART_TIMING,
    collectInventory: () => collectMacOSInventory({ runner, platform: "darwin" }),
    readIdentity: (pid) => collectExactProcessIdentity(pid, { runner }),
    readBundleIdentifier: (bundlePath) => readBundleIdentifier(runner, bundlePath),
    readDesktopActivity: (context) => readDesktopActivity({ runner, ...context }),
    signal: signalExactPid,
    sleep: sleepSync,
    now: () => Date.now(),
    lock: createMutationLock({ uid }),
    receiptDirectory: () => restartReceiptDirectory(env),
    writeReceipt: (file, receipt) => writeRestartReceipt(file, receipt, { uid }),
    readReceipt: (file) => readRestartReceipt(file, { uid }),
    // One process in its own session, so the end of the caller's command or
    // turn does not end it; it exits after one bounded attempt.
    spawnHandoff: (token) => spawnDetached(token),
  };
}

export function parseArgs(argv) {
  const options = { host: "all", apply: false, afterTurn: false, json: false, handoff: null };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--apply") options.apply = true;
    else if (arg === "--after-turn") options.afterTurn = true;
    else if (arg === "--json") options.json = true;
    else if (arg === "--host" && index + 1 < argv.length) options.host = argv[++index];
    else if (arg === "--handoff" && index + 1 < argv.length) options.handoff = argv[++index];
    else return { error: "unknown argument: " + arg };
  }
  if ((options.afterTurn || options.handoff) && !options.apply) return { error: "--after-turn requires --apply" };
  if (options.host !== "all" && !HOST_KINDS.has(options.host)) return { error: "--host must be chatgpt, codex or all" };
  return options;
}

export function renderText(result) {
  const lines = ["restart-app-servers " + result.mode + ": " + result.status];
  for (const target of result.hosts) {
    const server = target.server ? "server " + target.server.pid + " (started " + target.server.startTime + ")" : "no eligible server";
    lines.push("  " + target.kind + " " + target.bundlePath + " host " + target.host.pid + ", " + server
      + (target.reasons.length ? ": " + target.reasons.join(", ") : ""));
    for (const skipped of target.skipped) lines.push("    left alone: " + skipped.pid + " (" + skipped.reasons.join(", ") + ")");
    if (target.gate?.reasons.length) {
      lines.push("    busy: " + target.gate.reasons.join(", ") + (target.gate.unknown ? " (" + target.gate.unknown + ")" : ""));
    }
    if (target.gate?.openThreads.length) lines.push("    open turns in threads: " + target.gate.openThreads.join(", "));
    const outcome = target.outcome;
    if (outcome) {
      const replacement = outcome.server ? ": new server " + outcome.server.pid + " started after the signal" : "";
      lines.push("    " + outcome.status + replacement + (outcome.reason ? " (" + outcome.reason + ")" : ""));
    } else if (result.mode === "dry-run" && target.server) {
      lines.push("    would send SIGTERM to " + target.server.pid + " only");
    }
  }
  if (result.receipt) lines.push("  receipt: " + result.receipt + (result.handoffPid ? " (handoff pid " + result.handoffPid + ")" : ""));
  for (const advice of result.advice) lines.push("  advice: " + advice);
  if (result.verification.missingEvidence.length) lines.push("  reasons: " + result.verification.missingEvidence.join(", "));
  return lines.join("\n");
}

export function main(argv = process.argv.slice(2), deps = defaultRestartDeps(), stdout = process.stdout) {
  const options = parseArgs(argv);
  if (options.error) {
    process.stderr.write(options.error + "\nusage: restart-app-servers.mjs [--host chatgpt|codex|all] [--apply [--after-turn]] [--json]\n");
    return EXIT_CODES.refused;
  }
  if (options.handoff) {
    let token = null;
    try {
      token = JSON.parse(options.handoff);
    } catch {}
    return runHandoff(token, deps).status === "restarted" ? EXIT_CODES.healthy : EXIT_CODES.failed;
  }
  const { result, exitCode } = options.afterTurn ? scheduleAfterTurn(options, deps) : restartAppServers(options, deps);
  stdout.write((options.json ? JSON.stringify(result, null, 2) : renderText(result)) + "\n");
  return exitCode;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  process.exitCode = main();
}
