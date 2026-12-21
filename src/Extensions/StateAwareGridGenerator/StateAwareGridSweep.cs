using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using Newtonsoft.Json.Linq;

namespace Swarm.StateAwareGridGenerator;

// Host-independent sweep compiler for the State-Aware Grid Generator derivative.
//
// Provenance: this is NEW product code. It does not exist in the upstream built-in
// GridGenerator. It compiles a typed sweep spec (hydrated from the active WebUI
// generation state) into the EXISTING Grid Generator execution payload:
//   baseParams (T2IParamInput JSON) + gridAxes [{ "mode": <paramId>, "vals": <string> }]
// which is consumed verbatim by GridGenCore.Run (vendored, read-only).
//
// Deliberate boundary: this layer performs STRUCTURAL + LoRA-binding-integrity
// validation only. Deep per-value param-type validation already happens downstream
// in GridGenCore.Axis.BuildFromListStr -> T2IParamTypes.ValidateParam (verified at
// vendor/.../GridGenerator/GridGenCore.cs:208). We do not duplicate that engine.
//
// LoRA safety: SwarmUI binds LoRA names to weights POSITIONALLY (Loras[i] <-> LoraWeights[i],
// verified at vendor/.../ComfyUIBackend/WorkflowGenerator.cs:304-430) and silently
// truncate/pads on count mismatch (vendor/.../Text2Image/T2IParamInput.cs:64-87). A naive
// comma-stacked LoraWeights axis is therefore corrupted by GridCallApplyHook's
// "existing,axis" join + truncation. To preserve binding integrity this compiler emits
// each lora_weight_range axis value as a COMPLETE LoraWeights vector with exactly one
// positional index changed, and the owned extension must NOT mark LoraWeights stackable,
// so the axis value cleanly OVERWRITES the baseline weights per cell.

/// <summary>Typed kinds of sweep dimension supported by the first slice.</summary>
public enum SweepDimensionKind
{
    /// <summary>min/max/step expansion over a numeric parameter.</summary>
    NumericRange,
    /// <summary>An explicit, ordered set of string values.</summary>
    ExplicitValueSet,
    /// <summary>min/max/step expansion over a single positional LoRA's weight.</summary>
    LoraWeightRange
}

/// <summary>One typed sweep dimension within a <see cref="SweepSpec"/>.</summary>
public sealed class SweepDimension
{
    public SweepDimensionKind Kind { get; set; }

    /// <summary>Target parameter id, e.g. "cfgscale", "sampler". For LoraWeightRange this is fixed to "loraweights".</summary>
    public string ParamId { get; set; }

    // NumericRange / LoraWeightRange
    public double? Min { get; set; }
    public double? Max { get; set; }
    public double? Step { get; set; }

    // ExplicitValueSet
    public List<string> Values { get; set; }

    // LoraWeightRange only: which positional LoRA (index into the baseline Loras list) to sweep.
    public int? LoraIndex { get; set; }

    public static SweepDimension Numeric(string paramId, double min, double max, double step)
        => new() { Kind = SweepDimensionKind.NumericRange, ParamId = paramId, Min = min, Max = max, Step = step };

    public static SweepDimension Explicit(string paramId, IEnumerable<string> values)
        => new() { Kind = SweepDimensionKind.ExplicitValueSet, ParamId = paramId, Values = [.. values] };

    public static SweepDimension LoraWeight(int loraIndex, double min, double max, double step)
        => new() { Kind = SweepDimensionKind.LoraWeightRange, ParamId = "loraweights", LoraIndex = loraIndex, Min = min, Max = max, Step = step };
}

/// <summary>The canonical sweep spec: a hydrated baseline plus typed sweep dimensions.</summary>
public sealed class SweepSpec
{
    public int SchemaVersion { get; set; } = 1;

    /// <summary>Hydrated baseline = the active WebUI generation state as the Swarm API param object
    /// (the same flat JObject the client posts to Generate; verified RequestToParams at
    /// vendor/.../WebAPI/T2IAPI.cs:194-245). Mode/prompts/params/LoRAs/weights all live here as keys.</summary>
    public JObject Baseline { get; set; } = [];

    /// <summary>Generation mode label, preserved from the active session (informational; not a grid axis).</summary>
    public string Mode { get; set; } = "Text2Image";

    public List<SweepDimension> Dimensions { get; set; } = [];
}

/// <summary>Per-dimension preview: the param it varies and the concrete expanded values.</summary>
public sealed class AxisPreview
{
    public string ParamId { get; set; }
    public string Kind { get; set; }
    public List<string> ExpandedValues { get; set; } = [];
    /// <summary>Human-readable summary, e.g. "loraweights[idx 1] over loras=[a,b,c]".</summary>
    public string Note { get; set; }
}

/// <summary>Result of compiling a <see cref="SweepSpec"/>.</summary>
public sealed class CompiledSweep
{
    /// <summary>The baseline param object to send as raw["baseParams"] to the runner.</summary>
    public JObject BaseParams { get; set; } = [];

    /// <summary>The compiled axes array to send as raw["gridAxes"]: [{ "mode", "vals" }].</summary>
    public JArray GridAxes { get; set; } = [];

    public List<AxisPreview> Preview { get; set; } = [];

    /// <summary>Cartesian product size across all dimensions (the projected job count).</summary>
    public long ProjectedJobCount { get; set; }

    /// <summary>Explicit, ordered validation errors. Non-empty means the spec is rejected.</summary>
    public List<string> ValidationErrors { get; set; } = [];

    public bool Ok => ValidationErrors.Count == 0;

    /// <summary>The full runner request payload: { baseParams, gridAxes }. Only meaningful when Ok.</summary>
    public JObject ToRunnerPayload()
        => new() { ["baseParams"] = BaseParams, ["gridAxes"] = GridAxes };
}

/// <summary>Compiles typed sweep specs into the existing Grid Generator execution payload.</summary>
public static class StateAwareGridSweepCompiler
{
    /// <summary>The LoRA-related parallel-list param ids (verified at vendor/.../Text2Image/T2IParamTypes.cs:334,679-690).</summary>
    public const string LorasParam = "loras";
    public const string LoraWeightsParam = "loraweights";
    public const string LoraTencWeightsParam = "loratencweights";
    public const string LoraSectionConfinementParam = "lorasectionconfinement";

    /// <summary>The double-pipe separator the engine uses when an axis value itself contains commas
    /// (verified at vendor/.../GridGenerator/GridGenCore.cs:169-170 and T2IParamSet.cs:206).</summary>
    public const string ValueSeparator = "||";

    /// <param name="spec">The typed sweep spec to compile.</param>
    /// <param name="isKnownParam">Optional gate to reject unsupported parameter names explicitly
    /// (the extension injects T2IParamTypes.TryGetType; null = skip this check, engine still validates).</param>
    public static CompiledSweep Compile(SweepSpec spec, Func<string, bool> isKnownParam = null)
    {
        CompiledSweep result = new();
        List<string> errors = result.ValidationErrors;

        if (spec is null)
        {
            errors.Add("spec: null spec");
            return result;
        }
        if (spec.SchemaVersion != 1)
        {
            errors.Add($"schemaVersion: unsupported version {spec.SchemaVersion} (only 1 is supported)");
        }

        // Baseline is preserved verbatim as the per-cell starting point.
        result.BaseParams = spec.Baseline is null ? new JObject() : (JObject)spec.Baseline.DeepClone();

        if (spec.Dimensions is null || spec.Dimensions.Count == 0)
        {
            errors.Add("dimensions: at least one sweep dimension is required (engine dereferences Axes[0]; verified GridGenCore.cs:773)");
            return result;
        }

        long jobCount = 1;
        HashSet<string> seenAxisModes = [];
        // LoRA-weight ranges are collected here, then emitted as ONE 'loraweights' axis PER LoRA so all the
        // swept LoRAs sweep TOGETHER as independent grid axes (M^N cells). Enabled by comma-stacking
        // (loraweights is MakeStackable in OnInit): the engine accumulates each axis's single weight token
        // into one comma vector per cell. See EmitLoraWeightAxes.
        List<(SweepDimension dim, List<string> values)> loraDims = [];

        foreach (SweepDimension dim in spec.Dimensions)
        {
            List<string> expanded;
            AxisPreview preview = new() { Kind = dim.Kind.ToString() };
            string axisMode;

            switch (dim.Kind)
            {
                case SweepDimensionKind.NumericRange:
                    axisMode = NormalizeParamId(dim.ParamId);
                    preview.ParamId = axisMode;
                    if (string.IsNullOrWhiteSpace(axisMode))
                    {
                        errors.Add("numeric_range: paramId is required");
                        continue;
                    }
                    if (isKnownParam is not null && !isKnownParam(axisMode))
                    {
                        errors.Add($"numeric_range '{axisMode}': unsupported parameter (not registered in this session)");
                        continue;
                    }
                    expanded = ExpandNumeric(axisMode, dim, errors);
                    preview.ExpandedValues = expanded;
                    if (expanded.Count == 0) { continue; }
                    AddScalarAxis(result, axisMode, expanded, seenAxisModes, errors);
                    break;

                case SweepDimensionKind.ExplicitValueSet:
                    axisMode = NormalizeParamId(dim.ParamId);
                    preview.ParamId = axisMode;
                    if (string.IsNullOrWhiteSpace(axisMode))
                    {
                        errors.Add("explicit_value_set: paramId is required");
                        continue;
                    }
                    if (isKnownParam is not null && !isKnownParam(axisMode))
                    {
                        errors.Add($"explicit_value_set '{axisMode}': unsupported parameter (not registered in this session)");
                        continue;
                    }
                    expanded = ExpandExplicit(axisMode, dim, errors);
                    preview.ExpandedValues = expanded;
                    if (expanded.Count == 0) { continue; }
                    AddScalarAxis(result, axisMode, expanded, seenAxisModes, errors);
                    break;

                case SweepDimensionKind.LoraWeightRange:
                    axisMode = LoraWeightsParam;
                    preview.ParamId = axisMode;
                    // Expand only the swept index's scalar values here; do NOT emit an axis. All LoRA-weight ranges
                    // are merged into a single 'loraweights' axis after the loop (see note at loraDims decl).
                    expanded = ExpandLoraWeightScalars(result.BaseParams, dim, errors, preview);
                    preview.ExpandedValues = expanded;
                    if (expanded.Count == 0) { continue; }
                    result.Preview.Add(preview);
                    loraDims.Add((dim, expanded));
                    continue;

                default:
                    errors.Add($"dimension: unknown kind {dim.Kind}");
                    continue;
            }

            result.Preview.Add(preview);
            jobCount = checked(jobCount * Math.Max(preview.ExpandedValues.Count, 0));
        }

        // Emit ONE 'loraweights' axis per LoRA so the swept LoRAs sweep TOGETHER (M^N cells, an N-axis grid).
        if (loraDims.Count > 0)
        {
            long product = EmitLoraWeightAxes(result, loraDims, errors);
            if (product > 0)
            {
                jobCount = checked(jobCount * product);
            }
        }

        result.ProjectedJobCount = result.Preview.Count == 0 ? 0 : jobCount;
        return result;
    }

    private static void AddScalarAxis(CompiledSweep result, string mode, List<string> values, HashSet<string> seen, List<string> errors)
    {
        if (!seen.Add(mode))
        {
            errors.Add($"axis '{mode}': duplicate axis for the same parameter");
            return;
        }
        // Scalar values must not themselves contain commas; if any do, fall back to '||' so the engine
        // does not split a single value (verified split precedence GridGenCore.cs:169-170).
        string sep = values.Any(v => v.Contains(',')) ? ValueSeparator : ",";
        result.GridAxes.Add(new JObject { ["mode"] = mode, ["vals"] = string.Join(sep, values) });
    }

    private static List<string> ExpandNumeric(string label, SweepDimension dim, List<string> errors)
    {
        return ExpandRange(label, dim.Min, dim.Max, dim.Step, errors);
    }

    private static List<string> ExpandExplicit(string label, SweepDimension dim, List<string> errors)
    {
        List<string> outVals = [];
        if (dim.Values is null || dim.Values.Count == 0)
        {
            errors.Add($"explicit_value_set '{label}': values list is empty");
            return outVals;
        }
        for (int i = 0; i < dim.Values.Count; i++)
        {
            string v = dim.Values[i];
            if (string.IsNullOrWhiteSpace(v))
            {
                errors.Add($"explicit_value_set '{label}': value at index {i} is empty (no silent drop)");
                continue;
            }
            outVals.Add(v.Trim());
        }
        return outVals;
    }

    /// <summary>Validates one LoRA-weight dimension and expands ONLY its swept index's scalar values. Each
    /// dimension becomes its OWN 'loraweights' grid axis (see <see cref="EmitLoraWeightAxes"/>), so multiple
    /// LoRAs sweep together as independent axes.</summary>
    private static List<string> ExpandLoraWeightScalars(JObject baseParams, SweepDimension dim, List<string> errors, AxisPreview preview)
    {
        List<string> loras = ReadCsvList(baseParams, LorasParam);
        if (loras.Count == 0)
        {
            errors.Add("lora_weight_range: baseline has no LoRAs to sweep (unsafe binding)");
            return [];
        }
        if (dim.LoraIndex is not int k)
        {
            errors.Add("lora_weight_range: loraIndex is required");
            return [];
        }
        if (k < 0 || k >= loras.Count)
        {
            errors.Add($"lora_weight_range: loraIndex {k} out of range for {loras.Count} LoRA(s) (unsafe binding)");
            return [];
        }
        List<string> sweptValues = ExpandRange($"lora[{k}].weight", dim.Min, dim.Max, dim.Step, errors);
        if (sweptValues.Count > 0)
        {
            preview.Note = $"independent grid axis: LoRA[{k}] '{loras[k]}' weight over {sweptValues.Count} value(s); sweeps together with the other LoRAs ({sweptValues.Count}^N cells)";
        }
        return sweptValues;
    }

    /// <summary>Emits ONE 'loraweights' grid axis per LoRA so the swept LoRAs sweep TOGETHER as independent
    /// axes (M^N cells). Each cell, the engine comma-stacks each axis's single weight token into one vector
    /// (loraweights is MakeStackable). Returns the cartesian product size (job count), or 0 if rejected.
    ///
    /// Binding: the engine accumulates comma-stacked tokens in DESCENDING axis-Index order (BuildValueSetList
    /// recursion + the weightOrder reverse: GridGenCore.cs:421-431,437). We therefore emit axes in REVERSE LoRA
    /// index order (highest index first) so that loraweights[i] binds to loras[i]. Every LoRA gets an axis —
    /// swept ones get their range, non-swept ones get a single-value axis = their baseline weight — so the
    /// per-cell vector length always equals loras.Count and the truncate/pad autofix (T2IParamInput.cs:62-88)
    /// never fires. The baseline lora-weight params are removed so the stacked axes fully define them (a leftover
    /// baseline value would prepend and overflow the vector).</summary>
    private static long EmitLoraWeightAxes(CompiledSweep result, List<(SweepDimension dim, List<string> values)> loraDims, List<string> errors)
    {
        List<string> loras = ReadCsvList(result.BaseParams, LorasParam);
        if (loras.Count == 0) { return 0; } // each dim already errored in the scalar expander

        // Distinct indices: two ranges on the SAME LoRA index would fight over the same vector slot.
        HashSet<int> idxSeen = [];
        Dictionary<int, List<string>> sweptByIndex = [];
        foreach ((SweepDimension d, List<string> values) in loraDims)
        {
            if (values.Count == 0) { return 0; }
            if (!idxSeen.Add(d.LoraIndex.Value))
            {
                errors.Add($"lora_weight_range: duplicate LoRA weight dimension for index {d.LoraIndex.Value} ({loras[d.LoraIndex.Value]})");
                return 0;
            }
            sweptByIndex[d.LoraIndex.Value] = values;
        }

        // Binding-integrity gate: baseline weights/tencweights/confinement (if present) MUST already be
        // positionally aligned with loras. We refuse to silently truncate/pad.
        List<string> baseWeights = ReadCsvList(result.BaseParams, LoraWeightsParam);
        if (baseWeights.Count == 0)
        {
            baseWeights = [.. Enumerable.Repeat("1", loras.Count)]; // no baseline weights -> default to 1 (explicit)
        }
        else if (baseWeights.Count != loras.Count)
        {
            errors.Add($"lora_weight_range: baseline has {loras.Count} LoRAs but {baseWeights.Count} weights - refusing to auto-coerce (unsafe binding)");
            return 0;
        }
        foreach (string parallel in new[] { LoraTencWeightsParam, LoraSectionConfinementParam })
        {
            List<string> other = ReadCsvList(result.BaseParams, parallel);
            if (other.Count != 0 && other.Count != loras.Count)
            {
                errors.Add($"lora_weight_range: baseline {parallel} length {other.Count} != {loras.Count} LoRAs - refusing to auto-coerce (unsafe binding)");
                return 0;
            }
        }

        // Cartesian-product size guard (each swept range is capped, but their product is not).
        long product = 1;
        foreach (List<string> vals in sweptByIndex.Values)
        {
            product = checked(product * vals.Count);
        }
        const long Cap = 100_000;
        if (product > Cap)
        {
            errors.Add($"lora_weight_range: LoRA weight grid expands to {product} cells, exceeding the {Cap} cap (narrow ranges/steps or sweep fewer LoRAs)");
            return 0;
        }

        // Emit one 'loraweights' axis per LoRA, REVERSE index order (see binding note above). Swept LoRAs get
        // their range; non-swept LoRAs get a single-value axis = baseline weight (keeps vector length == loras.Count).
        for (int i = loras.Count - 1; i >= 0; i--)
        {
            List<string> values = sweptByIndex.TryGetValue(i, out List<string> swept) ? swept : [baseWeights[i]];
            result.GridAxes.Add(new JObject { ["mode"] = LoraWeightsParam, ["vals"] = string.Join(",", values) });
        }

        // Clear baseline lora-weight params so the stacked axes fully define them (keep 'loras').
        result.BaseParams.Remove(LoraWeightsParam);
        result.BaseParams.Remove(LoraTencWeightsParam);
        result.BaseParams.Remove(LoraSectionConfinementParam);

        return product;
    }

    /// <summary>Inclusive min..max by step, formatted with invariant culture and trimmed zeros.</summary>
    private static List<string> ExpandRange(string label, double? min, double? max, double? step, List<string> errors)
    {
        List<string> outVals = [];
        if (min is null || max is null || step is null)
        {
            errors.Add($"range '{label}': min, max and step are all required");
            return outVals;
        }
        double mn = min.Value, mx = max.Value, st = step.Value;
        if (double.IsNaN(mn) || double.IsNaN(mx) || double.IsNaN(st) || double.IsInfinity(mn) || double.IsInfinity(mx) || double.IsInfinity(st))
        {
            errors.Add($"range '{label}': min/max/step must be finite numbers");
            return outVals;
        }
        if (st == 0)
        {
            errors.Add($"range '{label}': step must be non-zero (malformed range)");
            return outVals;
        }
        if (mn == mx)
        {
            outVals.Add(FormatNumber(mn));
            return outVals;
        }
        if ((mx > mn && st < 0) || (mx < mn && st > 0))
        {
            errors.Add($"range '{label}': step sign does not move from min ({FormatNumber(mn)}) toward max ({FormatNumber(mx)}) (malformed range)");
            return outVals;
        }

        double absStep = Math.Abs(st);
        long count = (long)Math.Floor(Math.Abs(mx - mn) / absStep + 1e-9) + 1;
        const long Cap = 100_000;
        if (count > Cap)
        {
            errors.Add($"range '{label}': expands to {count} values, exceeding the {Cap} cap (refusing; narrow the range/step)");
            return outVals;
        }
        int dir = mx > mn ? 1 : -1;
        for (long i = 0; i < count; i++)
        {
            double v = mn + dir * i * absStep;
            // Clamp the final emitted value so floating drift never overshoots max.
            if ((dir == 1 && v > mx) || (dir == -1 && v < mx)) { v = mx; }
            outVals.Add(FormatNumber(v));
        }
        // Guarantee the endpoint is represented when step divides the span evenly-ish.
        if (outVals.Count > 0 && outVals[^1] != FormatNumber(mx) && Math.Abs((mn + dir * (count - 1) * absStep) - mx) < absStep * 0.5)
        {
            outVals[^1] = FormatNumber(mx);
        }
        return outVals;
    }

    private static string FormatNumber(double v)
    {
        // Round to 6 dp to kill binary fp noise, then trim trailing zeros.
        double r = Math.Round(v, 6, MidpointRounding.AwayFromZero);
        string s = r.ToString("0.################", CultureInfo.InvariantCulture);
        return s == "-0" ? "0" : s;
    }

    private static string NormalizeParamId(string id)
        => id?.Trim().ToLowerInvariant();

    /// <summary>Parses the canonical sweep-spec JSON (the shape the WebUI/API posts) into a typed <see cref="SweepSpec"/>.
    /// Structural parse errors (bad kind, non-numeric range fields, malformed dimensions) are collected into
    /// <paramref name="parseErrors"/>; value-level validation remains the compiler's job.</summary>
    public static SweepSpec FromJson(JObject raw, out List<string> parseErrors)
    {
        parseErrors = [];
        SweepSpec spec = new();
        if (raw is null)
        {
            parseErrors.Add("spec: null JSON");
            return spec;
        }
        if (raw["schemaVersion"] is JToken sv && sv.Type != JTokenType.Null)
        {
            try { spec.SchemaVersion = (int)sv; } catch { parseErrors.Add("schemaVersion: not an integer"); }
        }
        spec.Mode = (string)raw["mode"] ?? "Text2Image";
        spec.Baseline = raw["baseline"] as JObject ?? [];
        if (raw["dimensions"] is not JArray dims)
        {
            parseErrors.Add("dimensions: missing or not an array");
            return spec;
        }
        for (int i = 0; i < dims.Count; i++)
        {
            if (dims[i] is not JObject d)
            {
                parseErrors.Add($"dimensions[{i}]: not an object");
                continue;
            }
            string kind = ((string)d["kind"])?.Trim().ToLowerInvariant();
            SweepDimension dim = new() { ParamId = (string)d["paramId"] };
            switch (kind)
            {
                case "numeric_range":
                    dim.Kind = SweepDimensionKind.NumericRange;
                    ReadRange(d, i, dim, parseErrors);
                    break;
                case "explicit_value_set":
                    dim.Kind = SweepDimensionKind.ExplicitValueSet;
                    dim.Values = d["values"] is JArray va ? [.. va.Select(x => (string)x)] : null;
                    if (dim.Values is null) { parseErrors.Add($"dimensions[{i}] explicit_value_set: 'values' must be an array"); }
                    break;
                case "lora_weight_range":
                    dim.Kind = SweepDimensionKind.LoraWeightRange;
                    dim.ParamId = LoraWeightsParam;
                    try { dim.LoraIndex = d["loraIndex"] is JToken li && li.Type != JTokenType.Null ? (int?)li : null; }
                    catch { parseErrors.Add($"dimensions[{i}] lora_weight_range: loraIndex not an integer"); }
                    ReadRange(d, i, dim, parseErrors);
                    break;
                default:
                    parseErrors.Add($"dimensions[{i}]: unknown kind '{kind}' (expected numeric_range | explicit_value_set | lora_weight_range)");
                    continue;
            }
            spec.Dimensions.Add(dim);
        }
        return spec;
    }

    private static void ReadRange(JObject d, int i, SweepDimension dim, List<string> parseErrors)
    {
        dim.Min = ReadDouble(d["min"], i, "min", parseErrors);
        dim.Max = ReadDouble(d["max"], i, "max", parseErrors);
        dim.Step = ReadDouble(d["step"], i, "step", parseErrors);
    }

    private static double? ReadDouble(JToken t, int i, string field, List<string> parseErrors)
    {
        if (t is null || t.Type == JTokenType.Null) { return null; }
        try { return (double)t; }
        catch { parseErrors.Add($"dimensions[{i}]: '{field}' is not a number"); return null; }
    }

    /// <summary>Reads a Swarm param value as a list: a JArray, or a comma-separated string. Mirrors the engine's
    /// LIST parse (verified T2IParamSet.cs:206; '\n|||\n' sentinel else ',').</summary>
    private static List<string> ReadCsvList(JObject baseParams, string key)
    {
        JToken tok = baseParams[key];
        if (tok is null || tok.Type == JTokenType.Null)
        {
            return [];
        }
        if (tok is JArray arr)
        {
            return [.. arr.Select(x => x.ToString()).Where(s => !string.IsNullOrWhiteSpace(s)).Select(s => s.Trim())];
        }
        string raw = tok.ToString();
        if (string.IsNullOrWhiteSpace(raw))
        {
            return [];
        }
        string sep = raw.Contains("\n|||\n") ? "\n|||\n" : ",";
        return [.. raw.Split(sep, StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)];
    }
}
