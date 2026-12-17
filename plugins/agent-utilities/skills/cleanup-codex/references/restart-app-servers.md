# Restarting a desktop app's app-server

`scripts/restart-app-servers.mjs` restarts the app-server that the ChatGPT or
Codex app hosts, for when MCP tools stay stale after a change and the app
offers no supported reload. The app stays open:

```bash
node "$SKILL_DIR/scripts/restart-app-servers.mjs"                 # dry run
node "$SKILL_DIR/scripts/restart-app-servers.mjs" --apply         # from a terminal outside the app
node "$SKILL_DIR/scripts/restart-app-servers.mjs" --apply --after-turn   # from a chat inside the app
```

`--host chatgpt|codex|all` picks the app (default `all`: every supported app
that is running; an app that is not running is reported and never opened).
`--json` prints the structured result. Without `--apply` nothing changes.

**Which server.** Per app, exactly one app-server of yours whose executable
lies inside that app's bundle and whose every ancestor up to the single main
app process is the app's own helper. A server with `--listen`/`--remote` or
remote clients, a binary from elsewhere (a project build), a detached daemon,
and servers under VS Code, OpenCodex or any other app are listed or ignored,
never signalled. Two main processes, or two qualifying servers or none,
refuse; a running app with no qualifying server is named with the advice to
quit and reopen it or choose another `--host`.

**When.** Restarting ends every turn that server runs, so it refuses
(`desktop-busy`) while any thread in the server's Codex home has an open turn
or tool call, Codex wrote anything in the last 30 seconds, the server started
a child in that window, or any of this cannot be read. An open turn left by a
crash also blocks until it is finished, cancelled or archived in the app.
Long turns are read as far back as 64 MiB of rollout, beyond which they stay
unknown, which counts as busy. With `--host all`, every selected app must pass
before the first signal.

**How.** Under the shared mutation lock it reads every target's activity in
full, then the newest writes once more and one final process list, which it
reclassifies (a new turn, child, proxy client or second server on any
selected app stops the run). Last it rereads the app's and the server's
exact PID, UID, start time, executable, parent and process group, and sends
SIGTERM to that one PID. The app, process groups and anything matched by
name are never signalled, and the server is never force-killed.

**The app must respawn it.** The app owns the server's stdio, so only the app
can start the replacement; this script never starts one. It waits up to 60
seconds for exactly one verified server under the same app process that was
absent from that final process list and started at or after the signal.
Anything else fails with exit `3`:
`replacement-missing`, `replacement-not-fresh`, `replacement-ambiguous`,
`replacement-unverified`, `old-server-survived`, `old-server-unverified` or
`host-exited`. The fix for each is the same: quit and reopen the app.

**From inside the app.** A chat runs under the very server it would restart,
so `--apply` refuses there (`restart-inside-app-server`). `--apply
--after-turn` plans the restart, writes a private receipt (a 0600 file in a
0700 `restarts/` directory under `$XDG_STATE_HOME/railyard/cleanup-codex`,
else `~/Library/Application Support/railyard/cleanup-codex`) holding the
targets and a one-time nonce, and starts one detached process in its own
session, then returns. That process must first claim the receipt
(`receipt-claim-failed` otherwise). Every 15 seconds it checks the targets
are unchanged (`skipped-target-changed`) and the newest writes are quiet,
then runs the same locked restart, waiting on if that finds an open turn. It
gives up (`skipped-busy-timeout`) 15 minutes after scheduling, a limit
rechecked just before the signal. It writes its final status (`restarted`,
a skip, `refused` or `failed` with the full result) to the receipt and
exits; nothing persists. A receipt it cannot write makes the run a failure
(`receipt-write-failed`). Finish the turn
promptly after scheduling, and read the receipt in a later turn to see what
happened.

## Checking the result

`--apply` reports `restarted` with the new server's PID. A handoff's receipt
ends as `restarted`, `skipped-target-changed`, `skipped-busy-timeout`,
`refused` or `failed`; a receipt still `waiting` or `running` means the
handoff has not finished or died. Either way, open a new session and confirm
its tool list shows the change.
