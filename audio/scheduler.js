export class Scheduler {
    constructor(audioCtx, loop, onStepCallback, onLoopComplete = null) {
        this.audioCtx = audioCtx;
        this.loop = loop;
        this.onStepCallback = onStepCallback; // Called for visual updates
        this.onLoopComplete = onLoopComplete; // Called when loop completes

        this.isPlaying = false;
        this.currentStep = 0;
        this.nextStepTime = 0;
        this.scheduleAheadTime = 0.1; // How far ahead to schedule audio (seconds)
        this.lookahead = 25; // How frequently to call scheduling function (ms)
        this.timerID = null;
    }

    start() {
        if (this.isPlaying) return;

        if (this.audioCtx.state === 'suspended') {
            this.audioCtx.resume();
        }

        this.isPlaying = true;
        this.currentStep = 0;
        this.nextStepTime = this.audioCtx.currentTime;

        this.scheduler();
    }

    stop() {
        this.isPlaying = false;
        clearTimeout(this.timerID);
    }

    scheduler() {
        // While there are notes that will need to play before the next interval, 
        // schedule them and advance the pointer.
        while (this.nextStepTime < this.audioCtx.currentTime + this.scheduleAheadTime) {
            this.scheduleStep(this.currentStep, this.nextStepTime);
            this.advanceStep();
        }

        if (this.isPlaying) {
            this.timerID = setTimeout(() => this.scheduler(), this.lookahead);
        }
    }

    advanceStep() {
        const secondsPerBeat = 60.0 / this.loop.bpm;
        const secondsPerStep = typeof this.loop.getSecondsPerStep === 'function'
            ? this.loop.getSecondsPerStep(this.currentStep)
            : (secondsPerBeat / Math.max(1, this.loop.stepsPerBeat));

        this.nextStepTime += secondsPerStep;
        this.currentStep++;

        if (this.currentStep >= this.loop.totalSteps) {
            this.currentStep = 0;
            // Trigger loop complete callback
            if (this.onLoopComplete) {
                this.onLoopComplete();
            }
        }
    }

    scheduleStep(stepNumber, time) {
        // Notify UI to draw the playhead/pulse at this step
        if (this.onStepCallback) {
            this.onStepCallback(stepNumber, time);
        }

        // Find glyphs at this step
        const totalSteps = Math.max(1, this.loop.totalSteps);
        const glyphs = this.loop.glyphs.filter(g => {
            const stepIndex = Math.floor(g.stepIndex || 0);
            const wrapped = ((stepIndex % totalSteps) + totalSteps) % totalSteps;
            return wrapped === stepNumber;
        });
        glyphs.forEach(glyph => {

        });
    }
}

/**
 * Get the patch sample path for a given glyph type
 * @param {object} glyph - The glyph to get sample for
 * @param {Loop} loop - The loop containing patch sample assignments
 * @returns {string|null} Sample path or null if no sample assigned
 */
function getPatchSampleForGlyph(glyph, loop) {
    if (!glyph || !loop || !loop.patchSamples) return null;

    // Prefer per-glyph sample assignment if a sample layer exists
    const drumType = glyph.type === 'hat-open' ? 'hat' : glyph.type;
    if (['kick', 'snare', 'hat'].includes(drumType)) {
        const sampleLayer = (glyph.layers || []).find(l => l?.sourceType === 'sample' && l.sampleConfig?.sampleName);
        if (sampleLayer?.sampleConfig?.sampleName) {
            return sampleLayer.sampleConfig.sampleName;
        }
    }

    if (drumType === 'kick') return loop.patchSamples.kick;
    if (drumType === 'snare') return loop.patchSamples.snare;
    if (drumType === 'hat') {
        return loop.patchSamples.hat;
    }
    return null;
}

// Build a per-step processor that handles visuals + playback scheduling.
// Dependencies are injected to keep this module focused on runtime concerns.
export function createStepProcessor({
    loop,
    playView,
    editView,
    macroAutomator,
    macroState,
    progressionState,
    swingAmountRef = () => 0,
    variationAmountRef = () => 0,
    bassLowpassRef = () => 0,
    applyGlyphTransition,
    applyMacroTargetsByGlyph,
    computeGrooveOffset,
    sampleKickFlavor,
    applySnareFlavorToLayers,
    applyKickFlavorToLayers,
    applyHatFlavorToLayers,
    FxField,
    AudioEngine
} = {}) {
    return (step, time) => {
        // ========================================================================
        // BPM-AWARE VISUAL UPDATE THROTTLING
        // ========================================================================
        const visualUpdateInterval = loop.bpm > 500 ? 4 : (loop.bpm > 200 ? 2 : 1);
        if (step % visualUpdateInterval === 0) {
            playView.updateProgress(step, loop.totalSteps);
        }

        const stepInfo = typeof loop.getStepInfo === 'function' ? loop.getStepInfo(step) : null;
        const beatIndex = typeof loop.getBeatIndexForStep === 'function'
            ? loop.getBeatIndexForStep(step)
            : Math.floor(step / Math.max(1, loop.stepsPerBeat));
        const isBarBoundary = stepInfo ? stepInfo.stepInBar === 0 : (step % Math.max(1, loop.stepsPerBeat) === 0);
        if (loop.bpm <= 300 || isBarBoundary) {
            editView.updateUI();
        }

        if (macroAutomator) {
            macroAutomator.advance(beatIndex);
        }

        const secondsPerBeat = 60.0 / Math.max(loop.bpm, 1);
        const stepsPerBeatApprox = stepInfo
            ? Math.max(1, Math.round(stepInfo.stepsInBar / Math.max(1, loop.beatsPerBar || 1)))
            : Math.max(1, loop.stepsPerBeat);
        const secondsPerStep = stepInfo?.secondsPerStep || (secondsPerBeat / stepsPerBeatApprox);
        const chaos = macroState.chaos || 0;
        const swingAmount = swingAmountRef?.() || 0;
        const variationAmount = variationAmountRef?.() || 0;
        const bassGlobalLowpassHz = bassLowpassRef?.() || 0;

        // ========================================================================
        // PERFORMANCE OPTIMIZATION: Cache expensive operations ONCE per step
        // ========================================================================
        const fxList = playView.glyphs.filter(fx => fx.kind === 'fx');
        const sidechainKicks = loop.glyphs.filter(kg => kg.type === 'kick' && kg._isSidechain);
        const kickWindow = 0.6;  // Sidechain timing window (600ms)

        const glyphsAtStep = loop.glyphs.filter(g => {
            const wrapped = ((Math.floor(g.stepIndex) % Math.max(1, loop.totalSteps)) + Math.max(1, loop.totalSteps)) % Math.max(1, loop.totalSteps);
            return wrapped === step;
        });

        glyphsAtStep.forEach(g => {
            applyGlyphTransition(g);

            // Use cached fxList instead of filtering again
            const modulation = FxField.calculateModulation(g, fxList);
            modulation.transitionProgress = g._transitionProgress || 0;
            modulation.transitionGlow = g._transitionGlow || 0;
            modulation.reverbSend = Math.min(1, modulation.reverbSend || 0);
            modulation.macroState = macroState;
            modulation.progressionStage = progressionState.stage;
            if (g.type === 'bass' && bassGlobalLowpassHz) {
                modulation._bassLowpassFreq = bassGlobalLowpassHz;
            }

            // Snare flavor per-hit jitter -> envelopes/gain mix
            if (g.type === 'snare') {
                const baseFlavor = Number.isFinite(g.snareFlavor) ? g.snareFlavor : 0.5;
                const flavorJitter = (Math.random() - 0.5) * 0.12;
                const hitFlavor = Math.max(0, Math.min(1, baseFlavor + flavorJitter));
                g.snareFlavor = g.snareFlavor ?? baseFlavor;
                applySnareFlavorToLayers(g, hitFlavor);
            } else if (g.type === 'kick') {
                const baseFlavor = Number.isFinite(g.kickFlavor) ? g.kickFlavor : 0.45;
                const flavorJitter = (Math.random() - 0.5) * 0.1;
                const hitFlavor = Math.max(0, Math.min(1, baseFlavor + flavorJitter));
                g.kickFlavor = g.kickFlavor ?? baseFlavor;
                if (g.layers?.length) {
                    g.layers.forEach(layer => {
                        if (layer.id === 'body') {
                            const amount = sampleKickFlavor(hitFlavor, 'pitchAmt');
                            const decay = sampleKickFlavor(hitFlavor, 'pitchDec');
                            layer.pitchEnv = { amount, decay };
                            layer.envelope.decay = sampleKickFlavor(hitFlavor, 'bodyDecay');
                            layer.envelope.release = Math.max(0.02, layer.envelope.decay * 0.6);
                            layer.envelope.gain = sampleKickFlavor(hitFlavor, 'bodyGain');
                            if (layer.filter) {
                                layer.filter.frequency = Math.max(120, sampleKickFlavor(hitFlavor, 'filter'));
                            }
                        } else if (layer.id === 'kick') {
                            if (layer.filter) {
                                layer.filter.frequency = sampleKickFlavor(hitFlavor, 'filter');
                            }
                            layer.envelope.decay = 0.18 + sampleKickFlavor(hitFlavor, 'bodyDecay') * 0.5;
                        } else if (layer.id === 'click') {
                            layer.envelope.gain = sampleKickFlavor(hitFlavor, 'clickGain');
                        }
                    });
                }
            } else if (g.type === 'hat') {
                const baseFlavor = Number.isFinite(g.hatFlavor) ? g.hatFlavor : 0.5;
                const flavorJitter = (Math.random() - 0.5) * 0.15;
                const macroAir = macroState?.air ?? 0;
                const macroSmear = macroState?.smear ?? 0;
                const macroPush = macroAir * 0.12 + macroSmear * 0.1;
                const hitFlavor = Math.max(0, Math.min(1, baseFlavor + flavorJitter + macroPush));
                g.hatFlavor = g.hatFlavor ?? baseFlavor;
                applyHatFlavorToLayers(g, hitFlavor, g.hatVariant);
            }

            if (!modulation._activeSidechains) {
                modulation._activeSidechains = [];
            }

            sidechainKicks.forEach(kick => {
                const kickTime = time;  // Approximate kick timing
                const timeDiff = Math.abs(time - kickTime);

                if (timeDiff < kickWindow && kick._kickLength) {
                    modulation._activeSidechains.push({
                        startTime: time,
                        kickLength: kick._kickLength
                    });
                }
            });

            // PER-HIT SOUND MODULATION - Subtle micro-variations
            const microVariation = variationAmount * 0.1;
            const detuneJitter = (Math.random() - 0.5) * microVariation * 10;
            modulation.detuneOffset = detuneJitter;
            const filterJitter = 1 + (Math.random() - 0.5) * microVariation * 0.1;
            modulation.filterFreqMult = filterJitter;
            const gainJitter = 1 + (Math.random() - 0.5) * microVariation * 0.15;
            modulation.gainMult = gainJitter;

            const gainJitter2 = 1 + (Math.random() - 0.5) * chaos * 0.3;
            modulation.gainMult = (modulation.gainMult || 1) * gainJitter2;
            const grooveOffset = computeGrooveOffset({
                glyph: g,
                macroState,
                secondsPerStep,
                loop,
                swingAmount
            });
            const jitterSeconds = (Math.random() - 0.5) * chaos * secondsPerStep * 0.1;
            const hitTime = time + grooveOffset + jitterSeconds;

            applyMacroTargetsByGlyph(g, modulation, macroState);

            modulation.secondsPerStep = secondsPerStep;
            modulation.secondsPerBeat = secondsPerBeat;
            modulation.lengthSteps = Math.max(1, g.lengthSteps || 1);
            const fadeWeight = Number.isFinite(g._fadeRemaining) ? Math.max(0, g._fadeRemaining) : 1;
            modulation.velocity = (Number.isFinite(g.velocity) ? g.velocity : 1.0) * fadeWeight;
            modulation.gainMult = (modulation.gainMult || 1) * fadeWeight;
            if (fadeWeight < 0.02) return;
            const padChordRoot = (g.type === 'pad' && g.chord && Number.isFinite(g.chord.rootMidi))
                ? g.chord.rootMidi
                : null;
            modulation.midiNote = Number.isFinite(padChordRoot) ? padChordRoot : g.midiNote;
            if (g.type === 'pad' && Array.isArray(g.chord?.notes)) {
                modulation.chordNotes = g.chord.notes;
            }

            // NEW: Add patch sample path (and playback rate) to modulation for sample layering
            const patchSamplePath = getPatchSampleForGlyph(g, loop);
            if (patchSamplePath) {
                modulation._patchSamplePath = patchSamplePath;
                const sampleLayer = (g.layers || []).find(l => l?.sourceType === 'sample' && l.sampleConfig);
                if (sampleLayer?.sampleConfig?.playbackRate != null) {
                    modulation.samplePlaybackRate = sampleLayer.sampleConfig.playbackRate;
                }
            }

            AudioEngine.scheduleGlyph(g, hitTime, modulation);
            g._visualPulse = 1.0;
        });
    };
}
