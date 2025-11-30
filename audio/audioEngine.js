import { initAudioGraph, getAudioGraph, updateReverbTail as refreshReverbTail } from './audioGraph.js';
import { playGlyphLayer } from './glyphPlayer.js';

let assetManager = null;

export async function init() {
    await initAudioGraph();
}

export function setAssetManager(am) {
    assetManager = am;
}

// ---------------------------------------------------------------------------
// HELPER: CREATE REVERB IMPULSE
// ---------------------------------------------------------------------------
export function updateReverbTail(duration = 2.0, decay = 2.0) {
    refreshReverbTail(duration, decay);
}

// ---------------------------------------------------------------------------
// GLYPH SCHEDULING
// ---------------------------------------------------------------------------
export function scheduleGlyph(glyph, time, modulation = {}) {
    let graph;
    try {
        graph = getAudioGraph();
    } catch (err) {
        return;
    }

    const audioCtx = graph?.audioCtx;
    if (!audioCtx || audioCtx.state !== 'running') return;

    const glyphMidi = Number.isFinite(glyph?.midiNote) ? glyph.midiNote : 60;
    const glyphVel = Number.isFinite(glyph?.velocity) ? glyph.velocity : 1.0;
    const glyphLengthSteps =
        Number.isFinite(glyph?.lengthSteps) && glyph.lengthSteps > 0 ? glyph.lengthSteps : 1;

    const midiNote = Number.isFinite(modulation.midiNote) ? modulation.midiNote : glyphMidi;
    const velocity = Number.isFinite(modulation.velocity) ? modulation.velocity : glyphVel;
    const lengthSteps =
        Number.isFinite(modulation.lengthSteps) && modulation.lengthSteps > 0
            ? modulation.lengthSteps
            : glyphLengthSteps;

    const glyphFx = glyph?.fx || {};
    const rawReverbSend = modulation.reverbSend ?? glyphFx.reverbSend ?? 0;
    const rawDelaySend = modulation.delaySend ?? glyphFx.delaySend ?? 0;
    const rawDistortionSend = modulation.distortionSend ?? glyphFx.distortionSend ?? 0;

    const reverbSend = Math.max(0, Math.min(1, rawReverbSend));
    const delaySend = Math.max(0, Math.min(1, rawDelaySend));
    const distortionSend = Math.max(0, Math.min(1, rawDistortionSend));

    const macroState = modulation.macroState || undefined;

    const mergedModulation = {
        ...modulation,
        midiNote,
        velocity,
        lengthSteps,
        reverbSend,
        delaySend,
        distortionSend,
        macroState
    };

    glyph._lastModulation = {
        type: glyph.type,
        midiNote,
        velocity,
        lengthSteps,
        secondsPerStep: mergedModulation.secondsPerStep,
        reverbSend,
        delaySend,
        distortionSend
    };

    glyph.layers.forEach((layer) => {
        if (layer.enabled) {
            // Pass layer filter info for samples so preview respects it
            if (layer.sourceType === 'sample' && layer.filter) {
                mergedModulation.sampleFilterType = layer.filter.type;
                mergedModulation.sampleFilterFreq = layer.filter.frequency;
                mergedModulation.sampleFilterQ = layer.filter.Q;
                mergedModulation.samplePlaybackRate = layer.sampleConfig?.playbackRate;
            }
            playGlyphLayer(layer, glyph.type, time, mergedModulation, assetManager);
        }
    });
}

export function triggerGlyph(glyph, modulation = {}) {
    let audioCtx;
    try {
        audioCtx = getAudioGraph().audioCtx;
    } catch (err) {
        return;
    }
    if (!audioCtx || audioCtx.state !== "running") return;
    scheduleGlyph(glyph, audioCtx.currentTime, modulation);
}

export function getContext() {
    try {
        return getAudioGraph().audioCtx;
    } catch (err) {
        return null;
    }
}
