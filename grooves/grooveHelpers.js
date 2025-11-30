import { GlyphTemplates } from '../../glyphs/glyphTemplates.js';
import { applyScaleToGlyph } from '../../scales/scaleManager.js';
import { applyBassRange, applyBassArchetype, BASS_RANGE_CONFIG, BASS_ARCHETYPES } from '../../scales/bassConfig.js';
import { getPaletteColor } from '../../randomizer/randomizerConfig.js';
import { wrapStepIndex as wrapStepIndexUtil, randInt as defaultRandInt } from '../../utils/randomUtils.js';

export const DEFAULT_SOUND_CONFIG = {
    name: 'Default',
    drums: {
        snareVelocityRange: [0.6, 0.9],
        hatDensity: 0.6,
        ghostNoteChance: 0.25
    },
    bass: {
        waveforms: ['sine', 'triangle', 'sawtooth', 'square'],
        filterTypes: ['lowpass', 'bandpass', 'peaking'],
        detuneRange: [-6, 6],
        velocityRange: [0.5, 0.9],
        qRange: [0.8, 3.0],
        panSpread: 0.5,
        envelopeStyle: 'varied'
    }
};

export function createGrooveHelpers({
    loop,
    playView,
    scaleState,
    variationAmountRef,
    getVisibleCanvasSize,
    randInt = defaultRandInt,
    padding = 100
} = {}) {
    let glyphCounter = 0;

    const getVariationAmount = () => {
        const raw = typeof variationAmountRef === 'function' ? variationAmountRef() : 0.5;
        return Math.max(0, Math.min(1, raw));
    };

    const getBarSteps = () => {
        const beatsPerBar = Math.max(1, loop.beatsPerBar || 4);
        const defaultStepsPerBar = Math.max(1, Math.round(loop.stepsPerBeat * beatsPerBar));
        if (loop.barStepCounts?.length) {
            return loop.barStepCounts.map((n) => Math.max(1, n));
        }
        const barBeats = loop.barBeats?.length
            ? loop.barBeats.map((b) => Math.max(1, b))
            : null;
        if (barBeats) {
            return barBeats.map((beats) => Math.max(1, Math.round(beats * loop.stepsPerBeat)));
        }
        const estimatedBars = Math.max(1, Math.ceil(loop.totalSteps / defaultStepsPerBar));
        return Array.from({ length: estimatedBars }, () => defaultStepsPerBar);
    };

    const getBarBeats = () => {
        if (loop.barBeats?.length) {
            return loop.barBeats.map((b) => Math.max(1, Math.round(b)));
        }
        const bars = getBarSteps().length;
        return Array.from({ length: bars }, () => Math.max(1, loop.beatsPerBar || 4));
    };

    const getStepsPerBeatForBar = (barIndex = 0) => {
        const barSteps = getBarSteps();
        const barBeats = getBarBeats();
        const stepsInBar = barSteps[Math.max(0, barIndex % barSteps.length)] || (loop.stepsPerBeat * (barBeats[barIndex] || loop.beatsPerBar));
        const beatsInBar = barBeats[Math.max(0, barIndex % barBeats.length)] || Math.max(1, loop.beatsPerBar || 4);
        return Math.max(1, Math.round(stepsInBar / beatsInBar));
    };

    const getBeatIndexForStep = (step) => {
        const beatIndex = typeof loop.getBeatIndexForStep === 'function'
            ? loop.getBeatIndexForStep(step)
            : Math.floor(step / Math.max(1, loop.stepsPerBeat));
        return Math.max(0, Math.min(Math.max(1, loop.beats) - 1, beatIndex));
    };

    const createGlyphId = () => `g${glyphCounter++}`;

    const wrapStepIndex = (stepIndex) => wrapStepIndexUtil(stepIndex, loop.totalSteps);

    const getNoteColor = (midiNote) => {
        if (!Number.isFinite(midiNote)) return '#ffffff';
        const noteIndex = midiNote % 12;
        const hue = noteIndex * 30;
        const octave = Math.floor(midiNote / 12) - 1;
        const lightness = Math.max(20, Math.min(80, 20 + (octave + 1) * 6));
        return `hsl(${hue}, 100%, ${lightness}%)`;
    };

    const clampLayerFilter = (layer) => {
        if (!layer?.filter) return;
        const safeRange = layer.filter.safeRange || [20, 20000];
        const lower = Math.max(1, Math.min(safeRange[0], safeRange[1] ?? 20000));
        const upper = Math.max(lower, safeRange[1] ?? 20000);
        const freq = Number.isFinite(layer.filter.frequency) ? layer.filter.frequency : upper;
        layer.filter.frequency = Math.min(upper, Math.max(lower, freq));
    };

    const clampGlyphFilters = (glyph) => {
        if (!glyph?.layers) return;
        glyph.layers.forEach(clampLayerFilter);
    };

    const placeGlyphAcrossLoop = (glyph) => {
        const totalSteps = Math.max(1, loop.totalSteps);
        const nextStep = Math.floor(Math.random() * totalSteps);
        glyph.stepIndex = nextStep;
        glyph.visual.x = playView.getVisualXFromStep(nextStep);
        const { height } = getVisibleCanvasSize();
        glyph.visual.y = padding + Math.random() * Math.max(0, height - padding * 2);
    };

    const hydrateGlyph = (glyph) => {
        if (!glyph) return glyph;
        clampGlyphFilters(glyph);
        applyScaleToGlyph(glyph, scaleState);
        placeGlyphAcrossLoop(glyph);
        if (Number.isFinite(glyph.midiNote)) {
            glyph.visual.color = getNoteColor(glyph.midiNote);
        }
        return glyph;
    };

    const templateMap = {
        kick: GlyphTemplates.createKick,
        snare: GlyphTemplates.createSnare,
        hat: GlyphTemplates.createClosedHat,
        'hat-open': GlyphTemplates.createOpenHat,
        bass: GlyphTemplates.createBass,
        pad: GlyphTemplates.createPad
    };

    const createGlyphFromTemplate = (templateName, x, y) => {
        const factory = templateMap[templateName];
        if (!factory) return null;
        const stepIndex = Math.floor(Math.random() * Math.max(1, loop.totalSteps));
        const id = createGlyphId();
        const glyph = factory(id, x, y, stepIndex);
        hydrateGlyph(glyph);
        loop.addGlyph(glyph);
        playView.addGlyph(glyph);
        return glyph;
    };

    const spawnGlyphFromTemplate = (templateName) => {
        const factory = templateMap[templateName];
        if (!factory) return null;
        const { x, y } = playView?.getCanvasCenter
            ? playView.getCanvasCenter()
            : { x: 0, y: 0 };
        const stepIndex = Math.floor(Math.random() * loop.totalSteps);
        const id = createGlyphId();
        const glyph = factory(id, x, y, stepIndex);
        hydrateGlyph(glyph);
        loop.addGlyph(glyph);
        playView.addGlyph(glyph);
        return glyph;
    };

    const spawnGlyphAtStep = (templateName, stepIndex) => {
        const factory = templateMap[templateName];
        if (!factory) return null;
        const x = playView.getVisualXFromStep(stepIndex);
        const { height } = getVisibleCanvasSize();
        const y = padding + Math.random() * Math.max(0, height - padding * 2);
        const id = createGlyphId();
        const glyph = factory(id, x, y, stepIndex);
        hydrateGlyph(glyph);
        loop.addGlyph(glyph);
        playView.addGlyph(glyph);
        return glyph;
    };

    const applyGlyphVariation = (glyph, config = {}) => {
        if (!glyph) return null;

        if (Number.isFinite(config.velocity)) {
            glyph.velocity = Math.min(1, Math.max(0, config.velocity));
        }
        if (Number.isFinite(config.lengthSteps)) {
            glyph.lengthSteps = Math.max(1, Math.round(config.lengthSteps));
        }
        if (Number.isFinite(config.degree)) {
            glyph.noteSettings.degree = config.degree;
        }
        if (Number.isFinite(config.octaveOffset)) {
            glyph.noteSettings.octaveOffset = config.octaveOffset;
        }
        if (Number.isFinite(config.transpose)) {
            glyph.noteSettings.transpose = config.transpose;
        }

        glyph.layers.forEach(layer => {
            if (config.pan != null) {
                layer.pan = config.pan;
            }

            if (config.filterFrequencyRange && layer.filter) {
                const [minFreq = 4000, maxFreq = 20000] = config.filterFrequencyRange;
                const lower = Math.max(20, Math.min(minFreq, maxFreq));
                const upper = Math.max(lower, maxFreq);
                layer.filter.frequency = lower + Math.random() * (upper - lower);
            }

            if (layer.filter) {
                if (config.filterType) layer.filter.type = config.filterType;
                if (config.filterQ != null) layer.filter.Q = config.filterQ;
            }

            if (config.playbackRateRange && layer.sourceType === 'sample') {
                const [minRate = 0.8, maxRate = 1.2] = config.playbackRateRange;
                const lower = Math.min(minRate, maxRate);
                const upper = Math.max(minRate, maxRate);
                layer.sampleConfig.playbackRate = lower + Math.random() * (upper - lower);
            }

            if (layer.sourceType === 'osc') {
                if (config.waveform) {
                    layer.oscConfig.waveform = config.waveform;
                }
                if (config.wavetable) {
                    layer.oscConfig.wavetable = config.wavetable;
                }
                if (config.detune != null) {
                    layer.oscConfig.detune = config.detune;
                }
            }

            if (config.envelope) {
                if (config.envelope.attack != null) layer.envelope.attack = config.envelope.attack;
                if (config.envelope.decay != null) layer.envelope.decay = config.envelope.decay;
                if (config.envelope.sustain != null) layer.envelope.sustain = config.envelope.sustain;
                if (config.envelope.release != null) layer.envelope.release = config.envelope.release;
            }

            clampLayerFilter(layer);
        });

        if (glyph.velocity != null) {
            const baseRadius = glyph.visual.baseRadius ?? glyph.visual.radius ?? 30;
            glyph.visual.baseRadius = baseRadius;
            const minScale = 0.4;
            const maxScale = 1.7;
            const scale = minScale + glyph.velocity * (maxScale - minScale);
            glyph.visual.radius = Math.max(6, baseRadius * scale);
        }

        if (glyph.type === 'bass') {
            // Use new archetype system
            if (BASS_ARCHETYPES) {
                const archetypes = Object.keys(BASS_ARCHETYPES);
                const chosen = archetypes[randInt(0, archetypes.length - 1)];
                applyBassArchetype(glyph, chosen);
            } else {
                // Fallback
                const ranges = Object.keys(BASS_RANGE_CONFIG);
                const chosenRange = ranges[randInt(0, ranges.length - 1)];
                glyph.bassRange = chosenRange;
                applyBassRange(glyph, chosenRange);
            }
        }

        return glyph;
    };

    const assignGlyphLifespan = (glyph) => {
        if (!glyph) return;
        glyph._loopAge = 0;
        glyph._loopLifespan = randInt(4, 32);
    };

    const pickUniqueSteps = (count, minStep, maxStep) => {
        const start = Math.min(minStep, maxStep);
        const end = Math.max(minStep, maxStep);
        const pool = [];
        for (let step = start; step <= end; step++) {
            pool.push(step);
        }
        for (let i = pool.length - 1; i > 0; i--) {
            const j = randInt(0, i);
            [pool[i], pool[j]] = [pool[j], pool[i]];
        }
        return pool.slice(0, Math.min(count, pool.length));
    };

    const shuffleArray = (array) => {
        const copy = array.slice();
        for (let i = copy.length - 1; i > 0; i--) {
            const j = randInt(0, i);
            [copy[i], copy[j]] = [copy[j], copy[i]];
        }
        return copy;
    };

    const capBassGlyphs = (maxCount = 4) => {
        const bassGlyphs = loop.glyphs.filter(g => g.kind === 'sound' && g.type === 'bass');
        while (bassGlyphs.length > maxCount) {
            const glyph = bassGlyphs.shift();
            playView.removeGlyph(glyph);
            const index = loop.glyphs.indexOf(glyph);
            if (index > -1) {
                loop.glyphs.splice(index, 1);
            }
        }
    };

    const spawnBreakbeatGlyph = (templateName, stepIndex, config = {}) => {
        const wrappedStep = wrapStepIndex(stepIndex);
        const glyph = spawnGlyphAtStep(templateName, wrappedStep);
        const created = glyph ? applyGlyphVariation(glyph, config) : null;
        if (created) {
            assignGlyphLifespan(created);
        }
        return created;
    };

    return {
        DEFAULT_SOUND_CONFIG,
        getVariationAmount,
        getBarSteps,
        getBarBeats,
        getStepsPerBeatForBar,
        getBeatIndexForStep,
        createGlyphId,
        wrapStepIndex,
        getNoteColor,
        clampLayerFilter,
        clampGlyphFilters,
        placeGlyphAcrossLoop,
        hydrateGlyph,
        createGlyphFromTemplate,
        spawnGlyphFromTemplate,
        spawnGlyphAtStep,
        applyGlyphVariation,
        assignGlyphLifespan,
        pickUniqueSteps,
        shuffleArray,
        capBassGlyphs,
        spawnBreakbeatGlyph,
        getPaletteColor
    };
}
