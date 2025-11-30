import { Glyph, GlyphLayer } from '../core/dataModel.js';
import { applyBassArchetype, BASS_ARCHETYPES } from '../scales/bassConfig.js';
import { randomBetween } from '../utils/randomUtils.js';

// Visual configuration for bass
export const visual = {
    color: '#9933ff', // Purple for bass
    shape: 'sphere',
    radius: 25,
    wireframe: true,
    z: 0 // Will be randomized on creation
};

// Note settings for bass
export const noteSettings = {
    degree: 0,
    octaveOffset: -3,
    midiMin: 28, // Keep subs above E1 (~41 Hz) to stay audible on most systems
    midiMax: 84  // Cap around C6 to avoid thin bass
};

// Default parameters
export const defaults = {
    velocity: 0.95,
    lengthSteps: 1,
    fmConfig: {
        enabled: true,
        ratio: 2, // Modulator frequency ratio (e.g. 2 = octave up)
        index: 50 // Modulation depth
    }
};

/**
 * Create audio layers for bass
 * @param {Glyph} glyph - The glyph to add layers to
 */
export function createLayers(glyph) {
    // ========================================================================
    // 3-RANGE BASS ARCHITECTURE
    // ========================================================================
    // Range 1: Deep Sub (20-40 Hz) - MONO - Felt, not heard
    // Range 2: Mid Sub / Fundamental (40-80 Hz) - MONO - The "meat" of the bass
    // Range 3: Harmonics (80-400 Hz) - STEREO - Definition and space
    // ========================================================================

    // Layer 1: Deep Sub Bass (20-40 Hz range) - MONO
    const deepSub = new GlyphLayer('deep_sub', 'osc');
    deepSub.oscConfig.waveform = 'sine';       // Pure fundamental for deepest sub
    deepSub.pitchOffset = -12;                  // One octave below root
    deepSub.pan = 0;                            // ✅ MONO - critical for sub power
    deepSub.envelope.attack = 0.01;             // Very tight attack
    deepSub.envelope.decay = 0.18;               // Longer decay for sub weight
    deepSub.envelope.gain = 0.55;                // Moderate - felt more than heard
    deepSub.filter.type = 'lowpass';
    deepSub.filter.frequency = 120;
    deepSub.filter.safeRange = [30, 120];       // Keep sub filters low
    deepSub.fmConfig = glyph.fmConfig;
    glyph.addLayer(deepSub);

    // Layer 2: Mid Sub / Fundamental (40-80 Hz range) - MONO
    // THIS IS THE MOST IMPORTANT LAYER - the core bass frequency
    const midSub = new GlyphLayer('mid_sub', 'osc');
    midSub.oscConfig.waveform = 'triangle';     // Warmer than sine, cleaner than saw
    midSub.pitchOffset = 0;                     // ✅ AT ROOT NOTE - the fundamental!
    midSub.pan = 0;                             // ✅ MONO - keep power centered
    midSub.envelope.attack = 0.02;
    midSub.envelope.decay = 0.16;
    midSub.envelope.gain = 0.85;                 // ✅ LOUDEST - this is the punch
    midSub.filter.type = 'lowpass';
    midSub.filter.frequency = 180;              // Clean sub focus, remove excess highs
    midSub.filter.safeRange = [60, 400];
    // NEW: Filter Envelope for "pluck"
    midSub.filter.envelope = {
        amount: 2.0,    // Sweep up to 3x frequency
        attack: 0.01,
        decay: 0.15,
        sustain: 0.0
    };
    midSub.fmConfig = glyph.fmConfig;
    glyph.addLayer(midSub);

    // Layer 3a & 3b: Harmonics / Definition (80-400 Hz range) - STEREO
    // Split into L/R channels with slight detuning for width and space

    // Layer 3a: Harmonics LEFT
    const harmonicsL = new GlyphLayer('harmonics_L', 'osc');
    harmonicsL.oscConfig.waveform = 'sawtooth';  // Rich harmonics for definition
    harmonicsL.oscConfig.detune = -3;            // Slight detune for stereo width
    harmonicsL.pitchOffset = 0;                  // Same as root
    harmonicsL.pan = -0.35;                      // ✅ STEREO LEFT
    harmonicsL.envelope.attack = 0.02;
    harmonicsL.envelope.decay = 0.14;            // Slightly shorter for tightness
    harmonicsL.envelope.gain = 0.3;             // Moderate - adds presence
    harmonicsL.filter.type = 'lowpass';
    harmonicsL.filter.frequency = 400;           // Higher cutoff for audible definition
    harmonicsL.filter.Q = 1.4;                   // Slight resonance for character
    harmonicsL.filter.safeRange = [200, 2000];
    // NEW: Filter Envelope & Distortion
    harmonicsL.filter.envelope = {
        amount: 3.0,
        attack: 0.02,
        decay: 0.2,
        sustain: 0.2
    };
    harmonicsL.distortion = {
        enabled: true,
        drive: 1.5,
        send: 0.4
    };
    harmonicsL.fmConfig = glyph.fmConfig;
    glyph.addLayer(harmonicsL);

    // Layer 3b: Harmonics RIGHT
    const harmonicsR = new GlyphLayer('harmonics_R', 'osc');
    harmonicsR.oscConfig.waveform = 'sawtooth';  // Match left channel
    harmonicsR.oscConfig.detune = 3;             // Opposite detune for width
    harmonicsR.pitchOffset = 0;                  // Same as root
    harmonicsR.pan = 0.35;                       // ✅ STEREO RIGHT
    harmonicsR.envelope.attack = 0.02;
    harmonicsR.envelope.decay = 0.14;
    harmonicsR.envelope.gain = 0.3;             // Match left
    harmonicsR.filter.type = 'lowpass';
    harmonicsR.filter.frequency = 400;
    harmonicsR.filter.Q = 1.4;
    harmonicsR.filter.safeRange = [200, 2000];
    // NEW: Filter Envelope & Distortion (match Left)
    harmonicsR.filter.envelope = {
        amount: 3.0,
        attack: 0.02,
        decay: 0.2,
        sustain: 0.2
    };
    harmonicsR.distortion = {
        enabled: true,
        drive: 1.5,
        send: 0.4
    };
    harmonicsR.fmConfig = glyph.fmConfig;
    glyph.addLayer(harmonicsR);
}

/**
 * Create a bass glyph
 * @param {string} id - Unique glyph ID
 * @param {number} x - X position
 * @param {number} y - Y position
 * @param {number} step - Step index in the loop
 * @returns {Glyph} The created bass glyph
 */
export function create(id, x, y, step = 0) {
    const glyph = new Glyph(id, x, y, step, 'bass');

    // Apply visual settings
    Object.assign(glyph.visual, {
        ...visual,
        z: (Math.random() * 120) - 60 // Randomize depth
    });

    // Apply note settings
    Object.assign(glyph.noteSettings, noteSettings);

    // Apply defaults
    glyph.velocity = defaults.velocity;
    glyph.lengthSteps = defaults.lengthSteps;
    glyph.fmConfig = defaults.fmConfig;

    // Create audio layers
    createLayers(glyph);

    // Apply a random archetype
    const archetypes = Object.keys(BASS_ARCHETYPES);
    const randomArchetype = archetypes[Math.floor(Math.random() * archetypes.length)];
    applyBassArchetype(glyph, randomArchetype);

    return glyph;
}
