# AGENTS.md

`agent-utilities` is the toolbox: self-contained craft skills for Codex and
Claude Code — browser automation, CLI design, frontend design, native
profiling, 1Password, skill auditing. Plugin source lives under
`plugins/agent-utilities/`; everything else is documentation.

## Always

- Keep each skill self-contained: its references and scripts live inside its
  own directory. The self-containment test — could this skill be dropped into
  a session alone and still work? — is what keeps a skill in this repo rather
  than in [`railyard`](https://github.com/novotnyllc/railyard) or
  [`roundhouse`](https://github.com/novotnyllc/roundhouse).
- Do not hard-code maintainer-local secrets, host names, vault names, or
  machine inventory. Use environment variables or user-owned config paths.
- Never treat the installed plugin cache as the source repo for release work.
- Any change under `plugins/` bumps both plugin manifests and repins the
  marketplace; docs-only changes do neither —
  [release coupling](docs/agents/release-coupling.md).

## Verify

There is no validation CI. Run the checks for the affected skills locally.
For repository prose alone, verify changed links, examples and claims, then stop.
For plugin changes, also parse both manifests as JSON and validate that every
`plugins/agent-utilities/skills/*/SKILL.md` has YAML frontmatter with a `name`
matching its directory. Test shared changes against each affected consumer.

Run required checks and the fewest others that prove the change, at the cheapest
sufficient layer. Choose from the commands below or the skill's own checks.
Minimize total elapsed time. Reuse valid results and overlap independent checks
only when faster and safe on the host.

```sh
npx tsx plugins/agent-utilities/skills/skill-cleaner/scripts/skill-cleaner.test.ts
plugins/agent-utilities/skills/fleet-chezmoi/scripts/test.sh   # needs chezmoi, jq
node --test plugins/agent-utilities/skills/cleanup-codex/scripts/*.test.mjs  # Node 24+
node --test plugins/agent-utilities/skills/oracle/scripts/*.test.mjs         # Node 24+
```

## Deeper

- [Charter and boundaries](docs/agents/charter.md) — what belongs here,
  what belongs in `railyard` or `roundhouse`
- [Skill authoring](docs/agents/skill-authoring.md) — both-harness rule,
  self-containment, secrets, validation
- [Release coupling](docs/agents/release-coupling.md) — version bump, repin,
  docs-only exemption
- [Upstream attribution](docs/agents/upstream-attribution.md) — provenance
  ledger and how to refresh an adapted skill

## Merging

PRs land through the Mergify merge queue (`.mergify.yml`), squashed into one commit on `main` titled and described by the PR; merge commits and rebase merges are turned off. Do not merge by hand. Mergify queues a PR once it is not a draft, its required checks are green, every review thread is resolved, and it is authored by clairernovotny or approved by someone with write access. Add the `do-not-merge` label to hold one back.
