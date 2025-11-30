
import { ROOT_NOTES } from '../scales/scaleManager.js';
import { sampleKickFlavor, applyKickFlavorToLayers } from '../glyphs/kick.js';
import { applySnareFlavorToLayers } from '../glyphs/snare.js';
import { applyHatFlavorToLayers } from '../glyphs/hat.js';
import { WAVETABLES } from '../audio/wavetables.js';

export function createRandomizer(ctx) {
    // Index:
    // 1) Helpers (capture, transitions, shuffle)
    // 2) FX randomization
    // 3) Glyph patch randomization (kick/snare/hat/other)
    // 4) Patch mutation + scheduling + global randomize
    // Note: buildBreakbeatGroove and createRandomPatchConfig remain in main.js and are passed in via ctx.
    const {
        loop,
        playView,
        editView,
        macroState,
        scaleState,
        progressionState,
        variationAmountRef,
        getVisibleCanvasSize,
        randInt,
        applyScaleToGlyph,
        getNoteColor,
        wrapStepIndex,
        buildBreakbeatGroove,
        createRandomPatchConfig,
        refreshScale,
        clearSoundGlyphs,
        resetFxGlyphs,
        capGlyphPool,
        removeNonBassGlyphs,
        assignGlyphLifespan,
        repositionGlyph,
        isBassOnlyModeRef
    } = ctx;

    const patchFadeDurationMs = 3600;
    let pendingPatchBuildTimeout = null;

    const getVariationAmount = () => {
        const val = typeof variationAmountRef === 'function' ? variationAmountRef() : 0.5;
        return Math.max(0, Math.min(1, val));
    };

    const getTransitionDuration = () => {
        const secondsPerBeat = loop.secondsPerBeat || 0.5;
        return Math.max(0.6, Math.min(4.2, secondsPerBeat * 2.8));
    };
    const getTransitionDelay = (duration) => Math.min(duration * 0.5, Math.random() * duration);

    const captureLayerSnapshot = (layers) => {
        try {
            return JSON.parse(JSON.stringify(layers));
        } catch (err) {
            return layers ? layers.slice() : [];
        }
    };

    const randomizeFxSettings = (glyph) => {
        if (!glyph || glyph.kind !== 'fx') return;
        const { width, height } = getVisibleCanvasSize();
        glyph.visual.x = width * 0.15 + Math.random() * width * 0.7;
        glyph.visual.y = height * 0.15 + Math.random() * height * 0.7;
        glyph.visual.z = -100 + Math.random() * 200;
        glyph.visual.radius = 50 + Math.random() * 120;
        glyph.amount = Math.random();
        glyph.maxWet = glyph.amount;
        glyph.decay = 1 + Math.random() * 2.5;
        glyph.modRate = 0.05 + Math.random() * 0.6;
        glyph.modDepth = Math.min(1, 0.2 + Math.random() * 0.8);
        if (glyph.type === 'delay') {
            glyph.delayTime = 0.1 + Math.random() * 0.7;
            glyph.delayFeedback = 0.2 + Math.random() * 0.7;
        }
        if (glyph.type === 'distortion') {
            glyph.distortionDrive = 0.5 + Math.random() * 3;
        }
        const randomNotes = [36, 40, 43, 47, 50, 53];
        glyph.midiNote = randomNotes[randInt(0, randomNotes.length - 1)];
        playView.updateGlyphVisual(glyph);
        if (playView.selectedGlyph === glyph) {
            editView.setGlyph(glyph);
        }
        return glyph;
    };

    const randomizeGlyphPatch = (glyph) => {
        if (!glyph) return;
        if (glyph.kind === 'fx') return randomizeFxSettings(glyph);
        if (glyph.kind !== 'sound') return;

        const oldLayersSnapshot = captureLayerSnapshot(glyph.layers);
        const standardWaveforms = ['sine', 'triangle', 'sawtooth', 'square'];
        const wavetableKeys = Object.keys(WAVETABLES);
        const waveformPool = [...standardWaveforms, ...wavetableKeys];

        const baseFilterTypes = ['lowpass', 'bandpass', 'peaking', 'notch'];
        const macroWeight = macroState?.weight ?? 0.5;
        const macroSmear = macroState?.smear ?? 0.3;
        const macroAir = macroState?.air ?? 0.6;
        const macroChaos = macroState?.chaos ?? 0.2;

        if (glyph.type === 'kick') {
            const storedBase = glyph.noteSettings.baseDegree ?? glyph.noteSettings.degree ?? 0;
            const baseDegree = storedBase;
            glyph.noteSettings.baseDegree = baseDegree;
            glyph.noteSettings.degree = baseDegree + randInt(-1, 1);
            const classicBias = (Math.random() + Math.random()) / 2;
            const jitter = (Math.random() - 0.5) * 0.25;
            glyph.kickFlavor = Math.max(0, Math.min(1, classicBias + jitter));
            glyph.layers.forEach(layer => {
                if (layer.sourceType === 'sample' && layer.sampleConfig) {
                    const flavor = glyph.kickFlavor ?? 0.45;
                    const rateBase = 0.9 + (1 - flavor) * 0.2;
                    const rateSpan = 0.25 + flavor * 0.5;
                    layer.sampleConfig.playbackRate = rateBase + Math.random() * rateSpan;
                }
                if (layer.filter) {
                    const kickFilterTypes = ['lowpass', 'bandpass'];
                    layer.filter.type = kickFilterTypes[randInt(0, kickFilterTypes.length - 1)];
                    const baseFilter = sampleKickFlavor(glyph.kickFlavor ?? 0.45, 'filter');
                    const jitterFilter = (Math.random() - 0.5) * 60;
                    layer.filter.frequency = Math.max(120, baseFilter + jitterFilter);
                }
            });
            applyKickFlavorToLayers(glyph, glyph.kickFlavor);
        } else if (glyph.type === 'snare' || glyph.type === 'hat') {
            glyph.layers.forEach(layer => {
                if (layer.sourceType === 'sample' && layer.sampleConfig) {
                    const rateChoice = Math.random();
                    if (rateChoice < 0.4) {
                        layer.sampleConfig.playbackRate = 0.8 + Math.random() * 4.2;
                    } else if (rateChoice < 0.7) {
                        layer.sampleConfig.playbackRate = 5 + Math.random() * 20;
                    } else if (rateChoice < 0.85) {
                        layer.sampleConfig.playbackRate = 25 + Math.random() * 75;
                    } else {
                        layer.sampleConfig.playbackRate = 0.25 + Math.random() * 0.55;
                    }
                }
                if (layer.filter) {
                    if (glyph.type === 'snare') {
                        const favor = (glyph.snareFlavor ?? 0.5);
                        const roll = Math.random();
                        if (favor < 0.25) {
                            layer.filter.type = roll < 0.6 ? 'highpass' : 'bandpass';
                        } else if (favor < 0.5) {
                            layer.filter.type = roll < 0.4 ? 'highpass' : (roll < 0.8 ? 'bandpass' : 'lowpass');
                        } else if (favor < 0.75) {
                            layer.filter.type = roll < 0.2 ? 'highpass' : (roll < 0.7 ? 'bandpass' : 'lowpass');
                        } else {
                            layer.filter.type = roll < 0.15 ? 'highpass' : (roll < 0.45 ? 'bandpass' : 'lowpass');
                        }
                        layer.filter.frequency = 800 + Math.random() * 4200;
                        layer.filter.Q = 0.5 + Math.random() * 4;
                        const classicBias = (Math.random() + Math.random()) / 2;
                        const jitter = (Math.random() - 0.5) * 0.2;
                        glyph.snareFlavor = Math.max(0, Math.min(1, classicBias + jitter));
                        applySnareFlavorToLayers(glyph, glyph.snareFlavor);
                    } else {
                        const favor = glyph.hatFlavor ?? 0.5;
                        const roll = Math.random();
                        if (favor < 0.25) {
                            layer.filter.type = roll < 0.75 ? 'highpass' : 'bandpass';
                        } else if (favor < 0.55) {
                            layer.filter.type = roll < 0.35 ? 'highpass' : (roll < 0.85 ? 'bandpass' : 'lowpass');
                        } else {
                            layer.filter.type = roll < 0.25 ? 'highpass' : (roll < 0.65 ? 'bandpass' : 'lowpass');
                        }
                        layer.filter.frequency = 5000 + Math.random() * 10000;
                        layer.filter.Q = 0.5 + Math.random() * 5;
                        const classicBias = (Math.random() + Math.random()) / 2;
                        const jitter = (Math.random() - 0.5) * 0.25;
                        glyph.hatFlavor = Math.max(0, Math.min(1, classicBias + jitter));
                        applyHatFlavorToLayers(glyph, glyph.hatFlavor, glyph.hatVariant);
                    }
                }
            });
        } else {
            glyph.velocity = Math.max(0.2, Math.min(1, 0.3 + Math.random() * 0.7));

            glyph.layers.forEach(layer => {
                if (layer.sourceType === 'osc') {
                    const chosenWave = waveformPool[randInt(0, waveformPool.length - 1)];
                    if (WAVETABLES[chosenWave]) {
                        layer.oscConfig.wavetable = chosenWave;
                        // layer.oscConfig.waveform = 'sine'; // Fallback?
                    } else {
                        layer.oscConfig.waveform = chosenWave;
                        layer.oscConfig.wavetable = null;
                    }
                    layer.oscConfig.detune = (Math.random() - 0.5) * macroChaos * 40;
                } else if (layer.sourceType === 'sample' && layer.sampleConfig) {
                    const minRate = Math.max(0.8, 0.85 + macroAir * 0.1);
                    const maxRate = 1.05 + macroWeight * 0.2;
                    layer.sampleConfig.playbackRate = Math.min(maxRate, Math.max(minRate, minRate + Math.random() * (maxRate - minRate)));
                }

                if (layer.filter) {
                    const choices = baseFilterTypes;
                    layer.filter.type = choices[randInt(0, choices.length - 1)];
                    const baseFreq = 200;
                    const span = 4000 + macroWeight * 9000;
                    layer.filter.frequency = Math.min(20000, baseFreq + Math.random() * span);
                    layer.filter.Q = 0.8 + Math.random() * (macroWeight * 7);
                }

                if (layer.lfo && Math.random() < 0.4) {
                    layer.lfo.enabled = true;
                    const musicalRates = [0.0625, 0.125, 0.25, 0.5, 1, 2, 4];
                    layer.lfo.rate = musicalRates[randInt(0, musicalRates.length - 1)];
                    layer.lfo.depth = 0.3 + Math.random() * 0.6;
                    const lfoShapes = ['sine', 'square', 'saw', 'triangle', 'exponential'];
                    const shapeWeights = [0.3, 0.2, 0.2, 0.15, 0.15];
                    const rand = Math.random();
                    let cumulative = 0;
                    for (let i = 0; i < lfoShapes.length; i++) {
                        cumulative += shapeWeights[i];
                        if (rand < cumulative) {
                            layer.lfo.shape = lfoShapes[i];
                            break;
                        }
                    }
                    const targets = ['filter', 'Q', 'both'];
                    layer.lfo.target = targets[randInt(0, targets.length - 1)];
                    layer.lfo.phase = Math.random();
                }
            });
        }

        applyScaleToGlyph(glyph, scaleState);

        if (Number.isFinite(glyph.midiNote)) {
            glyph.visual.color = getNoteColor(glyph.midiNote);
        }

        glyph._visualPulse = 1.0;
        playView.updateGlyphVisual(glyph);

        if (playView.selectedGlyph === glyph) {
            editView.setGlyph(glyph);
        }

        const transitionDuration = getTransitionDuration();
        const transitionDelay = getTransitionDelay(transitionDuration);
        const newLayersSnapshot = captureLayerSnapshot(glyph.layers);
        glyph._transition = {
            startTime: Date.now(),
            duration: transitionDuration,
            delay: transitionDelay,
            oldLayers: oldLayersSnapshot,
            newLayers: newLayersSnapshot
        };
    };

    const mutateExistingGlyphPatches = (opts = {}) => {
        const soundGlyphs = loop.glyphs.filter(g => g.kind === 'sound');
        if (!soundGlyphs.length) {
            buildBreakbeatGroove();
            refreshScale();
            resetFxGlyphs();
            return;
        }

        const variationAmt = getVariationAmount();
        const baseRatio = (progressionState.enabled ? 0.45 : 0.25) + variationAmt * 0.25;
        const bonusRatio = Math.max(0, Math.min(0.4, opts.bonusRatio || 0));
        const ratio = Math.min(0.9, baseRatio + bonusRatio);
        const targetCount = Math.max(1, Math.round(soundGlyphs.length * ratio));
        const selectedGlyphs = shuffleArray(soundGlyphs).slice(0, targetCount);

        selectedGlyphs.forEach(glyph => {
            randomizeGlyphPatch(glyph);
            if (opts.reposition !== false) {
                repositionGlyph(glyph);
            }
            if (opts.reassignLifespan !== false) {
                assignGlyphLifespan(glyph);
            }
        });
    };

    const scheduleFullPatchBuild = () => {
        if (pendingPatchBuildTimeout) {
            clearTimeout(pendingPatchBuildTimeout);
        }
        pendingPatchBuildTimeout = setTimeout(() => {
            mutateExistingGlyphPatches({ bonusRatio: 0.35, reassignLifespan: false });
            refreshScale();
            resetFxGlyphs();
            if (isBassOnlyModeRef?.value) {
                removeNonBassGlyphs();
            }
            pendingPatchBuildTimeout = null;
        }, patchFadeDurationMs);
    };

    const randomizeFxGlyphs = () => {
        loop.glyphs.forEach(glyph => {
            if (glyph.kind === 'fx') {
                randomizeFxSettings(glyph);
            }
        });
    };

    const assignPatchSamples = () => {
        // Access the assetManager from window (set in main.js)
        const assetManager = typeof window !== 'undefined' ? window.assetManager : null;

        if (!assetManager || !assetManager.isPreloaded) {
            console.warn('AssetManager not ready for sample assignment');
            return;
        }

        // Randomly select one sample per drum type for this patch
        loop.patchSamples.kick = assetManager.getRandomSamplePath('kick');
        loop.patchSamples.snare = assetManager.getRandomSamplePath('snare');
        loop.patchSamples.hat = assetManager.getRandomSamplePath('hat');

        console.log('Patch samples assigned:', loop.patchSamples);

        // Propagate chosen samples to existing drum glyph layers so UI reflects real assets
        const applySamplePathToGlyph = (glyph, samplePath) => {
            if (!glyph || !Array.isArray(glyph.layers)) return;
            glyph.layers.forEach(layer => {
                if (layer.sourceType === 'sample' && layer.sampleConfig) {
                    layer.sampleConfig.sampleName = samplePath;
                }
            });
        };

        loop.glyphs.forEach(glyph => {
            if (!glyph || glyph.kind !== 'sound') return;
            if (glyph.type === 'kick' && loop.patchSamples.kick) {
                applySamplePathToGlyph(glyph, loop.patchSamples.kick);
            } else if (glyph.type === 'snare' && loop.patchSamples.snare) {
                applySamplePathToGlyph(glyph, loop.patchSamples.snare);
            } else if (glyph.type === 'hat' && loop.patchSamples.hat) {
                applySamplePathToGlyph(glyph, loop.patchSamples.hat);
            }
        });
    };

    const randomizeEverything = (opts = {}) => {
        capGlyphPool();

        // NEW: Assign random samples for this patch
        assignPatchSamples();

        const progressiveFade = progressionState.enabled && !opts.instant;
        const fadeDurationMs = progressiveFade ? Math.max(patchFadeDurationMs, 2200) : 0;
        if (fadeDurationMs > 0) {
            loop.glyphs.forEach(glyph => {
                if (glyph.kind === 'sound') {
                    playView.fadeOutGlyph(glyph, fadeDurationMs);
                }
            });
        }

        playView.clearSelection?.();
        editView.setGlyph(null);

        if (opts.forceRebuild) {
            const targetScale = progressionState.enabled ? 0.35 : 0.25;
            clearSoundGlyphs();
            buildBreakbeatGroove(targetScale);
        } else {
            const intensityBonus = progressionState.enabled ? 0.35 : 0.15;
            mutateExistingGlyphPatches({ bonusRatio: intensityBonus });
        }

        const rootNotes = ROOT_NOTES;
        const shouldChangeRoot = !progressionState.enabled || progressionState.rootCounter >= 4;
        if (shouldChangeRoot) {
            const randomRoot = rootNotes[randInt(0, rootNotes.length - 1)];
            scaleState.rootNote = randomRoot;
            progressionState.rootCounter = 0;
        } else if (progressionState.enabled) {
            progressionState.rootCounter++;
        }

        refreshScale();
        resetFxGlyphs();
        if (isBassOnlyModeRef?.value) {
            removeNonBassGlyphs();
        }

        if (progressionState.enabled && !opts.instant) {
            scheduleFullPatchBuild();
        }
        randomizeFxGlyphs();
    };

    const shuffleArray = (array) => {
        const copy = array.slice();
        for (let i = copy.length - 1; i > 0; i--) {
            const j = randInt(0, i);
            [copy[i], copy[j]] = [copy[j], copy[i]];
        }
        return copy;
    };

    return {
        randomizeFxSettings,
        randomizeGlyphPatch,
        mutateExistingGlyphPatches,
        scheduleFullPatchBuild,
        randomizeFxGlyphs,
        randomizeEverything,
        buildBreakbeatGroove,
        createRandomPatchConfig,
        assignPatchSamples  // NEW: Export for external use
    };
}
