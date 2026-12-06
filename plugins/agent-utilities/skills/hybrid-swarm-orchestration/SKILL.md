---
name: hybrid-swarm-orchestration
description: "Orchestrate Antigravity Swarm, claude -p, codex exec, and ocx: Gemini/Claude/Codex model routing, multi-pool quota balancing, parallel PR waves, and Mergify gates."
---

# Hybrid Swarm & CLI Orchestration

Coordinate parallel multi-PR waves across Antigravity Swarm, Claude Code (`claude -p`), Codex (`codex exec`), and OpenCodex (`ocx`) with quality-first model routing and balanced multi-pool quota usage. Follow the target repository's own checks and merge policy, and use only the publishing, branch-push, and cleanup authority granted for the task.

## Coordinator vs. Orchestrator Mode

- **Multi-agent `/swarm` coordinator:** Run on **regular `Gemini 4 Neon (High)`** — not `Orchestrator (Neon)`. Swarm workers already act as executors, and `High` avoids the routine wakeup overhead of `XHigh`.
  - Step down to **`Gemini 4 Carbon (Medium)`** only below ~15% quota.
  - Reserve **`Gemini 4 Carbon (Low)`** strictly for thin CLI-wrapper workers, stall monitors, or `< 5%` emergency drain.
- **Single-agent (non-Swarm) Antigravity sessions:** Use **`Orchestrator (Neon)`** paired with a `Gemini 4 Carbon (High)`/`(Medium)` executor when one agent plans and performs many direct edits itself.
- **Keep the coordinator architectural:** Hold the repo dependency graph, disjoint file boundaries, cross-PR checks, and merge batching. Park with `swarm_wait` + `schedule(..., TimerCondition="never")` (6–10 min intervals so stray background/429 notifications do not cancel check timers) instead of polling loops.
- **Delegate heavy execution in one shell call:** Thin Swarm wrappers spend `2–3` turns max per PR launching `claude -p` or `codex exec` in persistent worktrees outside `/tmp`.

---

## Quality-First Builder Matrix

Verify `~/.codex/opencodex-catalog.json` or `~/.codex/models_cache.json` if model slugs change. Always pass `-m <slug>` explicitly to `codex exec`. **Hard rule: never route to `6.1`-generation models** — use current `6.2`, `Neon`, `Opus 5.5`, `Mythos 5.2`, or `Fable 5.2` models instead.

| Domain / Workload | Primary Model & Invocation | Guardrails & Notes |
| --- | --- | --- |
| **Core product, full-stack, simulation/rendering/runtime, architecture & complex debugging** | **`Gemini 4 Neon (High)`** (`Neon (XHigh)` or `Hydrogen (XHigh)` for novel math/GPU/concurrency root causes) | Primary builder for whole-repo invariants balancing product feel, correctness, and performance. |
| **Frontend UI, design systems, CSS/SVG craft, accessibility & visual polish** | **`Claude Opus 5.5 (High)`** via Antigravity, `claude -p --model claude-opus-5-5 --effort high`, or `codex exec -m anthropic/claude-opus-5-5` (`Claude Sonnet 5.5 (High)` for small scoped tweaks) | Require headless Desktop + Mobile Chromium & WebKit PNG inspection (touch targets `>= 44px`, contrast, focus restore, browser form-control resets). |
| **Compiler/AST tooling, build/bundler transforms, strict systems/WASM/hardening & adversarial review** | **`gpt-6.2-astra`** via `codex exec -m gpt-6.2-astra -c model_reasoning_effort='"high"'` (`xhigh` for deep hunts; `-s read-only` for pre-merge review gates) | Flagship for strict invariants and independent review. **Never** make `gpt-6.2-astra` sole lead on open-ended art direction or UX feel without a UX/product partner (`Gemini 4 Neon` or `Claude Opus 5.5`). |
| **Defensive cybersecurity, threat modeling, auth/RLS/CSP/XSS & secret-boundary audits** | **`Claude Mythos 5.2`** (`claude -p --model claude-mythos-5-2 --effort high` or `codex exec -m anthropic/claude-mythos-5-2`) paired with **`Daybreak Blue`** (`codex exec -m gpt-daybreak-blue-latest -c model_reasoning_effort='"high"'`, or `'xhigh'`) | `Claude Mythos 5.2` carries cyber-defense access as primary security specialist. `Daybreak Blue` is a gated `sol`-tier cyber-defense selector: use it **only** for blue-team scanning, vulnerability verification, and security cross-family review (never general feature work), and **always** override its `low` default effort with `high`/`xhigh`. |
| **Technical writing, guides, docs & editorial prose (`ce-noslop`)** | **`Claude Fable 5.2`** via `claude -p --model claude-fable-5-2` or `codex exec -m anthropic/claude-fable-5-2` | Strictly for prose and documentation. **Never** assign performance-sensitive JS or interactive runtime logic to `Fable`; pair `Gemini 4 Neon (High)` or `gpt-6.2-astra` for code. |
| **Visual screenshot & rendered-viewport inspection** | **`Claude Opus 5.5 (High)`**, **`Gemini 4 Neon (High)`**, or **`gpt-6.2-astra` (`high`)** multimodal directly | Inspect rendered UI and CAD orthographic/isometric screenshots natively without legacy vision models. |
| **Mechanical plumbing only** (rebases, lockfile/vendor bumps, CI/infra scripts, file moves, bounded conflict resolution) | **`gpt-6.2-sol`** (`-c model_reasoning_effort='"high"'`) or **`Gemini 4 Carbon (Medium)`** | **Forbidden** for nuanced feature design, UI craft, shaders, physics/simulation, or reverse engineering. |
| **High-volume mechanical relief valve (optional)** | **`zai/glm-5.4`** (`high`) via `codex exec` | Repetitive mechanical sweeps only when primary pools tighten; never for core engineering, UI craft, or security. |

### Reverse Engineering & Clean-Room Reconstruction

Route by stage when running binary analysis, protocol recovery, or clean-room rebuilds (e.g., `reverse-engineer-anything` and `clean-room-rebuild` workflows):

1. **Static binary, decompilation, IDA MCP, protocol & obfuscated bundle analysis:**
   - **`gpt-6.2-astra` (`high` / `xhigh`)** + **`Claude Mythos 5.2` (`high`)** — flagship pair for decompiled native/managed/WASM/bytecode analysis, IDA MCP struct/xref/calling-convention recovery, obfuscated JS/Electron unpacking, and exact wire-protocol/state-machine reconstruction (`Mythos 5.2` brings cyber-defense capabilities; `gpt-6.2-astra` excels at bit-exact structures and control-flow invariants).
   - **`Daybreak Blue` (`gpt-daybreak-blue-latest`, `high` / `xhigh`)** — focused defensive cybersecurity, attack-surface, and IPC/entitlement-boundary analysis on shipped artifacts as a complementary cross-family check alongside `Mythos 5.2` (within its gated `sol`-tier cyber-defense scope).
2. **Large-artifact synthesis & multi-trace correlation:**
   - **`Gemini 4 Neon (High)` / `(XHigh)`** — best for holding large decompiled dumps, runtime traces, packet captures, and multi-binary IPC graphs together to synthesize an end-to-end architecture or behavior-only specification.
3. **Clean-room rebuild (two-phase isolation):**
   - **Phase 1 (Investigation — artifact-aware):** `gpt-6.2-astra`, `Claude Mythos 5.2`, or `Gemini 4 Neon (High)` authors a clean **behavior-only specification** with zero copied symbols or decompiled code.
   - **Phase 2 (Fresh rebuild — spec-only):** Route by target domain using the standard Builder Matrix (`Gemini 4 Neon (High)` for core engine/systems, `Claude Opus 5.5 (High)` for UI, `gpt-6.2-astra` for mutation-tested verification and protocol parity).
4. **Hard exclusions for RE:** Never use `6.1`-generation models, `gpt-6.2-sol`, `Claude Fable 5.2`, or `Gemini 4 Carbon` for binary, decompilation, or protocol reverse engineering.

### 3D Modeling & Parametric CAD (Provisional Routing + Calibration)

Empirical head-to-head CAD benchmarks across these models are not yet established. Treat CAD routing as **provisional** and calibrate it with real project data:

- **Provisional split:**
  - **`Gemini 4 Neon (High)`** or **`gpt-6.2-astra` (`high`)** — parametric constraint/tolerance math, clearances, interference checks, and CAD/MCP scripting (Autodesk Fusion, OpenSCAD, enclosures, assemblies).
  - **`Claude Opus 5.5 (High)`** — industrial-design aesthetics, ergonomics, and visual proportion critique.
  - **`Claude Opus 5.5 (High)`**, **`Gemini 4 Neon (High)`**, or **`gpt-6.2-astra` (`high`)** multimodal — inspecting rendered orthographic and isometric viewport screenshots.
- **Calibration loop:** Across the first 2–3 real CAD projects, track sketch/constraint-solver failure rates, parametric timeline cleanliness, and physical fit accuracy, then promote empirically verified winners into the main table above.

---

## Multi-Pool Quota Visibility & Balancing

### 1. Check OpenCodex (`ocx`) as Pooled Quota Source of Truth

Before routing a wave, inspect pooled Codex, Anthropic, and other provider accounts through `ocx`:

```bash
ocx status                       # proxy health, routing mode, OAuth reauth warnings
ocx provider quota --refresh     # fresh 5h/weekly/monthly utilization (omit --refresh for cached)
ocx provider resets              # recently detected quota resets
ocx account list                 # all pooled accounts (or filter: openai | anthropic)
ocx account refresh <provider>   # force-refresh a single provider's quota report
ocx usage --range today          # token usage breakdown (--provider <name> optional)
```

### 2. Balance Claude Across All Three Active Lanes

Check `ocx provider quota --refresh`, `swarm(action="models")`, and `claude auth status` (verifies active login/account identity, not remaining quota) before launching Claude-heavy waves so subscriptions drain evenly instead of exhausting one lane while others sit idle:

1. **Direct Claude inside Antigravity:** Use when Antigravity's third-party Claude bucket is healthy. *Stale-metadata trap:* after a `429 RESOURCE_EXHAUSTED`, `swarm(action="models")` can still display `"100%"` for `claude-*` models. Tell Swarm workers **never** to self-switch to `claude-*` inside Antigravity after a 429 — keep wrappers on `Gemini 4 Carbon (Low)` and shell out to CLI lanes. Kill idle `mentions_only=false` workers without open PRs so broadcasts do not wake them into 429 loops.
2. **Direct `claude -p` CLI:** Draws from the primary `claude.ai` subscription (`claude auth status`). Watch out in print mode: an exported `ANTHROPIC_API_KEY` takes precedence over stored subscription credentials and bills the API key instead.
3. **OpenCodex-pooled Claude:** `codex exec -m anthropic/claude-opus-5-5`, `anthropic/claude-mythos-5-2`, `anthropic/claude-fable-5-2`, or `cursor/claude-opus-5-5`, drawing from separate `ocx`-managed pools.

### 3. `codex exec` & `ocx` Invocation Hygiene

- **Always pass `-m <slug>` explicitly** to `codex exec`; never rely on `~/.codex/config.toml`'s default model.
- **Keep local `ocx` loopback out of sandbox proxies:** First try appending loopback to `NO_PROXY` (`NO_PROXY="${NO_PROXY:+$NO_PROXY,}127.0.0.1,localhost"`) so external proxy settings stay intact for child commands. If a sandboxed shell's proxy still rejects loopback calls (e.g., `Direct IP access is not allowed`), scope proxy unsetting strictly to the `ocx` or `codex exec` invocation when permitted by your environment:

```bash
env -u HTTP_PROXY -u HTTPS_PROXY -u http_proxy -u https_proxy \
  NO_PROXY=127.0.0.1,localhost codex exec -m <slug> ...
```

### 4. Three Quality-Preserving Quota Bands

Never degrade code quality early to save tokens; step down only at clear thresholds:

| Band (Remaining) | Routing Policy |
| --- | --- |
| **`100% → 30%` (Normal)** | Full quality-first matrix: `Gemini 4 Neon (High)` coordinator & primary builder, `Claude Opus 5.5 (High)` UI/design, `gpt-6.2-astra (high)` systems/review, `Claude Mythos 5.2` + `Daybreak Blue` security audits, balanced across Antigravity, `claude -p`, and `ocx` pools. |
| **`30% → 10%` (Paced)** | Keep flagship models on core engineering, UI craft, security, and adversarial review. Run thin `Gemini 4 Carbon (Low)` Swarm wrappers shelling out to whichever CLI pool has the most headroom in `ocx provider quota`. Step coordinator to `Gemini 4 Carbon (Medium)` below ~15%. Pause non-critical speculative work. |
| **`< 10%` (Emergency Drain)** | Stop launching new feature waves. Finish in-flight reviews, resolve threads, and drain the merge queue only. Drop coordinator to `Gemini 4 Carbon (Low)` below ~5% and route remaining diffs strictly to healthy external CLI pools. |

---

## Generalized Operational Guardrails

### Cross-Family Review Gate

Never merge non-trivial work reviewed only by the same model family that built it:
- **`Claude` builds** → `gpt-6.2-astra` (`-s read-only`) performs the adversarial engineering/correctness review.
- **`Codex` builds UX or visual work** → `Claude Opus 5.5 (High)` or `Gemini 4 Neon (High)` critiques layout, ergonomics, and rendered screenshots.
- **`Claude Fable` prose touching interactive code** → `Gemini 4 Neon (High)` or `gpt-6.2-astra` reviews the code path.
- **Security-sensitive boundaries** → cross-check `Claude Mythos 5.2` with `Daybreak Blue` (`gpt-daybreak-blue-latest`, `high`/`xhigh`) or `gpt-6.2-astra`.

### Strict File Boundaries & Persistent Worktrees

- Assign every parallel worker exact **owned paths** and **forbidden paths** in its brief.
- Sequence shared-spine refactors (central config, global schemas, build-pipeline transforms) **after** feature PRs merge so you rebase once instead of N times.
- Place worktrees and durable evidence outside `/tmp` (which reboots wipe) — e.g., `~/dev/<repo>-worktrees/<branch>` or `<repo>.worktrees/<branch>`.

### Never Steal Desktop Focus with Local Headed Browsers

- On the user's active local workstation, keep Playwright strictly headless (`headless: true`) and direct Chrome/Chromium invocations on `--headless=new`. Never launch headed browsers locally via `headless: false`, `--headed`, GUI `launchd` jobs, or foreground app activation.
- Run headed browser sessions or GPU browser profiling over SSH on a dedicated remote test host; if unavailable, keep local runs headless and record headed/GPU checks as pending.
- Include this rule in every worker brief that involves browser tests, screenshots, or profiling.

### Single-Shot Worker Briefs

Each CLI worker invocation (`WaitMsBeforeAsync=5000`, `NotificationTimeoutSeconds=900–1200`) should instruct the worker to:
1. Read repo `AGENTS.md` / design docs and live base-branch integration points first.
2. Implement strictly within owned file boundaries.
3. Run required checks (typecheck, targeted + burned-in unit/E2E tests, production build gates, and headless Desktop + Mobile Chromium & WebKit screenshots for UI work).
4. Commit cleanly; when pushing/PR publishing is authorized for the task, push, open a draft or held PR (adding `do-not-merge` if the repo uses Mergify, without adding extra CI-trigger labels when the merge queue runs the full suite), and request automated review (e.g., `@codex review`).

### Merge-Queue & Runner Hygiene (Mergify / Self-Hosted Runners)

- **Two-layer pre-queue gate:** Require `0` unresolved GitHub review threads (check GraphQL `reviewThreads`, fix valid findings, reply with evidence, resolve) **and** an independent **cross-family** read-only sign-off (`codex exec -m gpt-6.2-astra -c model_reasoning_effort='"high"' -s read-only` for non-Codex builds; `Claude Opus 5.5`, `Claude Mythos 5.2`, or `Gemini 4 Neon (High)` for `gpt-6.2-astra` builds).
- **Prevent label-gated CI storms:** If a workflow gates CI on a trigger label (e.g., `ci`) under `pull_request: types: [labeled]`, **remove that trigger label before removing `do-not-merge`** so Mergify's `queued`/`dequeued` label churn does not re-trigger the gated workflow ahead of the merge queue.
- **Cancel orphaned queue runs safely:** When a speculative batch resets or bisects, inspect `gh run list` for lingering `queued` runs on closed merge-queue branches and cancel them with `gh run cancel <id>` first. Escalate to `gh api -X POST repos/<owner>/<repo>/actions/runs/<id>/force-cancel` only when unstarted or stuck matrix runs ignore normal cancellation (since `force-cancel` can bypass `always()` cleanup jobs).
- **Batch disjoint approved PRs & respect host capacity:** Where the repository's Mergify queue allows multi-PR batching (`batch_size > 1`), remove `do-not-merge` together on 3–7 file-disjoint approved PRs inside `batch_max_wait_time`. Size self-hosted/WSL2 runner concurrency to leave host memory/commit headroom.
- **Clean up after merge:** Retire completed workers and remove clean, task-owned worktrees with `git worktree remove`. Preserve any unrelated edits and only destroy disposable task-owned local databases when authorized.

### End-of-Wave Whole-System Audit & Hardware Regression

During active multi-PR churn, enforce fast deterministic checks and perf gates on individual PRs. Once the full wave lands on the base branch, run **two final whole-system passes** via `gpt-6.2-astra` (`-s read-only`):
1. **Pass 1 — Whole-system correctness audit:** Check cross-feature state interactions, shared invariants, and end-to-end regressions across all newly combined PRs.
2. **Pass 2 — Multi-device / hardware regression verification:** Profile against baseline on target hardware before tagging, publishing, or vendoring downstream.
