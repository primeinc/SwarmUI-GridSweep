
# SwarmUI GridSweep

This repository owns a custom SwarmUI Grid Generator derivative.

## Repository shape

- vendor/SwarmUI: vendored upstream SwarmUI snapshot, read-only reference
- src/Extensions/StateAwareGridGenerator: copied GridGenerator extension, owned mutation surface
- docs/upstream: upstream provenance
- docs/adr: architecture decisions

## Rule

Do not edit vendor/SwarmUI as product code.

The implementation target is src/Extensions/StateAwareGridGenerator.
