import { buildBassProgression, buildHarmonyProgression } from '../progression/progressions.js';
import { createGrooveHelpers, DEFAULT_SOUND_CONFIG } from './grooveHelpers.js';
import { applyScaleToGlyph } from '../scales/scaleManager.js';

const BASS_DEGREES = [0, 2, 3, 4, 5, 7];
const MAX_BASS_GLYPHS = 16;

const BASS_RHYTHM_TEMPLATES = {
    driving: { name: 'Driving', steps: [0, 2, 4, 6, 8, 10, 12, 14] }, // 8th notes
    pumping: { name: 'Pumping', steps: [2, 6, 10, 14] }, // Off-beat 8ths
    minimal: { name: 'Minimal', steps: [0, 6, 10] }, // Sparse
    funky: { name: 'Funky', steps: [0, 3, 6, 8, 10, 12, 14] }, // Syncopated
    breakbeat: { name: 'Breakbeat', steps: [0, 3, 7, 10, 14] }, // Interlocking
    busy: { name: 'Busy', steps: [0, 2, 3, 5, 6, 8, 10, 11, 14] }, // Active
    callResponse: { name: 'Call & Response', steps: [0, 2, 8, 10] } // Two phrases
};

export function createGrooveBuilder({
    loop,
    playView,
    scaleState,
    progressionState,
    variationAmountRef,
    randInt,
    getVisibleCanvasSize,
    clearSoundGlyphs,
    capGlyphPool,
    randomizeGlyphPatchRef,
    verboseLog = { info: () => { } }
} = {}) {
    const helpers = createGrooveHelpers({
        loop,
        playView,
        scaleState,
        variationAmountRef,
        getVisibleCanvasSize,
        randInt
    });

    const {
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
    } = helpers;

    const createRandomPatchConfig = () => {

        const total = Math.max(1, loop.totalSteps);
        const beatLength = Math.max(1, getStepsPerBeatForBar(0));
        const bassProgression = buildBassProgression({
            scaleState,
            randInt,
            variationAmount: getVariationAmount(),
            progressionState,
            bpm: loop.bpm,
            beats: loop.beats,
            stepsPerBeat: loop.stepsPerBeat,
            beatsPerBar: loop.beatsPerBar,
            barStepCounts: loop.barStepCounts
        });
        const harmonyProgression = buildHarmonyProgression({
            scaleState,
            randInt,
            variationAmount: getVariationAmount(),
            progressionState,
            bpm: loop.bpm,
            beats: loop.beats,
            stepsPerBeat: loop.stepsPerBeat,
            beatsPerBar: loop.beatsPerBar,
            barStepCounts: loop.barStepCounts
        });
        progressionState.harmonyProgression = harmonyProgression;

        const barSteps = getBarSteps();
        const totalBars = Math.max(1, barSteps.length);
        const getStepsInBar = (barIndex) => barSteps[Math.max(0, barIndex % barSteps.length)] || Math.max(1, barSteps[0] || loop.stepsPerBeat * (loop.beatsPerBar || 4));
        const rhythmSlots = bassProgression.meta?.rhythmSlots || {};
        const accentSlots = (rhythmSlots.accent || rhythmSlots.strong || [1, 3, 6, 9, 11, 14])
            .filter(slot => !(rhythmSlots.avoidHeavy || []).includes(slot));
        const supportSlots = (rhythmSlots.support || rhythmSlots.syncopated || [2, 5, 7, 10, 13, 15])
            .filter(slot => !(rhythmSlots.avoidHeavy || []).includes(slot));
        const ghostSlots = rhythmSlots.ghost || [];

        const mapSlotToStep = (slot, barIndex = 0) => {
            const clampedSlot = Math.max(0, Math.min(15, slot));
            const stepsInBar = getStepsInBar(barIndex);
            const withinBar = Math.round((clampedSlot / 16) * Math.max(0, stepsInBar - 1));
            const barStart = barSteps.slice(0, barIndex).reduce((sum, n) => sum + n, 0);
            return wrapStepIndex(barStart + withinBar);
        };

        const pickSlotStep = (slots, fallbackSlots, barIndex = 0) => {
            const pool = (slots && slots.length) ? slots : fallbackSlots;
            if (!pool || !pool.length) return randInt(0, total - 1);
            const slot = pool[randInt(0, pool.length - 1)];
            return mapSlotToStep(slot, barIndex);
        };

        const maxKicks = randInt(1, 6);
        const accentKicks = [0];
        const syncopatedKicks = [];

        if (maxKicks > 1 && loop.beats > 1) {
            accentKicks.push(beatLength);
        }

        const remainingNeeded = maxKicks - accentKicks.length;
        if (remainingNeeded > 0) {
            const candidates = [];
            for (let i = 1; i < total; i++) {
                if (!accentKicks.includes(i)) candidates.push(i);
            }
            for (let i = candidates.length - 1; i > 0; i--) {
                const j = randInt(0, i);
                [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
            }
            const picked = candidates.slice(0, remainingNeeded);
            picked.forEach(step => {
                if (step % 4 === 0) {
                    accentKicks.push(step);
                } else {
                    syncopatedKicks.push(step);
                }
            });
        }

        const snareMain = [
            wrapStepIndex(Math.floor(beatLength / 2) + randInt(-2, 2)),
            wrapStepIndex(Math.floor(1.5 * beatLength) + randInt(-2, 2))
        ];

        const snareGhosts = pickUniqueSteps(3 + randInt(0, 4), 0, total - 1)
            .filter(step => !snareMain.includes(step))
            .slice(0, 4);

        const pocketCount = 2 + randInt(0, 2);
        const hatPockets = Array.from({ length: pocketCount }, (_, index) => {
            const base = wrapStepIndex(index * beatLength);
            const offsets = pickUniqueSteps(6 + randInt(0, 5), 0, beatLength - 1);
            return { base, offsets };
        });

        const fillAnchors = [
            wrapStepIndex(beatLength - randInt(4, Math.min(beatLength - 1, 8))),
            wrapStepIndex(total - randInt(3, Math.min(total - 1, 8)))
        ];

        const bassWalkLength = Math.min(3, Math.max(1, Math.floor(loop.beats * 0.5) + 1));
        const degreeSequence = (bassProgression.progressionDegrees && bassProgression.progressionDegrees.length)
            ? bassProgression.progressionDegrees
            : BASS_DEGREES;

        // NEW: Select a rhythm template
        const templateKeys = Object.keys(BASS_RHYTHM_TEMPLATES);
        const selectedTemplateKey = templateKeys[randInt(0, templateKeys.length - 1)];
        const rhythmTemplate = BASS_RHYTHM_TEMPLATES[selectedTemplateKey];

        // Generate bass walk based on template steps
        // We map the 16-step template to the actual bar structure
        const bassWalk = [];
        const stepsPerBar = getStepsPerBeatForBar(0) * (loop.beatsPerBar || 4); // Assuming 4/4 mostly for template mapping

        for (let bar = 0; bar < totalBars; bar++) {
            const barStartStep = barSteps.slice(0, bar).reduce((sum, n) => sum + n, 0);

            rhythmTemplate.steps.forEach((templateStep, index) => {
                // Map 16-step grid to current bar resolution
                // If stepsPerBar is 16, it's 1:1. If 32, we double.
                const scaleFactor = stepsPerBar / 16;
                const actualStepInBar = Math.round(templateStep * scaleFactor);
                const globalStep = wrapStepIndex(barStartStep + actualStepInBar);

                const degreeEntry = degreeSequence[(bar * 16 + index) % degreeSequence.length];
                const degree = typeof degreeEntry === 'object' && degreeEntry !== null ? degreeEntry.degree : degreeEntry;
                const transpose = typeof degreeEntry === 'object' && degreeEntry !== null ? (degreeEntry.transpose || 0) : 0;
                const barRootNote = loop.barRootNotes?.[bar] || 'C';

                bassWalk.push({
                    step: globalStep,
                    degree,
                    transpose,
                    length: 2, // Default length, can be varied
                    barRootNote // NEW: Per-bar root note
                });
            });
        }

        return {
            accentKicks,
            syncopatedKicks,
            snareMain,
            snareGhosts,
            hatPockets,
            fillAnchors,
            bassWalk,
            bassProgression,
            colors: {
                bass: getPaletteColor('bass'),
                kick: getPaletteColor('kick'),
                snare: getPaletteColor('snare'),
                hat: getPaletteColor('hat')
            }
        };
    };

    const createVoiceProfiles = () => {
        const profiles = {
            kick: {
                main: { velocity: 0.95, filter: [100, 400], decay: 0.3 },
                soft: { velocity: 0.6, filter: [200, 600], decay: 0.2 }
            },
            snare: {
                main: { velocity: 0.9, filter: [1000, 3000], pitch: 0 },
                ghost: { velocity: 0.4, filter: [2000, 5000], pitch: 2 }
            },
            hat: {
                closed: { velocity: 0.5, filter: [8000, 15000], decay: 0.05, pan: -0.2 },
                open: { velocity: 0.7, filter: [6000, 12000], decay: 0.3, pan: 0.2 },
                pedal: { velocity: 0.4, filter: [10000, 18000], decay: 0.02, pan: 0 }
            },
            bass: {
                sub: { velocity: 0.8, filter: [80, 200], wave: 'sine' },
                pluck: { velocity: 0.7, filter: [300, 800], wave: 'triangle' }
            }
        };
        return profiles;
    };

    const buildBreakbeatGroove = (densityScale = 1) => {
        const variationAmount = getVariationAmount();
        const randomizeGlyphPatch = typeof randomizeGlyphPatchRef === 'function' ? randomizeGlyphPatchRef() : null;
        clearSoundGlyphs();
        capGlyphPool();
        const total = Math.max(1, loop.totalSteps);
        const beatLength = Math.max(1, getStepsPerBeatForBar(0));
        const beatsPerBar = Math.max(1, loop.beatsPerBar || 4);
        const baseGlyphBudget = 120;
        let glyphBudget = Math.max(48, Math.round(baseGlyphBudget * Math.max(0.2, Math.min(1, densityScale))));
        const targetGroupSize = Math.max(32, Math.round(glyphBudget * Math.max(0.2, Math.min(1, densityScale))));
        const existingSoundGlyphs = loop.glyphs.filter(g => g.kind === 'sound');
        const mutateTarget = Math.min(existingSoundGlyphs.length, Math.max(0, Math.round(targetGroupSize * 0.35)));
        const glyphsToMutate = shuffleArray(existingSoundGlyphs).slice(0, mutateTarget);
        glyphsToMutate.forEach(glyph => {
            if (randomizeGlyphPatch) {
                randomizeGlyphPatch(glyph);
            }
            glyph.stepIndex = wrapStepIndex(Math.floor(Math.random() * total));
            glyph.visual.x = playView.getVisualXFromStep(glyph.stepIndex);
            glyph.visual.y = -150 + Math.random() * 300;
            assignGlyphLifespan(glyph);
        });
        const newGlyphBudget = Math.max(16, targetGroupSize - mutateTarget);
        glyphBudget = newGlyphBudget;
        const beatsCount = Math.max(1, loop.beats);
        const perBeatBudget = Math.max(1, Math.floor(glyphBudget / beatsCount));
        const beatBudgets = Array.from({ length: beatsCount }, () => perBeatBudget);
        let spentGlyphs = 0;
        const spendGlyph = (step) => {
            if (spentGlyphs >= glyphBudget) return false;
            const beatIndex = getBeatIndexForStep(step);
            for (let offset = 0; offset < beatsCount; offset++) {
                const idx = (beatIndex + offset) % beatsCount;
                if (beatBudgets[idx] > 0) {
                    beatBudgets[idx]--;
                    spentGlyphs++;
                    return true;
                }
            }
            return false;
        };
        const config = createRandomPatchConfig();
        const drumConfig = DEFAULT_SOUND_CONFIG.drums;
        const bassConfig = DEFAULT_SOUND_CONFIG.bass;
        const voices = createVoiceProfiles();
        const bassMeta = config.bassProgression?.meta || {};
        const barSteps = getBarSteps();
        const totalBars = Math.max(1, barSteps.length);
        const barCountForLimit = totalBars;
        const notesPerBarRange = bassMeta.notesPerBar || [2, 4];
        const rawBassLimit = randInt(
            notesPerBarRange[0] * barCountForLimit,
            notesPerBarRange[1] * barCountForLimit
        );
        const bassLimit = Math.max(0, Math.min(MAX_BASS_GLYPHS, rawBassLimit));
        let bassCount = 0;
        const bassRhythmSlots = bassMeta.rhythmSlots || {};
        const bassAccentSlots = (bassRhythmSlots.accent || bassRhythmSlots.strong || [1, 3, 6, 9, 11, 14])
            .filter(slot => !(bassRhythmSlots.avoidHeavy || []).includes(slot));
        const bassSupportSlots = (bassRhythmSlots.support || bassRhythmSlots.syncopated || [2, 5, 7, 10, 13, 15])
            .filter(slot => !(bassRhythmSlots.avoidHeavy || []).includes(slot));
        const bassGhostSlots = bassRhythmSlots.ghost || [];
        const mapBassSlotToStep = (slot, barIndex = 0) => {
            const clampedSlot = Math.max(0, Math.min(15, slot));
            const stepsInBar = barSteps[Math.max(0, barIndex % barSteps.length)] || Math.max(1, barSteps[0] || loop.stepsPerBeat * (loop.beatsPerBar || 4));
            const withinBar = Math.round((clampedSlot / 16) * Math.max(0, stepsInBar - 1));
            const barStart = barSteps.slice(0, barIndex).reduce((sum, n) => sum + n, 0);
            return wrapStepIndex(barStart + withinBar);
        };
        const pickBassStep = (role = 'accent') => {
            const barIndex = randInt(0, Math.max(0, totalBars - 1));
            let pool = bassAccentSlots;
            if (role === 'support') pool = bassSupportSlots;
            if (role === 'ghost') pool = bassGhostSlots.length ? bassGhostSlots : bassSupportSlots;
            if (role === 'fill') pool = [...bassAccentSlots, ...bassSupportSlots];
            if (!pool || !pool.length) return randInt(0, total - 1);
            const slot = pool[randInt(0, pool.length - 1)];
            return mapBassSlotToStep(slot, barIndex);
        };
        const progressionStepOffset = Math.max(1, Math.round(beatLength / 2));
        const PROGRESSION_MODES = ['callresponse', 'straight', 'downbeat'];
        const getBassSteps = (entryStep) => {
            const mode = PROGRESSION_MODES[randInt(0, PROGRESSION_MODES.length - 1)];
            const steps = [];
            const primary = wrapStepIndex(entryStep);
            switch (mode) {
                case 'downbeat': {
                    const down = wrapStepIndex(Math.floor(primary / beatLength) * beatLength);
                    steps.push(down);
                    break;
                }
                case 'callresponse': {
                    steps.push(primary);
                    steps.push(wrapStepIndex(primary + progressionStepOffset));
                    break;
                }
                default:
                    steps.push(primary);
            }
            return Array.from(new Set(steps));
        };

        const spawnLayeredHit = (templateName, baseStep, config = {}, shifts = [0]) => {
            shifts.forEach(shift => {
                const target = wrapStepIndex(baseStep + shift);
                spawnBreakbeatGlyph(templateName, target, config);
            });
        };

        config.accentKicks.forEach(step => {
            const profile = voices.kick.main;
            if (!spendGlyph(step)) return;
            const kickDecay = 0.2 + Math.random() * 0.3;
            const kickLength = kickDecay + 0.05;
            spawnBreakbeatGlyph('kick', step, {
                velocity: profile.velocity,
                filterFrequencyRange: [40, 80],
                color: config.colors.kick,
                waveform: 'sine',
                filterType: 'lowpass',
                filterQ: 0.7,
                envelope: {
                    attack: 0.001,
                    decay: kickDecay,
                    sustain: 0,
                    release: 0.05
                },
                pan: 0,
                detune: 0,
                _kickLength: kickLength,
                _isSidechain: true,
                layers: [{
                    name: 'sub',
                    waveform: 'sine',
                    envelope: { attack: 0.001, decay: kickDecay, sustain: 0, release: 0.05, gain: 0.9 }
                }, {
                    name: 'transient',
                    type: 'noise',
                    envelope: { attack: 0.001, decay: 0.02, sustain: 0, release: 0.01, gain: 0.3 },
                    filterType: 'highpass',
                    filterFrequency: 200
                }]
            });
        });

        config.syncopatedKicks.forEach(step => {
            const profile = voices.kick.soft;
            if (!spendGlyph(step)) return;
            const kickDecay = 0.15 + Math.random() * 0.15;
            const kickLength = kickDecay + 0.04;
            spawnBreakbeatGlyph('kick', step, {
                velocity: profile.velocity * 0.8,
                filterFrequencyRange: [40, 80],
                color: config.colors.kick,
                waveform: 'sine',
                filterType: 'lowpass',
                filterQ: 0.7,
                envelope: {
                    attack: 0.001,
                    decay: kickDecay,
                    sustain: 0,
                    release: 0.04
                },
                pan: 0,
                detune: 0,
                _kickLength: kickLength,
                _isSidechain: true,
                layers: [{
                    name: 'sub',
                    waveform: 'sine',
                    envelope: { attack: 0.001, decay: kickDecay, sustain: 0, release: 0.04, gain: 0.7 }
                }, {
                    name: 'transient',
                    type: 'noise',
                    envelope: { attack: 0.001, decay: 0.015, sustain: 0, release: 0.008, gain: 0.2 },
                    filterType: 'highpass',
                    filterFrequency: 200
                }]
            });
        });

        const snareFilterTypes = ['lowpass', 'highpass', 'bandpass'];
        const snareFilterType = snareFilterTypes[randInt(0, snareFilterTypes.length - 1)];
        const [snareMinVel, snareMaxVel] = drumConfig.snareVelocityRange;


        config.snareMain.forEach(step => {
            const profile = voices.snare.main;
            const baseVelocity = snareMinVel + Math.random() * (snareMaxVel - snareMinVel);
            const panVariation = variationAmount * 0.6;
            const randomPan = (Math.random() - 0.5) * panVariation;
            const qVariation = variationAmount * 4.5;
            const randomQ = 0.5 + Math.random() * qVariation;
            if (!spendGlyph(step)) return;
            spawnBreakbeatGlyph('snare', step, {
                velocity: baseVelocity,
                filterFrequencyRange: profile.filter,
                pan: randomPan,
                color: config.colors.snare,
                filterType: snareFilterType,
                filterQ: randomQ,
                envelope: {
                    decay: 0.1 + Math.random() * (variationAmount * 0.4),
                    release: 0.1 + Math.random() * (variationAmount * 0.3)
                }
            });
            spawnLayeredHit('hat', step, {
                velocity: 0.45 + Math.random() * 0.15,
                lengthSteps: 1,
                pan: (Math.random() - 0.5) * 0.6,
                filterType: 'highpass',
                filterQ: 2 + Math.random() * 3,
                envelope: { decay: 0.02 + Math.random() * 0.03, release: 0.02 }
            }, [-2, 2]);
        });

        const ghostCount = Math.max(1, Math.round(drumConfig.ghostNoteChance * config.snareGhosts.length));
        const reducedGhosts = config.snareGhosts.slice(0, ghostCount);
        reducedGhosts.forEach(step => {
            const profile = voices.snare.ghost;
            const filterTypes = ['lowpass', 'highpass', 'bandpass'];
            const randomFilterType = filterTypes[randInt(0, filterTypes.length - 1)];
            const randomQ = 0.5 + Math.random() * 3.0;
            const randomPan = (Math.random() - 0.5) * 0.8;
            if (!spendGlyph(step)) return;
            spawnBreakbeatGlyph('snare', step, {
                velocity: profile.velocity,
                filterFrequencyRange: profile.filter,
                color: config.colors.snare,
                pan: randomPan,
                filterType: randomFilterType,
                filterQ: randomQ,
                envelope: {
                    decay: 0.05 + Math.random() * 0.2
                }
            });
            spawnLayeredHit('hat', step, {
                velocity: 0.4,
                lengthSteps: 1,
                filterType: 'highpass',
                filterQ: 2.5,
                envelope: { decay: 0.015 + Math.random() * 0.01, release: 0.018 }
            }, [-1, 1]);
        });

        const densityModifier = Math.max(0.1, densityScale);
        const closedHatChance = Math.min(0.95, 0.35 + drumConfig.hatDensity * 0.65) * densityModifier;
        const openHatChance = Math.min(0.85, 0.25 + drumConfig.hatDensity * 0.5) * densityModifier;
        const fillChance = Math.min(0.6, 0.25 + drumConfig.ghostNoteChance * 0.6) * densityModifier;
        const closedStepInc = Math.max(2, Math.round(2 / densityModifier));
        const openStepInc = Math.max(4, Math.round(4 / densityModifier));
        const fillStepInc = Math.max(4, Math.round(4 / densityModifier));

        for (let i = 0; i < total; i += closedStepInc) {
            if (Math.random() < closedHatChance) {
                const profile = voices.hat.closed;
                const randomPan = (Math.random() - 0.5) * 0.8;
                const randomDecay = 0.02 + Math.random() * 0.1;
                const filterTypes = ['highpass', 'bandpass', 'notch'];
                const randomFilterType = filterTypes[randInt(0, filterTypes.length - 1)];
                if (!spendGlyph(i)) return;
                spawnBreakbeatGlyph('hat', i, {
                    velocity: profile.velocity + (Math.random() * 0.1),
                    filterFrequencyRange: profile.filter,
                    pan: randomPan,
                    color: config.colors.hat,
                    filterType: randomFilterType,
                    filterQ: 1 + Math.random() * 5,
                    envelope: { decay: randomDecay, release: 0.02 + Math.random() * 0.03 },
                    lengthSteps: 1
                });
            }
        }

        for (let i = 2; i < total; i += openStepInc) {
            if (Math.random() < openHatChance) {
                const profile = voices.hat.open;
                const randomPan = (Math.random() - 0.5) * 0.9;
                const randomDecay = 0.1 + Math.random() * 0.4;
                const filterTypes = ['highpass', 'bandpass', 'peaking'];
                const randomFilterType = filterTypes[randInt(0, filterTypes.length - 1)];
                if (!spendGlyph(i)) return;
                spawnBreakbeatGlyph('hat-open', i, {
                    velocity: profile.velocity,
                    filterFrequencyRange: profile.filter,
                    pan: randomPan,
                    color: config.colors.hat,
                    filterType: randomFilterType,
                    filterQ: 0.5 + Math.random() * 4,
                    envelope: { decay: randomDecay, release: 0.25 + Math.random() * 0.06 },
                    lengthSteps: 2
                });
            }
        }

        config.fillAnchors.forEach(anchor => {
            if (Math.random() >= fillChance) return;
            const fillLength = 2 + randInt(0, 2);
            for (let i = 0; i < fillLength; i++) {
                const profile = voices.hat.pedal;
                const randomPan = (Math.random() - 0.5) * 0.7;
                const randomDecay = 0.01 + Math.random() * 0.08;
                if (!spendGlyph(anchor + i)) return;
                spawnBreakbeatGlyph('hat', anchor + i, {
                    velocity: profile.velocity + (i * 0.05),
                    filterFrequencyRange: profile.filter,
                    pan: randomPan,
                    color: config.colors.hat,
                    filterType: 'highpass',
                    filterQ: 1 + Math.random() * 3,
                    envelope: { decay: randomDecay, release: 0.04 + Math.random() * 0.03 }
                });
            }
        });

        const bassMode = bassConfig;
        const bassWaveform = bassMode.waveforms[randInt(0, bassMode.waveforms.length - 1)];
        const bassFilterType = bassMode.filterTypes[randInt(0, bassMode.filterTypes.length - 1)];
        let bassEnvelope;
        if (bassMode.envelopeStyle === 'tight') {
            bassEnvelope = {
                attack: 0.01 + Math.random() * 0.02,
                decay: 0.1 + Math.random() * 0.2,
                sustain: 0.1 + Math.random() * 0.3,
                release: 0.1 + Math.random() * 0.2
            };
        } else if (bassMode.envelopeStyle === 'loose') {
            bassEnvelope = {
                attack: 0.05 + Math.random() * 0.15,
                decay: 0.3 + Math.random() * 0.4,
                sustain: 0.4 + Math.random() * 0.4,
                release: 0.3 + Math.random() * 0.5
            };
        } else {
            bassEnvelope = {
                attack: 0.01 + Math.random() * 0.1,
                decay: 0.1 + Math.random() * 0.4,
                sustain: Math.random() * 0.6,
                release: 0.1 + Math.random() * 0.5
            };
        }

        const baseDetune = (Math.random() - 0.5) * (bassMode.detuneRange[1] - bassMode.detuneRange[0]);
        const bassQ = bassMode.qRange[0] + Math.random() * (bassMode.qRange[1] - bassMode.qRange[0]);
        const minFreq = 60 + Math.random() * 100;
        const maxFreq = 300 + Math.random() * 500;

        config.bassWalk.forEach(entry => {
            if (bassCount >= bassLimit) return;
            // Use the explicit step from the template-based bassWalk
            const steps = [entry.step];
            steps.forEach(step => {
                if (bassCount >= bassLimit) return;
                if (!spendGlyph(step)) return;
                const entryTranspose = Number.isFinite(entry.transpose) ? entry.transpose : 0;
                const [minVel, maxVel] = bassMode.velocityRange;
                const noteVelocity = minVel + Math.random() * (maxVel - minVel);
                const effectiveVariation = variationAmount * progressionState.multiplier;
                const noteDetune = baseDetune + (Math.random() - 0.5) * 2 * effectiveVariation;
                const notePan = (Math.random() - 0.5) * bassMode.panSpread * effectiveVariation;

                spawnBreakbeatGlyph('bass', step, {
                    velocity: noteVelocity,
                    degree: entry.degree,
                    transpose: entryTranspose,
                    lengthSteps: entry.length,
                    color: config.colors.bass,
                    waveform: bassWaveform,
                    filterType: bassFilterType,
                    filterQ: bassQ,
                    filterFrequencyRange: [minFreq, maxFreq],
                    envelope: bassEnvelope,
                    detune: noteDetune,
                    pan: notePan
                });

                const spawned = loop.glyphs[loop.glyphs.length - 1];
                if (spawned && spawned.type === 'bass') {
                    // Store the per-bar root note on the glyph
                    if (entry.barRootNote) {
                        spawned.noteSettings.barRootNote = entry.barRootNote;
                    }

                    const kickFundamentalMidi = 31;
                    if (spawned.midiNote < kickFundamentalMidi + 12) {
                        spawned.noteSettings.octaveOffset = (spawned.noteSettings.octaveOffset || 0) + 1;
                        hydrateGlyph(spawned);
                        if (Number.isFinite(spawned.midiNote)) {
                            spawned.visual.color = getNoteColor(spawned.midiNote);
                        }
                    }
                }
                bassCount++;
            });
        });

        capBassGlyphs(MAX_BASS_GLYPHS);

        const padChance = 0.5;
        const padCap = 2;
        const harmonyChords = (progressionState.harmonyProgression?.chords || []).map(chord => ({
            degree: chord.degree ?? 0,
            intervals: chord.intervals ?? [0, 2, 4],
            shape: chord.shape || chord.shapeKey || 'triad',
            inversion: chord.inversion ?? 0,
            spread: chord.spread ?? 0,
            startStep: chord.startStep ?? 0,
            lengthSteps: chord.lengthSteps
        }));

        if (Math.random() < padChance) {
            const chordProgressions = [
                [0, 3, 4, 2],
                [0, 5, 3, 4],
                [2, 5, 0, 4],
            ];
            const fallback = chordProgressions[randInt(0, chordProgressions.length - 1)];
            const fallbackChords = fallback.map((degree) => ({
                degree,
                intervals: [0, 2, 4],
                shape: 'triad'
            }));
            const chordPool = harmonyChords.length ? harmonyChords : fallbackChords;
            const padCount = Math.max(1, Math.min(padCap, chordPool.length || padCap));

            for (let i = 0; i < padCount; i++) {
                const chordDef = chordPool[i % chordPool.length];
                const degree = chordDef.degree ?? 0;
                const padStep = Number.isFinite(chordDef.startStep)
                    ? wrapStepIndex(chordDef.startStep)
                    : Math.floor((i / padCount) * total);
                if (!spendGlyph(padStep)) continue;

                const padLengthBase = Math.max(1, Math.floor(total / padCount));
                const chordLengthSteps = chordDef.lengthSteps ? Math.max(1, chordDef.lengthSteps) : padLengthBase;
                const isStab = Math.random() < 0.35;
                const padLength = isStab
                    ? randInt(1, Math.max(1, Math.floor(chordLengthSteps * 0.5)))
                    : Math.max(2, chordLengthSteps);
                const releaseTarget = isStab ? 0.15 + Math.random() * 0.2 : 0.6 + Math.random() * 0.8;
                const sustainLevel = isStab ? Math.random() * 0.3 : 0.4 + Math.random() * 0.3;

                const padVelocity = 0.3 + Math.random() * 0.2;
                const padGlyph = spawnBreakbeatGlyph('pad', padStep, {
                    degree: degree,
                    lengthSteps: padLength,
                    velocity: padVelocity,
                    color: config.colors.bass,
                    waveform: 'sine',
                    filterType: 'lowpass',
                    filterFrequencyRange: [200, 800],
                    filterQ: 0.5 + Math.random() * 1.5,
                    envelope: {
                        attack: Math.max(0.05, 0.15 + Math.random() * 0.25 - (isStab ? 0.05 : 0)),
                        decay: 0.25 + Math.random() * 0.35,
                        sustain: Math.min(0.6, sustainLevel),
                        release: Math.max(0.1, releaseTarget * 0.7)
                    },
                    pan: (Math.random() - 0.5) * 0.3,
                    detune: (Math.random() - 0.5) * 1.2,
                    fx: {
                        reverbSend: 0.35,
                        delaySend: 0.15,
                        distortionSend: 0.08
                    }
                });
                if (padGlyph) {
                    padGlyph.chord = {
                        degree,
                        intervals: chordDef.intervals || [0, 2, 4],
                        shape: chordDef.shape || 'triad',
                        inversion: chordDef.inversion ?? 0,
                        spread: chordDef.spread ?? 0
                    };
                    applyScaleToGlyph(padGlyph, scaleState);
                    if (Number.isFinite(padGlyph.midiNote)) {
                        padGlyph.visual.color = getNoteColor(padGlyph.midiNote);
                    }
                }

                if (Math.random() < 0.4) {
                    const stutterCount = randInt(1, 3);
                    for (let s = 0; s < stutterCount; s++) {
                        const offset = randInt(1, Math.max(2, Math.floor(padLengthBase * 0.25)));
                        const stabStep = wrapStepIndex(padStep + offset);
                        if (!spendGlyph(stabStep)) continue;
                        const stabGlyph = spawnBreakbeatGlyph('pad', stabStep, {
                            degree,
                            lengthSteps: 1,
                            velocity: 0.22 + Math.random() * 0.2,
                            color: config.colors.bass,
                            waveform: Math.random() < 0.5 ? 'triangle' : 'square',
                            envelope: {
                                attack: 0.02,
                                decay: 0.05 + Math.random() * 0.05,
                                sustain: 0,
                                release: 0.04 + Math.random() * 0.06
                            },
                            pan: (Math.random() - 0.5) * 0.5,
                            detune: (Math.random() - 0.5) * 4
                        });
                        if (stabGlyph && padGlyph?.chord) {
                            stabGlyph.chord = { ...padGlyph.chord };
                            applyScaleToGlyph(stabGlyph, scaleState);
                            if (Number.isFinite(stabGlyph.midiNote)) {
                                stabGlyph.visual.color = getNoteColor(stabGlyph.midiNote);
                            }
                        }
                    }
                }

                verboseLog.info(`Pad: Added chord ${degree} at step ${padStep}`);
            }
        }

        const melodyChance = 0.4;

        if (Math.random() < melodyChance) {
            const patterns = ['arpeggio', 'scaleRun', 'callResponse'];
            const pattern = patterns[randInt(0, patterns.length - 1)];
            const melodicDegrees = [0, 2, 4, 5, 7];
            const noteCount = randInt(4, 10);
            const velocityBase = 0.45;

            if (pattern === 'arpeggio') {
                for (let i = 0; i < noteCount; i++) {
                    if (bassCount >= bassLimit) break;
                    const degreeIndex = i % 3;
                    const degree = melodicDegrees[degreeIndex * 2];
                    const step = Math.floor((i / noteCount) * total);
                    if (!spendGlyph(step)) continue;
                    const spawned = spawnBreakbeatGlyph('bass', step, {
                        degree: degree,
                        lengthSteps: 1,
                        velocity: velocityBase + Math.random() * 0.2,
                        color: '#ffccff',
                        waveform: Math.random() < 0.5 ? 'triangle' : 'square',
                        filterType: 'lowpass',
                        filterFrequencyRange: [800, 2000],
                        filterQ: 1.5 + Math.random() * 2,
                        envelope: {
                            attack: 0.01,
                            decay: 0.15 + Math.random() * 0.1,
                            sustain: 0.2,
                            release: 0.15 + Math.random() * 0.1
                        },
                        pan: (Math.random() - 0.5) * 0.6,
                        detune: (Math.random() - 0.5) * 5,
                        octaveOffset: 1
                    });
                    if (spawned) {
                        bassCount++;
                    }
                }
                verboseLog.info(`Melody: Arpeggio pattern with ${noteCount} notes`);

            } else if (pattern === 'scaleRun') {
                const ascending = Math.random() < 0.5;
                for (let i = 0; i < noteCount; i++) {
                    if (bassCount >= bassLimit) break;
                    const degreeIndex = ascending ? i % melodicDegrees.length : (melodicDegrees.length - 1 - (i % melodicDegrees.length));
                    const degree = melodicDegrees[degreeIndex];
                    const step = Math.floor((i / noteCount) * total);
                    if (!spendGlyph(step)) continue;
                    const spawned = spawnBreakbeatGlyph('bass', step, {
                        degree: degree,
                        lengthSteps: 1,
                        velocity: velocityBase + (i / noteCount) * 0.3,
                        color: '#ffccff',
                        waveform: 'triangle',
                        filterType: 'lowpass',
                        filterFrequencyRange: [1000, 2500],
                        filterQ: 1.0 + Math.random() * 1.5,
                        envelope: {
                            attack: 0.005,
                            decay: 0.1,
                            sustain: 0.1,
                            release: 0.1
                        },
                        pan: (Math.random() - 0.5) * 0.5,
                        detune: (Math.random() - 0.5) * 3,
                        octaveOffset: 1
                    });
                    if (spawned) {
                        bassCount++;
                    }
                }
                verboseLog.info(`Melody: ${ascending ? 'Ascending' : 'Descending'} scale run with ${noteCount} notes`);

            } else {
                const halfCount = Math.floor(noteCount / 2);
                for (let i = 0; i < noteCount; i++) {
                    if (bassCount >= bassLimit) break;
                    const isResponse = i >= halfCount;
                    const degree = melodicDegrees[randInt(0, melodicDegrees.length - 1)];
                    const step = Math.floor((i / noteCount) * total);
                    if (!spendGlyph(step)) continue;
                    const spawned = spawnBreakbeatGlyph('bass', step, {
                        degree: degree,
                        lengthSteps: isResponse ? 2 : 1,
                        velocity: isResponse ? velocityBase + 0.2 : velocityBase,
                        color: '#ffccff',
                        waveform: isResponse ? 'sawtooth' : 'triangle',
                        filterType: 'lowpass',
                        filterFrequencyRange: [800, 1800],
                        filterQ: 1.2 + Math.random() * 1.8,
                        envelope: {
                            attack: isResponse ? 0.02 : 0.005,
                            decay: isResponse ? 0.25 : 0.12,
                            sustain: isResponse ? 0.3 : 0.15,
                            release: isResponse ? 0.2 : 0.1
                        },
                        pan: isResponse ? 0.3 : -0.3,
                        detune: (Math.random() - 0.5) * 4,
                        octaveOffset: 1
                    });
                    if (spawned) {
                        bassCount++;
                    }
                }
                verboseLog.info(`Melody: Call-response pattern with ${noteCount} notes`);
            }
        }
    };

    return {
        createGlyphFromTemplate,
        spawnGlyphFromTemplate,
        spawnGlyphAtStep,
        createGlyphId,
        wrapStepIndex,
        getNoteColor,
        hydrateGlyph,
        placeGlyphAcrossLoop,
        applyGlyphVariation,
        assignGlyphLifespan,
        createRandomPatchConfig,
        createVoiceProfiles,
        buildBreakbeatGroove
    };
}
