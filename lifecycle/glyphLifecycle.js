import { Glyph, GlyphLayer } from '../core/dataModel.js';
import { randInt, wrapStepIndex as wrapStepIndexUtil } from '../utils/randomUtils.js';

// Default lifespan range for sound glyphs (in loops)
const DEFAULT_LIFESPAN_RANGE = [4, 32];

const defaultMaxGlyphsForBPM = (bpm) => {
    if (bpm <= 120) return 256;
    if (bpm <= 300) return 128;
    if (bpm <= 1000) return 64;
    return 32;
};

export function createGlyphLifecycle({
    loop,
    playView,
    getVisibleCanvasSize,
    canvasPadding = 100,
    getMaxGlyphsForBPM = defaultMaxGlyphsForBPM
} = {}) {
    let glyphCounter = 0;

    const createGlyphId = () => `g${glyphCounter++}`;
    const wrapStepIndex = (stepIndex) => wrapStepIndexUtil(stepIndex, loop?.totalSteps || 1);

    const assignGlyphLifespan = (glyph, range = DEFAULT_LIFESPAN_RANGE) => {
        if (!glyph) return;
        const [min, max] = range;
        glyph._loopAge = 0;
        glyph._loopLifespan = randInt(min, max);
    };

    const removeSoundGlyph = (glyph) => {
        if (!glyph || glyph.kind !== 'sound') return;
        const index = loop.glyphs.indexOf(glyph);
        if (index > -1) {
            loop.glyphs.splice(index, 1);
        }
        playView.removeGlyph(glyph);
    };

    const clearSoundGlyphs = () => {
        const toRemove = loop.glyphs.filter(g => g.kind === 'sound');
        toRemove.forEach(removeSoundGlyph);
    };

    const removeRandomSoundGlyphs = (count = 1) => {
        const soundGlyphs = loop.glyphs.filter(g => g.kind === 'sound');
        for (let i = 0; i < count && soundGlyphs.length; i++) {
            const idx = randInt(0, soundGlyphs.length - 1);
            const glyph = soundGlyphs[idx];
            removeSoundGlyph(glyph);
            soundGlyphs.splice(idx, 1);
        }
    };

    const capGlyphPool = (limit) => {
        const effectiveLimit = limit !== undefined ? limit : getMaxGlyphsForBPM(loop.bpm);
        const soundGlyphs = loop.glyphs.filter(g => g.kind === 'sound');
        if (soundGlyphs.length <= effectiveLimit) return;
        const excess = soundGlyphs.slice(effectiveLimit);
        excess.forEach(removeSoundGlyph);
    };

    const repositionGlyph = (glyph) => {
        if (!glyph || glyph.kind !== 'sound') return;
        const totalSteps = Math.max(1, loop.totalSteps);
        const randomStep = Math.floor(Math.random() * totalSteps);
        glyph.stepIndex = wrapStepIndex(randomStep);
        glyph.visual.x = playView.getVisualXFromStep(glyph.stepIndex);
        const { height } = getVisibleCanvasSize();
        glyph.visual.y = canvasPadding + Math.random() * Math.max(0, height - canvasPadding * 2);
        playView.syncGlyphStepFromPosition(glyph);
        glyph._visualPulse = 1.0;
        playView.updateGlyphVisual(glyph);
    };

    const cloneLayer = (layer) => {
        if (!layer) return null;
        const cloned = new GlyphLayer(layer.id, layer.sourceType);
        cloned.enabled = layer.enabled;
        cloned.sourceType = layer.sourceType;
        if (layer.oscConfig) {
            cloned.oscConfig = { ...layer.oscConfig };
        }
        if (layer.sampleConfig) {
            cloned.sampleConfig = { ...layer.sampleConfig };
        }
        if (layer.envelope) {
            cloned.envelope = { ...layer.envelope };
        }
        if (layer.filter) {
            cloned.filter = { ...layer.filter };
        }
        cloned.pan = layer.pan;
        cloned.pitchOffset = layer.pitchOffset;
        cloned.pitchEnv = layer.pitchEnv ? { ...layer.pitchEnv } : null;
        cloned.lfo = layer.lfo ? { ...layer.lfo } : { ...cloned.lfo };
        return cloned;
    };

    const cloneGlyph = (sourceGlyph, x = 0, y = 0) => {
        if (!sourceGlyph) return null;
        const id = createGlyphId();
        const clone = new Glyph(id, x, y, Number.isFinite(sourceGlyph.stepIndex) ? sourceGlyph.stepIndex : 0, sourceGlyph.type);
        clone.kind = sourceGlyph.kind;
        clone.midiNote = sourceGlyph.midiNote;
        clone.velocity = sourceGlyph.velocity;
        clone.lengthSteps = sourceGlyph.lengthSteps;
        clone.bassRange = sourceGlyph.bassRange;
        clone.noteSettings = {
            degree: sourceGlyph.noteSettings?.degree ?? 0,
            octaveOffset: sourceGlyph.noteSettings?.octaveOffset ?? 0,
            transpose: sourceGlyph.noteSettings?.transpose ?? 0,
            midiMin: sourceGlyph.noteSettings?.midiMin,
            midiMax: sourceGlyph.noteSettings?.midiMax
        };
        if (sourceGlyph.chord) {
            clone.chord = {
                ...sourceGlyph.chord,
                intervals: Array.isArray(sourceGlyph.chord.intervals) ? [...sourceGlyph.chord.intervals] : sourceGlyph.chord.intervals,
                degrees: Array.isArray(sourceGlyph.chord.degrees) ? [...sourceGlyph.chord.degrees] : sourceGlyph.chord.degrees,
                notes: Array.isArray(sourceGlyph.chord.notes) ? [...sourceGlyph.chord.notes] : sourceGlyph.chord.notes
            };
        }
        clone.fx = { ...(sourceGlyph.fx || {}) };
        Object.assign(clone.visual, { ...sourceGlyph.visual });
        clone.visual.x = x;
        clone.visual.y = y;
        if (sourceGlyph.visual?.baseRadius) {
            clone.visual.baseRadius = sourceGlyph.visual.baseRadius;
        }
        clone.layers.length = 0;
        (sourceGlyph.layers || []).forEach(layer => {
            const copiedLayer = cloneLayer(layer);
            if (copiedLayer) {
                clone.addLayer(copiedLayer);
            }
        });
        return clone;
    };

    return {
        createGlyphId,
        wrapStepIndex,
        assignGlyphLifespan,
        removeSoundGlyph,
        clearSoundGlyphs,
        removeRandomSoundGlyphs,
        capGlyphPool,
        repositionGlyph,
        cloneGlyph
    };
}

export { defaultMaxGlyphsForBPM };
