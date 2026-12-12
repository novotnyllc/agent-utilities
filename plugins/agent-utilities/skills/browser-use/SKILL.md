---
name: browser-use
description: "Control the user's existing signed-in browser: Ardia background tabs first, then Chrome's native tool, with direct DevTools attachment only as a last fallback."
---

# Browser Use

Control the user's existing real signed-in browser profile, especially for login-dependent work and live UI verification.

Config repair details live in `mcporter-config.md`.

## Route

1. **Ardia first** (`ardia browse`) when it is installed (`ardia --version`) and
   reachable (`ardia windows --json >/dev/null` exits 0; discard the output so
   unrelated open tabs are not logged). Load the `ardia` skill when
   present, or read `ardia --skill` / `ardia browse --help`. Ardia reuses the
   user's real logins and cookies and works in its own **background tabs**
   without stealing focus: `ardia browse open <url> --read` (non-sensitive URLs
   only), `batch`, `screenshot`, then `close` every tab you opened. Prefer DOM snapshots
   (`snapshot -i`, `read`) over screenshots. Reserve `ardia browse here` for
   requests that explicitly target the user's currently active tab, never for
   autonomous background runs. `ardia browse open` takes the URL as a process
   argument and echoes it back, so never pass a credential-bearing URL (magic
   link, OAuth callback, sign-in URL) to it; handle those with the mode-0600
   file-reference form in Argument and Output Mechanics below. If Ardia exits `2` **mid-action** (connection
   closed during a click or submit), verify whether the action already took
   effect before retrying, so state-changing steps are never double-submitted.
2. **Chrome native browser tool** when Chrome-specific profile or extensions are
   required, or Ardia is unreachable before acting (`ardia windows --json >/dev/null` fails
   with exit `2`). Use it only when callable in the active session; installed on
   disk is not enough. In Codex, this is usually the `Chrome` or
   `Chrome [Internal]` plugin.
3. **Direct Chrome DevTools (CDP) via mcporter** strictly as the last fallback.
4. **Headless Playwright** only for clean-room E2E suites or viewport
   matrices, never as a substitute for the signed-in profile. Cover **Desktop +
   Mobile Chromium & WebKit** (four projects: desktop and mobile viewports on
   each engine). Run every project headless (`headless: true` /
   `--headless=new`); never launch a headed window on the user's workstation.

**The ordering is the point.** Direct CDP attachment exposes the full
real-profile tab set and can raise Chrome's blocking **Allow remote debugging?**
prompt, so it is what you fall back TO, never what you reach for first. A run
that opens with CDP has skipped the route, not taken it.

Never use isolated Chrome, the Codex in-app browser, Puppeteer, AppleScript,
`osascript`, generic GUI scripting, or macOS `open` as a browser-control
substitute unless the user explicitly asks for an isolated or new browser.
Peekaboo is allowed only for Chrome or extension setup and visible prompts.
Login-heavy sites often depend on the real profile's cookies, SSO, device trust,
and extensions.

For a rendered-browser bug, prove behavior through the real profile (Ardia or
Chrome). Treat `curl`, source inspection, API checks, and isolated test
browsers as supporting evidence, not substitutes for live UI proof.

## Evidence over time

For bugs involving motion, timing, or sound, use the shortest relevant clip
if the session supports inspecting it and the capture and analysis route is
authorized. Prefer an existing recording. Limit capture to the target and
keep unrelated tabs, conversations, and credentials out. Follow the same
browser route and focus rules. If the clip cannot be captured or inspected on
an authorized route, use permitted screenshots or ordered frames for motion
and existing transcripts for speech. Report what the fallback cannot verify,
such as audio quality. Keep DOM, tests, or measurements for the pass/fail
checks they can establish.

## Typical Flow (CDP via mcporter)

These commands apply to route 3. For Ardia, follow its skill. List pages, select only a shared target, snapshot before acting, and use fresh
snapshot UIDs. Prefer DOM snapshots over screenshots unless layout matters.

```bash
mcporter call chrome-devtools.list_pages --args '{}' --output text
mcporter call chrome-devtools.select_page --args '{"pageId":9}' --output text
mcporter call chrome-devtools.take_snapshot --args '{}' --output text
mcporter call chrome-devtools.click --args '{"uid":"1_38","includeSnapshot":true}' --output text
mcporter call chrome-devtools.fill --args '{"uid":"1_13","value":"text","includeSnapshot":true}' --output text
mcporter call chrome-devtools.evaluate_script --args '{"function":"() => document.title"}' --output json
```

For live UI proof, capture the current page state before the action, perform
the requested interaction, then snapshot or evaluate the rendered result.
Keep secrets out of DOM, input, network, console, and screenshot output. For
credential checks, return only safe shape such as present/absent, length,
status code, or account/organization label.

If automation is unavailable, report the verification gap instead of silently switching to prohibited or isolated tooling.

## Argument and Output Mechanics

`--args` accepts inline JSON only. It does not read `@file`. Flag-style named
arguments do:

```bash
mcporter call chrome-devtools.navigate_page url=@/tmp/target-url.txt --output text >/dev/null
mcporter call chrome-devtools.evaluate_script function=@/tmp/probe.js --output json
```

Treat this as a safety primitive, not just ergonomics. A sign-in URL, magic
link, or callback URL is credential-equivalent: write it to a mode-0600 file and
pass it by file reference so it never reaches shell history, process arguments,
or captured tool output. The same form carries a multi-line JavaScript function
without quoting or control-character errors.

File reference does not stop the response from echoing the URL: Chrome DevTools
`navigate_page` repeats the original URL in its output even after a redirect.
For a credential-bearing URL, suppress the raw output
(`mcporter call chrome-devtools.navigate_page url=@/tmp/target-url.txt >/dev/null`)
and verify the result in a separate `evaluate_script` call that returns only a
boolean for an expected signed-in UI element (for example
`() => !!document.querySelector('[data-testid="account-menu"]')`). Do not use
`take_snapshot` here: it echoes the current URL, which leaks callback tokens
while they are still in the address bar. Delete the URL file afterward.

Other call mechanics worth knowing before a login flow:

- Generic client defaults are 60 seconds for calls and 30 seconds for
  listings. Real navigation, snapshots, and consent pages can still exceed
  these, and the failure looks identical to a hung page. Pass an explicit
  `--timeout` (for example `--timeout 300000`) for slow startups or anything
  interactive.
- `take_screenshot` with `filePath` is confined to the server's configured
  workspace roots and refuses arbitrary paths. Omit `filePath`, read the
  base64 image from `--output json`, and decode it locally.
- `new_page` can fail with a restricted/unavailable tab when the target is not
  shared. Navigate an already-shared tab instead of creating one.
- `mcporter list <server> --schema` prints the real function signatures. Use it
  rather than guessing parameter names.

## Clicks That Do Not Click

A `click` by `uid` can return success and still do nothing: some pages bind
their handlers so that a synthetic click is ignored. Silence is not proof of
action, so verify state after every activation rather than assuming it worked.

When a click no-ops, drive the control from the keyboard with `press_key`
(`Tab`, `Shift+Tab`, `Enter`) and confirm focus with a screenshot before
committing. Focus rings are the only reliable evidence of which control is
about to receive `Enter`, and consent screens routinely put the safe-looking
prominent button next to a low-emphasis link that is the one you actually want.
Blind `Enter` on such a page picks the wrong control.

Snapshot `uid` values are invalidated by any navigation or re-render. Re-run
`take_snapshot` and re-resolve the `uid` after every step; a stale `uid`
reports that the element no longer exists, which is a cue to re-snapshot rather
than to retry the same call.

## Fallback: Full-Profile Direct Attachment (CDP)

Use this only after Ardia and a callable native Chrome tool have been ruled
out — not merely "not tried". It exposes the full real-profile tab set and can show
Chrome's blocking **Allow remote debugging?** prompt, which is exactly why it
is last.

When a visible, unambiguous Chrome prompt asks to allow the attachment, approve
it once, then rerun `list_pages`. If the prompt is absent, ambiguous, or the
retry fails, stop and ask the user or report that Chrome DevTools MCP is
unavailable. Do not loop approvals, repeatedly restart Chrome or mcporter, or
kill browser processes.

Verify that `list_pages` shows the intended real-profile tabs before acting, and
label this path as full-profile direct attachment so a reader can tell which
route actually ran.
