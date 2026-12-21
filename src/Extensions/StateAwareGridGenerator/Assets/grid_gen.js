
class StateAwareGridGenClass {

    mainDiv = null;
    settingsDiv = null;
    excludedParams = ['images', 'batchsize', 'refinersavebeforerefine'];
    // State-Aware Sweep builder state.
    sweepDiv = null;
    sweepDimsDiv = null;
    sweepOutputBox = null;
    sweepGenerateButton = null;
    sweepSummaryBox = null;
    lastSweepDimId = 0;
    lastSweepPayload = null;

    typeChanged() {
        let type = this.outputType.value;
        getRequiredElementById('state-grid-gen-page-config').style.display = type == 'Web Page' ? 'block' : 'none';
        localStorage.setItem('stategridgen_output_type', type);
        this.updateOutputInfo();
    }

    // Common run options (everything except baseParams + gridAxes) for the compiled sweep run.
    buildRunOptions() {
        let getOpt = (o) => getRequiredElementById('state-grid-gen-opt-' + o).checked;
        this.updateOutputInfo();
        return {
            'outputFolderName': this.lastPath,
            'doOverwrite': getOpt('do-overwrite'),
            'fastSkip': getOpt('fast-skip'),
            'generatePage': getOpt('generate-page'),
            'publishGenMetadata': getOpt('publish-metadata'),
            'dryRun': getOpt('dry-run'),
            'weightOrder': getOpt('weight-order'),
            'outputType': this.outputType.value,
            'continueOnError': getOpt('continue-on-error'),
            'showOutputs': getOpt('show-outputs'),
            'saveConfig': this.getSaveConfig(),
        };
    }

    // Submit a fully-built run payload ({ baseParams, gridAxes, ...options }) through StateGridGenRun.
    // NOTE: we deliberately do NOT reuse the built-in GridGenRun here. The built-in marks LoraWeights
    // comma-stackable (GridGeneratorExtension.cs:300), which corrupts a lora_weight_range sweep: the compiler
    // emits a COMPLETE weight vector per cell meant to OVERWRITE, but the built-in stacks "baseline,vector" then
    // truncates to loras.Count, silently discarding the swept weight. StateGridGenRun runs an engine instance
    // where LoraWeights is NOT stackable, so the vector cleanly overwrites and name<->weight binding is preserved.
    submitGridRun(inData) {
        let type = inData.outputType;
        let startTime = Date.now();
        let generatedCount = 0;
        let timeLastGenHit = [Date.now()];
        let path = this.lastPath;
        let images = {};
        let discardable = {};
        makeWSRequestT2I('StateGridGenRun', inData, data => {
            mainGenHandler.internalHandleData(data, images, discardable, timeLastGenHit, inData.baseParams, null, null, false);
            if (data.image) {
                generatedCount++;
                let timeProgress = Math.round((Date.now() - startTime) / 1000);
                let rate = Math.round(generatedCount / timeProgress * 100) / 100;
                let message = `${rate} images per second`;
                if (rate < 1) {
                    rate = 1 / rate;
                    rate = Math.round(rate * 100) / 100;
                    message = `${rate} seconds per image`;
                }
                if (type == 'Web Page') {
                    this.outInfoBox.innerHTML = `<b>Running at ${message}</b> Output saved to <a href="${getImageOutPrefix()}/Grids/${path}/index.html" target="_blank">${getImageOutPrefix()}/Grids/<code>${path}</code></a>`;
                }
                else {
                    this.outInfoBox.innerHTML = `<b>Running at ${message}</b>`;
                }
            }
            else if (data.success) {
                if (type == 'Web Page') {
                    this.outInfoBox.innerHTML = `<b>Completed!</b> Output saved to <a href="${getImageOutPrefix()}/Grids/${path}/index.html" target="_blank">${getImageOutPrefix()}/Grids/<code>${path}</code></a>`;
                }
                else {
                    this.outInfoBox.innerHTML = `<b>Completed!</b>`;
                }
                playCompletionAudio();
            }
        });
    }

    register() {
        this.mainDiv = registerNewTool('state_aware_grid_generator', 'State-Aware Grid Generator', 'Generate Sweep', () => this.generateSweep());
        this.settingsDiv = createDiv('state-grid-gen-settings-area', 'state-grid-gen-settings-area');
        this.settingsDiv.innerHTML =
            `<br><label for="state_grid_generate_type">Output Type: </label><select id="state_grid_generate_type" onchange="extensionStateAwareGridGen.typeChanged()"><option>Just Images</option><option>Grid Image</option><option selected>Web Page</option></select>&emsp;<button class="basic-button" onclick="extensionStateAwareGridGen.saveGridConfig()">Save Grid Config</button>&emsp;<button class="basic-button" onclick="extensionStateAwareGridGen.loadGridConfig()">Load Grid Config</button>
            ${modalHeader('stategridgen_load_modal', 'State-Aware Grid Generator: Load Config')}
                <div class="modal-body">
                    <p>Load grid config...</p>
                    <select id="state_grid_gen_load_config_selector">
                    </select>
                </div>
                <div class="modal-footer">
                    <button type="button" class="btn btn-danger" onclick="extensionStateAwareGridGen.loadModalDelete()">Delete Grid Config</button>
                    <button type="button" class="btn btn-primary" onclick="extensionStateAwareGridGen.loadModalLoadNow()">Load Grid Config</button>
                    <button type="button" class="btn btn-secondary" onclick="extensionStateAwareGridGen.hideLoadModal()">Cancel</button>
                </div>
            ${modalFooter()}
            ${modalHeader('stategridgen_save_modal', 'State-Aware Grid Generator: Save Config')}
                <div class="modal-body">
                    <p>Save grid config...</p>
                    <input type="text" id="state_grid_gen_save_config_name" placeholder="Config Name..." class="auto-input-text">
                    <br><label for="state_grid_gen_save_is_public">Share Grid With All Users</label> <input type="checkbox" id="state_grid_gen_save_is_public">
                </div>
                <div class="modal-footer">
                    <button type="button" class="btn btn-primary" onclick="extensionStateAwareGridGen.saveModalSaveNow()">Save Grid Config</button>
                    <button type="button" class="btn btn-secondary" onclick="extensionStateAwareGridGen.hideSaveModal()">Cancel</button>
                </div>
            ${modalFooter()}
            <div id="state-grid-gen-info-box">...</div>
            <div id="state-grid-gen-page-config">
                ${makeTextInput(null, 'state-grid-gen-output-folder-name', '', 'Output Folder Name', 'Name of the folder to save this grid under in your History tab.\nYou can use auto-fills [date], [time], [year], [month], [day], [hour], [minute], [second]', '', 'normal', 'Output folder name...', false, true)}
            </div>
            <details class="state-grid-gen-advanced">
                <summary>Grid output options</summary>
                <div class="state-grid-gen-checkboxes">
                    ${makeCheckboxInput(null, 'state-grid-gen-opt-do-overwrite', '', 'Overwrite Existing Files', 'If checked, will overwrite any already-generated images.', false, false, true)}&emsp;
                    ${makeCheckboxInput(null, 'state-grid-gen-opt-fast-skip', '', 'Fast Skip', 'If checked, uses faster skipping algorithm (prevents validation of skipped axes).', false, false, true)}&emsp;
                    ${makeCheckboxInput(null, 'state-grid-gen-opt-generate-page', '', 'Generate Page', 'If unchecked, will prevent regenerating the page for the grid.', true, false, true)}&emsp;
                    ${makeCheckboxInput(null, 'state-grid-gen-opt-publish-metadata', '', 'Publish Generation Metadata', 'If unchecked, will hide the image generation metadata.', true, false, true)}&emsp;
                    ${makeCheckboxInput(null, 'state-grid-gen-opt-dry-run', '', 'Dry Run', 'If checked, will not actually generate any images - useful to validate your grid.', false, false, true)}&emsp;
                    ${makeCheckboxInput(null, 'state-grid-gen-opt-weight-order', '', 'Allow Reordering', 'If checked, the grid generator will reorder processing order of axes to maximize generation speed.\nIf unchecked, will be ordered such that the topmost axis will loop first, then the next axis will advance by one and loop the axis above again, etc.', true, false, true)}&emsp;
                    ${makeCheckboxInput(null, 'state-grid-gen-opt-continue-on-error', '', 'Continue On Error', 'If checked, if any generations failure, those will be skipped and the grid will continue.', false, false, true)}&emsp;
                    ${makeCheckboxInput(null, 'state-grid-gen-opt-show-outputs', '', 'Show Outputs', 'If checked, shows the images on-page as they come in. If not checked, only the final result is shown.', true, false, true)}&emsp;
                </div>
            </details>`;
        // The sweep builder IS the tool — render it first. Grid output plumbing (folder name, output type,
        // save/load, advanced toggles) is secondary, so it goes below the builder.
        this.buildSweepBuilder();
        this.mainDiv.appendChild(this.settingsDiv);
        this.outInfoBox = document.getElementById('state-grid-gen-info-box');
        this.outputFolder = document.getElementById('state-grid-gen-output-folder-name');
        this.outputType = document.getElementById('state_grid_generate_type');
        this.outputType.value = localStorage.getItem('stategridgen_output_type') || 'Web Page';
        this.outputFolder.addEventListener('input', () => { this.typeChanged(); this.updateOutputInfo() });
        this.outputFolder.value = `grid-[date]-[time]`;
        this.updateOutputInfo();
        this.typeChanged();
    }

    parseOutputPath() {
        let today = new Date();
        let path = this.outputFolder.value;
        function pad(n) {
            return n < 10 ? '0' + n : n;
        }
        path = path.replaceAll('[date]', `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`)
            .replaceAll('[time]', `${pad(today.getHours())}-${pad(today.getMinutes())}-${pad(today.getSeconds())}`)
            .replaceAll('[year]', `${today.getFullYear()}`)
            .replaceAll('[month]', `${pad(today.getMonth() + 1)}`)
            .replaceAll('[day]', `${pad(today.getDate())}`)
            .replaceAll('[hour]', `${pad(today.getHours())}`)
            .replaceAll('[minute]', `${pad(today.getMinutes())}`)
            .replaceAll('[second]', `${pad(today.getSeconds())}`);
        this.lastPath = path;
        return path;
    }

    updateOutputInfo() {
        this.lastPath = this.parseOutputPath();
        if (this.outputType.value == 'Web Page') {
            genericRequest('StateGridGenDoesExist', { 'folderName': this.lastPath }, data => {
                let prefix = data.exists ? '<span class="state_gridgen_warn">Output WILL OVERRIDE existing folder</span>' : 'Output will be saved to';
                this.outInfoBox.innerHTML = `${prefix} <a href="${getImageOutPrefix()}/Grids/${this.lastPath}/index.html" target="_blank">${getImageOutPrefix()}/Grids/<code>${this.lastPath}</code></a>`;
            });
        }
        else {
            this.outInfoBox.innerHTML = '...';
        }
    };

    saveGridConfig() {
        $('#stategridgen_save_modal').modal('show');
    }

    loadGridConfig() {
        genericRequest('StateGridGenListData', {}, data => {
            let selector = document.getElementById('state_grid_gen_load_config_selector');
            selector.innerHTML = '';
            for (let config of data.data) {
                selector.add(new Option(config, config));
            }
            for (let config of data.history) {
                selector.add(new Option(`History - ${config}`, `history/${config}`));
            }
            $('#stategridgen_load_modal').modal('show');
        });
    }

    loadModalDelete() {
        let gridName = document.getElementById('state_grid_gen_load_config_selector').value;
        genericRequest('StateGridGenDeleteData', { 'gridName': gridName }, data => {
            this.hideLoadModal();
            this.outInfoBox.innerHTML = `<b>Config deleted!</b>`;
            setTimeout(() => this.updateOutputInfo(), 5000);
        });
    }

    loadModalLoadNow() {
        let gridName = document.getElementById('state_grid_gen_load_config_selector').value;
        let applyData = (data) => {
            this.hideLoadModal();
            this.outputFolder.value = data.output_folder_name;
            this.outputType.value = data.output_type;
            this.typeChanged();
            if (data.checkboxes) {
                for (let opt of this.settingsDiv.getElementsByClassName('state-grid-gen-checkboxes')[0].getElementsByTagName('input')) {
                    if (data.checkboxes[opt.id] != null) {
                        opt.checked = data.checkboxes[opt.id];
                    }
                }
            }
            // Restore only the typed sweep dimensions; the baseline is always the live current settings (never persisted).
            this.sweepDimsDiv.innerHTML = '';
            this.lastSweepDimId = 0;
            let dims = (data.sweep && data.sweep.dimensions) || [];
            for (let dim of dims) {
                this.addSweepDimensionFrom(dim);
            }
            if (dims.length === 0) {
                this.addSweepDimension();
            }
            this.refreshStateSummary();
            this.invalidateSweepPayload();
            this.outInfoBox.innerHTML = `<b>Config loaded!</b>`;
            setTimeout(() => this.updateOutputInfo(), 5000);
        }
        if (gridName.startsWith('history/')) {
            getJsonDirect(`${getImageOutPrefix()}/Grids/${gridName.substring('history/'.length)}/swarm_save_config.json`, (_, resp) => {
                applyData(resp);
            });
        }
        else {
            genericRequest('StateGridGenGetData', { 'gridName': gridName }, data => applyData(data.data));
        }
    }

    getSaveConfig() {
        let checkboxes = {};
        for (let opt of this.settingsDiv.getElementsByClassName('state-grid-gen-checkboxes')[0].getElementsByTagName('input')) {
            checkboxes[opt.id] = opt.checked;
        }
        return {
            'axes': [],
            'checkboxes': checkboxes,
            'output_folder_name': this.outputFolder.value,
            'output_type': this.outputType.value,
            // Persist only the typed sweep dimensions. The baseline is always the LIVE current settings, never stored.
            'sweep': {
                'dimensions': this.readAllSweepDimensions(),
            },
        };
    }

    readAllSweepDimensions() {
        return [...this.sweepDimsDiv.getElementsByClassName('state-sweep-dim-row')].map(r => this.readSweepDimensionUI(r));
    }

    // Rebuilds one sweep-dimension row from a saved dimension object (inverse of readSweepDimension).
    addSweepDimensionFrom(dim) {
        this.addSweepDimension();
        let rows = this.sweepDimsDiv.getElementsByClassName('state-sweep-dim-row');
        let row = rows[rows.length - 1];
        let kindSel = row.querySelector('.state-sweep-kind');
        kindSel.value = dim.kind;
        triggerChangeFor(kindSel);
        let setIf = (sel, val) => { let el = row.querySelector(sel); if (el && val !== null && val !== undefined) { el.value = val; } };
        if (dim.kind === 'numeric_range') {
            setIf('.state-sweep-param', dim.paramId);
            setIf('.state-sweep-min', dim.min);
            setIf('.state-sweep-max', dim.max);
            setIf('.state-sweep-step', dim.step);
        }
        else if (dim.kind === 'explicit_value_set') {
            setIf('.state-sweep-param', dim.paramId);
            setIf('.state-sweep-values', (dim.values || []).join(', '));
        }
        else if (dim.kind === 'lora_weight_range') {
            setIf('.state-sweep-lora-index', dim.loraIndex != null ? String(dim.loraIndex) : '');
            setIf('.state-sweep-min', dim.min);
            setIf('.state-sweep-max', dim.max);
            setIf('.state-sweep-step', dim.step);
        }
        else if (dim.kind === 'image_set') {
            setIf('.state-sweep-image-target', dim.paramId);
            row._sweepImages = [...(dim.values || dim.images || [])];
            this.renderSweepImageStrip(row);
        }
    }

    saveModalSaveNow() {
        let gridName = getRequiredElementById('state_grid_gen_save_config_name').value;
        if (!gridName) {
            return;
        }
        let isPublic = getRequiredElementById('state_grid_gen_save_is_public').checked;
        let data = this.getSaveConfig();
        genericRequest('StateGridGenSaveData', { 'gridName': gridName, 'data': data, 'isPublic': isPublic }, data => {
            this.outInfoBox.innerHTML = `<b>Config saved!</b>`;
            setTimeout(() => this.updateOutputInfo(), 5000);
        });
        this.hideSaveModal();
    }

    hideLoadModal() {
        $('#stategridgen_load_modal').modal('hide');
    }

    hideSaveModal() {
        $('#stategridgen_save_modal').modal('hide');
    }

    // ===== State-Aware Sweep builder =====

    // Builds the sweep UI section and wires its buttons. Appended to the existing tool div (no separate tool).
    // No baseline EDITOR: SwarmUI already owns every parameter input. Your live settings ARE the baseline
    // (read fresh via getGenInput() at preview/generate time). This section only defines what to VARY.
    buildSweepBuilder() {
        this.sweepDiv = createDiv('state-grid-sweep-area', 'state-grid-sweep-area');
        this.sweepDiv.innerHTML =
            `<h4 class="state-grid-sweep-title">State-Aware Sweep</h4>
            <div class="hoverable-minor-hint-text">Set your prompt, images, model and parameters normally in SwarmUI above &mdash; those live settings <b>are</b> the baseline for every grid cell. Here you only choose <b>what to vary</b>. An <b>Image rotation</b> dimension lets you drag/paste a set of images and rotate them through Init Image (img2img/edit) or Mask Image. "Preview Sweep" compiles + validates on the server before anything runs.</div>
            <div id="state-grid-sweep-summary" class="state-grid-sweep-summary"></div>
            <div id="state-grid-sweep-dims" class="state-grid-sweep-dims"></div>
            <button class="basic-button" id="state-grid-sweep-add">+ Add Sweep Dimension</button>&emsp;
            <button class="basic-button" id="state-grid-sweep-preview">Preview Sweep</button>&emsp;
            <button class="basic-button" id="state-grid-sweep-generate" disabled>Generate Sweep</button>
            <div id="state-grid-sweep-output" class="state-grid-sweep-output">No sweep compiled yet.</div>`;
        this.mainDiv.appendChild(this.sweepDiv);
        this.sweepDimsDiv = getRequiredElementById('state-grid-sweep-dims');
        this.sweepOutputBox = getRequiredElementById('state-grid-sweep-output');
        this.sweepGenerateButton = getRequiredElementById('state-grid-sweep-generate');
        this.sweepSummaryBox = getRequiredElementById('state-grid-sweep-summary');
        getRequiredElementById('state-grid-sweep-add').addEventListener('click', () => this.addSweepDimension());
        getRequiredElementById('state-grid-sweep-preview').addEventListener('click', () => this.previewSweep());
        this.sweepGenerateButton.addEventListener('click', () => this.generateSweep());
        this.refreshStateSummary();
        this.addSweepDimension();
    }

    // Compact READ-ONLY readout of the live current settings that become the baseline. This is a confirmation,
    // NOT an editor: the real inputs live in SwarmUI's own UI and we never relist them as editable fields.
    refreshStateSummary() {
        let gen = getGenInput();
        let bits = [];
        let push = (label, v) => { if (v !== null && v !== undefined && v !== '') { bits.push(`<span class="state-sweep-sum-item"><b>${escapeHtml(label)}:</b> ${escapeHtml(String(v))}</span>`); } };
        push('model', gen['model']);
        let prompt = gen['prompt'];
        if (prompt) { push('prompt', prompt.length > 60 ? prompt.slice(0, 60) + '…' : prompt); }
        push('steps', gen['steps']);
        push('cfg', gen['cfgscale']);
        push('sampler', gen['sampler']);
        push('seed', gen['seed']);
        if (gen['width'] && gen['height']) { push('size', `${gen['width']}×${gen['height']}`); }
        let loras = this.currentLoras();
        if (loras.length) { push('loras', `${loras.length} (${loras.join(', ')})`); }
        let imgCount = (k) => { let v = gen[k]; return Array.isArray(v) ? v.length : (v ? 1 : 0); };
        if (imgCount('initimage')) { push('init image', 'set'); }
        if (imgCount('maskimage')) { push('mask image', 'set'); }
        if (imgCount('promptimages')) { push('prompt images', imgCount('promptimages')); }
        this.sweepSummaryBox.innerHTML =
            `<div class="state-sweep-sum-title">&#10003; Baseline = your current live settings <button class="basic-button state-sweep-sum-refresh" title="Re-read the current settings from the main UI">&#x21bb; Refresh</button></div>`
            + `<div class="state-sweep-sum-items">${bits.join('') || '<i>(no settings detected &mdash; set them in the main UI)</i>'}</div>`;
        this.sweepSummaryBox.querySelector('.state-sweep-sum-refresh').addEventListener('click', () => { this.refreshStateSummary(); this.invalidateSweepPayload(); });
    }

    invalidateSweepPayload() {
        this.lastSweepPayload = null;
        if (this.sweepGenerateButton) {
            this.sweepGenerateButton.disabled = true;
        }
    }

    readFilesAsDataUrls(files, cb) {
        let out = [];
        let remaining = files.length;
        if (remaining === 0) { cb(out); return; }
        for (let f of files) {
            let reader = new FileReader();
            reader.onload = () => { out.push(reader.result); if (--remaining === 0) { cb(out); } };
            reader.onerror = () => { if (--remaining === 0) { cb(out); } };
            reader.readAsDataURL(f);
        }
    }

    // Parameter <option> list for a dimension's target param. numericOnly restricts to integer/decimal params.
    sweepParamOptions(numericOnly) {
        let opts = [...gen_param_types].filter(p => !p.extra_hidden && !this.excludedParams.includes(p.id) && (!numericOnly || ['integer', 'decimal'].includes(p.type)));
        opts.sort((a, b) => a.name.localeCompare(b.name));
        return opts.map(p => `<option value="${escapeHtmlNoBr(p.id)}">${escapeHtml(p.name)}</option>`).join('');
    }

    // The LoRAs the sweep operates on, positionally ordered (matches the backend's positional Loras[i]<->LoraWeights[i]
    // binding). Read LIVE from the current generation settings (getGenInput()), which are the baseline.
    currentLoras() {
        let gen = getGenInput();
        let loras = gen['loras'];
        if (!loras) {
            return [];
        }
        if (Array.isArray(loras)) {
            return loras;
        }
        return String(loras).split(',').map(s => s.trim()).filter(s => s.length > 0);
    }

    loraIndexOptions() {
        let loras = this.currentLoras();
        if (loras.length == 0) {
            return `<option value="">(no LoRAs in current state)</option>`;
        }
        return loras.map((name, i) => `<option value="${i}">${i}: ${escapeHtml(name)}</option>`).join('');
    }

    addSweepDimension() {
        let id = this.lastSweepDimId++;
        let row = createDiv(`state-sweep-dim-${id}`, 'state-sweep-dim-row');
        row._sweepImages = [];
        let kindSelect = document.createElement('select');
        kindSelect.className = 'state-sweep-kind';
        for (let [val, label] of [['numeric_range', 'Numeric range'], ['explicit_value_set', 'Explicit values'], ['lora_weight_range', 'LoRA weight range'], ['image_set', 'Image rotation']]) {
            kindSelect.add(new Option(label, val));
        }
        let fields = document.createElement('span');
        fields.className = 'state-sweep-fields';
        let removeBtn = document.createElement('button');
        removeBtn.className = 'basic-button state-sweep-remove';
        removeBtn.innerText = '✕';
        removeBtn.title = 'Remove this dimension';
        removeBtn.addEventListener('click', () => { row.remove(); this.invalidateSweepPayload(); });
        kindSelect.addEventListener('change', () => { this.renderSweepDimFields(fields, kindSelect.value, row); this.invalidateSweepPayload(); });
        row.appendChild(kindSelect);
        row.appendChild(fields);
        row.appendChild(removeBtn);
        this.sweepDimsDiv.appendChild(row);
        this.renderSweepDimFields(fields, kindSelect.value, row);
    }

    renderSweepDimFields(fields, kind, row) {
        let rangeFields = `<label>min</label><input class="state-sweep-min state-sweep-num" type="number" step="any"><label>max</label><input class="state-sweep-max state-sweep-num" type="number" step="any"><label>step</label><input class="state-sweep-step state-sweep-num" type="number" step="any">`;
        if (kind == 'numeric_range') {
            fields.innerHTML = `<select class="state-sweep-param">${this.sweepParamOptions(true)}</select> ${rangeFields}`;
        }
        else if (kind == 'explicit_value_set') {
            fields.innerHTML = `<select class="state-sweep-param">${this.sweepParamOptions(false)}</select> <input class="state-sweep-values" type="text" placeholder="value1, value2, value3">`;
        }
        else if (kind == 'lora_weight_range') {
            // LoRA weights are conventionally swept in 0.1 increments (eg 0.0, 0.1, ... 1.0), so default the
            // step value to 0.1 and set the spinner increments to 0.1 for all three fields.
            let loraRangeFields = `<label>min</label><input class="state-sweep-min state-sweep-num" type="number" step="0.1"><label>max</label><input class="state-sweep-max state-sweep-num" type="number" step="0.1"><label>step</label><input class="state-sweep-step state-sweep-num" type="number" step="0.1" value="0.1">`;
            fields.innerHTML = `<label>LoRA</label><select class="state-sweep-lora-index">${this.loraIndexOptions()}</select> ${loraRangeFields}`;
        }
        else if (kind == 'image_set') {
            // Image rotation = explicit value set over an image param. initimage/maskimage are single-Image params
            // that are cleanly gridable (each cell gets one image; verified ValidateParam IMAGE accepts a data: URL,
            // vendor/.../Text2Image/T2IParamTypes.cs:1080-1100). Values are base64 data URLs from drag/paste/upload —
            // the same format getGenInput produces. promptimages is a List<Image> (IMAGE_LIST): each cell OVERWRITES
            // the whole reference-image list with the single rotated image (the label states this explicitly).
            fields.innerHTML =
                `<label>into</label><select class="state-sweep-image-target" title="Which image input each rotated image is placed into. Init Image = img2img/edit (single image, most models). Mask Image = single image. Prompt Images = reference-image LIST — each cell replaces the entire list with one image.">`
                + `<option value="initimage">Init Image (img2img / edit)</option>`
                + `<option value="maskimage">Mask Image</option>`
                + `<option value="promptimages">Prompt Images (replaces the whole reference list per cell)</option>`
                + `</select>`
                + `<div class="state-sweep-image-drop" tabindex="0" title="Drag images here, paste (Ctrl+V) while focused, or click to choose files. Each image becomes one cell along this axis.">Drag / paste / click to add images &mdash; each becomes one grid cell</div>`
                + `<input type="file" class="state-sweep-image-file" accept="image/*" multiple style="display:none">`
                + `<div class="state-sweep-image-strip"></div>`;
            let drop = fields.querySelector('.state-sweep-image-drop');
            let fileIn = fields.querySelector('.state-sweep-image-file');
            // SwarmUI's universal image-input pattern (verified vendor/.../wwwroot/js/genpage/main.js:597-637
            // imagePromptInputHandler + :640 imagePromptImagePaste + :594 FileReader.readAsDataURL): dragover
            // preventDefault, drop over dataTransfer.files filtered to image/*, paste over clipboardData.items kind==='file'.
            drop.addEventListener('click', () => fileIn.click());
            drop.addEventListener('dragover', (e) => { e.preventDefault(); e.stopPropagation(); drop.classList.add('state-sweep-image-dragover'); });
            drop.addEventListener('dragleave', () => drop.classList.remove('state-sweep-image-dragover'));
            drop.addEventListener('drop', (e) => {
                e.preventDefault(); e.stopPropagation();
                drop.classList.remove('state-sweep-image-dragover');
                let files = [...(e.dataTransfer.files || [])].filter(f => f.type.startsWith('image/'));
                if (files.length) { this.readFilesAsDataUrls(files, (urls) => this.addSweepImages(row, urls)); }
            });
            drop.addEventListener('paste', (e) => {
                let items = (e.clipboardData || e.originalEvent.clipboardData).items;
                let files = [];
                for (let item of items) { if (item.kind === 'file') { let f = item.getAsFile(); if (f && f.type.startsWith('image/')) { files.push(f); } } }
                if (files.length) { e.preventDefault(); this.readFilesAsDataUrls(files, (urls) => this.addSweepImages(row, urls)); }
            });
            fileIn.addEventListener('change', () => { this.readFilesAsDataUrls(fileIn.files, (urls) => this.addSweepImages(row, urls)); fileIn.value = ''; });
            this.renderSweepImageStrip(row);
        }
    }

    // Appends dragged/pasted/uploaded images (base64 data URLs) to a dimension row's image set.
    addSweepImages(row, urls) {
        if (!urls || !urls.length) { return; }
        row._sweepImages = (row._sweepImages || []).concat(urls);
        this.renderSweepImageStrip(row);
        this.invalidateSweepPayload();
    }

    // Renders the thumbnail strip (with per-image remove) for an image-rotation dimension row.
    renderSweepImageStrip(row) {
        let strip = row.querySelector('.state-sweep-image-strip');
        if (!strip) { return; }
        let imgs = row._sweepImages || [];
        strip.innerHTML = '';
        if (!imgs.length) {
            let none = createDiv(null, 'state-sweep-image-none');
            none.innerText = '(no images yet)';
            strip.appendChild(none);
            return;
        }
        imgs.forEach((src, i) => {
            let thumb = createDiv(null, 'state-sweep-image-thumb');
            let img = document.createElement('img');
            img.src = src;
            img.className = 'state-sweep-image-img';
            let rm = document.createElement('button');
            rm.className = 'basic-button state-sweep-image-remove';
            rm.innerText = '✕';
            rm.title = 'Remove this image';
            rm.addEventListener('click', () => { row._sweepImages.splice(i, 1); this.renderSweepImageStrip(row); this.invalidateSweepPayload(); });
            thumb.appendChild(img);
            thumb.appendChild(rm);
            strip.appendChild(thumb);
        });
    }

    // Reads one dimension row into a UI-level dimension (image_set preserved for save/load + thumbnails).
    readSweepDimensionUI(row) {
        let kind = row.querySelector('.state-sweep-kind').value;
        let numOrNull = (sel) => {
            let el = row.querySelector(sel);
            if (!el || el.value.trim() === '') {
                return null;
            }
            let n = parseFloat(el.value);
            return isNaN(n) ? null : n;
        };
        let dim = { 'kind': kind };
        if (kind == 'numeric_range') {
            dim.paramId = row.querySelector('.state-sweep-param').value;
            dim.min = numOrNull('.state-sweep-min');
            dim.max = numOrNull('.state-sweep-max');
            dim.step = numOrNull('.state-sweep-step');
        }
        else if (kind == 'explicit_value_set') {
            dim.paramId = row.querySelector('.state-sweep-param').value;
            dim.values = row.querySelector('.state-sweep-values').value.split(',').map(s => s.trim()).filter(s => s.length > 0);
        }
        else if (kind == 'lora_weight_range') {
            let idxEl = row.querySelector('.state-sweep-lora-index');
            dim.loraIndex = (idxEl && idxEl.value !== '') ? parseInt(idxEl.value) : null;
            dim.min = numOrNull('.state-sweep-min');
            dim.max = numOrNull('.state-sweep-max');
            dim.step = numOrNull('.state-sweep-step');
        }
        else if (kind == 'image_set') {
            dim.paramId = row.querySelector('.state-sweep-image-target').value;
            dim.values = [...(row._sweepImages || [])];
        }
        return dim;
    }

    // Maps a UI dimension to the canonical compiler-spec dimension. Image rotation compiles to an explicit value
    // set over the chosen image param (each data-URL value is one cell), which the existing compiler already handles.
    toCompilerDim(dim) {
        if (dim.kind === 'image_set') {
            return { 'kind': 'explicit_value_set', 'paramId': dim.paramId, 'values': dim.values || [] };
        }
        return dim;
    }

    // Compiles the current builder state on the server (StateGridGenCompileSweep). On success, stores the compiled
    // payload and enables Generate; on failure, renders the server's explicit parse/validation errors.
    previewSweep() {
        let rows = [...this.sweepDimsDiv.getElementsByClassName('state-sweep-dim-row')];
        let dims = rows.map(r => this.toCompilerDim(this.readSweepDimensionUI(r)));
        this.lastSweepPayload = null;
        this.sweepGenerateButton.disabled = true;
        if (dims.length == 0) {
            this.sweepOutputBox.innerHTML = `<span class="state_gridgen_warn">Add at least one sweep dimension.</span>`;
            return;
        }
        // Baseline = the LIVE current generation settings, read fresh at preview time (never a relisted editor copy).
        let spec = { 'schemaVersion': 1, 'mode': 'Text2Image', 'baseline': getGenInput(), 'dimensions': dims };
        this.sweepOutputBox.innerHTML = `<i>Compiling sweep…</i>`;
        genericRequest('StateGridGenCompileSweep', spec, data => {
            if (data.success) {
                this.lastSweepPayload = data.payload;
                this.sweepGenerateButton.disabled = false;
                this.renderSweepPreview(data);
            }
            else {
                this.renderSweepErrors(data);
            }
        });
    }

    renderSweepPreview(data) {
        let html = `<div class="state-sweep-jobcount">Projected job count (Cartesian): <b>${data.projected_job_count}</b></div>`;
        html += `<table class="state-sweep-preview-table"><tr><th>Parameter</th><th>Kind</th><th>Count</th><th>Expanded values</th></tr>`;
        for (let axis of data.preview) {
            let vals = axis.values || [];
            let shown = vals.slice(0, 12).map(v => escapeHtml(v)).join(', ');
            if (vals.length > 12) {
                shown += `, … (+${vals.length - 12} more)`;
            }
            let note = axis.note ? `<div class="state-sweep-note">${escapeHtml(axis.note)}</div>` : '';
            html += `<tr><td>${escapeHtml(axis.param)}</td><td>${escapeHtml(axis.kind)}</td><td>${vals.length}</td><td>${shown}${note}</td></tr>`;
        }
        html += `</table>`;
        html += `<div class="state-sweep-ok">&#10003; Compiled cleanly. Ready to generate ${data.projected_job_count} cell(s) via Generate Sweep.</div>`;
        this.sweepOutputBox.innerHTML = html;
    }

    renderSweepErrors(data) {
        // The server returns expected failures as { success:false, reason, parse_errors|validation_errors }.
        // (It avoids a top-level "error" key, which genericRequest would intercept before our callback runs.)
        let heading = data.reason || data.error || 'Sweep rejected';
        let errs = data.parse_errors || data.validation_errors || [heading];
        let html = `<div class="state_gridgen_warn"><b>${escapeHtml(heading)}</b></div><ul class="state-sweep-errors">`;
        for (let e of errs) {
            html += `<li>${escapeHtml(e)}</li>`;
        }
        html += `</ul>`;
        this.sweepOutputBox.innerHTML = html;
    }

    // Runs the last successfully-compiled sweep payload through the existing grid runner.
    generateSweep() {
        if (!this.lastSweepPayload) {
            showError('Preview the sweep first so the server compiles and validates it.');
            return;
        }
        currentModelHelper.ensureCurrentModel(() => {
            if (document.getElementById('current_model').value == '') {
                showError("Cannot generate, no model selected.");
                return;
            }
            resetBatchIfNeeded();
            let inData = this.buildRunOptions();
            inData['baseParams'] = this.lastSweepPayload.baseParams;
            inData['gridAxes'] = this.lastSweepPayload.gridAxes;
            this.submitGridRun(inData);
        });
    }
}

let extensionStateAwareGridGen = new StateAwareGridGenClass();

sessionReadyCallbacks.push(() => {
    if (permissions.hasPermission('stategridgen_generate_grids')) {
        extensionStateAwareGridGen.register();
    }
});
