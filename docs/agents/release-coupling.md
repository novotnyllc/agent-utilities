# Release coupling

A plugin change reaches users when their marketplace points to a merged
commit with the new version. A source merge alone leaves installed copies
on the earlier release until the catalog changes and users update.

1. For any change under `plugins/`, bump the version in both manifests
   together. This includes shipped skill instructions.
   - [Codex](../../plugins/agent-utilities/.codex-plugin/plugin.json)
   - [Claude Code](../../plugins/agent-utilities/.claude-plugin/plugin.json)
2. Run the [repository checks](../../AGENTS.md#verify), follow review and
   merge policy, then verify the merged commit on `origin/main`. Use its
   full SHA. A squash merge creates a different commit from the PR head.
3. Check the [marketplace](https://github.com/novotnyllc/marketplace)
   before publishing. The [repin workflow](../../.github/workflows/repin-marketplace.yml)
   may be disabled or unable to update a protected branch. Confirm the
   actual catalog entries even when automation runs.
4. If the catalog still points to the previous release, start from the
   latest marketplace `main` on a new branch. Set `SHA` to the verified
   40-character merge commit and `VERSION` to the new manifest version.
   Run these commands from the marketplace checkout.

   ```sh
   scripts/repin agent-utilities "$SHA" "$VERSION"
   scripts/repin check
   scripts/repin selftest
   ```

   The script updates both catalogs and the Codex version list. Review the
   diff, follow the marketplace's PR and merge rules, then check all three
   files on its published branch. Keep pins and versions together. Claude
   Code uses the version to decide whether there is an update.
5. [Install from the published marketplace](../../README.md#install) in a
   clean client profile. Confirm the installed version and test the changed
   instructions there. Keep the installed cache separate from source edits.

## Documentation-only exemption

Changes confined to `docs/**`, `README.md` or `UPSTREAM.md` follow the same
review and merge process. They need no plugin version bump, marketplace
repin or fleet update.
