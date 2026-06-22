
# Grid Generator Vendor-Copy Strategy

Status: Accepted

## Context

SwarmUI's GridGenerator is a built-in extension under src/BuiltinExtensions/GridGenerator. The requested feature is a modified Grid Generator variant that hydrates from current WebUI generation state, preserves the active configuration as a baseline, and adds typed parameter sweep dimensions, especially LoRA weight ranges.

## Decision

Vendor SwarmUI as upstream reference source and copy the built-in GridGenerator into a new owned extension folder.

- Vendor source: vendor/SwarmUI
- Upstream built-in source: vendor/SwarmUI/src/BuiltinExtensions/GridGenerator
- Owned extension surface: src/Extensions/StateAwareGridGenerator

The copied extension is the mutation surface. The vendored SwarmUI tree is read-only reference material.

## Required Direction

The implementation must first prove the extension loading model. It must not assume the copied folder can load as an external extension until SwarmUI's loader, registration path, or extension discovery mechanism has been read.

The first feature slice is:

1. Hydrate current WebUI generation state into a baseline configuration.
2. Preserve mode, prompts, params, LoRAs, LoRA weights, and supported active settings.
3. Let one existing LoRA weight become a numeric sweep dimension.
4. Preview expanded values and total Cartesian job count.
5. Compile the sweep into the existing Grid Generator execution model where possible.
6. Fail explicitly on unsupported params, malformed specs, or unsafe LoRA bindings.

## Non-Goals

- Do not edit vendor/SwarmUI as product code.
- Do not mutate the upstream built-in GridGenerator in place.
- Do not create a second generation runner unless reuse is proven impossible.
- Do not silently drop unsupported parameters.
- Do not treat LoRA names and LoRA weights as independently safe if the code couples them by position or comma stacking.

## Validation Bar

Done requires evidence for:

- copied extension load/install path
- hydrated baseline payload
- LoRA weight range sweep spec
- matrix preview count
- compiled execution payload
- build/test command output
- explicit failure behavior for unsupported or malformed input
