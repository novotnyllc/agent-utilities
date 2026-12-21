---
name: skill-cleaner
description: "Agent skill audit: live budget, usage, duplicates, compact descriptions."
---

# Skill Cleaner

Use this when trimming skill prompt budget, finding duplicate skills, auditing enabled/disabled skill roots, or deciding which skills/plugins to remove.

## Workflow

1. Run the analyzer from this skill directory or repo root:

From this skill directory:

```bash
node --experimental-strip-types scripts/skill-cleaner.ts --months 3
```

From this repository root:

```bash
node --experimental-strip-types plugins/agent-utilities/skills/skill-cleaner/scripts/skill-cleaner.ts --months 3
```

Useful variants:

```bash
node --experimental-strip-types scripts/skill-cleaner.ts --no-logs
node --experimental-strip-types scripts/skill-cleaner.ts --no-live --no-logs
node --experimental-strip-types scripts/skill-cleaner.ts --months 6 --max-log-mb 800 --deep-logs
node --experimental-strip-types scripts/skill-cleaner.ts --context-tokens 272000 --budget-percent 2 --no-logs
node --experimental-strip-types scripts/skill-cleaner.ts --root /path/to/skills --no-logs
node --experimental-strip-types scripts/skill-cleaner.ts --root /path/to/skills --root-only --no-logs
```

2. Read the report in this order:
- `Skill Budget`: CLI preview coverage, unresolved rows, estimated usage, and discovery budget.
- `Description candidates`: source descriptions to shorten for hosts that include them.
- `Duplicates`: same skill name or near-identical description/body across Codex, plugin cache, repo siblings, and personal skill roots.
- `Unused candidates`: no recent user mention or actual `SKILL.md` read in recent agent logs.
- `Root summary`: where skills came from and whether config marks them disabled.

3. Before deleting or editing:
- Verify the kept copy exists and is loaded.
- Prefer deleting repo-local or aggregate-root duplicates when Codex built-ins cover them.
- Keep repo-local maintainer skills when they encode repo policy or live operations.
- Preserve trigger nouns in descriptions: product, tool, action, object.

## Analyzer Notes

- By default, `codex debug prompt-input` supplies the CLI preview. It can differ from Desktop and excludes skills already omitted by Codex. Some previews report how many were omitted. Without a marker the count is unknown. For a Desktop audit, compare the actual thread’s skill list and render counts. Never infer full coverage from zero simulated omissions. `--no-live` forces the broader filesystem fallback.
- The broad filesystem scan remains for duplicate, disabled, and archived-cache diagnostics; it is not treated as the loaded inventory.
- The preview accepts file rows and compact `- plugin:name [r0]` rows with or without descriptions. It counts the rendered description only. Source descriptions remain available for cleanup suggestions.
- It applies Codex-like frontmatter rules: YAML frontmatter only, default name from parent dir, single-line sanitized `name` and `description`.
- Estimate each row and root alias at `ceil(utf8_bytes / 4)` including its newline. Host-specific introductory text can shift the total. The simulation uses resolved rows. Check unresolved counts and raw preview costs separately. `--chars-per-token N` changes the UTF-8 bytes per token for the whole estimate, including truncated descriptions.
- The analyzer reads the model and `skills.max_context_tokens` from simple user settings in `~/.codex/config.toml` and the window from `~/.codex/models_cache.json`. Set `CODEX_HOME` to use a different configuration and cache directory. The fallback is 272,000 tokens and 2%. Use `--model`, `--context-tokens` or `--budget-percent` for project or profile overrides. An explicit percentage supersedes the fixed ceiling.
- It scans only normal Codex/plugin/repo skill roots by default. Extra folders such as Dropbox archives are included only with `--root <path>`.
- `--root-only` requires at least one `--root <path>`, disables live inventory, and scans only the supplied roots.
- It realpath-dedupes roots, so symlinked roots do not create false duplicates.
- For duplicate names, it reports description/body similarity and suggests deletion candidates only when bodies are near copies. Keep priority defaults to direct Codex system skills, then direct Codex skills, then plugin skills, then personal/repo copies.
- It scans `~/.codex/history.jsonl` and recent `~/.codex/sessions/**/*.jsonl` by default. Add `--deep-logs` for archived sessions and optional extra log roots supplied through `AGENT_UTILITIES_LOG_ROOTS`.
- Usage evidence is heuristic: user `$skill`/`use skill` mentions and paths observed in tool-call arguments.

## Output Policy

- Suggest first; edit only when the user asks.
- If asked to apply cleanup, make small grouped commits: descriptions, deletes, config disables.
- Do not delete ignored/untracked skill dirs without naming the destination or confirming they are disposable.
