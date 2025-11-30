import { Glyph, GlyphLayer } from '../core/dataModel.js';

// Visual configuration for pad
export const visual = {
    color: '#66ff66', // Green for pads
    shape: 'torus',
    radius: 40, // Larger
    wireframe: false,
    z: 0 // Will be randomized on creation
};

// Note settings for pad
export const noteSettings = {
    degree: 3,
    octaveOffset: 0,
    midiMin: 40,  // Keep pads above low mud
    midiMax: 96   // Avoid overly bright whistle pads
};

// Default parameters
export const defaults = {
    velocity: 0.65,
    lengthSteps: 4,
    chordMode: 'triad' // 'none', 'triad', 'seventh'
};

/**
 * Create audio layers for pad
 * @param {Glyph} glyph - The glyph to add layers to
 */
export function createLayers(glyph) {
    // Layer 1: Main tone
    const main = new GlyphLayer('main', 'osc');
    main.oscConfig.waveform = 'sawtooth';
    main.pitchOffset = 0;
    main.envelope.attack = 0.3;
    main.envelope.decay = 1.0;
    main.envelope.gain = 0.4;
    main.filter.type = 'lowpass';
    main.filter.frequency = 2000;
    main.filter.safeRange = [400, 8000];
    main.chordMode = glyph.chordMode;
    glyph.addLayer(main);

    // Layer 2: Detune layer
    const detune = new GlyphLayer('detune', 'osc');
    detune.oscConfig.waveform = 'sawtooth';
    detune.pitchOffset = 0;
    detune.oscConfig.detune = 7; // Slight detune
    detune.envelope.attack = 0.3;
    detune.envelope.decay = 1.0;
    detune.envelope.gain = 0.3;
    detune.filter.type = 'lowpass';
    detune.filter.frequency = 2000;
    detune.filter.safeRange = [400, 8000];
    detune.pan = -0.3; // Slightly left
    detune.chordMode = glyph.chordMode;
    glyph.addLayer(detune);
}

/**
 * Create a pad glyph
 * @param {string} id - Unique glyph ID
 * @param {number} x - X position
 * @param {number} y - Y position
 * @param {number} step - Step index in the loop
 * @returns {Glyph} The created pad glyph
 */
export function create(id, x, y, step = 0) {
    const glyph = new Glyph(id, x, y, step, 'pad');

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
    glyph.chordMode = defaults.chordMode;

    // Create audio layers
    createLayers(glyph);

    return glyph;
}
