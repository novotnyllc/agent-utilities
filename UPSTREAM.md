# Upstream Sources

`upstreams.json` is the authoritative machine-readable source ledger. This
document records human-readable provenance and adaptation notes.

The GitHub Agentic Workflow source in
`.github/workflows/refresh-imported-skills.md` compiles to the adjacent
`.lock.yml` workflow. It checks these pins weekly with the keyless GitHub
Copilot engine, preserves local adaptations, and opens a draft pull request
only when an imported path changes.

The agent-scripts imports were most recently reviewed against:

- Repository: `https://github.com/steipete/agent-scripts`
- Commit: `77fc218f56e3bedcbb881d2bab529d34e83a0267` (`browser-use`, `native-app-performance`, `skill-cleaner`);
  `frontend-design` and `one-password` were reviewed at
  `35c46c647a6448face3dae580e0502816b164e54`; `create-cli` and `instruments-profiling`
  are unchanged since `dc4f583a2c1a6f3a93e81a972eee89f59aca32f7`
- License: MIT

The thermos family and delivery/orchestration skills live in
[`railyard`](https://github.com/novotnyllc/railyard) (overview at
[railyard.express](https://railyard.express/)). Fleet readiness, transport,
and machine administration live in
[`roundhouse`](https://github.com/novotnyllc/roundhouse). Managed UniFi Network
Integration API automation lives here as `unifi-network-api`, and the optional
chezmoi integration lives here as `fleet-chezmoi`. Its scripted pull and
apply steps use Roundhouse on local and remote hosts.

Railyard supplied the `cleanup-codex` implementation and the local Oracle
adaptations at commit `aa9079f10941526b20627fafebb9a761429cfe76`.
The Oracle skill text tracks `steipete/oracle` at commit
`2f04f44d3c1bb4c111ca5a07cacbee8ed13886df` (MIT). Preserve its skill-local
installer, explicit binary override, and browser profile preferences when
refreshing the skill.

## Copied Skills

| Local skill | Upstream path |
| --- | --- |
| `browser-use` | `skills/browser-use` |
| `create-cli` | `skills/create-cli` |
| `frontend-design` | `skills/frontend-design` |
| `instruments-profiling` | `skills/instruments-profiling` |
| `native-app-performance` | `skills/native-app-performance` |
| `one-password` | `skills/one-password` |
| `oracle` | `skills/oracle` in `steipete/oracle` |
| `skill-cleaner` | `skills/skill-cleaner` |

## Adaptation Notes

- Removed Peter-specific host, service, user, and repo assumptions.
- Replaced fixed home paths with `$HOME` or plugin-relative paths.
- Replaced fixed 1Password vault/account assumptions with environment-driven
  routing.
- Updated `skill-cleaner` to discover the installed plugin root and common
  project roots without depending on one `~/Projects` layout.
- Retained portable browser and 1Password routing while adapting generic
  service-account prompt isolation and root-only skill auditing.
- `browser-use`: replaced upstream's native-browser-first route with an
  Ardia-first route: (1) Ardia (`ardia browse`) background tabs when installed
  and reachable, (2) Chrome's native browser tool when Chrome-specific
  profile/extensions are needed or Ardia is unreachable before acting,
  (3) direct DevTools (CDP) via mcporter strictly as the last fallback,
  (4) headless Playwright only for clean-room E2E or viewport matrices,
  covering Desktop + Mobile Chromium & WebKit. Preserve this ordering, the Ardia exit-2 mid-action
  verification rule, and the `## Route` section when refreshing. Did not import
  upstream's OpenClaw extension relay documentation or its `auto-allow.py`
  helper (it automatically clicks Chrome's "Allow remote debugging?" security
  prompt, which conflicts with this skill's rule never to loop approvals).
  Carried forward the 60s/30s default timeout clarification and the
  `mcporter daemon stop` recovery guidance. The local skill also allows
  authorized recordings as evidence for timing, motion, and sound.
- `frontend-design`: retained upstream's trigger-oriented description and license.
  The local guidance follows product conventions, gives designers room to choose
  an appropriate direction, and asks for verification of the rendered interaction.
- `one-password`: upstream removed `skills/one-password` at `55a8735`
  ("remove private one-password workflow from public skills"). The local skill
  is already a generalized, environment-driven adaptation and is retained as a
  locally maintained skill; its pin is advanced to the reviewed upstream tip
  so the weekly check stays quiet. The path no longer exists upstream.
- `oracle`: upstream's changes since the previous pin target the GPT-5.6 Sol
  flow, which this adaptation replaced with the GPT-6 Pro consult flow and a
  skill-local installer. Carried forward only the `--browser-no-focus` and
  browser upload bundling notes; kept the installer, binary override, and
  browser profile preferences.
- `oracle` (refresh to `2f04f44`): upstream's only skill change adds the
  opt-in `strict` value to `--browser-model-strategy` (Oracle 0.25.0+), which
  refuses to send unless ChatGPT shows readable selected-model evidence. Added
  a version-guarded note to the consult section; the minimum installed version
  stays 0.20.3 and the GPT-6 Pro flow keeps `select`.
- `native-app-performance` (refresh to `cbf57c4`): adopted upstream's half-open
  `__TEXT` range, CSV output, and the new `test_top_hotspots.py`; the local copy was
  identical to the previous upstream.
- `skill-cleaner` (refresh to `cbf57c4`): adopted upstream's `--chars-per-token`
  handling across the whole estimate, the `addRoot` helper, and its new CLI test,
  while keeping the local root discovery, compact-row cost adjustment, and
  budget computation.

- `browser-use` (refresh to `77fc218`): upstream changed only `auto-allow.py`, which this repo deliberately does not import (it automatically presses Chrome's "Allow remote debugging?" prompt). Local `SKILL.md` and `mcporter-config.md` are unchanged; the pin moves to the reviewed tip.
- `native-app-performance` (refresh to `77fc218`): adopted upstream's nonblank checks for `--trace`/`--output`, the profiler `--attach`/`--launch`/`--trace`/`--duration` values, and `--samples`/`--binary`/`--load-address`; the local copy was identical to the previous upstream.
- `skill-cleaner` (refresh to `77fc218`): adopted upstream's `--help`, rejection of blank option values, and rejection of `--option=value`, while keeping the local root discovery and budget behavior.
