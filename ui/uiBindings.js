function safeDocument(node) {
    if (node && typeof node.addEventListener === 'function') {
        return node;
    }
    if (typeof document !== 'undefined') {
        return document;
    }
    return null;
}

function safeWindow(node) {
    if (node && typeof node.addEventListener === 'function') {
        return node;
    }
    if (typeof window !== 'undefined') {
        return window;
    }
    return null;
}

export function initUiBindings({
    document: docNode,
    window: winNode,
    btnAddGlyph,
    glyphMenu,
    canvas,
    btnRandomPatch,
    btnGlobalRandom,
    btnBassOnly,
    loopSwingInput,
    variationAmountInput,
    scaleRootSelect,
    scaleOctaveSelect,
    scaleTypeSelect,
    progressionModeCheckbox,
    progressionSpeedSelect,
    loopBeatsInput,
    loopBpmInput,
    handlers = {}
}) {
    const documentNode = safeDocument(docNode);
    const windowNode = safeWindow(winNode);
    const {
        onRandomPatch,
        onGlobalRandom,
        onBassOnly,
        onSwingChange,
        onVariationChange,
        onScaleRootChange,
        onScaleOctaveChange,
        onScaleTypeChange,
        onProgressionToggle,
        onProgressionSpeedChange,
        onLoopBeatsChange,
        onLoopBpmChange,
        onCanvasAddGlyph,
        onGlyphDelete
    } = handlers;

    const defaultAddText = btnAddGlyph ? btnAddGlyph.textContent || '+ Add Glyph' : '+ Add Glyph';
    const dropdown = btnAddGlyph?.parentElement;
    let selectedTemplate = null;
    let isAddMode = false;

    if (btnAddGlyph) {
        btnAddGlyph.addEventListener('click', (e) => {
            e.stopPropagation();
            if (dropdown) {
                dropdown.classList.toggle('active');
            }
        });
    }

    if (documentNode && dropdown) {
        documentNode.addEventListener('click', () => {
            dropdown.classList.remove('active');
        });
    }

    if (glyphMenu) {
        glyphMenu.addEventListener('click', (e) => {
            const target = e.target;
            if (!(target instanceof Element)) return;
            const anchor = target.closest('[data-template]');
            if (!anchor) return;
            const template = anchor.dataset?.template;
            if (!template) return;

            e.preventDefault();
            e.stopPropagation();

            selectedTemplate = template;
            isAddMode = true;

            if (btnAddGlyph) {
                const label = template.charAt(0).toUpperCase() + template.slice(1);
                btnAddGlyph.textContent = `+ Add ${label}`;
                btnAddGlyph.style.backgroundColor = '#ff9800';
            }
            dropdown?.classList.remove('active');
        });
    }

    if (canvas) {
        canvas.addEventListener('mousedown', (e) => {
            if (!isAddMode || !selectedTemplate) return;
            e.stopPropagation();
            const rect = canvas.getBoundingClientRect();
            const x = e.clientX - rect.left;
            const y = e.clientY - rect.top;
            onCanvasAddGlyph?.(selectedTemplate, { x, y });
            selectedTemplate = null;
            isAddMode = false;
            if (btnAddGlyph) {
                btnAddGlyph.textContent = defaultAddText;
                btnAddGlyph.style.backgroundColor = '';
            }
        }, true);
    }

    if (windowNode) {
        windowNode.addEventListener('keydown', (e) => {
            onGlyphDelete?.(e);
        });
    }

    if (btnRandomPatch) {
        btnRandomPatch.addEventListener('click', () => {
            onRandomPatch?.();
        });
    }

    if (btnGlobalRandom) {
        btnGlobalRandom.disabled = false;
        btnGlobalRandom.addEventListener('click', () => {
            onGlobalRandom?.();
        });
    }

    if (btnBassOnly) {
        btnBassOnly.addEventListener('click', () => {
            const removed = onBassOnly?.();
            if (typeof removed === 'number') {
                btnBassOnly.disabled = true;
                btnBassOnly.textContent = `Bass (${removed} removed)`;
            }
        });
    }

    if (loopSwingInput) {
        loopSwingInput.addEventListener('input', (e) => {
            onSwingChange?.(e.target.value);
        });
    }

    if (variationAmountInput) {
        variationAmountInput.addEventListener('input', (e) => {
            onVariationChange?.(e.target.value);
        });
    }

    if (scaleRootSelect) {
        scaleRootSelect.addEventListener('change', (e) => {
            onScaleRootChange?.(e.target.value);
        });
    }

    if (scaleOctaveSelect) {
        scaleOctaveSelect.addEventListener('change', (e) => {
            onScaleOctaveChange?.(e.target.value);
        });
    }

    if (scaleTypeSelect) {
        scaleTypeSelect.addEventListener('change', (e) => {
            onScaleTypeChange?.(e.target.value);
        });
    }

    if (progressionModeCheckbox) {
        progressionModeCheckbox.addEventListener('change', (e) => {
            onProgressionToggle?.(e.target.checked);
        });
    }

    if (progressionSpeedSelect) {
        progressionSpeedSelect.addEventListener('change', (e) => {
            onProgressionSpeedChange?.(e.target.value);
        });
    }

    if (loopBeatsInput) {
        loopBeatsInput.addEventListener('input', (e) => {
            onLoopBeatsChange?.(e.target.value);
        });
    }

    if (loopBpmInput) {
        loopBpmInput.addEventListener('input', (e) => {
            onLoopBpmChange?.(e.target.value);
        });
    }
}
