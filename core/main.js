import * as AudioEngine from '../audio/audioEngine.js';
import { PlayView } from '../visuals/playView.js';
import { EditView } from '../visuals/editView.js';
import { Glyph, Loop } from './dataModel.js';
import { Scheduler, createStepProcessor } from '../audio/scheduler.js';
import { FxField } from '../effects/fxField.js';
import { AssetManager } from '../assets/assetManager.js';
import { MacroState } from '../audio/macroState.js';
import { MacroAutomator } from '../audio/macroAutomator.js';
import { ROOT_NOTES, SCALE_PRESETS, getScaleOptions, getScaleIntervals, applyScaleToGlyph, applyScaleToLoop, getRootMidi } from '../scales/scaleManager.js';
import { applySnareFlavorToLayers } from '../glyphs/snare.js';
import { applyHatFlavorToLayers } from '../glyphs/hat.js';
import { sampleKickFlavor, applyKickFlavorToLayers } from '../glyphs/kick.js';
import { initUiBindings } from '../ui/uiBindings.js';
import { RANDOMIZER_CONFIG } from '../randomizer/randomizerConfig.js';
import { createRandomizer } from '../randomizer/randomizer.js';
import { createFxManager } from '../effects/fxManager.js';
import { createGlyphLifecycle } from '../lifecycle/glyphLifecycle.js';
import { createTimelineController } from '../timeline/timelineController.js';
import { randInt } from '../utils/randomUtils.js';
import {
    computeGrooveOffset,
    cycleGlyphLifespans,
    advanceProgression
} from '../progression/progressions.js';
import { createGrooveBuilder } from '../grooves/grooveBuilder.js';

const BPM_MIN = 20;
const BPM_MAX = 10000;
const canvasPadding = 100;
const DEFAULT_BEATS_PER_BAR = 4;
const DEFAULT_BARS = 4;


const verboseLoggingEnabled = false;
const verboseLog = {
    info: (...args) => {
        if (verboseLoggingEnabled) {
            console.log(...args);
        }
    },
    debug: (...args) => {
        if (verboseLoggingEnabled) {
            console.debug(...args);
        }
    }
};

// Variation amount (0.0 = no variation, 1.0 = maximum variation per mode)
// This controls how much randomness is applied within the mode's constraints
let variationAmount = 0.5; // Default 50%

// Progression Mode - Musical evolution over 16 loops
const progressionState = {
    enabled: false,
    loopCount: 0,
    stage: 1, // 1-4 (Establish, Vary, Change, Build)
    multiplier: 1.0, // Scales variationAmount based on stage
    cycleLength: 16, // 8, 16, or 32 loops per cycle
    rootCounter: 4
};

document.addEventListener('DOMContentLoaded', () => {
    const btnTestSound = document.getElementById('btn-test-sound');
    const btnAddGlyph = document.getElementById('btn-add-glyph');
    const btnBassOnly = document.getElementById('btn-bass-only');
    const glyphMenu = document.getElementById('glyph-menu');

    const macroState = new MacroState();

    const scaleState = {
        rootNote: 'C',
        rootOctave: 3,
        scaleName: 'major'
    };
    const scaleRootSelect = document.getElementById('scale-root');
    const scaleOctaveSelect = document.getElementById('scale-octave');
    const scaleTypeSelect = document.getElementById('scale-type');

    let assignPatchSamples = null; // Exposed for initialization

    const populateScaleSelectors = () => {
        if (scaleRootSelect && scaleRootSelect.children.length === 0) {
            ROOT_NOTES.forEach(note => {
                const option = document.createElement('option');
                option.value = note;
                option.textContent = note;
                scaleRootSelect.appendChild(option);
            });
        }

        if (scaleOctaveSelect && scaleOctaveSelect.children.length === 0) {
            const octaves = [1, 2, 3, 4, 5];
            octaves.forEach(octave => {
                const option = document.createElement('option');
                option.value = octave;
                option.textContent = octave;
                scaleOctaveSelect.appendChild(option);
            });
        }

        if (scaleTypeSelect && scaleTypeSelect.children.length === 0) {
            getScaleOptions().forEach(optionData => {
                const option = document.createElement('option');
                option.value = optionData.value;
                option.textContent = optionData.label;
                scaleTypeSelect.appendChild(option);
            });
        }

        if (scaleRootSelect) scaleRootSelect.value = scaleState.rootNote;
        if (scaleOctaveSelect) scaleOctaveSelect.value = scaleState.rootOctave.toString();
        if (scaleTypeSelect) scaleTypeSelect.value = scaleState.scaleName;
    };

    populateScaleSelectors();

    const playView = new PlayView('play-canvas', AudioEngine, macroState);
    const editView = new EditView('edit-view');
    editView.setScaleState(scaleState);
    editView.setStepSyncHandler((glyph) => playView.syncGlyphStepFromPosition(glyph));

    playView.onGlyphSelected = (glyph) => {
        editView.setGlyph(glyph);
        const btnRandom = document.getElementById('btn-random-patch');
        if (btnRandom) {
            btnRandom.disabled = !glyph;
        }
    };

    playView.onGlyphDuplicate = handleGlyphDuplicate;

    const btnRandomPatch = document.getElementById('btn-random-patch');
    const btnGlobalRandom = document.getElementById('btn-global-random');
    let isBassOnlyMode = false;
    const removeNonBassGlyphs = () => {
        const toRemove = loop.glyphs.filter(glyph => glyph.kind === 'sound' && glyph.type !== 'bass');
        toRemove.forEach(glyph => {
            const index = loop.glyphs.indexOf(glyph);
            if (index > -1) {
                loop.glyphs.splice(index, 1);
            }
            playView.removeGlyph(glyph);
        });
        return toRemove.length;
    };

    const loop = new Loop(120, DEFAULT_BARS * DEFAULT_BEATS_PER_BAR, 1, DEFAULT_BEATS_PER_BAR);
    playView.setLoop(loop);
    playView.scaleState = scaleState;
    const macroAutomator = new MacroAutomator(macroState, loop);
    let scheduler = null;
    let assetManager = null;
    let swingAmount = 0;
    const getLoopBars = () => Math.max(1, loop.barStepCounts?.length || loop.barBeats?.length || loop.bars || Math.round(loop.beats / Math.max(1, loop.beatsPerBar || DEFAULT_BEATS_PER_BAR)));
    const loopBeatsInput = document.getElementById('loop-beats');
    const loopBeatsValue = document.getElementById('loop-beats-value');
    const barBeatsContainer = document.getElementById('bar-beats-container');
    const barStepsContainer = document.getElementById('bar-steps-container');
    const loopBpmInput = document.getElementById('loop-bpm');
    const loopBpmNumberInput = document.getElementById('loop-bpm-number');
    const loopSwingInput = document.getElementById('loop-swing');
    const loopSwingValue = document.getElementById('loop-swing-value');
    if (loopBeatsValue) {
        loopBeatsValue.textContent = getLoopBars().toString();
    }
    if (loopBpmNumberInput) {
        loopBpmNumberInput.value = loop.bpm.toString();
    }
    const updateSwingUI = (ratio) => {
        const percent = Math.round((ratio || 0) * 100);
        if (loopSwingValue) {
            loopSwingValue.textContent = `${percent}%`;
        }
    };

    // Variation amount slider
    const variationAmountInput = document.getElementById('variation-amount');
    const variationAmountValue = document.getElementById('variation-amount-value');
    const refreshScale = () => {
        applyScaleToLoop(loop, scaleState);
        if (playView.selectedGlyph) {
            editView.setGlyph(playView.selectedGlyph);
        }
        playView.updateBarOverlays();
    };
    // Progression Mode checkbox
    const progressionModeCheckbox = document.getElementById('progression-mode');
    if (progressionModeCheckbox) {
        progressionModeCheckbox.checked = progressionState.enabled;
    }

    // Progression Speed selector
    const progressionSpeedSelect = document.getElementById('progression-speed');
    if (progressionSpeedSelect) {
        progressionSpeedSelect.value = progressionState.cycleLength.toString();
    }


    const timelineController = createTimelineController({
        loop,
        playView,
        schedulerRef: () => scheduler,
        barBeatsContainer,
        barStepsContainer,
        loopBeatsInput,
        loopBeatsValue,
        loopBpmInput,
        loopBpmNumberInput,
        defaultBeatsPerBar: DEFAULT_BEATS_PER_BAR,
        getLoopBars
    });
    const {
        syncGlyphsToTimeline,
        renderBarBeatInputs,
        renderBarStepInputs,
        snapshotTimeline,
        restoreTimeline,
        setBarSteps,
        setLoopBeats,
        setLoopBpm,
        clampBpm,
        initTimelineUi,
        updateProgressDisplay
    } = timelineController;

    if (playView) {
        playView.onBarSettingsChange = (barIndex, settings = {}) => {
            const { beats, steps, groove, rootNote } = settings;
            if (Number.isFinite(beats)) {
                loop.setBeatsForBar(barIndex, beats);
            }
            if (Number.isFinite(steps)) {
                loop.setStepsForBar(barIndex, steps);
            }
            if (groove) {
                loop.setGrooveForBar(barIndex, groove);
            }
            if (rootNote) {
                loop.setRootNoteForBar(barIndex, rootNote);

                // Update existing bass glyphs in this bar to use the new root
                const barInfo = loop.getBarInfoForStep ? loop.getBarInfoForStep(loop.getBarStartStep(barIndex)) : null;
                if (barInfo) {
                    loop.glyphs.forEach(glyph => {
                        if (glyph.type === 'bass' && Number.isFinite(glyph.stepIndex)) {
                            const glyphBarInfo = loop.getBarInfoForStep(glyph.stepIndex);
                            if (glyphBarInfo && glyphBarInfo.barIndex === barIndex) {
                                // Update the per-bar root note on this glyph
                                glyph.noteSettings.barRootNote = rootNote;
                                // Re-apply the scale to recalculate MIDI note
                                applyScaleToGlyph(glyph, scaleState);
                                // Update visual color
                                if (Number.isFinite(glyph.midiNote)) {
                                    glyph.visual.color = getNoteColor(glyph.midiNote);
                                }
                                playView.updateGlyphVisual(glyph);
                            }
                        }
                    });
                }
            }
            syncGlyphsToTimeline();
            renderBarBeatInputs();
            renderBarStepInputs();
        };
    }

    initTimelineUi({ bpmMin: BPM_MIN, bpmMax: BPM_MAX });

    const getVisibleCanvasSize = () => {
        const width = playView.canvas.width;
        const height = playView.canvas.height;
        return {
            width: Math.max(width, 320),
            height: Math.max(height, 200)
        };
    };

    const glyphLifecycle = createGlyphLifecycle({
        loop,
        playView,
        getVisibleCanvasSize,
        canvasPadding
    });

    const {
        createGlyphId,
        wrapStepIndex,
        assignGlyphLifespan,
        clearSoundGlyphs,
        capGlyphPool,
        removeSoundGlyph,
        removeRandomSoundGlyphs,
        repositionGlyph,
        cloneGlyph
    } = glyphLifecycle;

    const fxManager = createFxManager({
        playView,
        getCanvasCenter: () => {
            if (typeof playView.getCanvasCenter === 'function') {
                return playView.getCanvasCenter();
            }
            return {
                x: (playView.canvas?.width || 0) / 2,
                y: (playView.canvas?.height || 0) / 2
            };
        },
        getVisibleCanvasSize
    });
    const { fxGlyphs, resetFxGlyphs, setRandomizeFxSettings } = fxManager;

    const MAX_SOUND_GLYPHS = RANDOMIZER_CONFIG.maxSoundGlyphs || 256;

    // Map macro knobs to per-glyph musical targets so automation feels intentional
    const applyMacroTargetsByGlyph = (glyph, modulation, macroState) => {
        if (!glyph || glyph.kind !== 'sound') return;
        const weight = macroState?.weight ?? 0;
        const snap = macroState?.snap ?? 0;
        const smear = macroState?.smear ?? 0;
        const chaos = macroState?.chaos ?? 0;
        const air = macroState?.air ?? 0;

        const bumpGain = (amount) => {
            if (!amount) return;
            modulation.gainMult = (modulation.gainMult || 1) * (1 + amount);
        };

        const bumpFilter = (multiplier) => {
            if (!multiplier) return;
            const current = modulation.filterFreqMult || 1;
            const next = current * multiplier;
            modulation.filterFreqMult = Math.max(0.25, Math.min(3, next));
        };

        const addSend = (key, amount) => {
            if (!amount) return;
            const current = modulation[key] ?? 0;
            modulation[key] = Math.max(0, Math.min(1, current + amount));
        };

        switch (glyph.type) {
            case 'kick':
                bumpGain(weight * 0.45);            // Heavier weight = punchier kick
                bumpFilter(1 + snap * 0.12);        // Snap opens a touch for brightness
                addSend('reverbSend', smear * 0.05);
                break;
            case 'snare':
                bumpGain(weight * 0.35);
                bumpFilter(1 + air * 0.8);          // Air brightens snare tone
                addSend('reverbSend', smear * 0.25);
                addSend('delaySend', smear * 0.08);
                break;
            case 'hat':
                bumpFilter(1 + air * 1.1);
                addSend('reverbSend', smear * 0.12);
                addSend('delaySend', smear * 0.1 + chaos * 0.05);
                break;
            case 'bass':
                bumpGain(weight * 0.4);
                bumpFilter(1 + air * 0.35);
                bumpFilter(1 - snap * 0.12);        // Snap tightens bass by lowering cutoff
                addSend('distortionSend', chaos * 0.25);
                addSend('reverbSend', smear * 0.04);
                break;
            case 'pad':
                bumpGain(weight * 0.25);
                bumpFilter(1 + air * 0.7);
                addSend('reverbSend', smear * 0.35 + air * 0.05);
                addSend('delaySend', smear * 0.12);
                break;
            default:
                bumpGain(weight * 0.2);
                bumpFilter(1 + air * 0.4);
                addSend('reverbSend', smear * 0.1);
                addSend('delaySend', smear * 0.05);
        }
    };

    const lerpNumber = (from, to, t, fallback = 0) => {
        const safeFallback = Number.isFinite(fallback) ? fallback : 0;
        const start = Number.isFinite(from) ? from : safeFallback;
        const end = Number.isFinite(to) ? to : start;
        return start + (end - start) * t;
    };

    const buildLayerMap = (layers) => {
        const map = {};
        if (!Array.isArray(layers)) return map;
        layers.forEach(layer => {
            if (layer && layer.id) {
                map[layer.id] = layer;
            }
        });
        return map;
    };

    const blendLayerValues = (layer, fromLayer, toLayer, progress) => {
        if (!layer || !fromLayer || !toLayer) return;
        if (layer.envelope && fromLayer.envelope && toLayer.envelope) {
            ['attack', 'decay', 'sustain', 'release', 'gain'].forEach(key => {
                layer.envelope[key] = lerpNumber(fromLayer.envelope[key], toLayer.envelope[key], progress, layer.envelope[key]);
            });
        }

        if (layer.filter && fromLayer.filter && toLayer.filter) {
            layer.filter.frequency = lerpNumber(fromLayer.filter.frequency, toLayer.filter.frequency, progress, layer.filter.frequency);
            layer.filter.Q = lerpNumber(fromLayer.filter.Q, toLayer.filter.Q, progress, layer.filter.Q);
            if (progress >= 0.8 && toLayer.filter.type) {
                layer.filter.type = toLayer.filter.type;
            }
        }

        if (layer.oscConfig && fromLayer.oscConfig && toLayer.oscConfig) {
            layer.oscConfig.detune = lerpNumber(fromLayer.oscConfig.detune, toLayer.oscConfig.detune, progress, layer.oscConfig.detune);
            if (progress >= 0.8 && toLayer.oscConfig.waveform) {
                layer.oscConfig.waveform = toLayer.oscConfig.waveform;
            }
        }

        if (layer.sampleConfig && fromLayer.sampleConfig && toLayer.sampleConfig) {
            layer.sampleConfig.playbackRate = lerpNumber(
                fromLayer.sampleConfig.playbackRate,
                toLayer.sampleConfig.playbackRate,
                progress,
                layer.sampleConfig.playbackRate
            );
            if (progress >= 0.8 && toLayer.sampleConfig.sampleName) {
                layer.sampleConfig.sampleName = toLayer.sampleConfig.sampleName;
            }
        }

        layer.pan = lerpNumber(fromLayer.pan, toLayer.pan, progress, layer.pan);
        layer.pitchOffset = lerpNumber(fromLayer.pitchOffset, toLayer.pitchOffset, progress, layer.pitchOffset);

        if (progress >= 0.9) {
            if (fromLayer.lfo && toLayer.lfo && layer.lfo) {
                layer.lfo.enabled = toLayer.lfo.enabled;
                layer.lfo.rate = toLayer.lfo.rate;
                layer.lfo.depth = toLayer.lfo.depth;
                layer.lfo.shape = toLayer.lfo.shape;
                layer.lfo.target = toLayer.lfo.target;
                layer.lfo.phase = toLayer.lfo.phase;
            }
        }
    };

    const applyGlyphTransition = (glyph) => {
        const transition = glyph?._transition;
        if (!transition) return;

        const now = Date.now();
        const duration = Math.max(0.1, transition.duration || 2000);
        const delay = Math.max(0, transition.delay || 0);
        const elapsedRaw = Math.max(0, now - transition.startTime);
        if (elapsedRaw < delay) {
            glyph._transitionGlow = 1;
            glyph._transitionProgress = 0;
            return;
        }
        const elapsed = elapsedRaw - delay;
        const progress = Math.min(1, elapsed / duration);

        const fromMap = buildLayerMap(transition.oldLayers);
        const toMap = buildLayerMap(transition.newLayers);

        glyph.layers.forEach((layer, index) => {
            const fromLayer = fromMap[layer.id] || (transition.oldLayers && transition.oldLayers[index]) || layer;
            const toLayer = toMap[layer.id] || (transition.newLayers && transition.newLayers[index]) || layer;
            blendLayerValues(layer, fromLayer, toLayer, progress);
        });

        const glow = Math.max(0, 1 - progress);
        glyph._transitionGlow = glow;
        glyph._transitionProgress = progress;
        glyph._visualPulse = Math.max(glyph._visualPulse || 0, 0.3 + glow * 0.6);

        if (progress >= 1) {
            delete glyph._transition;
            glyph._transitionGlow = 0;
        }
    };

    const GLYPH_TRANSITION_DURATION = 2200;

    const getTransitionDuration = () => {
        const secondsPerBeat = loop.secondsPerBeat || 0.5;
        return Math.max(0.6, Math.min(4.2, secondsPerBeat * 2.8));
    };

    const getTransitionDelay = (duration) => Math.min(duration * 0.5, Math.random() * duration);

    let randomizer;
    let randomizeGlyphPatch;
    let mutateExistingGlyphPatches;
    let scheduleFullPatchBuild;
    let randomizeFxGlyphs;
    let randomizeEverything;
    let randomizeFxSettings;

    const grooveBuilder = createGrooveBuilder({
        loop,
        playView,
        scaleState,
        progressionState,
        variationAmountRef: () => variationAmount,
        randInt,
        getVisibleCanvasSize,
        clearSoundGlyphs,
        capGlyphPool,
        randomizeGlyphPatchRef: () => randomizeGlyphPatch,
        assignGlyphLifespan,
        createGlyphId,
        wrapStepIndex,
        verboseLog
    });

    const {
        createGlyphFromTemplate,
        spawnGlyphFromTemplate,
        spawnGlyphAtStep,
        getNoteColor,
        hydrateGlyph,
        placeGlyphAcrossLoop,
        applyGlyphVariation,
        createRandomPatchConfig,
        buildBreakbeatGroove
    } = grooveBuilder;

    // Instantiate randomizer now that buildBreakbeatGroove and helpers exist
    (() => {
        const randomizerCtx = {
            loop,
            playView,
            editView,
            macroState,
            scaleState,
            progressionState,
            variationAmountRef: () => variationAmount,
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
            isBassOnlyModeRef: { get value() { return isBassOnlyMode; } }
        };

        const randomizer = createRandomizer(randomizerCtx);

        // Assign to outer scope variables
        assignPatchSamples = randomizer.assignPatchSamples;
        randomizeGlyphPatch = randomizer.randomizeGlyphPatch;
        mutateExistingGlyphPatches = randomizer.mutateExistingGlyphPatches;
        scheduleFullPatchBuild = randomizer.scheduleFullPatchBuild;
        randomizeFxGlyphs = randomizer.randomizeFxGlyphs;
        randomizeFxSettings = randomizer.randomizeFxSettings;

        randomizeEverything = (opts = {}) => {
            const snap = snapshotTimeline();
            randomizer.randomizeEverything(opts);
            restoreTimeline(snap);
            if (scaleRootSelect) scaleRootSelect.value = scaleState.rootNote;
            if (scaleTypeSelect) scaleTypeSelect.value = scaleState.scaleName;
        };

        setRandomizeFxSettings(randomizeFxSettings);

        // Expose randomizer functions to UI handlers
        window.randomizeGlyphPatch = randomizeGlyphPatch;
        window.randomizeEverything = randomizeEverything;
    })();

    const processScheduledStep = createStepProcessor({
        loop,
        playView,
        editView,
        macroAutomator,
        macroState,
        progressionState,
        swingAmountRef: () => swingAmount,
        variationAmountRef: () => variationAmount,
        // bassLowpassRef removed
        applyGlyphTransition,
        applyMacroTargetsByGlyph,
        computeGrooveOffset,
        sampleKickFlavor,
        applySnareFlavorToLayers,
        applyKickFlavorToLayers,
        applyHatFlavorToLayers,
        FxField,
        AudioEngine
    });

    buildBreakbeatGroove();
    refreshScale();

    resetFxGlyphs();

    const initializeAudio = async () => {
        try {
            await AudioEngine.init();

            assetManager = new AssetManager(AudioEngine.getContext());
            window.assetManager = assetManager; // Expose for randomizer
            AudioEngine.setAssetManager(assetManager);

            // Build catalog and preload samples
            assetManager.buildSampleCatalog();

            if (btnTestSound) {
                btnTestSound.textContent = 'Loading...';
                btnTestSound.disabled = true;
            }

            // Preload all samples
            await assetManager.preloadAllSamples((loaded, total) => {
                if (btnTestSound) {
                    const percent = Math.round((loaded / total) * 100);
                    btnTestSound.textContent = `Loading ${percent}%`;
                }
            });

            // Assign initial samples for the current patch
            if (assignPatchSamples) {
                assignPatchSamples();
            }

            // Generate fallback buffers just in case
            assetManager.generateTestBuffer('kick_test', 'kick', 0.5);
            assetManager.generateTestBuffer('snare_test', 'snare', 0.3);
            assetManager.generateTestBuffer('hihat_test', 'noise', 0.05);

            btnAddGlyph.disabled = false;

            scheduler = new Scheduler(AudioEngine.getContext(), loop, processScheduledStep, () => {
                // Loop end callback - advance progression if enabled
                advanceProgression({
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
                    maxGlyphs: MAX_SOUND_GLYPHS,
                    removeRandomSoundGlyphs,
                    clearSoundGlyphs,
                    resetFxGlyphs,
                    fxGlyphs
                });
            });

            if (btnTestSound) {
                btnTestSound.textContent = '▶';
                btnTestSound.disabled = false;
                btnTestSound.onclick = () => {
                    if (scheduler.isPlaying) {
                        scheduler.stop();
                        btnTestSound.textContent = '▶';
                    } else {
                        scheduler.start();
                        btnTestSound.textContent = '⏹';
                    }
                };
            }

        } catch (err) {
            console.error('Failed to init audio:', err);
            alert('Audio init failed: ' + err);
        }
    };

    initializeAudio();

    const canvas = document.getElementById('play-canvas');

    const handleRandomPatchClick = () => {
        const selected = playView.selectedGlyphs && playView.selectedGlyphs.size
            ? Array.from(playView.selectedGlyphs)
            : playView.selectedGlyph
                ? [playView.selectedGlyph]
                : [];
        selected.forEach(glyph => randomizeGlyphPatch(glyph));
    };

    const handleGlobalRandomClick = () => {
        randomizeEverything({ instant: true });
    };

    const handleBassOnlyClick = () => {
        if (isBassOnlyMode) return 0;
        const removed = removeNonBassGlyphs();
        isBassOnlyMode = true;
        return removed;
    };

    const handleSwingChange = (rawValue) => {
        const raw = parseInt(rawValue, 10) || 0;
        swingAmount = Math.max(0, Math.min(0.5, raw / 100));
        updateSwingUI(swingAmount);
    };

    const handleVariationChange = (rawValue) => {
        const parsed = parseInt(rawValue, 10);
        if (Number.isFinite(parsed)) {
            variationAmount = parsed / 100;
        }
        if (variationAmountValue) {
            variationAmountValue.textContent = `${Math.round(variationAmount * 100)}%`;
        }
    };

    const updateBarRootsToScale = () => {
        if (!loop.barRootNotes || !Array.isArray(loop.barRootNotes)) return;

        console.log('[Scale Change] Updating bar roots. Current scale:', scaleState.scaleName, scaleState.rootNote);

        const scaleIntervals = getScaleIntervals(scaleState.scaleName || 'major');
        const ALL_NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
        const rootIndex = ALL_NOTES.indexOf(scaleState.rootNote || 'C');

        if (rootIndex < 0) return;

        const scaleNotes = scaleIntervals.map(interval =>
            ALL_NOTES[(rootIndex + interval) % 12]
        );

        console.log('[Scale Change] Scale notes:', scaleNotes);
        console.log('[Scale Change] Current bar roots:', loop.barRootNotes);

        // Update each bar's root note to the nearest note in the scale
        loop.barRootNotes.forEach((currentRoot, barIndex) => {
            if (!scaleNotes.includes(currentRoot)) {
                console.log(`[Scale Change] Bar ${barIndex}: ${currentRoot} not in scale, changing to ${scaleNotes[0]}`);
                // Use the root note of the scale as default
                loop.setRootNoteForBar(barIndex, scaleNotes[0]);

                // Update existing bass glyphs in this bar
                loop.glyphs.forEach(glyph => {
                    if (glyph.type === 'bass' && Number.isFinite(glyph.stepIndex)) {
                        const glyphBarInfo = loop.getBarInfoForStep(glyph.stepIndex);
                        if (glyphBarInfo && glyphBarInfo.barIndex === barIndex) {
                            glyph.noteSettings.barRootNote = scaleNotes[0];
                            applyScaleToGlyph(glyph, scaleState);
                            if (Number.isFinite(glyph.midiNote)) {
                                glyph.visual.color = getNoteColor(glyph.midiNote);
                            }
                            playView.updateGlyphVisual(glyph);
                        }
                    }
                });
            }
        });

        console.log('[Scale Change] Updated bar roots:', loop.barRootNotes);
        playView.updateBarOverlays();
    };

    const handleScaleRootChange = (value) => {
        scaleState.rootNote = value;
        updateBarRootsToScale();
        refreshScale();
    };

    const handleScaleOctaveChange = (value) => {
        const parsed = parseInt(value, 10);
        scaleState.rootOctave = Number.isFinite(parsed) ? parsed : scaleState.rootOctave;
        refreshScale();
    };

    const handleScaleTypeChange = (value) => {
        scaleState.scaleName = value;
        updateBarRootsToScale();
        refreshScale();
    };

    const handleProgressionToggle = (checked) => {
        progressionState.enabled = Boolean(checked);
        if (progressionState.enabled) {
            progressionState.loopCount = 0;
            progressionState.stage = 1;
            progressionState.multiplier = 0.3;
            verboseLog.info(`Progression Mode enabled - ${progressionState.cycleLength}-loop evolution active`);
        } else {
            progressionState.multiplier = 1.0;
            verboseLog.info('Progression Mode disabled - static generation');
        }
    };

    const handleProgressionSpeedChange = (value) => {
        const parsed = parseInt(value, 10);
        if (!Number.isFinite(parsed) || parsed <= 0) return;
        progressionState.cycleLength = parsed;
        progressionState.loopCount = 0;
        progressionState.stage = 1;
        progressionState.multiplier = 0.3;
        verboseLog.info(`Progression speed changed to ${progressionState.cycleLength} loops`);
    };

    const handleLoopBeatsChange = (value) => {
        const parsed = parseInt(value, 10);
        if (!Number.isFinite(parsed)) return;
        setLoopBeats(parsed);
    };

    const handleLoopBpmChange = (value) => {
        const parsed = parseInt(value, 10);
        if (!Number.isFinite(parsed)) return;
        setLoopBpm(parsed, BPM_MIN, BPM_MAX);
    };

    if (loopBpmNumberInput) {
        loopBpmNumberInput.addEventListener('change', (e) => {
            handleLoopBpmChange(e.target.value);
        });
    }

    function handleGlyphDuplicate(sourceGlyph, position) {
        if (!sourceGlyph || sourceGlyph.kind !== 'sound') return null;
        const { width, height } = getVisibleCanvasSize();
        const targetX = Math.max(0, Math.min(width, Number.isFinite(position?.x) ? position.x : width / 2));
        const targetY = Math.max(0, Math.min(height, Number.isFinite(position?.y) ? position.y : height / 2));
        const clone = cloneGlyph(sourceGlyph, targetX, targetY);
        if (!clone) return null;
        applyScaleToGlyph(clone, scaleState);
        loop.addGlyph(clone);
        playView.addGlyph(clone);
        return clone;
    }

    const handleCanvasAddGlyph = (templateName, position) => {
        if (!templateName || !position) return;
        createGlyphFromTemplate(templateName, position.x, position.y);
    };

    const handleGlyphDeleteKey = (event) => {
        const keys = ['Delete', 'Backspace'];
        if (!keys.includes(event.key)) return;
        const selectedGlyphs = playView.selectedGlyphs && playView.selectedGlyphs.size
            ? Array.from(playView.selectedGlyphs)
            : playView.selectedGlyph
                ? [playView.selectedGlyph]
                : [];
        if (!selectedGlyphs.length) return;
        selectedGlyphs.forEach(glyph => removeSoundGlyph(glyph));
        playView.clearSelection?.();
        editView.setGlyph(null);
        event.preventDefault();
    };

    if (loopSwingInput) {
        loopSwingInput.value = Math.round(swingAmount * 100);
        handleSwingChange(loopSwingInput.value);
    } else {
        handleSwingChange(0);
    }

    if (variationAmountInput) {
        variationAmountInput.value = Math.round(variationAmount * 100);
    }
    handleVariationChange(variationAmountInput?.value ?? Math.round(variationAmount * 100));

    initUiBindings({
        document,
        window,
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
        handlers: {
            onRandomPatch: handleRandomPatchClick,
            onGlobalRandom: handleGlobalRandomClick,
            onBassOnly: handleBassOnlyClick,
            onSwingChange: handleSwingChange,
            onVariationChange: handleVariationChange,
            onScaleRootChange: handleScaleRootChange,
            onScaleOctaveChange: handleScaleOctaveChange,
            onScaleTypeChange: handleScaleTypeChange,
            onProgressionToggle: handleProgressionToggle,
            onProgressionSpeedChange: handleProgressionSpeedChange,
            onLoopBeatsChange: handleLoopBeatsChange,
            onLoopBpmChange: handleLoopBpmChange,
            onCanvasAddGlyph: handleCanvasAddGlyph,
            onGlyphDelete: handleGlyphDeleteKey
        }
    });
});
