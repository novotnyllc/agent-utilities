<img src="docs/assets/agent-utilities.png" alt="agent-utilities" width="130" align="right"/>

# agent-utilities

Give Codex or Claude Code a specific skill, such as profiling a slow app,
designing a CLI or finding duplicate skills. Each skill carries its own
instructions, scripts and references.

[Install the plugin](#install) · [Try a read-only audit](#quick-example) · [Browse the skills](#skills)

## Choosing what to install

If your agent already handles the task, skip the extra plugin.

| Plugin | When to use it |
| --- | --- |
| `agent-utilities` (this repo) | You want a specialist technique for a single task. Pick the relevant skill below. |
| [Railyard](https://railyard.express/) | You need one owner to follow a change through review and delivery with Orchestrate, or an AI product manager to track milestones and decisions with [Manage](https://railyard.express/skills/manage/). |
| [Roundhouse](https://github.com/novotnyllc/roundhouse) | You want to check machine readiness, compare installations or administer your own computers. |

## Skills

| Skill | Purpose |
| --- | --- |
| [`browser-use`](plugins/agent-utilities/skills/browser-use/SKILL.md) | Drive the signed-in browser with Ardia background tabs first, then Chrome's native tool, with DevTools CDP as the last fallback. |
| [`clean-room-rebuild`](plugins/agent-utilities/skills/clean-room-rebuild/SKILL.md) | Rebuild a feature from a shipped app via a behaviour-only spec and mutation-tested checks. |
| [`cleanup-codex`](plugins/agent-utilities/skills/cleanup-codex/SKILL.md) | Diagnose macOS Codex descriptor pressure, refresh stale MCP tools after a turn, and recover a stuck app-server or leftover processes. |
| [`create-cli`](plugins/agent-utilities/skills/create-cli/SKILL.md) | Design predictable command-line arguments, help, output, and errors. |
| [`fleet-chezmoi`](plugins/agent-utilities/skills/fleet-chezmoi/SKILL.md) | Compare chezmoi state across hosts, find conflicts and plan which files to update. |
| [`frontend-design`](plugins/agent-utilities/skills/frontend-design/SKILL.md) | Build distinctive, production-grade web interfaces. |
| [`fusion-parametric-design`](plugins/agent-utilities/skills/fusion-parametric-design/SKILL.md) | Design real parametric CAD in Autodesk Fusion over MCP. |
| [`instruments-profiling`](plugins/agent-utilities/skills/instruments-profiling/SKILL.md) | Profile macOS and iOS software with Instruments and `xctrace`. |
| [`native-app-performance`](plugins/agent-utilities/skills/native-app-performance/SKILL.md) | Diagnose native application performance and hotspots. |
| [`one-password`](plugins/agent-utilities/skills/one-password/SKILL.md) | Read, store, and inject targeted secrets with the 1Password CLI. |
| [`onedrive-fileprovider-repair`](plugins/agent-utilities/skills/onedrive-fileprovider-repair/SKILL.md) | Diagnose and safely repair macOS OneDrive File Provider churn. |
| [`oracle`](plugins/agent-utilities/skills/oracle/SKILL.md) | Consult GPT-6 Pro on a scoped question through a signed-in ChatGPT browser using the `oracle` CLI. |
| [`printed-mesh-garments`](plugins/agent-utilities/skills/printed-mesh-garments/SKILL.md) | Attach 3D-printed mesh panels to stretch and foil garments, and design panels that sew on easily. |
| [`skill-cleaner`](plugins/agent-utilities/skills/skill-cleaner/SKILL.md) | Audit installed skills for live budget, usage, duplication, and description quality. |
| [`unifi-network-api`](plugins/agent-utilities/skills/unifi-network-api/SKILL.md) | Inspect and change managed UniFi Network settings through the official Integration API. |

Two skills use Roundhouse for optional steps.

- For a standalone SSH check with `fleet-chezmoi`, pass `probe --no-fetch HOST`
  to the [bundled script](plugins/agent-utilities/skills/fleet-chezmoi/scripts/fleet-chezmoi).
  Replace `HOST` with your SSH alias. This saves a report using the last
  fetched refs, which may be stale. Without `--no-fetch`, Git can update
  remote-tracking refs on the target before identity verification. Scripted
  pull and apply require sealed Roundhouse plans even for a local target.
- `fusion-parametric-design` uses an existing Fusion MCP connection directly.
  It calls `roundhouse:mcp-shim` only to register a shim.

`clean-room-rebuild` uses plain sessions. It sets `railyard.off` in each
room’s local Git configuration.

## Quick example

Estimate how much of your agent’s context goes to skill descriptions. From
the root of this checkout, run this read-only command with Node 24 or later.
It skips session logs.

```sh
node --experimental-strip-types plugins/agent-utilities/skills/skill-cleaner/scripts/skill-cleaner.ts \
  --root plugins/agent-utilities/skills \
  --root-only \
  --no-logs
```

This estimates the checkout using Codex rules. With a clean configuration,
this release reports 15 skills discovered, selected and considered, and
`log_files_scanned: 0`. Disabled skills can lower the selected count.
To request a live Codex inventory, keep `--no-logs` and drop both root
flags and the path. Check `inventory_source` for a filesystem fallback.
`Skill Budget` flags pressure or omissions, `Description Candidates` identifies
long descriptions to tighten, `Duplicates` surfaces overlapping skills, and
`Unused Candidates` is only meaningful when you omit `--no-logs`.

### Fusion parametric design

The `fusion-parametric-design` skill turns an agent into an Autodesk Fusion
operator over MCP. It designs real parametric models with Fusion's own
vocabulary — native sketches, features, assemblies, and joints, joinery built in
with engineered fastener-free joins (snap skirts, ring-snaps, dovetails),
wiring as real swept geometry with recorded electrical metadata, and purchased
parts sourced from manufacturer CAD, Insert Fastener, and supplier catalogs
into a shared linked-component library. It inspects with Fusion's own tools
(Measure, Interference, Section Analysis, feature health) and works in a tight
visible-result loop with screenshots and user judgment steering each iteration.

Beyond interactive modeling, the skill carries conditional automation and
release lanes for manifest-backed evidence chains, deterministic
verification-bound exports, PrusaSlicer project handoff with headless slicing,
and declared variant matrices. Each activates only on explicit request. Both
Claude Code and Codex are supported. See the
[skill README](plugins/agent-utilities/skills/fusion-parametric-design/README.md)
for details.

### Why the OneDrive repair skill exists

Codex can create and actively use `~/Documents/Codex`. When Documents is
OneDrive-backed on macOS, that real working directory is also a File Provider
sync target. Repeated workspace changes, cloud hydration, and stale provider
reconciliation can then drive sustained CPU in OneDrive, `fileproviderd`, and
`suggestd`. The `onedrive-fileprovider-repair` skill captures the bounded
diagnosis and FPCK repair while preserving the real Codex directory, keeping
Documents backed up, and never quitting Codex.

These reports describe related Codex and cloud storage problems.

- [#20880](https://github.com/openai/codex/issues/20880) — the app recreates `~/Documents/Codex` on launch.
- [#28857](https://github.com/openai/codex/issues/28857) — make the default artifact/output directory configurable.
- [#15159](https://github.com/openai/codex/issues/15159) — broad searches can hydrate macOS CloudStorage trees.
- [#28729](https://github.com/openai/codex/issues/28729) — warn about active workspaces in cloud-synced folders.
- [#32853](https://github.com/openai/codex/issues/32853) — restored macOS OneDrive File Provider workspaces can fail after relaunch.

## Install

Choose your client. Skip the first command if you already added the marketplace.

**Codex**

```sh
codex plugin marketplace add novotnyllc/marketplace
codex plugin add agent-utilities@novotnyllc
codex plugin list --json
```

**Claude Code**

```sh
claude plugin marketplace add novotnyllc/marketplace
claude plugin install agent-utilities@novotnyllc
claude plugin list
```

Look for `agent-utilities` in the enabled plugins, then open a fresh session.

Some skills have narrower requirements. `one-password` needs `op` and `tmux`,
`fleet-chezmoi` probes need `chezmoi`, `git`, `jq` and SSH, and the profiling
skills require macOS or iOS tooling. See the [skill list](#skills) for the
Roundhouse steps.

## Plugin metadata

```text
plugins/agent-utilities/.codex-plugin/plugin.json
plugins/agent-utilities/.claude-plugin/plugin.json
```

Marketplace catalogs live in the separate
[`novotnyllc/marketplace`](https://github.com/novotnyllc/marketplace)
repository.

For local development, point Codex at this plugin checkout or symlink
individual skill folders into `~/.agents/skills`. Claude Code can read
symlinked skill folders from `~/.claude/skills`.

## Validation

Validate both plugin manifests and each skill's YAML frontmatter before
publishing. The executable checks need Node 24 or later, chezmoi and jq.

```sh
npx tsx plugins/agent-utilities/skills/skill-cleaner/scripts/skill-cleaner.test.ts
plugins/agent-utilities/skills/fleet-chezmoi/scripts/test.sh
node --test plugins/agent-utilities/skills/{cleanup-codex,oracle}/scripts/*.test.mjs
```

## Upstream Refreshes

Several skills were adapted from `steipete/agent-scripts`. Local copies omit
machine names, home paths and vault details specific to the upstream setup.
Use [`UPSTREAM.md`](UPSTREAM.md) and [`upstreams.json`](upstreams.json) to
compare adapted copies with their listed sources. Do not overwrite local
adaptations blindly. Refresh by diffing the upstream skill folder and
reapplying the local configuration changes.

## License

MIT — see [LICENSE](LICENSE), which preserves the upstream copyright notice
for the skills adapted from `steipete/agent-scripts`.

One exception is the `frontend-design` skill, which is Apache-2.0 (Copyright
2024 Anthropic PBC) and keeps its own
[LICENSE.txt](plugins/agent-utilities/skills/frontend-design/LICENSE.txt).
Every incorporation is itemized in
[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
