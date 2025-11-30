// Unified progression utilities for bass, harmony, and lifecycle/progression control
// (merged from bassProgression.js, harmonyProgression.js, and progressionHelpers.js)
//
// Index:
// 1) Bass progression builder (templates, degree pools, rhythm slots)
// 2) Harmony progression builder (chord shapes, progressions)
// 3) Groove & lifecycle (groove offsets, lifespans, progression staging)
// Config: PROGRESSION_CONFIG (tweakables for randomizers)

export const PROGRESSION_CONFIG = {
    bass: {
        templates: [
            { name: 'roller_root5', degrees: [0, 5, 0, 10] },
            { name: 'minor_root7', degrees: [0, 10, 3, 0] },
            { name: 'dark_phrygian', degrees: [0, 1, 10, 0] },
            { name: 'half_root7', degrees: [0, 10, 3, 0] },
            { name: 'half_root5', degrees: [0, 5, 0, 10] },
            { name: 'half_soul', degrees: [0, 3, 10, 0] },
            { name: 'slow_root3', degrees: [0, 3, 0, 10] },
            { name: 'slow_root4', degrees: [0, 5, 3, 0] },
            { name: 'drifty_9th', degrees: [0, 2, 0, 10] }
        ],
        density: {
            low: [2, 3],
            medium: [3, 5],
            high: [4, 7],
            peak: [6, 8]
        },
        degreeBias: { 0: 1, 2: 1, 3: 1, 10: 1 },
        mutation: {
            shiftChance: 0.4,
            maxShift: { peak: 2, default: 1 },
            swaps: { peak: 2, default: 1 }
        }
    },
    harmony: {
        progressions: [
            { name: 'roller', degrees: [0, 5, 3, 4] },
            { name: 'lift', degrees: [0, 3, 4, 5] },
            { name: 'modal', degrees: [0, 1, 3, 0] },
            { name: 'falling', degrees: [0, 3, 1, 0] },
            { name: 'hover', degrees: [0, 1, 2, 1] },
            { name: 'crawl', degrees: [0, 2, 1, 3] },
            { name: 'daylight', degrees: [0, 4, 2, 5] },
            { name: 'drift', degrees: [0, 3, 2, 4] },
            { name: 'resolve', degrees: [0, 5, 4, 2] }
        ],
        shapes: ['triad', 'add9', 'seventh', 'sus4', 'power'],
        splitChance: { low: 0.18, medium: 0.18, high: 0.4, peak: 0.6 },
        extendedAbove: 'high' // energy threshold to bias to extended shapes
    },
    groove: {
        baseRandom: { base: 0.18, snapScale: 0.45, smearScale: 0.2 },
        swingFactor: 0.25,
        swingOddMult: 0.6,
        snapKickBias: 0.04,
        weightPush: 0.02
    },
    staging: {
        mutationChance: 0.7,
        mutationCountRange: [1, 2],
        swapCountRange: [1, 2],
        addCountRange: [1, 2],
        addTypes: ['hat', 'snare', 'bass'],
        mutationIntervalLoops: 2
    },
    reverbStages: {
        1: { duration: 1.4, decay: 1.4 },
        2: { duration: 1.8, decay: 1.6 },
        3: { duration: 2.4, decay: 2.2 },
        4: { duration: 3.1, decay: 2.8 }
    }
};

// ===== 1) Bass progression =====
// -----------------------------
const DEFAULT_RHYTHM_SLOTS = {
    accent: [1, 3, 6, 9, 11, 14],
    support: [2, 5, 7, 10, 13, 15],
    avoidHeavy: [0, 4, 8, 12]
};

const BASS_STYLE_DEFS = {
    default: {
        name: 'Default Bass',
        templates: PROGRESSION_CONFIG.bass.templates,
        rhythmSlots: DEFAULT_RHYTHM_SLOTS,
        density: PROGRESSION_CONFIG.bass.density,
        degreeBias: PROGRESSION_CONFIG.bass.degreeBias
    }
};

const BASS_DEGREE_WEIGHTS_BASE = {
    strong: { 0: 4, 5: 3, 7: 3, 10: 3 },
    medium: { 3: 2, 2: 2, 6: 1 },
    rare: { chromaticBelowRoot: 1, chromaticAboveRoot: 1 }
};

const clamp01 = (value) => Math.max(0, Math.min(1, value));

const pickBassEnergy = (effectiveVariation) => {
    const v = clamp01(effectiveVariation);
    if (v < 0.25) return 'low';
    if (v < 0.6) return 'medium';
    if (v < 0.85) return 'high';
    return 'peak';
};

// Single default style after removing genres
const chooseBassStyle = () => 'default';

const pickBassTemplate = (templates, randInt) => {
    if (!templates || !templates.length) return { name: 'default', degrees: [0, 5, 0, 7] };
    const idx = randInt(0, templates.length - 1);
    return templates[idx];
};

const mutateBassProgression = (degrees, energy, randInt) => {
    const mutated = [...degrees];
    const allowMutation = energy === 'high' || energy === 'peak';
    if (!allowMutation) return mutated;
    const shiftChance = PROGRESSION_CONFIG.bass.mutation.shiftChance;
    const maxShift = energy === 'peak' ? PROGRESSION_CONFIG.bass.mutation.maxShift.peak : PROGRESSION_CONFIG.bass.mutation.maxShift.default;
    const swaps = energy === 'peak' ? PROGRESSION_CONFIG.bass.mutation.swaps.peak : PROGRESSION_CONFIG.bass.mutation.swaps.default;

    for (let i = 0; i < swaps; i++) {
        const a = randInt(0, mutated.length - 1);
        const b = randInt(0, mutated.length - 1);
        [mutated[a], mutated[b]] = [mutated[b], mutated[a]];
    }

    mutated.forEach((val, idx) => {
        if (Math.random() < shiftChance) {
            const shift = randInt(-maxShift, maxShift);
            mutated[idx] = val + shift;
        }
    });

    return mutated;
};

const expandBassDegreeWeights = (weights, includeRare = false) => {
    const pool = [];
    const pushEntries = (obj) => {
        Object.entries(obj).forEach(([key, weight]) => {
            const safeWeight = Math.max(1, Math.round(weight));
            if (key === 'chromaticBelowRoot') {
                for (let i = 0; i < safeWeight; i++) pool.push({ degree: 0, transpose: -1 });
            } else if (key === 'chromaticAboveRoot') {
                for (let i = 0; i < safeWeight; i++) pool.push({ degree: 0, transpose: 1 });
            } else {
                const degree = parseInt(key, 10);
                if (!Number.isNaN(degree)) {
                    for (let i = 0; i < safeWeight; i++) {
                        pool.push({ degree, transpose: 0 });
                    }
                }
            }
        });
    };
    pushEntries(weights.strong || {});
    pushEntries(weights.medium || {});
    if (includeRare) {
        pushEntries(weights.rare || {});
    }
    return pool.length ? pool : [{ degree: 0, transpose: 0 }];
};

const buildBassDegreePool = (styleDef, energy) => {
    const weights = {
        strong: { ...BASS_DEGREE_WEIGHTS_BASE.strong },
        medium: {},
        rare: {}
    };

    if (energy !== 'low') {
        Object.entries(BASS_DEGREE_WEIGHTS_BASE.medium).forEach(([deg, w]) => {
            weights.medium[deg] = (weights.medium[deg] || 0) + w;
        });
    }
    if (energy === 'high' || energy === 'peak') {
        Object.entries(BASS_DEGREE_WEIGHTS_BASE.rare).forEach(([deg, w]) => {
            weights.rare[deg] = (weights.rare[deg] || 0) + w;
        });
    }

    if (styleDef?.degreeBias) {
        Object.entries(styleDef.degreeBias).forEach(([deg, bias]) => {
            const target = weights.strong[deg] !== undefined ? 'strong' : 'medium';
            weights[target][deg] = (weights[target][deg] || 0) + bias;
        });
    }

    return expandBassDegreeWeights(weights, energy === 'high' || energy === 'peak');
};

const mapBassRhythmSlots = () => DEFAULT_RHYTHM_SLOTS;

export function buildBassProgression({
    scaleState, // kept for API symmetry; currently unused
    randInt,
    variationAmount = 0.5,
    progressionState,
    bpm,
    beats,
    stepsPerBeat,
    beatsPerBar = 4,
    barBeats = null
}) {
    const styleKey = chooseBassStyle();
    const styleDef = BASS_STYLE_DEFS[styleKey] || BASS_STYLE_DEFS.default;
    const effectiveVariation = clamp01(variationAmount * (progressionState?.multiplier || 1));
    const energy = pickBassEnergy(effectiveVariation);
    const template = pickBassTemplate(styleDef.templates, randInt);
    const progressionDegrees = mutateBassProgression(template.degrees, energy, randInt);
    const bassDegreePool = buildBassDegreePool(styleDef, energy);
    const rhythmSlots = mapBassRhythmSlots();
    const notesPerBar = styleDef.density?.[energy] || [2, 4];

    return {
        progressionDegrees,
        bassDegreePool,
        meta: {
            name: template.name,
            style: styleKey,
            energy,
            rhythmSlots,
            notesPerBar,
            bpm,
            beats,
            stepsPerBeat,
            beatsPerBar,
            barBeats: Array.isArray(barBeats) ? [...barBeats] : null
        }
    };
}

// ===== 2) Harmony progression =====
// -----------------------------
const CHORD_SHAPES = {
    triad: { intervals: [0, 2, 4], label: 'Triad' },
    seventh: { intervals: [0, 2, 4, 6], label: '7th' },
    add9: { intervals: [0, 2, 4, 8], label: 'Add9' },
    sus4: { intervals: [0, 3, 5], label: 'Sus4' },
    power: { intervals: [0, 4], label: 'Power' }
};

const HARMONY_STYLES = {
    default: {
        name: 'Default Harmony',
        progressions: PROGRESSION_CONFIG.harmony.progressions,
        shapes: PROGRESSION_CONFIG.harmony.shapes
    }
};

const pickHarmonyEnergy = (v) => {
    const n = clamp01(v);
    if (n < 0.3) return 'low';
    if (n < 0.65) return 'medium';
    if (n < 0.9) return 'high';
    return 'peak';
};

// Single default style after removing genres
const chooseHarmonyStyle = () => 'default';

const pickHarmonyTemplate = (styleDef, randInt) => {
    const list = styleDef?.progressions || [];
    if (!list.length) return { name: 'default', degrees: [0, 4, 5, 3] };
    const idx = randInt ? randInt(0, list.length - 1) : Math.floor(Math.random() * list.length);
    return list[idx] || list[0];
};

const pickChordShape = (styleDef, energy, randInt) => {
    const pool = styleDef?.shapes?.length ? styleDef.shapes : ['triad'];
    const extended = pool.filter(key => key === 'add9' || key === 'seventh');
    const preferExtended = energy === PROGRESSION_CONFIG.harmony.extendedAbove || energy === 'peak';

    if (preferExtended && extended.length) {
        const idx = randInt ? randInt(0, extended.length - 1) : Math.floor(Math.random() * extended.length);
        return extended[idx];
    }

    const idx = randInt ? randInt(0, pool.length - 1) : Math.floor(Math.random() * pool.length);
    return pool[idx];
};

const buildChord = ({ degree, startStep, lengthSteps, shapeKey }) => {
    const shape = CHORD_SHAPES[shapeKey] || CHORD_SHAPES.triad;
    return {
        degree,
        shape: shapeKey || 'triad',
        intervals: [...shape.intervals],
        startStep,
        lengthSteps,
        inversion: 0,
        spread: 0
    };
};

export function buildHarmonyProgression({
    scaleState,
    randInt,
    variationAmount = 0.5,
    progressionState,
    bpm,
    beats,
    stepsPerBeat,
    beatsPerBar = 4,
    barBeats = null,
    barStepCounts = null,
}) {
    const styleKey = chooseHarmonyStyle();
    const styleDef = HARMONY_STYLES[styleKey] || HARMONY_STYLES.default;
    const template = pickHarmonyTemplate(styleDef, randInt);

    const effectiveVariation = clamp01(variationAmount * (progressionState?.multiplier || 1));
    const energy = pickHarmonyEnergy(effectiveVariation);
    const defaultStepsPerBar = Math.max(1, Math.round(Math.max(1, stepsPerBeat || 1) * Math.max(1, beatsPerBar || 4)));
    const barSteps = Array.isArray(barStepCounts) && barStepCounts.length
        ? barStepCounts.map((count) => Math.max(1, count))
        : Array.from({ length: Math.max(1, Math.ceil((beats || 8) / Math.max(1, beatsPerBar || 4))) }, () => defaultStepsPerBar);
    const totalSteps = barSteps.reduce((sum, n) => sum + n, 0);
    const totalBars = Math.max(1, barSteps.length);
    const splitChance =
        energy === 'peak'
            ? PROGRESSION_CONFIG.harmony.splitChance.peak
            : energy === 'high'
                ? PROGRESSION_CONFIG.harmony.splitChance.high
                : PROGRESSION_CONFIG.harmony.splitChance.low;

    const chords = [];
    for (let bar = 0; bar < totalBars; bar++) {
        const stepsInBar = barSteps[bar] || defaultStepsPerBar;
        const startStep = barSteps.slice(0, bar).reduce((sum, n) => sum + n, 0);
        const baseDegree = template.degrees[bar % template.degrees.length] ?? 0;
        const chunks = Math.random() < splitChance ? 2 : 1;
        let remaining = stepsInBar;
        let chunkStart = startStep;

        for (let i = 0; i < chunks; i++) {
            const isLast = i === chunks - 1;
            const chunkLength = isLast ? remaining : Math.max(1, Math.round(stepsInBar / chunks));
            remaining = Math.max(0, remaining - chunkLength);

            const degreeJitter = effectiveVariation > 0.6 ? (randInt ? randInt(-1, 1) : (Math.random() > 0.5 ? 1 : -1)) : 0;
            const chordShape = pickChordShape(styleDef, energy, randInt);
            chords.push(
                buildChord({
                    degree: baseDegree + degreeJitter,
                    startStep: chunkStart,
                    lengthSteps: chunkLength,
                    shapeKey: chordShape
                })
            );

            chunkStart += chunkLength;
        }
    }

    return {
        chords,
        totalSteps,
        stepsPerBar: defaultStepsPerBar,
        barSteps,
        meta: {
            styleKey,
            styleName: styleDef.name,
            templateName: template.name,
            energy,
            variation: effectiveVariation,
            scale: scaleState?.scaleName || 'major',
            root: scaleState?.rootNote || 'C'
        }
    };
}

// ===== 3) Groove, lifecycles, and progression staging =====
// -----------------------------
const REVERB_STAGE_MAP = PROGRESSION_CONFIG.reverbStages;

export function computeGrooveOffset({ glyph, macroState, secondsPerStep, loop, swingAmount }) {
    const snap = macroState?.snap ?? 0.5;
    const smear = macroState?.smear ?? 0.3;
    const weight = macroState?.weight ?? 0.5;
    const stepIndex = Math.floor(glyph.stepIndex || 0);
    const stepInfo = typeof loop?.getStepInfo === 'function' ? loop.getStepInfo(stepIndex) : null;
    const barIndex = stepInfo?.barIndex ?? 0;
    const barGroove = loop?.barGrooves?.[barIndex] || 'straight';
    const groovePresets = {
        straight: { swingMult: 0, jitterMult: 0 },
        swing: { swingMult: 1, jitterMult: 0.15 },
        shuffle: { swingMult: 1.4, jitterMult: 0.1 },
        human: { swingMult: 0.4, jitterMult: 0.35 }
    };
    const preset = groovePresets[barGroove] || groovePresets.straight;
    const swingFactor = swingAmount * secondsPerStep * PROGRESSION_CONFIG.groove.swingFactor * (preset.swingMult || 0);
    const stepsPerBeat = stepInfo
        ? Math.max(1, Math.round(stepInfo.stepsInBar / Math.max(1, stepInfo.beatsInBar || loop?.beatsPerBar || 1)))
        : Math.max(1, loop?.stepsPerBeat || 1);
    const patternPhase = stepInfo
        ? (Math.floor(stepInfo.stepInBar) % stepsPerBeat)
        : (stepIndex % stepsPerBeat);
    const baseRandom =
        (Math.random() - 0.5) *
        secondsPerStep *
        (PROGRESSION_CONFIG.groove.baseRandom.base + (1 - snap) * PROGRESSION_CONFIG.groove.baseRandom.snapScale + smear * PROGRESSION_CONFIG.groove.baseRandom.smearScale) *
        (1 + (preset.jitterMult || 0));
    const shouldApplyGroove = swingAmount > 0 || snap > 0 || smear > 0 || weight > 0;
    if (!shouldApplyGroove) {
        return 0;
    }
    const swingOffset = patternPhase % 2 === 1 ? swingFactor * PROGRESSION_CONFIG.groove.swingOddMult : 0;
    const snapBias =
        glyph.type === 'kick' && patternPhase === 0
            ? -snap * secondsPerStep * PROGRESSION_CONFIG.groove.snapKickBias
            : 0;
    const weightPush = weight * PROGRESSION_CONFIG.groove.weightPush * secondsPerStep;
    return baseRandom + swingOffset + snapBias + weightPush;
}

// Time tracking for lifecycle operations
let lastLifecycleUpdate = 0;

export function cycleGlyphLifespans({ loop, playView, assignGlyphLifespan, randomizeGlyphPatch, randInt }) {
    // ADAPTIVE TIME-BASED RATE LIMITING
    // Update lifecycle once per loop cycle, regardless of loop duration
    // At slow BPM (60) with 8 beats: loopDuration = 8s, update every 8s
    // At fast BPM (300) with 8 beats: loopDuration = 1.6s, update every 1.6s
    const secondsPerBeat = (60 / (loop?.bpm || 120));
    const totalBeats = loop?.beats || 8;
    const loopDuration = secondsPerBeat * totalBeats;
    const minLifecycleInterval = Math.max(1, loopDuration); // Once per loop minimum
    const minLifecycleIntervalMs = minLifecycleInterval * 1000;

    const now = Date.now();
    if (now - lastLifecycleUpdate < minLifecycleIntervalMs) {
        return; // Skip if updated too recently
    }
    lastLifecycleUpdate = now;

    loop.glyphs.forEach((glyph) => {
        if (!glyph || glyph.kind === 'fx') return;
        glyph._loopAge = (glyph._loopAge || 0) + 1;
        if (!glyph._loopLifespan) {
            assignGlyphLifespan(glyph);
        }
        if (glyph._loopAge >= (glyph._loopLifespan || 32)) {
            glyph._loopAge = 0;
            glyph._loopLifespan = randInt(4, 32);
            randomizeGlyphPatch(glyph);
            assignGlyphLifespan(glyph);
            playView.updateGlyphVisual(glyph);
        }
    });
}

export function advanceProgression({
    progressionState,
    loop,
    playView,
    randomizeGlyphPatch,
    randomizeEverything,
    assignGlyphLifespan,
    randInt,
    Glyph,
    AudioEngine,
    verboseLog,
    capGlyphPool,
    maxGlyphs = 256,
    removeRandomSoundGlyphs,
    clearSoundGlyphs,
    resetFxGlyphs
}) {
    capGlyphPool?.();
    if (!progressionState.enabled) return;

    progressionState.loopCount++;
    const loopInCycle = progressionState.loopCount % progressionState.cycleLength;
    const stage1End = Math.floor(progressionState.cycleLength * 0.25);
    const stage2End = Math.floor(progressionState.cycleLength * 0.5);
    const stage3End = Math.floor(progressionState.cycleLength * 0.75);

    if (loopInCycle >= 1 && loopInCycle <= stage1End) {
        progressionState.stage = 1;
        progressionState.multiplier = 0.3;
    } else if (loopInCycle > stage1End && loopInCycle <= stage2End) {
        progressionState.stage = 2;
        progressionState.multiplier = 0.7;
    } else if (loopInCycle > stage2End && loopInCycle <= stage3End) {
        progressionState.stage = 3;
        progressionState.multiplier = 1.0;
    } else if (loopInCycle > stage3End || loopInCycle === 0) {
        progressionState.stage = 4;
        progressionState.multiplier = 1.2;
    }

    const reverbSettings = REVERB_STAGE_MAP[progressionState.stage] || { duration: 2.0, decay: 2.0 };
    AudioEngine.updateReverbTail(reverbSettings.duration, reverbSettings.decay);

    cycleGlyphLifespans({ loop, playView, assignGlyphLifespan, randomizeGlyphPatch, randInt });

    if (loopInCycle === 0 && progressionState.loopCount > 0) {
        capGlyphPool?.();
        clearSoundGlyphs?.();
        resetFxGlyphs?.();
        verboseLog.info(`${progressionState.cycleLength}-loop cycle complete - generating new pattern`);
        randomizeEverything({ forceRebuild: true });
        progressionState.loopCount = 0;
        progressionState.stage = 1;
        progressionState.multiplier = 0.3;
    }

    if (progressionState.stage === 3 && loopInCycle === stage2End + 1) {
        const swapCount = randInt(PROGRESSION_CONFIG.staging.swapCountRange[0], PROGRESSION_CONFIG.staging.swapCountRange[1]);
        const glyphsToSwap = [...loop.glyphs].filter((g) => g.type !== 'fx');
        for (let i = 0; i < swapCount && glyphsToSwap.length > 0; i++) {
            const randomIndex = randInt(0, glyphsToSwap.length - 1);
            const glyphToReplace = glyphsToSwap[randomIndex];
            glyphsToSwap.splice(randomIndex, 1);
            playView.removeGlyph(glyphToReplace);
            const stepIndex = loop.glyphs.indexOf(glyphToReplace);
            if (stepIndex !== -1) {
                loop.glyphs.splice(stepIndex, 1);
            }
            const newGlyph = new Glyph(glyphToReplace.type);
            newGlyph.stepIndex = glyphToReplace.stepIndex;
            newGlyph.visual.x = glyphToReplace.visual.x;
            newGlyph.visual.y = glyphToReplace.visual.y;
            loop.glyphs.push(newGlyph);
            randomizeGlyphPatch(newGlyph);
            playView.addGlyph(newGlyph);
            verboseLog.info(`Stage 3 swap: Replaced ${glyphToReplace.type} at step ${glyphToReplace.stepIndex}`);
        }
    }

    if (progressionState.stage === 4 && loopInCycle === stage3End + 1) {
        // CRITICAL: Cap pool BEFORE spawning to prevent flooding
        capGlyphPool?.();

        const addCount = randInt(PROGRESSION_CONFIG.staging.addCountRange[0], PROGRESSION_CONFIG.staging.addCountRange[1]);
        const glyphTypes = PROGRESSION_CONFIG.staging.addTypes;
        removeRandomSoundGlyphs?.(addCount);

        for (let i = 0; i < addCount; i++) {
            const soundCount = loop.glyphs.filter((g) => g.kind === 'sound').length;
            if (soundCount >= maxGlyphs) {
                verboseLog.info(`Stage 4: Reached max glyphs (${maxGlyphs}), skipping spawn`);
                break;
            }
            const randomType = glyphTypes[randInt(0, glyphTypes.length - 1)];
            const randomStep = randInt(0, loop.totalSteps - 1);
            const newGlyph = new Glyph(randomType);
            newGlyph.stepIndex = randomStep;
            newGlyph.visual.x = playView.getVisualXFromStep(randomStep);
            newGlyph.visual.y = -150 + Math.random() * 300;
            loop.glyphs.push(newGlyph);
            randomizeGlyphPatch(newGlyph);
            playView.addGlyph(newGlyph);
            verboseLog.info(`Stage 4 build: Added ${randomType} at step ${randomStep}`);
        }
    }

    // ADAPTIVE MUTATION RATE LIMITING
    // Calculate interval based on loop timing to prevent excessive changes at any BPM
// At slow BPM (60) with 8 beats: loopDuration = 8s, minInterval ≈ loopDuration * mutationIntervalLoops
// At fast BPM (300) with 8 beats: loopDuration = 1.6s, minInterval scales with mutationIntervalLoops
    const secondsPerBeat = (60 / (loop?.bpm || 120));
    const totalBeats = loop?.beats || 8;
    const loopDuration = secondsPerBeat * totalBeats;
    const minMutationInterval = Math.max(0.5, loopDuration * PROGRESSION_CONFIG.staging.mutationIntervalLoops);
    const minMutationIntervalMs = minMutationInterval * 1000;

    const now = Date.now();
    const timeSinceLastMutation = now - (progressionState.lastMutationTime || 0);

    const mutationChance = progressionState.enabled ? PROGRESSION_CONFIG.staging.mutationChance : 0;
    if (Math.random() < mutationChance && timeSinceLastMutation >= minMutationIntervalMs) {
        progressionState.lastMutationTime = now;

        const mutationCount = randInt(PROGRESSION_CONFIG.staging.mutationCountRange[0], PROGRESSION_CONFIG.staging.mutationCountRange[1]);
        const mutableGlyphs = loop.glyphs.filter((g) => g.type !== 'fx' && g.type !== 'kick');
        for (let i = 0; i < mutationCount && mutableGlyphs.length > 0; i++) {
            const randomIndex = randInt(0, mutableGlyphs.length - 1);
            const glyphToMutate = mutableGlyphs[randomIndex];
            mutableGlyphs.splice(randomIndex, 1);
            if (!glyphToMutate._transition) {
                glyphToMutate._transition = {
                    startTime: Date.now(),
                    duration: 2000,
                    oldLayers: JSON.parse(JSON.stringify(glyphToMutate.layers))
                };
            }
            randomizeGlyphPatch(glyphToMutate);
            glyphToMutate._transition.newLayers = JSON.parse(JSON.stringify(glyphToMutate.layers));
            glyphToMutate._transition.startTime = Date.now();
            playView.updateGlyphVisual(glyphToMutate);
            verboseLog.info(`Continuous evolution: Smoothly morphing ${glyphToMutate.type} at step ${glyphToMutate.stepIndex}`);
        }
    }

    verboseLog.info(
        `Progression: Loop ${progressionState.loopCount}/${progressionState.cycleLength} | Stage ${progressionState.stage} | Variation ${Math.round(
            progressionState.multiplier * 100
        )}%`
    );
}
