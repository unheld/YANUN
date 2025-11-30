import { randomBetween } from '../utils/randomUtils.js';

const BASS_LAYER_PROFILES = {
    deep_sub: {
        label: 'Deep Sub',
        filterType: 'lowpass',
        frequencyRange: [30, 60],
        q: 1.15,
        baseGain: 0.6,
        attack: 0.01,
        decay: 0.4,
        pan: 0,
        detune: 0
    },
    mid_sub: {
        label: 'Mid Sub',
        filterType: 'lowpass',
        frequencyRange: [45, 95],
        q: 1.4,
        baseGain: 0.92,
        attack: 0.02,
        decay: 0.35,
        pan: 0,
        detune: 0,
        filterEnvelope: {
            amount: 2.0,
            attack: 0.01,
            decay: 0.15,
            sustain: 0.0
        }
    },
    harmonics_L: {
        label: 'Harmonics L',
        filterType: 'bandpass',
        frequencyRange: [120, 420],
        q: 1.4,
        baseGain: 0.38,
        attack: 0.02,
        decay: 0.25,
        pan: -0.35,
        detune: -3,
        filterEnvelope: {
            amount: 3.0,
            attack: 0.02,
            decay: 0.2,
            sustain: 0.2
        },
        distortion: {
            enabled: true,
            drive: 1.5,
            send: 0.4
        }
    },
    harmonics_R: {
        label: 'Harmonics R',
        filterType: 'bandpass',
        frequencyRange: [120, 420],
        q: 1.4,
        baseGain: 0.38,
        attack: 0.02,
        decay: 0.25,
        pan: 0.35,
        detune: 3,
        filterEnvelope: {
            amount: 3.0,
            attack: 0.02,
            decay: 0.2,
            sustain: 0.2
        },
        distortion: {
            enabled: true,
            drive: 1.5,
            send: 0.4
        }
    },
    default: {
        label: 'Fallback Bass',
        filterType: 'bandpass',
        frequencyRange: [60, 320],
        q: 1,
        baseGain: 0.5,
        attack: 0.02,
        decay: 0.3
    }
};

const RANGE_LAYER_EMPHASIS = {
    low: {
        deep_sub: 1.1,
        mid_sub: 0.85,
        harmonics_L: 0.35,
        harmonics_R: 0.35
    },
    mid: {
        deep_sub: 0.9,
        mid_sub: 1.05,
        harmonics_L: 0.75,
        harmonics_R: 0.75
    },
    high: {
        deep_sub: 0.65,
        mid_sub: 0.75,
        harmonics_L: 1.1,
        harmonics_R: 1.1
    }
};

export const BASS_ARCHETYPES = {
    sub: {
        label: 'Pure Sub',
        layers: {
            deep_sub: { waveform: 'sine', gain: 0.7 },
            mid_sub: { waveform: 'triangle', gain: 0.9, filter: { type: 'lowpass', freq: 120 } },
            harmonics_L: { gain: 0 },
            harmonics_R: { gain: 0 }
        }
    },
    pluck: {
        label: 'Pluck Bass',
        layers: {
            mid_sub: {
                waveform: 'square',
                filterEnvelope: { amount: 3.0, attack: 0.01, decay: 0.2, sustain: 0 }
            },
            harmonics_L: { waveform: 'sawtooth', detune: -5, filterEnvelope: { amount: 4.0, attack: 0.01, decay: 0.15 } },
            harmonics_R: { waveform: 'sawtooth', detune: 5, filterEnvelope: { amount: 4.0, attack: 0.01, decay: 0.15 } }
        }
    },
    reese: {
        label: 'Reese Bass',
        layers: {
            mid_sub: { wavetable: 'reese', detune: 0, gain: 0.8 },
            harmonics_L: { wavetable: 'reese', detune: -15, pan: -0.4, gain: 0.6 },
            harmonics_R: { wavetable: 'reese', detune: 15, pan: 0.4, gain: 0.6 }
        }
    },
    donk: {
        label: 'Donk / FM',
        layers: {
            mid_sub: { waveform: 'sine', fmConfig: { enabled: true, ratio: 2, index: 100 }, envelope: { decay: 0.2 } },
            harmonics_L: { wavetable: 'metallic', fmConfig: { enabled: true, ratio: 3, index: 50 }, envelope: { decay: 0.15 } },
            harmonics_R: { wavetable: 'metallic', fmConfig: { enabled: true, ratio: 3, index: 50 }, envelope: { decay: 0.15 } }
        }
    },
    acid: {
        label: 'Acid',
        layers: {
            mid_sub: { waveform: 'sawtooth', filter: { type: 'lowpass', Q: 8 }, filterEnvelope: { amount: 5.0, decay: 0.3 } },
            harmonics_L: { waveform: 'square', distortion: { enabled: true, drive: 2.0 }, filter: { Q: 6 }, filterEnvelope: { amount: 4.0 } },
            harmonics_R: { waveform: 'square', distortion: { enabled: true, drive: 2.0 }, filter: { Q: 6 }, filterEnvelope: { amount: 4.0 } }
        }
    },
    growl: {
        label: 'Growl',
        layers: {
            mid_sub: { wavetable: 'warm_saw', filter: { type: 'lowpass' }, lfo: { enabled: true, rate: 4, depth: 0.6, target: 'frequency' } },
            harmonics_L: { wavetable: 'hollow', distortion: { enabled: true, drive: 1.5 }, lfo: { enabled: true, rate: 4, depth: 0.8 } },
            harmonics_R: { wavetable: 'hollow', distortion: { enabled: true, drive: 1.5 }, lfo: { enabled: true, rate: 4, depth: 0.8 } }
        }
    }
};

// Kept for backward compatibility but mapped to archetypes if possible
export const BASS_RANGE_CONFIG = {
    low: { label: 'Low / Sub', archetype: 'sub' },
    mid: { label: 'Mid / Harmonic', archetype: 'pluck' },
    high: { label: 'High / Textural', archetype: 'reese' }
};

function getBassRangeConfig(range = 'mid') {
    return BASS_RANGE_CONFIG[range] || BASS_RANGE_CONFIG.mid;
}

function getLayerProfile(layerId) {
    return BASS_LAYER_PROFILES[layerId] || BASS_LAYER_PROFILES.default;
}

export function applyBassArchetype(glyph, archetypeKey) {
    if (!glyph || glyph.kind !== 'sound') return;

    const key = archetypeKey || 'pluck';
    const archetype = BASS_ARCHETYPES[key] || BASS_ARCHETYPES.pluck;

    glyph.bassArchetype = key;
    glyph.visual.label = archetype.label; // Optional visual debug

    glyph.layers.forEach(layer => {
        const layerConfig = archetype.layers[layer.id];
        if (!layerConfig) return;

        // Apply Waveform / Wavetable
        if (layerConfig.waveform) layer.oscConfig.waveform = layerConfig.waveform;
        if (layerConfig.wavetable) layer.oscConfig.wavetable = layerConfig.wavetable;

        // Apply Detune
        if (typeof layerConfig.detune === 'number') layer.oscConfig.detune = layerConfig.detune;

        // Apply Gain
        if (typeof layerConfig.gain === 'number') layer.envelope.gain = layerConfig.gain;

        // Apply Envelope overrides
        if (layerConfig.envelope) {
            Object.assign(layer.envelope, layerConfig.envelope);
        }

        // Apply Filter
        if (layerConfig.filter) {
            if (layerConfig.filter.type) layer.filter.type = layerConfig.filter.type;
            if (layerConfig.filter.freq) layer.filter.frequency = layerConfig.filter.freq;
            if (layerConfig.filter.Q) layer.filter.Q = layerConfig.filter.Q;
        }

        // Apply Filter Envelope
        if (layerConfig.filterEnvelope) {
            layer.filter.envelope = { ...layerConfig.filterEnvelope };
        } else {
            delete layer.filter.envelope; // Remove if not in archetype
        }

        // Apply Distortion
        if (layerConfig.distortion) {
            layer.distortion = { ...layerConfig.distortion };
        } else {
            delete layer.distortion;
        }

        // Apply FM
        if (layerConfig.fmConfig) {
            layer.fmConfig = { ...layerConfig.fmConfig };
        }

        // Apply LFO
        if (layerConfig.lfo) {
            layer.lfo = { ...layerConfig.lfo };
        }
    });

    return archetype;
}

// Deprecated wrapper
export function applyBassRange(glyph, range = 'mid') {
    const config = BASS_RANGE_CONFIG[range] || BASS_RANGE_CONFIG.mid;
    return applyBassArchetype(glyph, config.archetype);
}
