# Charter and boundaries

`agent-utilities` is the toolbox of self-contained craft skills any single agent
session can pick up — browser automation, CLI and frontend design, native app
profiling, 1Password secrets, Fusion parametric CAD, UniFi Network API
automation, OneDrive File Provider repair, skill auditing, and garment mesh
attachment.

## Belongs here

Skills that are useful on their own, carry their own references and scripts
inside their skill directory, and work without routing, orchestration, or fleet
dispatch.

Two shipped skills offer optional [`roundhouse`](https://github.com/novotnyllc/roundhouse)
integration.

- Use `fleet-chezmoi probe --no-fetch HOST` for standalone SSH checks to
  avoid changing Git refs. Both local and remote pull and apply steps use
  sealed Roundhouse plans.
- `fusion-parametric-design` works directly over an existing Fusion MCP
  connection and delegates to `roundhouse:mcp-shim` only for shim registration.

## Belongs elsewhere

Guiding a product initiative across milestones, following changes through
verification and delivery, cross-machine placement, and review policy live in
[`railyard`](https://github.com/novotnyllc/railyard) (overview at
[railyard.express](https://railyard.express/)). Machine readiness, SSH and
fleet administration, and privileged lanes live in
[`roundhouse`](https://github.com/novotnyllc/roundhouse).

If a new skill requires the router, the fleet CLI, or dispatch semantics, it
goes in `railyard` or `roundhouse`.
