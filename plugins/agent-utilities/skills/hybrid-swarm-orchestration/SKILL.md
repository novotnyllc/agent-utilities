---
name: hybrid-swarm-orchestration
description: "Orchestrate Antigravity Swarm, claude -p, codex exec, opencode run, and ocx: Gemini/Claude/Codex model routing, multi-pool quota balancing, Ardia-first browser hygiene, parallel PR waves, and Mergify gates."
---

# Hybrid Swarm & CLI Orchestration

Coordinate parallel multi-PR waves across Antigravity Swarm, Claude Code (`claude -p`), Codex (`codex exec`), OpenCode (`opencode run`), and OpenCodex (`ocx`) with quality-first model routing and balanced multi-pool quota usage. For authorized repository implementation and plan-execution work, carry changes through review, CI, merge queue, confirmed merge on base, and any required release, deployment, and consumer verification under the target repository's checks and merge policy — while honoring explicit narrower endpoints (local-only, draft, PR-only, hold) and repository protections.

## Dynamic Latest-Slug Discovery (Never Pin Model Versions)

Model generations evolve rapidly. Route by **family and role**, always select the **latest generation** in each family, and **never** fall back to superseded previous-generation models.

Resolve live slugs at session start before launching workers:
- **Antigravity Swarm:** `swarm(action="models", all=True)`
- **OpenCodex (`ocx`) / Codex CLI:** `ocx models live`, `ocx models list`, `ocx provider quota --refresh`, or `~/.codex/opencodex-catalog.json` / `~/.codex/models_cache.json`
- **OpenCode CLI (`opencode`):** `opencode auth list` and `opencode models` to discover live `provider/model` slugs (e.g., `google-ai-plan/<latest-neon-slug>`, `google-ai-plan/<latest-carbon-slug>`, `google-ai-plan/<latest-hydrogen-slug>`).
- **Explicit slug rule:** Always pass `-m <resolved-latest-slug>` explicitly to `codex exec` (and `--model <resolved-latest-slug>` to `claude -p` when targeting a specific Claude tier, or `-m <provider/model>[#<variant>]` to `opencode run`) so local config defaults never hijack a run.
- **Daybreak Blue runtime discovery (`$DAYBREAK_MODEL` — never `gpt-daybreak-blue-latest`):** **Never** use the deprecated `gpt-daybreak-blue-latest` alias (or any legacy `daybreak` alias slug), even when combined with `--cyber-access-program daybreak_blue`. Resolve `$DAYBREAK_MODEL` dynamically at runtime from `~/.codex/models_cache.json` (fall back to `~/.codex/opencodex-catalog.json` if `models_cache.json` is absent) by picking the highest-priority visible (`visibility == "list"`) non-alias model whose `available_access_programs.cyber` contains `"daybreak_blue"` and `daybreak_availability` is `"available"` (or omitted):

  ```bash
  DAYBREAK_MODEL=$(jq -r '
    .models
    | map(select(
        .visibility == "list"
        and ((.available_access_programs.cyber // []) | index("daybreak_blue"))
        and ((.available_access_programs.daybreak_availability // "available") == "available")
        and ((.slug | test("daybreak")) | not)
      ))
    | sort_by(.opencodex_native_source_priority // .priority // 9999)
    | .[0].slug
  ' ~/.codex/models_cache.json)
  ```

  When the latest general frontier model (e.g., latest `Sol` or `Astra`) reports `daybreak_availability: "unavailable_for_model"`, this query automatically selects the highest-priority eligible visible model instead of falling back to deprecated `gpt-daybreak-blue-latest` or hidden internal slugs — and automatically upgrades whenever OpenAI enables `daybreak_blue` on a newer frontier model.

## Coordinator vs. Orchestrator Mode

- **Gemini 4 tier ladder (do not invert):** **`Carbon`** is the flagship, deepest-reasoning tier (slowest, highest accuracy for hard architecture/math/GPU/long-horizon logic); **`Neon`** is the mid-to-high coding and Swarm coordination workhorse; **`Hydrogen`** is the fast, cost-efficient execution and wrapper tier (Flash successor).
- **Multi-agent `/swarm` coordinator:** Run on the **regular latest `Neon` (`High`)** — not `Orchestrator (Neon)`. Swarm workers already act as executors, and `High` avoids the routine wakeup overhead of `XHigh`.
  - Step down to latest **`Hydrogen` (`Medium`)** only below ~15% quota.
  - Reserve latest **`Hydrogen` (`Low`)** strictly for thin CLI-wrapper workers, stall monitors, or `< 5%` emergency drain.
- **Single-agent (non-Swarm) Antigravity sessions:** Use **`Orchestrator (Neon)`** paired with a latest **`Hydrogen` (`High`/`Medium`)** executor when one agent plans and performs many direct edits itself.
- **Keep the coordinator architectural:** Hold the repo dependency graph, disjoint file boundaries, cross-PR checks, and merge batching. Park with `swarm_wait` + `schedule(..., TimerCondition="never")` (6–15 min intervals depending on CI/build length so stray background/429 notifications do not cancel check timers) instead of polling loops.
- **Delegate heavy execution in one shell call:** Thin Swarm wrappers spend `2–3` turns max per PR launching `claude -p`, `codex exec`, or `opencode run` in persistent worktrees outside `/tmp`.

---

## Executing a Plan (`ce-plan` / Spec → Swarm Wave)

Use `/swarm` + `/hybrid-swarm-orchestration` to **execute** an agreed plan or spec, not for open-ended upfront planning (do brainstorming/planning in a regular non-Swarm thread first — e.g., via `ce-brainstorm` / `ce-plan` when available, or any user-supplied plan). When handed a plan document alongside `/swarm` and `/hybrid-swarm-orchestration`:

1. **Intake, thread identity & live preflight:** Read the plan document, target repo `AGENTS.md`, and CI/merge policy first. Immediately rename the coordinator thread so it is clearly identifiable as an orchestrator (see *Orchestrator Thread Identity & Mid-Wave Triage* below). Resolve live latest-generation slugs and quota headroom (`swarm(action="models", all=True)`, `ocx models live`, `ocx provider quota --refresh`, `claude auth status`, and `opencode auth list` / `opencode models` when OpenCode is installed) before spawning workers.
2. **Apply the default full-to-prod endpoint & partition into file-disjoint waves:**
   - **Default delivery endpoint:** For authorized implementation, fix, plan-execution, or plain open-PR work, default to end-to-end delivery — implementation, verification, PR publication, automated + cross-family review settlement, CI, merge queue, confirmed merge on base, and required release, deployment, or consumer verification — without pausing to ask whether to push or merge. Treat generic swarm guidance such as "push to a remote only when asked" as guarding against unrequested remote side effects, not as overriding an authorized implementation, fix, plan-execution, or open-PR request.
   - **Honor explicit narrower endpoints & protections:** Stop earlier only when the user explicitly narrows scope (`plan-only`, `local-only`, `push-only`, `draft`, `PR-only`, `no-merge`, or `hold`). Advice, investigation, and diagnosis carry no publication authority. Workers inherit the coordinator's endpoint and cannot widen it. Always respect branch protections, required human approvals, and explicit or maintainer-applied holds. On auto-merging/Mergify repos, use draft status or `do-not-merge` strictly as a temporary pre-review/pre-sign-off hold and lift only that workflow-applied hold automatically once pre-queue gates pass — never stopping at a self-held PR under the default endpoint, and never clearing a maintainer-applied or user-requested hold.
   - **Wave partitioning:** Preserve the plan's dependency order — complete foundational prerequisites (such as new shared schemas, types, or build steps that downstream units depend on) first, parallelize file-disjoint work units / PRs with explicit **owned paths** and **forbidden paths** once their prerequisites are merged (or branched from the verified prerequisite commit under an explicit local-only or held-PR endpoint), and defer independent shared-spine cleanup/refactors until after parallel feature units merge.
3. **Route each unit by domain:** Assign workers using the Builder Matrix below in persistent worktrees outside `/tmp` (e.g., `~/dev/<repo>-worktrees/<branch>`), using Ardia (`ardia browse`) background tabs for live/authenticated browser work and keeping automated multi-engine verification strictly headless.
4. **`ce-work` boundary inside a Swarm:**
   - **Never run standalone `ce-work` at the coordinator level** — the Swarm coordinator owns wave orchestration, publishing authorization, cross-family review gates, and merge-queue batching.
   - **Complex Antigravity Swarm workers (optional):** For a multi-step unit executed directly by an Antigravity Swarm worker, instruct the worker in its brief to invoke `ce-work mode:return-to-caller <unit-specific work statement with owned paths and acceptance checks>` (never bare `mode:return-to-caller` and never the whole plan path) inside its isolated worktree. The worker performs per-unit commits and local verification (`standalone_shipping_skipped: true`) and returns its branch, head SHA, and verification results; the coordinator owns PR creation and shipping for that branch.
   - **Thin CLI-wrapper workers:** Skip `ce-work` and drive `claude -p`, `codex exec`, or `opencode run` via `Single-Shot Worker Briefs` (returning branch, head SHA, and verification results for coordinator-owned publishing or an explicit `local-only` endpoint, or pushing and opening a PR with a temporary pre-review hold when PR publishing is delegated in the brief).
5. **Gates, landing & delivery tail:** Enforce the two-layer pre-queue gate (cross-family read-only review + `0` unresolved review threads) on every PR, then automatically lift only the temporary pre-review `do-not-merge` / draft hold this workflow applied so PRs enter the merge queue and land on base (honoring explicit narrower endpoints, required human approvals, and any maintainer-applied holds). Fetch base to confirm every merge commit landed, run the end-of-wave whole-system audit once the wave lands (before any manual release/tag/vendoring step; on repos where merge itself triggers auto-deploy or marketplace repin, verify pre-merge checks before landing and verify the triggered rollout after merge), and complete consumer verification before marking the coordinator thread `✅🐝`.

### Orchestrator Thread Identity & Mid-Wave Triage

- **Rename the coordinator thread immediately at kickoff:** Where the harness supports setting or renaming thread titles (e.g., Antigravity's `conversations` skill via `ConversationService/UpdateConversation` on `$ANTIGRAVITY_CONVERSATION_ID`), rename the active coordinator thread to `<status>🐝 <initiative / plan name>` using the compact `🐝` swarm badge (do **not** prepend the word `[Orchestrator]` — it wastes sidebar width) so it stands out cleanly from worker, planning, and debugging threads:
  - `⏳🐝 <initiative>` — actively executing / coordinating the swarm (no user attention needed; use `⏳` for Swarm / orchestrator threads and reserve `⚙️` for regular non-Swarm threads doing work)
  - `❓🐝 <initiative>` — waiting on a user decision, clarification, or approval
  - `🚀🐝 <initiative>` — plan/wave scoped and ready to execute (awaiting launch; switches immediately back to `⏳🐝` when execution or refinement starts, or `❓🐝` if open decisions remain, and returns to `🚀🐝` only once executable again)
  - `⚠️🐝 <initiative>` — blocked or stopped on a failing check/gate
  - `✅🐝 <initiative>` — all work in the agreed scope is complete and verified
  **Always clear stale prefixes immediately on kickoff or resume:** Whenever execution or active coordination starts or resumes from `🚀`, `❓`, `⚠️`, or `✅` (for example, when a user kicks off a `🚀` plan, answers a `❓` question, or resolves a `⚠️` gate), update the title prefix to `⏳🐝` immediately at the start of the turn before spawning workers or doing substantive work — never leave a running Swarm / orchestrator thread displaying a stale `🚀`, `❓`, `⚠️`, or `✅`. Update the title only when the overall status emoji or material initiative changes (never for intermediate steps). Apply the `🐝` badge to agent-generated coordinator titles; if the user already gave the thread an explicit custom title, preserve their wording and update only its status emoji (keeping `🐝`) unless asked otherwise. Upstream planning threads carry `🚀` once their plan is finalized and ready to launch, revert to `⚙️`/`❓` during follow-up refinement, and flip to `✅` once handed off to this `⏳🐝` orchestrator thread.
- **In-scope bugs, regressions, or adjustments during the wave:** Keep these in the active orchestrator thread. Do **not** implement fixes inline — route them to the owning worker (or spawn a scoped fix/verifier worker with explicit file boundaries) on the Swarm board while preserving wave dependencies. Record unrelated side issues discovered by workers in the wave report rather than spinning off unrequested work.
- **User-introduced unrelated bugs, new feature ideas, or the next campaign:** Keep one thread per cohesive initiative so side ideas never derail or pollute the active Swarm wave. When the user introduces an unrelated bug, feature idea, or next campaign in the active orchestrator thread, and the harness supports programmatic thread creation (e.g., Antigravity's `conversations` skill via `ConversationService/CreateConversation` with `$ANTIGRAVITY_PROJECT_ID`), **automatically spin off a fresh non-Swarm thread without asking first** — with a status-prefixed descriptive title, appropriate model, and a self-contained initial prompt naming the repo, relevant files/context, and any applicable planning/debugging skill when available (e.g., `ce-brainstorm`, `ce-plan`, or `ce-debug`) — and reply here with the harness's native clickable thread link when available (e.g., `[<Title>](conversation://<id>)` in Antigravity) or the confirmed title and ID otherwise. Where the harness has no thread-creation API, acknowledge the item separately and provide a short copy-pasteable starter prompt for a new thread instead of mixing it into the active wave.

---

## Quality-First Builder Matrix

Use placeholders below with the live latest-generation slug resolved for each family at session start. **Hard rule: never route to superseded previous-generation models.**

| Domain / Workload | Primary Family & Invocation | Guardrails & Notes |
| --- | --- | --- |
| **Core product, full-stack, simulation/rendering/runtime, architecture & complex debugging** | **Latest `Neon` (`High`)** via Antigravity or `opencode run -m google-ai-plan/<latest-neon-slug>#high --archived` (`#xhigh` for extra depth, or latest **`Carbon` (`High`/`XHigh`)** via Antigravity or `opencode run -m google-ai-plan/<latest-carbon-slug>#high --archived` for novel math/GPU/concurrency root causes and deepest long-horizon architecture) | Primary builder for whole-repo invariants balancing product feel, correctness, and performance; escalate to flagship `Carbon` only when deep reasoning outweighs latency. Include OpenCode's `google-ai-plan` lane alongside Antigravity whenever live (expected through at least **January 9, 2027** where provisioned — always confirm via `opencode models` and `opencode auth list`, omit `#<variant>` only if the provider exposes no variant, and add `--auto` only when OpenCode's configured permissions match the worker's scope). |
| **Frontend UI, design systems, CSS/SVG craft, accessibility & visual polish** | **Latest `Opus` (`High`)** via Antigravity, `claude -p --model <latest-opus-slug> --effort high`, or `codex exec -m anthropic/<latest-opus-slug>` (latest **`Sonnet` (`High`)** for small scoped tweaks) | Require Desktop + Mobile UI verification (use `ardia browse` background tabs by default for live/authenticated UI inspection, and keep headless Desktop + Mobile Chromium & WebKit PNG inspection for multi-engine/clean-room suites; verify touch targets `>= 44px`, contrast, focus restore, browser form-control resets). |
| **Compiler/AST tooling, build/bundler transforms, strict systems/WASM/hardening & adversarial review** | **Latest `Astra`** via `codex exec -m <latest-astra-slug> -c model_reasoning_effort='"high"'` (`xhigh` for deep hunts; `-s read-only` for pre-merge review gates) | Flagship for strict invariants and independent review. **Never** make `Astra` sole lead on open-ended art direction or UX feel without a UX/product partner (`Neon` or `Opus`). |
| **Defensive cybersecurity, threat modeling, auth/RLS/CSP/XSS & secret-boundary audits** | **Latest `Mythos` (`High`)** (`claude -p --model <latest-mythos-slug> --effort high` or `codex exec -m anthropic/<latest-mythos-slug>`) paired with **Daybreak Blue** (`codex exec --cyber-access-program daybreak_blue -m "$DAYBREAK_MODEL" -c model_reasoning_effort='"high"' -s read-only`) | `Mythos` carries cyber-defense access as primary security specialist. Invoke Daybreak Blue via `--cyber-access-program daybreak_blue -m "$DAYBREAK_MODEL"` on `codex exec`: **never** use deprecated `gpt-daybreak-blue-latest` (not standalone and **not** alongside `--cyber-access-program daybreak_blue`), resolve `$DAYBREAK_MODEL` dynamically via the runtime `jq` query above, OpenAI provider only, omit `--cyber-access-program` on normal turns, **not supported with `codex review`**, always pass explicit `high`/`xhigh` effort, and use Daybreak (`defense-factory` / `codex-security`) plugin workflows for full local/cloud security scans. |
| **Technical writing, guides, docs & editorial prose (`ce-noslop`)** | **Latest `Fable`** via `claude -p --model <latest-fable-slug>` or `codex exec -m anthropic/<latest-fable-slug>` | Strictly for prose and documentation. **Never** assign performance-sensitive JS or interactive runtime logic to `Fable`; pair latest `Neon (High)` or `Astra` for code. |
| **Visual screenshot & rendered-viewport inspection** | **Latest `Opus` (`High`)**, **latest `Neon` (`High`)** (Antigravity or `opencode run`), or **latest `Astra` (`high`)** multimodal directly | Inspect rendered UI and CAD orthographic/isometric screenshots natively without superseded vision models. |
| **Mechanical plumbing & ops housekeeping** (rebases, lockfile/vendor bumps, CI/infra scripts, worktree pruning, file moves, bounded conflict resolution) | **Latest `Sol`** (`codex exec -m <latest-sol-slug> -c model_reasoning_effort='"high"'`) or **latest `Hydrogen` (`Medium`)** via Antigravity or `opencode run -m google-ai-plan/<latest-hydrogen-slug>#medium --archived` (or latest **`Sonnet` (`Medium`)** for multi-OS shell/destructive-gate caution) | **Forbidden** for nuanced feature design, UI craft, shaders, physics/simulation, or reverse engineering. |
| **High-volume mechanical relief valve (optional)** | Latest secondary open/partner coding model in `ocx` (e.g., latest `zai/glm` family: `codex exec -m <latest-relief-slug> -c model_reasoning_effort='"high"'`) | Repetitive mechanical sweeps only when primary pools tighten; never for core engineering, UI craft, security, or RE. |

### Reverse Engineering & Clean-Room Reconstruction

Route by stage when running binary analysis, protocol recovery, or clean-room rebuilds (e.g., `reverse-engineer-anything` and `clean-room-rebuild` workflows):

1. **Static binary, decompilation, IDA MCP, protocol & obfuscated bundle analysis:**
   - **Latest `Astra` (`high` / `xhigh`)** + **latest `Mythos` (`high`)** — flagship pair for decompiled native/managed/WASM/bytecode analysis, IDA MCP struct/xref/calling-convention recovery, obfuscated JS/Electron unpacking, and exact wire-protocol/state-machine reconstruction (`Mythos` brings cyber-defense capabilities; `Astra` excels at bit-exact structures and control-flow invariants).
   - **Daybreak Blue (`codex exec --cyber-access-program daybreak_blue -m "$DAYBREAK_MODEL" -c model_reasoning_effort='"high"' -s read-only`)** — focused defensive cybersecurity, attack-surface, and IPC/entitlement-boundary analysis on shipped artifacts as a complementary cross-family check alongside `Mythos` (OpenAI provider only; resolve `$DAYBREAK_MODEL` dynamically via the runtime `jq` query above and **never** use deprecated `gpt-daybreak-blue-latest`, even with `--cyber-access-program daybreak_blue`; pair with `defense-factory` / `codex-security` plugin workflows for full scans).
2. **Large-artifact synthesis & multi-trace correlation:**
   - **Latest `Neon` (`High` / `XHigh`)** — best for holding large decompiled dumps, runtime traces, packet captures, and multi-binary IPC graphs together to synthesize an end-to-end architecture or behavior-only specification.
3. **Clean-room rebuild (two-phase isolation):**
   - **Phase 1 (Investigation — artifact-aware):** Latest `Astra`, `Mythos`, or `Neon (High)` authors a clean **behavior-only specification** with zero copied symbols or decompiled code.
   - **Phase 2 (Fresh rebuild — spec-only):** Route by target domain using the standard Builder Matrix (`Neon (High)` for core engine/systems, `Opus (High)` for UI, `Astra` for mutation-tested verification and protocol parity).
4. **Hard exclusions for RE:** Never use superseded previous-generation models, `Sol`, `Fable`, or `Hydrogen` for binary, decompilation, or protocol reverse engineering. (Flagship `Carbon` is permitted alongside `Neon (High)` / `Astra` / `Mythos` for deep multi-artifact analysis.)

### 3D Modeling & Parametric CAD (Provisional Routing + Calibration)

Empirical head-to-head CAD benchmarks across these families are not yet established. Treat CAD routing as **provisional** and calibrate it with real project data:

- **Provisional split:**
  - **Latest `Neon` (`High`)** or **latest `Astra` (`high`)** — parametric constraint/tolerance math, clearances, interference checks, and CAD/MCP scripting (Autodesk Fusion, OpenSCAD, enclosures, assemblies).
  - **Latest `Opus` (`High`)** — industrial-design aesthetics, ergonomics, and visual proportion critique.
  - **Latest `Opus` (`High`)**, **latest `Neon` (`High`)**, or **latest `Astra` (`high`)** multimodal — inspecting rendered orthographic and isometric viewport screenshots.
- **Calibration loop:** Across the first 2–3 real CAD projects, track sketch/constraint-solver failure rates, parametric timeline cleanliness, and physical fit accuracy, then promote empirically verified winners into the main table above.

---

## Multi-Pool Quota Visibility & Balancing

### 1. Check OpenCodex (`ocx`) as Pooled Quota Source of Truth

Before routing a wave, inspect live catalogs and pooled Codex, Anthropic, and other provider accounts through `ocx`:

```bash
ocx status                       # proxy health, routing mode, OAuth reauth warnings
ocx models live                  # live proxy catalog of latest available slugs
ocx provider quota --refresh     # fresh 5h/weekly/monthly utilization (omit --refresh for cached)
ocx provider resets              # recently detected quota resets
ocx account list                 # all pooled accounts (or filter: openai | anthropic)
ocx account refresh <provider>   # force-refresh a single provider's quota report
ocx usage --range today          # token usage breakdown (--provider <name> optional)
```

### 2. Balance Claude Across All Three Active Lanes

Check `ocx provider quota --refresh`, `swarm(action="models", all=True)`, and `claude auth status` (verifies active login/account identity, not remaining quota) before launching Claude-heavy waves so subscriptions drain evenly instead of exhausting one lane while others sit idle:

1. **Direct Claude inside Antigravity:** Use when Antigravity's third-party Claude bucket is healthy. *Stale-metadata trap:* after a `429 RESOURCE_EXHAUSTED`, `swarm(action="models")` can still display `"100%"` for `claude-*` models. Tell Swarm workers **never** to self-switch to `claude-*` inside Antigravity after a 429 — keep wrappers on latest `Hydrogen (Low)` and shell out to CLI lanes. Kill idle `mentions_only=false` workers without open PRs so broadcasts do not wake them into 429 loops.
2. **Direct `claude -p` CLI:** Draws from the primary `claude.ai` subscription (`claude auth status`). **Never set `ANTHROPIC_API_KEY` when invoking `claude -p`** — use Claude Code's authenticated subscription defaults (`claude auth status`), and prefix `env -u ANTHROPIC_API_KEY` if an ambient shell exports one so print mode never overrides stored `claude.ai` credentials or bills an API key.
3. **OpenCodex-pooled Claude:** `codex exec -m anthropic/<latest-opus-slug>`, `anthropic/<latest-mythos-slug>`, `anthropic/<latest-fable-slug>`, or `cursor/<latest-opus-slug>`, drawing from separate `ocx`-managed pools.

### 3. Balance Gemini 4 Across Antigravity and OpenCode (`opencode run`)

Include **OpenCode** as a first-class Gemini 4 execution lane alongside Antigravity whenever `opencode` is authenticated to `google-ai-plan` (expected active through at least **January 9, 2027** where Google AI Ultra is provisioned; always verify live at runtime rather than assuming availability or remaining quota) **and** the target repository's privacy/data-handling policy permits Google AI Ultra's terms — local authentication alone does not authorize sending private repository code to `google-ai-plan`:

- **Preflight discovery:** Run `opencode auth list` and `opencode models` to confirm configured providers and live slugs (`google-ai-plan/<latest-neon-slug>`, `google-ai-plan/<latest-carbon-slug>`, `google-ai-plan/<latest-hydrogen-slug>`, or other configured providers). Treat remaining OpenCode quota headroom as unknown unless measured directly — `opencode auth list` verifies login/integration presence, not remaining capacity.
- **Worker invocation & permission scoping:** Run from inside the target worktree with an explicit `-m <provider/model>#<variant>` matching the Builder Matrix effort (omit `#<variant>` only when the provider exposes no variant for that model) and `--archived` so scripted worker runs do not clutter interactive session lists. Ensure effective OpenCode permissions match the worker's assignment on **every** invocation — whether or not `--auto` is passed — preserving the boundary between isolated write worktrees and read-only assignments (including read-only `Neon` review sign-offs), since worker-brief prose alone does not enforce tool permissions and `--auto` auto-approves every permission not explicitly denied. Add `--standalone` only when isolating from the shared `opencode service` daemon or when its loopback port is busy:

```bash
# Append loopback to NO_PROXY first so required outbound proxies stay intact:
cd <worktree> && NO_PROXY="${NO_PROXY:+$NO_PROXY,}127.0.0.1,localhost" \
  opencode run -m google-ai-plan/<latest-neon-slug>#high --archived "<worker brief>"

# Only if a sandbox proxy still rejects loopback AND direct provider access is permitted:
cd <worktree> && env -u HTTP_PROXY -u HTTPS_PROXY -u http_proxy -u https_proxy \
  NO_PROXY=127.0.0.1,localhost opencode run -m google-ai-plan/<latest-neon-slug>#high --archived "<worker brief>"
```

- **Loopback hygiene:** `opencode run` talks to its local background service (`127.0.0.1`, inspectable via `opencode service status`) and may also route through local `ocx`; append loopback to `NO_PROXY` first and unset proxy variables only when the environment permits direct provider access and loopback is still blocked.
- **Graceful fallback:** If `opencode models` does not list `google-ai-plan/*` (for example, if plan access ends or changes), route Gemini 4 turns back to Antigravity or any remaining live provider reported by `opencode models`.

### 4. `codex exec` & `ocx` Invocation Hygiene

- **Standardize all local Codex calls on `codex exec` (never use the `codex review` CLI subcommand):** For local code reviews and security audits, always run `codex exec -s read-only -m <resolved-latest-slug> -c model_reasoning_effort='"high"' -C <worktree> "<consistent review prompt>"`. One uniform interface preserves explicit `-m`, `-C`, `-s read-only`, and `--cyber-access-program` support and enforces a consistent repo-aware review rubric (invariants, cross-PR interactions, perf/security gates, evidence) instead of `codex review`'s generic wrapper. *(Note: commenting `@codex review` on a GitHub PR invokes the hosted GitHub App reviewer, which is separate from the local `codex review` CLI subcommand.)*
- **Always pass `-m <resolved-latest-slug>` explicitly** to `codex exec`; never rely on `~/.codex/config.toml`'s default model.
- **Never use deprecated `gpt-daybreak-blue-latest` (even with `--cyber-access-program daybreak_blue`):** For Daybreak Blue runs, always resolve `$DAYBREAK_MODEL` dynamically from `~/.codex/models_cache.json` (fallback `~/.codex/opencodex-catalog.json`) via the `jq` query in *Dynamic Latest-Slug Discovery* above and pass `--cyber-access-program daybreak_blue -m "$DAYBREAK_MODEL"` explicitly.
- **Keep local `ocx` loopback out of sandbox proxies:** First try appending loopback to `NO_PROXY` (`NO_PROXY="${NO_PROXY:+$NO_PROXY,}127.0.0.1,localhost"`) so external proxy settings stay intact for child commands. If a sandboxed shell's proxy still rejects loopback calls (e.g., `Direct IP access is not allowed`), scope proxy unsetting strictly to the `ocx` or `codex exec` invocation when permitted by your environment — and when `ANTHROPIC_BASE_URL` points at local `ocx`, apply the same `NO_PROXY` / scoped proxy-unset rule to `claude -p` as well, still without setting `ANTHROPIC_API_KEY`:

```bash
env -u HTTP_PROXY -u HTTPS_PROXY -u http_proxy -u https_proxy \
  NO_PROXY=127.0.0.1,localhost codex exec -m <resolved-latest-slug> ...

# When ANTHROPIC_BASE_URL points at local ocx (never set ANTHROPIC_API_KEY):
env -u ANTHROPIC_API_KEY -u HTTP_PROXY -u HTTPS_PROXY -u http_proxy -u https_proxy \
  NO_PROXY=127.0.0.1,localhost claude -p --model <resolved-latest-slug> ...
```

### 5. Three Quality-Preserving Quota Bands

Never degrade code quality early to save tokens; step down only at clear thresholds:

| Band (Remaining) | Routing Policy |
| --- | --- |
| **`100% → 30%` (Normal)** | Full quality-first matrix: latest `Neon (High)` coordinator & primary builder balanced across Antigravity and `opencode run` (`google-ai-plan` whenever live in `opencode models`, expected through at least January 9, 2027 where provisioned), escalating to flagship `Carbon (High/XHigh)` for hardest reasoning/GPU root causes; latest `Opus (High)` UI/design; latest `Astra (high)` systems/review; latest `Mythos` + `Daybreak Blue` security audits, balanced across Antigravity, `claude -p`, `opencode run`, and `ocx` pools. |
| **`30% → 10%` (Paced)** | Keep flagship models on core engineering, UI craft, security, and adversarial review. Run thin `Hydrogen (Low)` Swarm wrappers shelling out to whichever CLI pool has verified headroom (`ocx provider quota --refresh`, `claude -p`, or `opencode run -m google-ai-plan/<latest-neon-slug>#high` when live). Step coordinator to `Hydrogen (Medium)` below ~15%. Pause non-critical speculative work. |
| **`< 10%` (Emergency Drain)** | Stop launching new feature waves. Finish in-flight reviews, resolve threads, and drain the merge queue only. Drop coordinator to `Hydrogen (Low)` below ~5% and route remaining diffs strictly to healthy external CLI pools (`codex exec`, `claude -p`, or `opencode run`). |

---

## Generalized Operational Guardrails

### Cross-Family Review Gate

Never merge non-trivial work reviewed only by the same model family that built it:
- **`Claude` builds** → latest `Astra` (`codex exec -m <latest-astra-slug> -c model_reasoning_effort='"high"' -s read-only`) performs the adversarial engineering/correctness review.
- **`Codex` builds UX or visual work** → latest `Opus (High)` or latest `Neon (High)` critiques layout, ergonomics, and rendered screenshots.
- **`Fable` prose touching interactive code** → latest `Neon (High)` or latest `Astra` reviews the code path.
- **Security-sensitive boundaries** → cross-check latest `Mythos` with Daybreak Blue (`codex exec --cyber-access-program daybreak_blue -m "$DAYBREAK_MODEL" -c model_reasoning_effort='"high"' -s read-only`, with `$DAYBREAK_MODEL` resolved dynamically and never `gpt-daybreak-blue-latest`) or latest `Astra`, and use Daybreak (`defense-factory` / `codex-security`) plugin workflows for full local/cloud scans.

### Strict File Boundaries & Persistent Worktrees

- Assign every parallel worker exact **owned paths** and **forbidden paths** in its brief.
- Sequence **independent** shared-spine refactors (central config, global schemas, build-pipeline transforms) **after** feature PRs merge so you rebase once instead of N times; land or branch from foundational prerequisites first when downstream features depend on them.
- Place worktrees and durable evidence outside `/tmp` (which reboots wipe) — e.g., `~/dev/<repo>-worktrees/<branch>` or `<repo>.worktrees/<branch>`.

### Browser Selection (`ardia` Default) & Desktop Focus Hygiene

- **Default to Ardia (`ardia browse`) instead of Chrome** everywhere it is appropriate when Ardia is installed (`ardia --version`) and reachable (`ardia windows --json` succeeds; load the `ardia` skill when installed, or read `ardia --skill` / `ardia browse --help`): use `ardia browse` (`ardia browse open <url> --read`, `ardia browse batch`, `ardia browse screenshot`, `ardia browse close`) as the default browser for authenticated sessions, live UI verification, web reading/research, and page interactions. Ardia reuses the user's real logins and cookies while running session work in its own **background tabs** without stealing foreground focus. Reserve `ardia browse here` strictly for requests that explicitly target the user's currently active tab (never use `here` for autonomous background worker runs). Prefer DOM/accessibility snapshots (`snapshot -i` / `read`) over screenshots, and close every tab you open (`ardia browse close`).
- **Headless fallback & clean-room test suites:** Use strictly headless Playwright (`headless: true`) or Chromium (`--headless=new`) for clean-room automated E2E test suites, multi-engine Chromium + WebKit viewport screenshot matrices, or when Ardia is not installed or unreachable *before* acting (`ardia windows --json` fails with exit `2`). If Ardia returns exit `2` *mid-action* (connection closed during a state-changing click or submit), verify whether the action already took effect before retrying in another browser so state-changing operations are never double-submitted. Never launch focus-stealing headed Chrome/Playwright windows on the user's active local workstation (`headless: false`, `--headed`, GUI `launchd` jobs, or foreground app activation).
- **Remote headed/GPU runs:** Run headed browser sessions or GPU browser profiling over SSH on a dedicated remote test host; if unavailable, keep local runs in Ardia background tabs or headless and record headed/GPU checks as pending.
- Include this rule in every worker brief that involves browser tasks, UI checks, screenshots, or profiling.

### Native GUI Automation & Computer Use (`cua-driver`)

- Always use **`cua-driver`** (CLI `cua-driver` or the `cua-driver` MCP server — follow the `cua-driver` skill when installed, or call MCP `get_guide({topic:"overview"})`; on macOS, `ardia computer` also exposes the bundled `cua-driver`) for native GUI / computer-use automation on macOS, Windows, or Linux rather than ad-hoc AppleScript, `cliclick`, `xdotool`, or screenshot-click scripts.
- Before driving a GUI on any local or remote machine, preflight availability (`cua-driver --version`, `cua-driver status`, `cua-driver doctor`, `cua-driver permissions status`, or MCP `health_report`).
- If `cua-driver` is missing or its OS permissions (e.g., macOS Accessibility / Screen Recording) are not granted on that host, stop and prompt the user instead of falling back to brittle workarounds. Only after explicit user authorization, install or configure it using the official `cua-driver` flow (`https://cua.ai/docs/cua-driver`):
  - **Install or update:** follow the platform installer at `https://cua.ai/docs/cua-driver` (on macOS/Linux, `/bin/bash -c "$(curl -fsSL https://cua.ai/driver/install.sh)"`, or `cua-driver update --apply` when updating), then optionally install the skill pack with `cua-driver skills install`.
  - **Permissions (macOS):** inspect with `cua-driver permissions status`, have the user grant Accessibility and Screen Recording (`cua-driver permissions grant` or System Settings → Privacy & Security), and re-verify with `cua-driver doctor` before acting.
- Include this rule in every worker brief that involves native GUI or computer-use automation.

### Single-Shot Worker Briefs

Each CLI worker invocation (`WaitMsBeforeAsync=5000`, `NotificationTimeoutSeconds=900–1200`) should instruct the worker to:
1. Read repo `AGENTS.md` / design docs and live base-branch integration points first.
2. Implement strictly within owned file boundaries.
3. Run required checks (typecheck, targeted + burned-in unit/E2E tests, production build gates, and UI verification — using `ardia browse` background tabs for live/authenticated checks while still running headless Desktop + Mobile Chromium & WebKit screenshots wherever multi-engine UI coverage is required).
4. Commit cleanly; only when PR publishing is explicitly delegated in the worker's brief, push the branch, create the PR as a draft (so an auto-merging/Mergify repo has zero create-then-label race window; if it must be marked ready while held, apply and verify `do-not-merge` first while still draft, without adding extra CI-trigger labels when the merge queue runs the full suite), and request automated review (e.g., `@codex review`). Otherwise — including when the coordinator retains publishing ownership or the endpoint is `local-only` — keep commits local and return the branch, head SHA, and verification results without pushing.

### Merge-Queue & Runner Hygiene (Mergify / Self-Hosted Runners)

- **Two-layer pre-queue gate:** Require `0` unresolved GitHub review threads (check GraphQL `reviewThreads`, fix valid findings, reply with evidence, resolve) **and** an independent **cross-family** read-only sign-off (`codex exec -m <latest-astra-slug> -c model_reasoning_effort='"high"' -s read-only` for non-Codex builds; latest `Opus`, `Mythos`, or `Neon (High)` for `Astra` builds).
- **Temporary pre-review hold → automatic release:** Treat a workflow-applied draft status or `do-not-merge` label on auto-merging/Mergify PRs strictly as a temporary pre-review/pre-sign-off hold — never the default stopping point. Before pushing a new commit to any existing auto-landing PR (under either the default endpoint or a narrower endpoint), verify a live draft status or repository hold (and stop if uncertain) so an unreviewed head cannot auto-queue early. Once the two-layer pre-queue gate, independent pre-queue checks, and required approvals are satisfied for the current head, automatically release each workflow-owned hold independently (mark ready only if this workflow created the draft; remove `do-not-merge` only if this workflow applied it, observing the trigger-label order below) so the PR clears merge-protection checks, enters the merge queue, and lands. Never clear a maintainer-applied, external, or uncertain-owner hold (including during batch releases). Under an explicit narrower `push-only`, `PR-only`, `draft`, `no-merge`, or `hold` endpoint: `push-only` does not create a PR; create any new auto-landing PR as a draft (and if a ready PR was requested, apply and verify the repository hold while still draft before marking ready); preserve the hold until landing is authorized.
- **Prevent label-gated CI storms:** If a workflow gates CI on a trigger label (e.g., `ci`) under `pull_request: types: [labeled]`, **remove that trigger label before removing `do-not-merge`** so Mergify's `queued`/`dequeued` label churn does not re-trigger the gated workflow ahead of the merge queue.
- **Cancel orphaned queue runs safely:** When a speculative batch resets or bisects, inspect `gh run list` for lingering `queued` runs on closed merge-queue branches and cancel them with `gh run cancel <id>` first. Escalate to `gh api -X POST repos/<owner>/<repo>/actions/runs/<id>/force-cancel` only when unstarted or stuck matrix runs ignore normal cancellation (since `force-cancel` can bypass `always()` cleanup jobs).
- **Batch disjoint approved PRs & respect host capacity:** Where the repository's Mergify queue allows multi-PR batching (`batch_size > 1`), release workflow-owned holds together on 3–7 file-disjoint approved PRs inside `batch_max_wait_time` (preserving any external or uncertain-owner holds). Size self-hosted/WSL2 runner concurrency to leave host memory/commit headroom.
- **Confirm merge, release & consumer verification:** Observe each queued PR land via the repository's configured merge policy (Mergify, GitHub merge queue, or direct merge — never bypassing branch rules), fetch base to confirm the merge commit landed, complete any required release, deployment, or marketplace/plugin sync step for the target, and verify the actual consumer (deployed endpoint, installed plugin files/version, or CLI readback) before declaring completion.
- **Clean up after merge:** Retire completed workers and remove clean, task-owned worktrees with `git worktree remove`. Preserve any unrelated edits and only destroy disposable task-owned local databases when authorized.

### End-of-Wave Whole-System Audit & Hardware Regression

During active multi-PR churn, enforce fast deterministic checks and perf gates on individual PRs. Once the full wave lands on the base branch, run **two final whole-system passes** via latest `Astra` (`codex exec -m <latest-astra-slug> -c model_reasoning_effort='"high"' -s read-only`):
1. **Pass 1 — Whole-system correctness audit:** Check cross-feature state interactions, shared invariants, and end-to-end regressions across all newly combined PRs.
2. **Pass 2 — Multi-device / hardware regression verification:** Profile against baseline on target hardware before manual tagging, publishing, or vendoring downstream (and on repos where merge auto-deploys/repins, run the applicable baseline check and verify the triggered rollout), then complete the required release/deployment and consumer verification tail.

---

## Coordinator Communication Cadence (Signal vs. Noise)

Stay visibly accountable to the user without burning turns on status spam:

1. **Send crisp, scannable user updates only on real state transitions** (and update the `🐝` coordinator thread title's status emoji when the overall state shifts between `⏳`, `❓`, `🚀`, `⚠️`, and `✅` — flipping immediately to `⏳🐝` whenever execution starts or resumes from `🚀`, `❓`, `⚠️`, or `✅`):
   - **Wave / phase kickoff:** brief roster of active workers, owned file boundaries, and execution order.
   - **Batch / milestone completion:** whenever a merge-queue batch lands, a deployment/cutover verifies live, or a phase finishes — tight bullets of what landed and what runs next.
   - **Blockers, regressions, quota band shifts, or user-action gates:** report immediately with root cause and concrete options.
   - **Anti-black-box heartbeat:** if active work runs **20–30 minutes** with no milestone yet, send a **2–3 line pulse** (actively running, queued, whether anything is stuck) so the user never has to ask if progress stalled.
2. **Stay quiet (do not interrupt the user or burn extra turns) on:**
   - Individual CI shard ticks, routine worker-to-worker handoffs, or self-healing retries while progress stays healthy.
   - Internal polling — combine `swarm_wait` with relaxed `schedule(..., TimerCondition="never")` intervals (6–15 min depending on CI/build length) instead of tight loops.
3. **Keep updates scannable:** answer any direct user question first in 1–2 lines, lead with concrete outcomes/SHAs/PR links, avoid walls of prose, and end with the Swarm board pill on its own line when a swarm is active.
