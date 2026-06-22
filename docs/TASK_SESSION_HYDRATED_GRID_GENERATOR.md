
# Task: Session-Hydrated State-Aware Grid Generator

## Goal

Create a copied Grid Generator extension variant that hydrates from the current SwarmUI WebUI generation session and allows typed parameter sweeps over the active baseline configuration.

## Source Surfaces

Upstream reference:
- vendor/SwarmUI/src/BuiltinExtensions/GridGenerator

Owned mutation surface:
- src/Extensions/StateAwareGridGenerator

Architecture docs:
- docs/upstream/SwarmUI_VENDOR.md
- docs/adr/GRID_GENERATOR_VENDOR_COPY_STRATEGY.md

## Required First Pass

No code edits during first pass.

Return:

1. Surface map
2. Read ledger
3. Extension loading findings
4. GridGenerator execution findings
5. WebUI state hydration candidates
6. LoRA representation findings
7. Build/test command findings
8. Blocked or unsupported claims

## Implementation Constraints

- Modify src/Extensions/StateAwareGridGenerator only unless a small integration shim is proven necessary.
- Keep vendor/SwarmUI read-only.
- Preserve provenance from the built-in GridGenerator.
- Use the existing runner where possible.
- Do not create a second generation engine unless the existing runner cannot support the compiled sweep.
- Do not silently drop unsupported parameters.

## Required Feature Model

Canonical sweep spec:

- schemaVersion
- baseline configuration
- mode
- params
- prompts
- LoRA bindings where safely representable
- sweep dimensions
- validation errors
- preview metadata
- projected job count

First supported dimension types:

- numeric_range
- explicit_value_set
- lora_weight_range

## Vertical Slice

The first complete slice is:

1. Copied extension load/install path verified.
2. Current WebUI generation state hydrated into baseline.
3. One existing LoRA weight promoted to a numeric sweep dimension.
4. min/max/step range expanded.
5. Matrix preview displays generated values and job count.
6. Sweep compiles into existing grid execution payload.
7. Unsupported or malformed specs fail explicitly.

## Completion Proof

Completion requires:

- exact files changed
- exact commands run
- build/test output
- example hydrated baseline payload
- example sweep spec payload
- example compiled execution payload
- explicit list of unsupported fields and failure behavior
