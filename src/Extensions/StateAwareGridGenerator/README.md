# State-Aware Grid Generator (SwarmUI extension)

A session-hydrated, state-aware parameter **sweep builder** built over SwarmUI's Grid Generator
concept. It captures the active WebUI generation state as a baseline, then lets selected fields
become typed sweep dimensions — with a matrix preview, projected job count, and explicit validation.

## Provenance (vendor-copy)

This extension is a **derivative copy** of SwarmUI's built-in `GridGenerator`.

- Upstream: `mcmonkeyprojects/SwarmUI`
- Pinned commit: `2cae02fd1131ec6f21c9381e39f7860cb2c0e816` (see `docs/upstream/SwarmUI_COMMIT.txt`)
- Copied from: `vendor/SwarmUI/src/BuiltinExtensions/GridGenerator` (read-only reference)
- Strategy: `docs/adr/GRID_GENERATOR_VENDOR_COPY_STRATEGY.md`

`GridGenCore.cs` and the grid web-viewer assets (`page.html`, `proc.js`, `styles*.css`, …) are
carried over from the built-in so the existing grid execution engine and viewer are reused, not
reinvented. The original built-in remains untouched under `vendor/`.

## What changed vs. the built-in (so it loads as a *distinct* extension)

SwarmUI's loader classifies any `Extension` subtype whose namespace starts with `SwarmUI.` as a
**core/built-in** extension and looks for it under `src/BuiltinExtensions` — which would collide with
the real built-in (`ExtensionsManager.cs:121-125,259-268`). To load as a separate third-party
extension, this copy was renamed off that prefix and given unique registration identifiers:

| Aspect | Built-in | This derivative |
|---|---|---|
| Namespace | `SwarmUI.Builtin_GridGeneratorExtension` | `Swarm.StateAwareGridGenerator` |
| Extension class / file | `GridGeneratorExtension.cs` | `StateAwareGridGeneratorExtension.cs` |
| Permission ids | `gridgen_*` | `stategridgen_*` |
| Grid-gen param ids | `[Grid Gen] …` | `[State Grid] …` |
| API call names | `GridGen*` | `StateGridGen*` (+ `StateGridGenCompileSweep`) |
| User data key | `gridgenerator` | `stateawaregrid` |
| Tool id (JS) | `grid_generator` | `state_aware_grid_generator` |

## New: typed sweep compiler

`StateAwareGridSweep.cs` is **new, host-independent** product code. It compiles a canonical sweep
spec into the existing runner payload (`{ baseParams, gridAxes:[{mode,vals}] }` consumed by
`GridGenCore.Run`) and returns a matrix preview + projected Cartesian job count.

Supported sweep dimension kinds (first slice):

- `numeric_range` — min/max/step over a numeric parameter (e.g. `cfgscale`).
- `explicit_value_set` — an ordered list of values (e.g. `sampler`).
- `lora_weight_range` — min/max/step over a single positional LoRA's weight.

The `StateGridGenCompileSweep` API endpoint hydrates the baseline (`T2IAPI.RequestToParams`), injects
`T2IParamTypes.TryGetType` as the known-parameter oracle, compiles, and returns
`{ projected_job_count, preview, payload }` — or explicit `validation_errors` / `parse_errors`.

### LoRA binding integrity (deliberate divergence)

SwarmUI binds LoRA names to weights **positionally** (`Loras[i] ↔ LoraWeights[i]`,
`WorkflowGenerator.cs:304-430`) and silently truncate/pads on count mismatch
(`T2IParamInput.cs:64-87`). The built-in marks `LoraWeights` comma-stackable, which would corrupt a
weight sweep (the stacked `"baseline,axis"` value is truncated back to the baseline). This derivative
therefore does **not** stack the LoRA lists; `lora_weight_range` emits a **complete weight vector**
per cell that cleanly overwrites the baseline, varying exactly one index and holding the rest
constant. Unsafe bindings (index out of range, length mismatch) are rejected, never coerced.

## User-facing workflow (the UI)

The tool's main panel is the **State-Aware Sweep** builder (`Assets/grid_gen.js`, `Assets/grid_gen.css`).
The inherited free-text axis grid UI has been **removed** — SwarmUI already owns every parameter input, so
relisting them as an editable form was redundant. The design principle is: *your live settings ARE the
baseline; the tool only asks what to vary.*

1. **Live baseline (read-only summary)** — there is no baseline editor. A compact, read-only summary
   (model, prompt, steps, cfg, sampler, seed, size, LoRA count, image inputs) shows what will be captured.
   The actual baseline is read **fresh from the live UI via `getGenInput()`** at Preview/Generate time
   (verified `vendor/.../wwwroot/js/genpage/gentab/params.js`), so whatever you set in SwarmUI's own
   inputs is exactly what every grid cell starts from. A "⟳ Refresh" button re-reads the summary.
2. **Define typed dimensions** — "Add Sweep Dimension" rows, each a kind selector:
   - `numeric_range` — param + min/max/step.
   - `explicit_value_set` — param + value list.
   - `lora_weight_range` — a **LoRA index** selector (populated live from the current LoRAs) + min/max/step.
   - **`image_set` (Image rotation)** — a target selector (**Init Image** / **Mask Image** / Prompt Images)
     plus a **drag / paste / click** drop zone. Each image you add becomes one cell along the axis. Images
     are read to base64 data-URLs (the same format `getGenInput` produces) and compile to an
     `explicit_value_set` over the chosen image param. Init/Mask images are single-`Image` params that are
     cleanly gridable — a `data:` URL passes IMAGE validation and is applied per-cell (verified
     `T2IParamTypes.cs:1080-1100`). Drag/paste follow SwarmUI's universal pattern (verified
     `main.js:597-637` `imagePromptInputHandler`, `:640` `imagePromptImagePaste`, `:594`
     `FileReader.readAsDataURL`: dragover `preventDefault`, drop over `dataTransfer.files`, paste over
     `clipboardData.items`). Prompt Images (`List<Image>`/IMAGE_LIST) is offered but each cell **replaces the
     whole reference-image list** with one image (the dropdown label states this); use Init/Mask for single-image.
3. **Preview** — posts `{ schemaVersion, mode, baseline, dimensions }` to `StateGridGenCompileSweep`
   (via `genericRequest`). The server compiles + validates and returns the matrix preview, projected
   Cartesian job count, and the compiled `{ baseParams, gridAxes }` payload — or explicit
   `parse_errors` / `validation_errors`.
4. **Generate** — disabled until a preview compiles cleanly; forwards the **compiled payload** to the
   `StateGridGenRun` websocket runner (`makeWSRequestT2I`).
5. **Save / Load** — "Save/Load Grid Config" round-trips the typed sweep dimensions (including image sets).
   The baseline is never persisted — it is always the live current settings.

### Why not reuse the built-in `GridGenRun` for the runner?

The built-in `GridGenRun` is a registered websocket API that accepts the exact `{ baseParams, gridAxes }`
payload the compiler emits (`GridGeneratorExtension.cs:292,460`), so for plain scalar/image axes reuse
would be trivial. **But it cannot be reused for `lora_weight_range`:** the built-in marks `LoraWeights`
comma-stackable (`GridGeneratorExtension.cs:300`), so it joins `"baseline,axisValue"` then truncates to
`loras.Count` (`T2IParamInput.cs:64-87`). The compiler emits a *complete weight vector per cell* meant to
**overwrite** (to preserve `Loras[i] ↔ LoraWeights[i]` binding); routed through the stacking runner that
vector is silently discarded and the baseline weights win. `StateGridGenRun` runs an engine instance where
`LoraWeights` is **not** stackable, so the vector cleanly overwrites. That is the load-bearing reason the
custom runner exists — reuse is *not* trivially possible for the LoRA-weight feature.

`StateGridGenCompileSweep` is bound as a `JObject` parameter, so it receives the whole posted body
minus `session_id` (verified `vendor/.../WebAPI/APICallReflectBuilder.cs:46-55`).

## Build / verification (all executed)

Host + extension target `net8.0`. SwarmUI has no automated test suite (`AGENTS.md`); verification is
by build + executable proofs. The commands below were run and are green:

1. **Host build** — `dotnet build vendor/SwarmUI/src/SwarmUI.csproj -c Debug -o vendor/SwarmUI/src/bin/live_release` → produces `SwarmUI.dll`.
2. **Extension build — IN PLACE from the owned product folder** —
   `dotnet build src/Extensions/StateAwareGridGenerator/StateAwareGridGeneratorExtension.csproj -c Debug`.
   The csproj is self-contained: it references the vendored host `SwarmUI.dll` by path, imports the host's
   `SwarmUI.deps.props` (NuGet-only, so location-independent), and includes the vendored `GlobalUsings.cs`
   / `GlobalSuppressions.cs`. **No copy into `vendor/` is required** (and none should exist — the product
   `src/` tree is the single buildable surface; `vendor/SwarmUI` stays pristine upstream). Builds clean:
   **0 warnings, 0 errors**.
3. **Loader discovery** — `tools/LoaderProbe` runs SwarmUI's exact discovery predicate against the host +
   the **product** extension DLL (`src/Extensions/.../bin/Debug/net8.0/StateAwareGridGeneratorExtension.dll`)
   and confirms a single **non-core** `Extension` subtype `Swarm.StateAwareGridGenerator.StateAwareGridGeneratorExtension`
   with a matching `{Name}.cs` in the folder. **PASS.**
4. **Sweep compiler — UNIT proof (controlled fake oracle, explicitly scoped)** —
   `dotnet run --project tools/SweepCompilerProof -c Release` compiles the **product** `StateAwareGridSweep.cs`
   and asserts the full compiler contract (typed dimensions, matrix preview + Cartesian count, compiled
   `{baseParams,gridAxes}` payload, JSON spec parse, explicit failures for malformed specs / unsupported
   params / unsafe LoRA bindings), plus the exact JSON body `grid_gen.js` posts through the real `JObject`
   binding. The compiler is host-independent (it takes an injected `isKnownParam` predicate), so this proof
   uses a **controlled fake** `KnownParams` set — *scoped to compiler logic only*. It deliberately does **not**
   prove the param ids are real; that is the next proof's job. **All assertions pass.**
5. **Param-id registry — INTEGRATION proof (REAL host registry, mandatory)** —
   `dotnet run --project tools/ParamRegistryProof -c Release -- "<abs>/vendor/SwarmUI/src/bin/live_release"`
   runs the host's actual `T2IParamTypes.RegisterDefaults()` + `TryGetType` (the same oracle the live endpoint
   injects, `StateAwareGridGeneratorExtension.cs StateGridGenCompileSweep -> TryGetType`) and asserts every id the extension **hardcodes** —
   the `image_set` targets `initimage`/`maskimage`/`promptimages` and the LoRA list ids
   `loras`/`loraweights`/`loratencweights`/`lorasectionconfinement` — plus the core scalars, resolve in the
   **real** registry; that the image targets are IMAGE-family; and that a bogus id fails (negative control).
   This closes the unit proof's gap: a typo'd/casing-drifted/unregistered hardcoded id fails **here**, not
   silently in production. (It already has teeth — it surfaced that `sampler` is backend-, not core-,
   registered; see boundary below.) **All assertions pass.**
6. **UI runtime smoke** — `npm install --prefix tools/UiSmoke && node tools/UiSmoke/smoke.mjs` loads the
   **actual product `grid_gen.js`** into a headless DOM (jsdom; `createDiv`/`escapeHtml`/`escapeHtmlNoBr`
   use the exact upstream impls) and drives the current design end to end: renders the sweep builder;
   asserts there is **no relisted baseline editor** and that the baseline is read **live** via `getGenInput()`
   at preview time; configures `numeric_range` + `lora_weight_range`; drives the **`image_set`** dimension via
   synthetic **drag, paste, and remove** (asserting dropped/pasted files become `data:` URLs in the row, render
   as thumbnails, and compile to an `explicit_value_set` over the target image param); feeds back the real
   compiler response (job count + expanded values + LoRA note render, Generate unlocks); exercises the
   rejection path; clicks Generate (asserting the compiled `{baseParams,gridAxes}` is forwarded to
   `StateGridGenRun`); and **save → restore** the typed dimensions (incl. `image_set`), asserting the baseline
   is **not** persisted. **All 43 checks pass.**

### Coverage matrix (each layer named, executed, reported separately)

| Layer | Proof | Against | Status |
|---|---|---|---|
| Build | `dotnet build` (product csproj, in place) | real vendored host DLL | **proven** (0/0) |
| Loader discovery | `tools/LoaderProbe` | real `ExtensionsManager` predicate + product DLL | **proven** |
| Compiler logic (unit) | `tools/SweepCompilerProof` | product compiler + *controlled fake* oracle (scoped) | **proven** |
| Param-id registry (integration) | `tools/ParamRegistryProof` | **real** host `T2IParamTypes` registry | **proven** |
| UI behavior + wire shape | `tools/UiSmoke` | product `grid_gen.js` in jsdom | **proven** (43/43) |
| Backend-provided dynamic params | — | `sampler`/`scheduler` (backend `OnInit`) | **deferred boundary** (see below) |
| Live image generation | — | real backend/GPU run | **deferred boundary** (see below) |

### Verification boundaries (explicit, not papered over)

Two things are **not** proven by execution here, both named so neither hides behind a green check:

1. **Backend-provided dynamic params.** `RegisterDefaults()` registers **core** params only. Params like
   `sampler`/`scheduler` are registered by a backend extension at its `OnInit`
   (`ComfyUIBackendExtension.cs:732,735`), which does install/network work and cannot run in an isolated
   proof process. The extension never **hardcodes** these — the UI offers whatever the live `gen_param_types`
   list contains (sourced from the registry, so valid by construction) and the real injected `TryGetType`
   validates them per-session. The registry proof asserts only the ids the extension *owns*; it reports the
   backend ids as INFO with their registration site.
2. **Live image generation.** No run has driven the compiled `{baseParams,gridAxes}` through
   `RequestToParams → GridGenCore.Run → per-cell apply → T2IEngine` against a real backend. The
   `lora_weight_range` overwrite-vector is proven at the compiler boundary, by the registry proof (the ids are
   real), and by source-reading the non-stacking runner — but not end-to-end against a loaded LoRA. The
   remaining acceptance step is one live run (≥2 LoRAs) asserting per-cell metadata shows the swept weight at
   the correct positional index with the others held.

## Coexistence with the built-in GridGenerator

This derivative runs **side by side** with the built-in. Every shared surface is namespaced so nothing
collides in one session: namespace/class, permission ids (`stategridgen_*`), API call names
(`StateGridGen*`), user-data key (`stateawaregrid`), the JS tool id (`state_aware_grid_generator`), and the
main-UI element ids / CSS classes in `grid_gen.js`/`grid_gen.css` (`state-grid-sweep-*`, `state-sweep-*`,
`state-grid-gen-settings-area`, `state_grid_gen_*`, `state_grid_generate_type`, `state_gridgen_warn`). The
grid output-page assets (`page.html`, `proc.js`, `styles*.css`) are served per-extension and never load into
the main UI.

**Fork-drift caveat (`StateGridGenRun` + `GridGenCore.cs`):** after name-normalization the runner/engine is
byte-identical to the built-in except for the four omitted `MakeStackable(...)` LoRA registrations (the
load-bearing divergence) and the added compile endpoint. It is a **pinned fork** of an actively-maintained
upstream engine: upstream `GridGenerator` fixes will not flow in automatically. Re-pin (`docs/upstream/SwarmUI_COMMIT.txt`)
and re-diff the normalized runner against the built-in when bumping the vendored commit.

## Original built-in concept (carried over)

Generate grids of images to compare prompts or parameters across multiple axes (output as "Just
Images", a single "Grid Image", or an interactive "Web Page"). Numbered axes support `..` range fill
(e.g. `1, 2, .., 10`) and `SKIP:` markers; prompts containing commas can be separated with `||`.
Derived originally from
[Infinity Grid Generator](https://github.com/mcmonkeyprojects/sd-infinity-grid-generator-script) by
Alex "mcmonkey" Goodwin.
