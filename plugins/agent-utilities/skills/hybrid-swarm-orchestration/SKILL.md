---
name: hybrid-swarm-orchestration
description: >
  Quota-preserving multi-agent orchestration across Antigravity Swarm, Claude Code CLI (claude -p),
  and Codex CLI (codex exec). Use when coordinating multi-PR waves, conserving Antigravity quota,
  picking the right model across Claude/Codex/Gemini for UI, prose, WASM/GPU optimization, hardening,
  or adversarial review, or draining parallel PRs cleanly through Mergify and self-hosted ARC runners.
---

# Hybrid Swarm & CLI Orchestration

Coordinate large multi-PR campaigns while preserving the coordinator's Antigravity quota. Follow the repository's checks and merge policy, and use only the publishing and cleanup authority granted for the task.

## Core Principle: Coordinator Holds the Map, CLI Workers Burn the Tokens

Isolated single-PR workers typically deliver ~90% quality on pass 1: they nail local implementation and unit tests, yet miss cross-PR state interactions, subtle WebKit/Safari styling quirks, benchmark workload drift, or CI/Mergify amplification traps.

Close that last 10% without burning coordinator quota:

1. **Coordinator stays strictly lean and architectural** (`gemini-4-carbon-low` or `gemini-4-carbon-medium` when conserving quota):
   - Never run multi-step file-reading/editing loops inside Antigravity workers when quota is tight.
   - Own the whole-repo dependency graph, strict per-worker file boundaries, cross-PR interaction checks, Mergify batching, and milestone updates.
   - Park passively with `swarm_wait` + `schedule(..., TimerCondition="never")` (6–10 min intervals) instead of polling loops. Using `TimerCondition="never"` prevents stray background/429 system messages from cancelling check timers.
2. **Thin Swarm wrappers delegate heavy execution in ONE shell call** (`2–3` Antigravity turns max per PR) to **`claude -p`** or **`codex exec`** inside dedicated persistent git worktrees (`~/dev/<repo>-worktrees/<branch>`, never `/tmp`).
3. **Nothing enters Mergify without an independent `gpt-6.2-astra` adversarial review (`-s read-only`) + `0` unresolved GitHub review threads.**

---

## Model Routing Examples

Always verify `~/.codex/opencodex-catalog.json` / `~/.codex/models_cache.json` if model slugs evolve. **Always pass `-m` explicitly to `codex exec`** because `~/.codex/config.toml` may default to a local LM Studio model.

| Workload | Primary Model & Exact CLI Invocation | Why This Model |
| --- | --- | --- |
| **Hard engineering, WASM/GPU/shader optimization, code hardening, subtle physics math, 3-Mac profiling** | `codex exec -m gpt-6.2-astra -c model_reasoning_effort='"high"' --full-auto -C <worktree> "<prompt>"` | Flagship deep-reasoning model for complex coding, performance, and systems invariants (`xhigh` available for hardest root-cause hunts). |
| **Independent adversarial PR review & whole-engine correctness audits** | `codex exec -m gpt-6.2-astra -c model_reasoning_effort='"high"' -s read-only -C <worktree> "<prompt>"` | Catches cross-file regressions, perf p95 regressions, physics formula slips, and missing edge cases before merge. |
| **Frontend UI, Impeccable CSS/SVG craft, multi-tab UX, Playwright visual polish** | `claude -p --model claude-opus-5-5 --effort high "<prompt>"` | Strongest layout taste, accessibility/focus-restore craft, and multi-file UI integration. Require Desktop + Mobile WebKit/Chromium PNG inspection inside the prompt. |
| **Technical docs, Field Guides, `README`s, `ce-noslop` scientific/product prose** | `claude -p --model claude-fable-5-2 "<prompt>"` | Clearest narrative structure and plain, confident non-slop prose. Always pair with a `gpt-6.2-astra` technical/perf check if interactive JS (`guide.js`) is touched. |
| **Fast well-scoped coding: rebases, conflict resolution, test parity fixes, consumer vendoring, release scripts** | `codex exec -m gpt-6.2-sol -c model_reasoning_effort='"high"' --full-auto -C <worktree> "<prompt>"` | Fast everyday workhorse; ideal for crisp, bounded diffs. |
| **Visual screenshot / computer-use inspection** | `codex exec -m gpt-6.1-terra ...` | Specialized for visual understanding when dedicated image diffing is needed. |
| **High-volume mechanical boilerplate (optional backup)** | `codex exec -m zai/glm-5.4 -c model_reasoning_effort='"high"' ...` | Offloads routine mechanical edits if OpenAI/Anthropic quotas ever tighten; skip for core GPU/WASM/UI craft. |

### Never Steal Desktop Focus with Local Headed Browsers

- On the user's active local workstation, always run Playwright browsers strictly headless (`headless: true`). For Chrome or Chromium launched directly, use `--headless=new`. Never launch headed Chrome or Chromium locally through `headless: false`, `--headed`, a GUI `launchd` browser job, or foreground app activation.
- Run any headed browser session or GPU browser profiling over SSH on a dedicated remote benchmark host. If one is unavailable, keep local runs headless and leave the headed or GPU profiling pending.
- Include this rule in every worker brief that calls for browser checks, screenshots, or profiling.

### Critical Sandbox / Proxy Gotcha for `codex exec`
If your Codex profile uses a loopback model endpoint and a proxy intercepts loopback traffic, exempt that endpoint from the proxy when permitted by your environment:
```bash
NO_PROXY="${NO_PROXY:+$NO_PROXY,}127.0.0.1,localhost" codex exec -m <model> ...
```
Use your configured provider and permission policy for `claude -p`.

### Antigravity Quota Trap to Avoid
When Antigravity's third-party (`claude-*`) bucket hits `429 RESOURCE_EXHAUSTED`, `swarm(action="models")` can still display `"100%"` for `claude-*` models. Tell all Swarm workers **never** to self-switch to `claude-*` inside Antigravity when third-party quota is exhausted — keep Swarm wrappers on `gemini-4-carbon-low` and shell out to `claude -p` instead. Kill idle `mentions_only=false` workers that no longer own open PRs so board broadcasts don't wake them into 429 crash notifications.

---

## Parallel Wave Execution Pattern

### 1. Partition by Strict File Disjointness First
- Before launching parallel workers, list the exact owned paths and **explicitly forbidden paths** in every brief.
- Never put worktrees or durable evidence in `/tmp` (macOS reboots wipe `/tmp`). Use `~/dev/<repo>-worktrees/<branch>` and `~/dev/<repo>-evidence/<topic>`.
- Sequence shared-spine PRs (e.g. `config.ts` / `settingsRuntime.ts` provenance stripping or global AST mangling) **after** feature PRs merge so you rebase once instead of N times.

### 2. Self-Contained Single-Shot CLI Prompts
Each thin worker runs **one** background `claude -p` or `codex exec` call (`WaitMsBeforeAsync=5000`, `NotificationTimeoutSeconds=900–1200`) whose prompt requires:
1. Reading repo `AGENTS.md` / `DESIGN.md` and live `origin/main` integration points first.
2. Implementing the change within strict file boundaries.
3. Running `typecheck`, targeted + burned-in (`5×`) unit/E2E tests, production build gates (`check-dist` / `check-engine-dist`), and — for UI changes — Desktop + Mobile **Chromium & WebKit** screenshots (`blurCount === 0`, touch targets `>= 44px`, contrast, WebKit `-webkit-appearance: none` button resets).
4. Committing cleanly, pushing, opening the PR with label `do-not-merge` (**without** adding `ci` if Mergify runs the full batch suite), and commenting `@codex review`.

### 3. Two-Layer Review Gate Before Queueing
1. **GitHub `@codex review` + threads:** Poll/check `reviewThreads` via GraphQL; fix every valid P1/P2, reply with evidence, and resolve (`0` unresolved threads).
2. **Independent `gpt-6.2-astra` (`-s read-only`) reviewer:** Cross-checks cross-PR interactions (e.g., whether a new UI preset altered a perf-journey baseline, whether an interactive doc slider blocks the main thread on `input`, or whether WASM startup order races cached JS state).

### 4. Mergify & Self-Hosted ARC Queue Discipline
- **Prevent `labeled` CI storms:** If `.github/workflows/tests.yml` triggers on `pull_request: types: [labeled]`, **remove the `ci` label before removing `do-not-merge`**. Otherwise Mergify adding `queued` / `dequeued` spawns 5 duplicate PR-branch jobs per PR right in front of Mergify's own batch run.
- **Force-cancel orphaned runs from closed Mergify draft PRs:** When a speculative batch resets or bisects, check `gh run list` for lingering `queued` runs on closed `mergify/merge-queue/*` branches; `gh run cancel` can leave unstarted matrix runs queued, whereas `gh api -X POST repos/<org>/<repo>/actions/runs/<id>/force-cancel` clears the runner FIFO immediately.
- **Batch strictly file-disjoint approved PRs together:** Unlabel `do-not-merge` on 3–7 file-disjoint `[APPROVED]` PRs within Mergify's `batch_max_wait_time` window so one queue run lands the whole group at once.
- **Respect runner host capacity:** On Windows hosts using WSL2, size ARC `maxRunners` to leave commit headroom for the host and other workloads.
- **Clean up after merge:** Retire workers whose assignments are complete. Remove clean, task-owned worktrees with `git worktree remove`. Preserve any remaining edits, and destroy local database state only if it belongs to a disposable task environment and cleanup is authorized.

### 5. Defer Whole-System Heavy Audits Once to the End of the Wave
Instead of re-running expensive multi-Mac hardware profiling after every intermediate PR during high churn:
1. Enforce fast deterministic contracts + `perf-user-suite --gate` on individual PRs.
2. Once **all** wave + UI + hardening PRs have merged to `main`, run **two final whole-engine passes** via `gpt-6.2-astra`:
   - **Pass 1:** Whole-system cross-feature correctness audit across all newly combined features.
   - **Pass 2:** Full multi-device hardware profiling & regression verification against baseline, then tag/release and vendor downstream.
