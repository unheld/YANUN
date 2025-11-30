import { getAudioGraph } from './audioGraph.js';
import { createPeriodicWave } from './wavetables.js';

const inferSampleFallbackType = (name) => {
    const n = (name || '').toLowerCase();
    if (n.includes('kick')) return 'kick';
    if (n.includes('snare')) return 'snare';
    if (n.includes('hat') || n.includes('hihat') || n.includes('hh')) return 'hat';
    return 'noise';
};

const getSampleBufferForLayer = (layer, assetManager) => {
    if (!assetManager || !layer || !layer.sampleConfig) return null;

    const sampleName = layer.sampleConfig.sampleName || 'layer_sample';
    let buffer = assetManager.getBuffer(sampleName);
    if (buffer) return buffer;

    const fallbackType = layer.sampleConfig.fallbackType || inferSampleFallbackType(sampleName);
    const duration = typeof layer.sampleConfig.duration === 'number' ? layer.sampleConfig.duration : 0.5;

    if (typeof assetManager.generateTestBuffer === 'function') {
        buffer = assetManager.generateTestBuffer(sampleName, fallbackType, duration);
    }

    return buffer;
};

export function playGlyphLayer(layer, glyphType, when = 0, modulation = {}, assetManager = null) {
    const graph = getAudioGraph();
    const audioCtx = graph?.audioCtx;
    if (!audioCtx) return;

    const MIN_FILTER_FREQ = 20;
    const MAX_FILTER_FREQ = 20000;

    const now = when || audioCtx.currentTime;
    const {
        glyphBus,
        reverbBus,
        delayBus,
        delayNode,
        delayFeedback,
        distortionBus
    } = graph;

    let sidechainGain = 1.0;
    if (modulation._activeSidechains && glyphType !== 'kick') {
        modulation._activeSidechains.forEach(sidechain => {
            const timeSinceKick = now - (sidechain.startTime || 0);
            const kickLength = sidechain.kickLength || 0.25;

            if (timeSinceKick >= 0 && timeSinceKick < kickLength) {
                const attackTime = 0.01;
                const releaseTime = Math.max(0.01, kickLength - attackTime);
                let duckAmount;
                if (timeSinceKick < attackTime) {
                    duckAmount = 1.0 - (timeSinceKick / attackTime) * 0.5;
                } else {
                    const releaseProgress = (timeSinceKick - attackTime) / releaseTime;
                    duckAmount = 0.5 + releaseProgress * 0.5;
                }
                sidechainGain = Math.min(sidechainGain, duckAmount);
            }
        });
    }

    // NEW: Play sample layer if assigned to this patch
    if (modulation._patchSamplePath && assetManager) {
        playSampleLayer(
            modulation._patchSamplePath,
            glyphType,
            when,
            modulation,
            assetManager,
            graph
        );
    }

    // 1. TIMING & ENVELOPE CALCS
    const secondsPerStep = Math.max(0.01, modulation.secondsPerStep || 0.1);
    const lengthSteps = Math.max(1, modulation.lengthSteps || 1);

    // Default caps per glyph type
    const defaultLimitSeconds =
        glyphType === "bass"
            ? 2.5   // default tight bass cap
            : glyphType === "pad"
                ? 8  // default long pad cap
                : 4; // default safety for other sounds

    // Allow the patch to override if it wants:
    // - modulation.maxNoteSeconds: global override
    // - otherwise fall back to the glyph-type default
    const lengthLimitSeconds = Math.max(
        0.05,
        modulation.maxNoteSeconds ?? defaultLimitSeconds
    );

    const noteDuration = Math.min(secondsPerStep * lengthSteps, lengthLimitSeconds);


    // BPM-AWARE ENVELOPE SCALING
    const maxEnvelopeTime = noteDuration * 1.5;
    const attack = Math.min(layer.envelope.attack || 0.01, maxEnvelopeTime * 0.15);
    const decay = Math.min(layer.envelope.decay || 0.3, maxEnvelopeTime * 0.35);
    const release = Math.max(0.005, Math.min(layer.envelope.release || 0.1, maxEnvelopeTime * 0.5));
    const sustainLevel = Math.max(0.05, Math.min(1, layer.envelope.sustain ?? 0.4));

    const sustainTime = Math.max(0, noteDuration - (attack + decay));
    const sustainStart = now + attack + decay;
    const macroState = modulation.macroState;
    const macroChaos = macroState?.chaos ?? 0.2;
    const releaseJitter = Math.max(0, (Math.random() - 0.5) * macroChaos * 0.2 * noteDuration);
    const releaseStart = sustainStart + sustainTime + releaseJitter;
    const stopTime = releaseStart + release;

    // ========================================================================
    // 2. FILTER SETUP (Moved up so sources can connect)
    // ========================================================================
    const filterNode = audioCtx.createBiquadFilter();
    filterNode.type = layer.filter.type;
    let baseFilterFreq = layer.filter.frequency || 1000;
    let baseFilterQ = layer.filter.Q || 1;
    const transitionBoost = (modulation.transitionProgress ?? 0) * 400;
    const filterMacroAir = macroState?.air ?? 0;
    const filterMacroWeight = macroState?.weight ?? 0;
    const freqSpread = baseFilterFreq * (1 + filterMacroAir * 0.6) + transitionBoost;
    baseFilterFreq = Math.max(MIN_FILTER_FREQ, Math.min(MAX_FILTER_FREQ, freqSpread));
    baseFilterQ = Math.max(
        0.5,
        Math.min(10, baseFilterQ + filterMacroWeight * 1.2 + (modulation.transitionProgress ?? 0) * 0.4)
    );
    if (modulation.filterFreqMult) {
        baseFilterFreq *= modulation.filterFreqMult;
    }

    // Filter Envelope
    if (layer.filter && layer.filter.envelope && layer.filter.envelope.amount) {
        const env = layer.filter.envelope;
        const envAttack = env.attack || 0.01;
        const envDecay = env.decay || 0.2;
        const envSustain = env.sustain || 0;
        const envAmount = env.amount * baseFilterFreq; // Amount is multiplier or relative Hz? Let's say relative Hz for now or octave multiplier.
        // Actually, let's treat amount as "octaves" or "multiplier" if > 1, or just Hz?
        // Let's stick to a simple "amount * frequency" or just "amount" if it's in Hz.
        // Common practice: amount is in octaves or direct Hz.
        // Let's try: amount is a multiplier of the base freq. e.g. 2 = +1 octave, 0.5 = -1 octave?
        // Or simpler: amount is added Hz.
        // Let's go with: amount is a multiplier for the peak.
        // If amount is 2, peak is 2 * baseFilterFreq.

        const peakFreq = Math.max(MIN_FILTER_FREQ, Math.min(MAX_FILTER_FREQ, baseFilterFreq * (1 + env.amount)));
        const sustainFreq = Math.max(MIN_FILTER_FREQ, Math.min(MAX_FILTER_FREQ, baseFilterFreq * (1 + env.amount * envSustain)));

        filterNode.frequency.setValueAtTime(baseFilterFreq, now);
        filterNode.frequency.linearRampToValueAtTime(peakFreq, now + envAttack);
        filterNode.frequency.exponentialRampToValueAtTime(sustainFreq, now + envAttack + envDecay);
    } else {
        filterNode.frequency.value = Math.max(MIN_FILTER_FREQ, Math.min(MAX_FILTER_FREQ, baseFilterFreq));
    }

    // LFO Logic (needs filterNode)
    if (layer.lfo && layer.lfo.enabled && layer.lfo.depth > 0) {
        const lfo = layer.lfo;
        const secondsPerBeat = modulation.secondsPerStep ? modulation.secondsPerStep * 4 : 0.5;
        const lfoFreqHz = 1 / (secondsPerBeat * lfo.rate);
        const lfoDepth = lfo.depth || 0.5;
        const filterMin = Math.max(MIN_FILTER_FREQ, baseFilterFreq * 0.3);
        const filterMax = Math.min(MAX_FILTER_FREQ, baseFilterFreq * 3.0);
        const filterRange = (filterMax - filterMin) * lfoDepth;
        const filterCenter = baseFilterFreq;
        const lfoOsc = audioCtx.createOscillator();
        const lfoGain = audioCtx.createGain();
        switch (lfo.shape) {
            case 'sine': lfoOsc.type = 'sine'; break;
            case 'square': lfoOsc.type = 'square'; break;
            case 'saw': lfoOsc.type = 'sawtooth'; break;
            case 'triangle': lfoOsc.type = 'triangle'; break;
            case 'exponential': lfoOsc.type = 'sawtooth'; break;
            default: lfoOsc.type = 'sine';
        }
        lfoOsc.frequency.value = lfoFreqHz;
        const lfoDepthBonus = Math.min(
            0.9,
            (macroState?.smear ?? 0) * 0.4 + (modulation.transitionProgress ?? 0) * 0.35
        );
        lfoGain.gain.value = (filterRange / 2) * Math.max(0.7, 1 + lfoDepthBonus);
        lfoOsc.connect(lfoGain);
        lfoGain.connect(filterNode.frequency);
        filterNode.frequency.value = Math.max(MIN_FILTER_FREQ, Math.min(MAX_FILTER_FREQ, filterCenter));
        lfoOsc.start(now);
        lfoOsc.stop(now + noteDuration + release);
        if (lfo.target === 'both' || lfo.target === 'Q') {
            const qRange = baseFilterQ * 4;
            const lfoGainQ = audioCtx.createGain();
            lfoGainQ.gain.value = qRange / 2;
            lfoOsc.connect(lfoGainQ);
            lfoGainQ.connect(filterNode.Q);
            filterNode.Q.value = baseFilterQ + qRange / 2;
        } else {
            filterNode.Q.value = baseFilterQ;
        }
    } else {
        filterNode.frequency.value = Math.max(20, Math.min(20000, baseFilterFreq));
        filterNode.Q.value = baseFilterQ;
    }

    // ========================================================================
    // 3. SOURCE GENERATION
    // ========================================================================
    let source;

    if (layer.sourceType === 'osc') {
        // Determine chord intervals based on mode
        const baseMidi = Number.isFinite(modulation.midiNote) ? modulation.midiNote : 60;
        const layerPitchOffset = layer.pitchOffset || 0;
        let targetMidis = [];
        if (Array.isArray(modulation.chordNotes) && modulation.chordNotes.length) {
            targetMidis = modulation.chordNotes.map(note => note + layerPitchOffset);
        } else {
            let intervals = [0]; // Default: just root
            const chordMode = modulation.chordMode || layer.chordMode || 'none';

            if (chordMode === 'triad') {
                intervals = [0, 4, 7]; // Major triad
            } else if (chordMode === 'seventh') {
                intervals = [0, 4, 7, 11]; // Major 7th
            }
            targetMidis = intervals.map(interval => baseMidi + layerPitchOffset + interval);
        }

        // Create an oscillator for each target note
        targetMidis.forEach((targetMidi) => {
            const osc = audioCtx.createOscillator();

            // Wavetable Support
            if (layer.oscConfig.wavetable) {
                const wave = createPeriodicWave(audioCtx, layer.oscConfig.wavetable);
                if (wave) {
                    osc.setPeriodicWave(wave);
                } else {
                    console.warn('Failed to create wavetable:', layer.oscConfig.wavetable);
                    osc.type = layer.oscConfig.waveform || 'sine';
                }
            } else {
                osc.type = layer.oscConfig.waveform || 'sine';
            }

            const frequency = 440 * Math.pow(2, (targetMidi - 69) / 12);
            osc.frequency.value = frequency;

            // Analog drift: +/- 5 cents (unique per voice)
            const drift = (Math.random() * 10) - 5;
            osc.detune.value = (layer.oscConfig.detune || 0) + drift;

            if (layer.pitchEnv && layer.pitchEnv.amount) {
                const semitoneAmount = layer.pitchEnv.amount || 0;
                const cents = semitoneAmount * 100;
                const envDecay = Math.max(0.01, layer.pitchEnv.decay || 0.05);
                osc.detune.setValueAtTime(cents, now);
                osc.detune.exponentialRampToValueAtTime(0.01, now + envDecay);
            }

            // FM SYNTHESIS (Bass / Metallic Tones)
            const fmConfig = modulation.fmConfig || layer.fmConfig;
            if (fmConfig && fmConfig.enabled && glyphType === 'bass') {
                const modOsc = audioCtx.createOscillator();
                const modGain = audioCtx.createGain();

                const ratio = fmConfig.ratio || 2;
                const index = fmConfig.index || 50;

                modOsc.type = 'sine'; // Sine is standard for FM modulators
                modOsc.frequency.value = frequency * ratio;

                // Envelope for FM amount (decaying FM creates "pluck" or "bell" sounds)
                modGain.gain.setValueAtTime(index, now);
                modGain.gain.exponentialRampToValueAtTime(1, now + (layer.envelope.decay || 0.2));

                modOsc.connect(modGain);
                modGain.connect(osc.frequency);

                modOsc.start(now);
                modOsc.stop(stopTime);
            }

            // Connect to filter (all voices share the same filter/env chain for efficiency)
            osc.connect(filterNode);
            if (osc.start) {
                osc.start(now);
                osc.stop(stopTime);
            }
        });

        source = { connect: () => { } }; // Dummy source

    } else if (layer.sourceType === 'noise') {
        const bufferSize = audioCtx.sampleRate * 2;
        const buffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < bufferSize; i++) {
            data[i] = Math.random() * 2 - 1;
        }
        source = audioCtx.createBufferSource();
        source.buffer = buffer;
        source.loop = true;
    } else if (layer.sourceType === 'sample') {
        const buffer = getSampleBufferForLayer(layer, assetManager);
        if (!buffer) {
            console.warn('Sample not found for layer', layer.sampleConfig);
            return;
        }
        source = audioCtx.createBufferSource();
        source.buffer = buffer;
        const targetMidi = Number.isFinite(modulation.midiNote) ? modulation.midiNote : 60;
        const baseMidi = Number.isFinite(layer.sampleConfig?.baseNote) ? layer.sampleConfig.baseNote : 60;
        const rateFromNote = Math.pow(2, (targetMidi - baseMidi) / 12);
        const playbackRate = layer.sampleConfig?.playbackRate ?? 1.0;
        source.playbackRate.value = playbackRate * rateFromNote;
    } else {
        return;
    }

    const layerGain = audioCtx.createGain();
    const velocity = Number.isFinite(modulation.velocity) ? modulation.velocity : 1.0;
    const gainMult = modulation.gainMult ?? 1.0;
    const baseGain = layer.envelope.gain * velocity * gainMult;

    layerGain.gain.setValueAtTime(0, now);
    layerGain.gain.linearRampToValueAtTime(baseGain, now + attack);
    layerGain.gain.linearRampToValueAtTime(baseGain * sustainLevel, sustainStart);
    layerGain.gain.setTargetAtTime(0.001, releaseStart, release);

    // Filter setup removed (already done above)

    const panner = audioCtx.createStereoPanner();
    const basePan = layer.pan || 0;
    panner.pan.setValueAtTime(basePan, now);
    const macroSnap = macroState?.snap ?? 0.5;
    const panRange = (macroState?.smear ?? 0.3) * 0.8;
    const panTarget = Math.max(-1, Math.min(1, basePan + (Math.random() - 0.5) * panRange));
    const panSweep = secondsPerStep * (0.4 + macroSnap * 1.0);
    const panSweepEnd = Math.min(stopTime, now + panSweep);
    panner.pan.linearRampToValueAtTime(panTarget, panSweepEnd);

    const reverbSend = Math.max(0, Math.min(1, modulation.reverbSend || 0));
    const delaySend = Math.max(0, Math.min(1, modulation.delaySend || 0));
    const distortionSend = Math.max(0, Math.min(0.5, modulation.distortionSend || 0));

    const dryGain = audioCtx.createGain();
    const wetGain = audioCtx.createGain();
    const delayGain = audioCtx.createGain();
    const distortionGain = audioCtx.createGain();

    dryGain.gain.value = 1 - reverbSend;
    wetGain.gain.value = reverbSend;
    delayGain.gain.value = delaySend;

    // source.connect(filterNode); // Handled inside the loop for osc, or below for others
    if (layer.sourceType !== 'osc') {
        source.connect(filterNode);
    }
    filterNode.connect(panner);

    // Optional post-chain bass lowpass affecting all sends/outputs
    // REMOVED: Temporary bass lowpass filter
    let postChain = panner;

    postChain.connect(layerGain);
    layerGain.connect(dryGain);
    layerGain.connect(wetGain);
    layerGain.connect(delayGain);
    layerGain.connect(distortionGain);
    dryGain.connect(glyphBus);
    wetGain.connect(reverbBus);

    if (delayBus && delayNode && delayFeedback) {
        delayGain.connect(delayBus);
        const secondsPerBeat = modulation.secondsPerBeat ?? secondsPerStep * 4;
        // FIXED: Removed per-note delay time update to prevent pitch glitches (Doppler effect)
        // const tempoDelay = modulation.delayTime ?? Math.max(0.08, Math.min(0.45, secondsPerBeat * (0.15 + (modulation.delaySend ?? 0))));
        // delayNode.delayTime.setValueAtTime(tempoDelay, now);
        const macroSmear = macroState?.smear ?? 0;
        const baseFeedback = Math.max(0.05, Math.min(0.6, (modulation.delaySend ?? 0) * 0.45 + macroSmear * 0.2));
        const feedbackTarget = Math.max(0.05, Math.min(0.65, modulation.delayFeedback ?? baseFeedback));
        delayFeedback.gain.setValueAtTime(feedbackTarget, now);
        // Drain feedback after the note to prevent runaway echoes
        delayFeedback.gain.setValueAtTime(0.05, stopTime + 0.05);
    }

    if (distortionBus) {
        // Skip distortion on bass and pads to avoid low-end/pad wash, UNLESS explicitly enabled
        const distortionEnabled = layer.distortion?.enabled || (glyphType !== 'bass' && glyphType !== 'pad');

        if (distortionEnabled) {
            const distortionDrive = modulation.distortionDrive ?? (layer.distortion?.drive || 1);
            const layerDistortionSend = layer.distortion?.send ?? distortionSend;

            const drive = Math.max(0, Math.min(0.5, layerDistortionSend * 0.35 * distortionDrive));
            if (drive > 0.01) {
                distortionGain.gain.value = drive;
                distortionGain.connect(distortionBus);
            }
        }
    }

    if (source.start && layer.sourceType !== 'osc') {
        source.start(now);
        source.stop(stopTime);
    }
}

/**
 * Play a sample layer alongside the synth layers
 * @param {string} samplePath - Path to the sample file
 * @param {string} glyphType - Type of glyph (kick, snare, hat, etc.)
 * @param {number} when - Audio context time to start
 * @param {object} modulation - Modulation parameters (velocity, midiNote, etc.)
 * @param {AssetManager} assetManager - Asset manager with loaded samples
 * @param {object} graph - Audio graph with buses
 */
function playSampleLayer(samplePath, glyphType, when, modulation, assetManager, graph) {
    const audioCtx = graph.audioCtx;
    const buffer = assetManager.getBuffer(samplePath);

    if (!buffer) {
        // Sample not loaded yet - this shouldn't happen if preloaded correctly
        console.warn(`Sample not loaded: ${samplePath}`);
        return;
    }

    const source = audioCtx.createBufferSource();
    source.buffer = buffer;

    // MIDI note-based pitch shifting (relative to default MIDI 60)
    const baseMidi = modulation.midiNote || 60;
    const defaultMidi = 60; // C4 as reference pitch
    const pitchShift = Math.pow(2, (baseMidi - defaultMidi) / 12);
    const playbackRate = Number.isFinite(modulation.samplePlaybackRate) ? modulation.samplePlaybackRate : 1.0;

    // Apply pitch shift only for tonal drums (bass, pads)
    // Keep kicks, snares, hats at original pitch for natural sound
    if (glyphType === 'bass' || glyphType === 'pad') {
        source.playbackRate.value = playbackRate * pitchShift;
    } else {
        source.playbackRate.value = playbackRate; // Respect assigned rate for drums
    }

    // Sample layer gain (blend with synth)
    const sampleGain = audioCtx.createGain();
    const velocity = modulation.velocity || 1.0;
    const sampleMix = 0.5; // 50% sample, 50% synth mix
    sampleGain.gain.value = velocity * sampleMix * (modulation.gainMult || 1.0);

    // -----------------------------------------------------------------------
    // FX ROUTING (Replicates playGlyphLayer logic)
    // -----------------------------------------------------------------------

    // 1. Filter (respect layer filter settings if provided)
    const filterNode = audioCtx.createBiquadFilter();
    filterNode.type = modulation.sampleFilterType || 'lowpass';
    const filterFreq = modulation.sampleFilterFreq || 20000;
    filterNode.frequency.value = Math.max(20, Math.min(20000, filterFreq));
    filterNode.Q.value = Math.max(0.1, Math.min(10, modulation.sampleFilterQ || 1));

    // 2. Panning
    const panner = audioCtx.createStereoPanner();
    // Use modulation pan if available, or random small spread
    const pan = modulation.pan || (Math.random() * 0.2 - 0.1);
    panner.pan.value = Math.max(-1, Math.min(1, pan));

    // 2. FX Sends
    const reverbSend = Math.max(0, Math.min(1, modulation.reverbSend || 0));
    const delaySend = Math.max(0, Math.min(1, modulation.delaySend || 0));
    const distortionSend = Math.max(0, Math.min(0.5, modulation.distortionSend || 0));

    const dryGain = audioCtx.createGain();
    const wetGain = audioCtx.createGain();
    const delayGain = audioCtx.createGain();
    const distortionGain = audioCtx.createGain();

    dryGain.gain.value = 1 - reverbSend;
    wetGain.gain.value = reverbSend;
    delayGain.gain.value = delaySend;

    // 3. Chain Construction
    source.connect(sampleGain);
    sampleGain.connect(filterNode);
    filterNode.connect(panner);

    // Optional post-chain bass lowpass (for consistency with synth)
    // REMOVED: Temporary bass lowpass filter
    let postChain = panner;

    // 4. Output Routing
    postChain.connect(dryGain);
    postChain.connect(wetGain);
    postChain.connect(delayGain);
    postChain.connect(distortionGain);

    dryGain.connect(graph.glyphBus);
    wetGain.connect(graph.reverbBus);

    // Connect Delay if active
    if (graph.delayBus && delaySend > 0) {
        delayGain.connect(graph.delayBus);
    }

    // Connect Distortion if active (and not bass/pad usually, but let's allow it for samples)
    if (graph.distortionBus && distortionSend > 0) {
        // Apply drive logic similar to synth
        const distortionDrive = modulation.distortionDrive ?? 1;
        const drive = Math.max(0, Math.min(0.25, distortionSend * 0.35 * distortionDrive));
        if (drive > 0.01) {
            distortionGain.gain.value = drive;
            distortionGain.connect(graph.distortionBus);
        }
    }

    // Playback timing
    const now = when || audioCtx.currentTime;
    source.start(now);

    // Stop after buffer duration + a bit of tail for natural fadeout
    const duration = buffer.duration;
    source.stop(now + duration + 0.1);
}
