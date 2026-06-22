
# Claude Operating Contract

Read first:

- @docs/upstream/SwarmUI_VENDOR.md
- @docs/adr/GRID_GENERATOR_VENDOR_COPY_STRATEGY.md

## Mission

Implement a session-hydrated, state-aware parameter sweep Grid Generator derivative for SwarmUI.

## Hard Invariants

- This repo owns the custom extension.
- SwarmUI is vendored under vendor/SwarmUI.
- vendor/SwarmUI is read-only upstream reference source.
- The copied implementation surface is src/Extensions/StateAwareGridGenerator.
- Do not edit vendor/SwarmUI as product code.
- Do not edit SwarmUI's built-in GridGenerator in place.
- Do not claim the copied extension can load until the SwarmUI extension loading path is read and verified.
- Do not claim completion without command output, diff, build result, or test result.

## First-Pass Requirement

Before code edits:

1. Discover the repository surface.
2. Read docs/upstream/SwarmUI_VENDOR.md.
3. Read docs/adr/GRID_GENERATOR_VENDOR_COPY_STRATEGY.md.
4. Read the GridGenerator files in vendor/SwarmUI/src/BuiltinExtensions/GridGenerator.
5. Read the copied files in src/Extensions/StateAwareGridGenerator.
6. Identify SwarmUI extension loading and registration.
7. Identify GridGenerator runner, axis, and base parameter handling.
8. Identify current WebUI session state hydration candidates.
9. Identify LoRA and LoRA weight representation.
10. Identify build/test commands.

## Evidence Discipline

- Folder names are candidate evidence only.
- Search hits are candidate evidence only.
- No full read means no material claim.
- Every conclusion must be labeled direct evidence, weak inference, unsupported, contradicted, or blocked.
- Unsupported claims must not become implementation premises.

## Implementation Slice

First vertical slice:

1. Hydrate current settings into a baseline object.
2. Select one existing LoRA weight.
3. Define numeric min/max/step.
4. Preview expanded values and total job count.
5. Compile to the existing Grid Generator execution model where possible.
6. Reject malformed or unsupported specs explicitly.

## Stop Conditions

Stop and report blocked if:

- extension loading cannot be verified
- current WebUI session state source cannot be found
- LoRA weight binding cannot be represented safely
- build/test command cannot be identified
- existing runner cannot accept compiled baseline plus axes
