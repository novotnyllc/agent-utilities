<img src="docs/assets/agent-utilities.png" alt="agent-utilities" width="130" align="right"/>

# agent-utilities

The toolbox: self-contained craft skills for Codex and Claude Code.

Each skill here is useful on its own, carries its own references and scripts,
and can be loaded independently. Most began as
adapted copies from `steipete/agent-scripts`; adaptations avoid
upstream-specific machine names, home paths, vault names, and package paths.

Shared delivery, orchestration, and review policy live in the sibling
[`railyard`](https://github.com/novotnyllc/railyard) plugin; fleet
readiness, machine administration, and UniFi in
[`roundhouse`](https://github.com/novotnyllc/roundhouse).

## Skills

| Skill | Purpose |
| --- | --- |
| `browser-use` | Automate Chrome with the native browser tool or fallback bridge. |
| `clean-room-rebuild` | Rebuild a feature from a shipped app via a behaviour-only spec and mutation-tested checks. |
| `cleanup-codex` | Diagnose macOS Codex descriptor pressure and recover a stuck app-server or leftover processes. |
| `create-cli` | Design predictable command-line arguments, help, output, and errors. |
| `fleet-chezmoi` | Probe a chezmoi fleet in one read-only batch, fast-path safe pulls and applies through roundhouse sealed plans, and reconcile only the paths that conflict. |
| `frontend-design` | Build polished, non-generic web interfaces. |
| `fusion-parametric-design` | Design real parametric CAD in Autodesk Fusion as an expert operator over MCP. |
| `hybrid-swarm-orchestration` | Coordinate multi-PR waves across Antigravity Swarm, Claude Code, Codex, OpenCode, and OpenCodex with quality-first model routing, multi-pool quota balancing, Ardia-first browser hygiene, and Mergify gates. |
| `instruments-profiling` | Profile macOS and iOS software with Instruments and `xctrace`. |
| `native-app-performance` | Diagnose native application performance and hotspots. |
| `onedrive-fileprovider-repair` | Diagnose and safely repair macOS OneDrive File Provider churn. |
| `one-password` | Read, store, and inject targeted secrets with the 1Password CLI. |
| `oracle` | Consult ChatGPT Pro on a scoped question through a signed-in browser. |
| `printed-mesh-garments` | Attach 3D-printed mesh panels to stretch and foil garments, and design panels that sew on easily. |
| `skill-cleaner` | Audit installed skills for usage, duplication, and description quality. |

### Fusion parametric design

The `fusion-parametric-design` skill turns an agent into an expert Autodesk
Fusion operator over MCP. It designs real parametric models with Fusion's own
vocabulary — native sketches, features, assemblies, and joints; joinery
decided and built in, with engineered fastener-free joins (snap skirts,
ring-snaps, dovetails) as a house specialty; wiring as real swept geometry
with recorded electrical metadata; purchased parts sourced from manufacturer
CAD, Insert Fastener, and supplier catalogs into a shared linked-component
library. It inspects with Fusion's own tools — Measure, Interference, Section
Analysis, feature health — and works in a tight visible-result loop:
screenshots as the heartbeat, drafts in minutes, the user's judgment steering
every iteration.

Beyond interactive modeling, the skill carries conditional automation and
release lanes: manifest-backed evidence chains, deterministic
verification-bound exports, PrusaSlicer project handoff with real headless
slicing, and declared variant matrices — each activated only on explicit
request, never for ordinary modeling. Dual-harness like everything in this
repo: Claude Code and Codex are both first-class. The full story is in the
[skill's README](plugins/agent-utilities/skills/fusion-parametric-design/README.md).

### Why the OneDrive repair skill exists

Codex can create and actively use `~/Documents/Codex`. When Documents is
OneDrive-backed on macOS, that real working directory is also a File Provider
sync target. Repeated workspace changes, cloud hydration, and stale provider
reconciliation can then drive sustained CPU in OneDrive, `fileproviderd`, and
`suggestd`. The `onedrive-fileprovider-repair` skill captures the bounded
diagnosis and FPCK repair while preserving the real Codex directory, keeping
Documents backed up, and never quitting Codex.

Adjacent open `openai/codex` issues document the upstream product constraints;
none currently describes this exact `suggestd`/FPCK failure loop:

- [#20880](https://github.com/openai/codex/issues/20880) — the app recreates `~/Documents/Codex` on launch.
- [#28857](https://github.com/openai/codex/issues/28857) — make the default artifact/output directory configurable.
- [#15159](https://github.com/openai/codex/issues/15159) — broad searches can hydrate macOS CloudStorage trees.
- [#28729](https://github.com/openai/codex/issues/28729) — warn about active workspaces in cloud-synced folders.
- [#32853](https://github.com/openai/codex/issues/32853) — restored macOS OneDrive File Provider workspaces can fail after relaunch.

## Install

```sh
codex plugin marketplace add novotnyllc/marketplace
codex plugin add agent-utilities --marketplace novotnyllc

claude plugin marketplace add novotnyllc/marketplace
claude plugin install agent-utilities@novotnyllc
```

Some skills have narrower requirements: 1Password needs `op` and `tmux`;
profiling skills require macOS or iOS tooling.

## Plugin metadata

```text
plugins/agent-utilities/.codex-plugin/plugin.json
plugins/agent-utilities/.claude-plugin/plugin.json
```

Marketplace catalogs live in the separate `novotnyllc/marketplace` repository.

For local development, point Codex at this plugin checkout or symlink
individual skill folders into `~/.agents/skills`; Claude Code can read
symlinked skill folders from `~/.claude/skills`.

## Validation

Validate both plugin manifests and each skill's YAML frontmatter before
publishing. Focused executable tests:

```sh
npx tsx plugins/agent-utilities/skills/skill-cleaner/scripts/skill-cleaner.test.ts
node --test plugins/agent-utilities/skills/{cleanup-codex,oracle}/scripts/*.test.mjs
```

## Upstream Refreshes

Use `UPSTREAM.md` and `upstreams.json` to compare adapted copies with their
listed sources. Do not overwrite local adaptations blindly; refresh by diffing
the upstream skill folder and reapplying the local configuration changes.

## License

MIT — see [LICENSE](LICENSE), which preserves the upstream copyright notice
for the skills adapted from `steipete/agent-scripts`.

One exception: the `frontend-design` skill is Apache-2.0 (Copyright 2024
Anthropic PBC) and keeps its own
[LICENSE.txt](plugins/agent-utilities/skills/frontend-design/LICENSE.txt).
Every incorporation is itemized in
[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
