import { Glyph, GlyphLayer } from '../core/dataModel.js';

// Flavor curve (0 = tight/clicky, 1 = heavy/dubby)
const FLAVOR_POINTS = [
    { f: 0.0, bodyDecay: 0.08, bodyGain: 0.4, pitchAmt: 4, pitchDec: 0.025, clickGain: 0.25, filter: 320 },
    { f: 0.33, bodyDecay: 0.14, bodyGain: 0.55, pitchAmt: 7, pitchDec: 0.035, clickGain: 0.18, filter: 260 },
    { f: 0.66, bodyDecay: 0.2, bodyGain: 0.7, pitchAmt: 11, pitchDec: 0.05, clickGain: 0.12, filter: 220 },
    { f: 1.0, bodyDecay: 0.28, bodyGain: 0.9, pitchAmt: 16, pitchDec: 0.07, clickGain: 0.08, filter: 180 }
];

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const lerp = (a, b, t) => a + (b - a) * t;
export const sampleKickFlavor = (flavor, key) => {
    const f = clamp01(flavor);
    for (let i = 0; i < FLAVOR_POINTS.length - 1; i++) {
        const a = FLAVOR_POINTS[i];
        const b = FLAVOR_POINTS[i + 1];
        if (f >= a.f && f <= b.f) {
            const t = (f - a.f) / (b.f - a.f || 1e-6);
            return lerp(a[key], b[key], t);
        }
    }
    return FLAVOR_POINTS[FLAVOR_POINTS.length - 1][key];
};

// Visual configuration for kick drum
export const visual = {
    color: '#ff3366', // Red for kicks
    shape: 'sphere',
    radius: 16,
    wireframe: false,
    z: 0 // Will be randomized on creation
};

// Note settings for kick drum
export const noteSettings = {
    degree: 0,
    octaveOffset: -2,
    midiMin: 28, // Keep near low drum range
    midiMax: 60
};

// Default parameters
export const defaults = {
    velocity: 1.0,
    lengthSteps: 1,
    kickFlavor: 0.45
};

/**
 * Create audio layers for kick drum
 * @param {Glyph} glyph - The glyph to add layers to
 */
export function createLayers(glyph, flavor = defaults.kickFlavor) {
    const clampedFlavor = clamp01(flavor);

    // Layer 1: Sample body (attack/texture)
    const kick = new GlyphLayer('kick', 'sample');
    kick.sampleConfig.sampleName = 'kick_test';
    kick.sampleConfig.playbackRate = 1.0;
    kick.sampleConfig.baseNote = 36; // C2 - matches the kick's frequency range
    kick.envelope.attack = 0.001;
    kick.envelope.decay = 0.18 + sampleKickFlavor(clampedFlavor, 'bodyDecay') * 0.5; // ties to flavor
    kick.envelope.gain = 0.8;
    kick.filter.type = 'lowpass';
    kick.filter.frequency = sampleKickFlavor(clampedFlavor, 'filter');
    kick.filter.safeRange = [200, 12000];
    glyph.addLayer(kick);

    // Layer 2: Osc body with pitch drop
    const body = new GlyphLayer('body', 'osc');
    body.oscConfig.waveform = 'sine';
    body.pitchOffset = 0;
    body.envelope.attack = 0.001;
    body.envelope.decay = sampleKickFlavor(clampedFlavor, 'bodyDecay');
    body.envelope.release = Math.max(0.03, body.envelope.decay * 0.6);
    body.envelope.gain = sampleKickFlavor(clampedFlavor, 'bodyGain');
    body.filter.type = 'lowpass';
    body.filter.frequency = Math.max(120, sampleKickFlavor(clampedFlavor, 'filter'));
    body.filter.safeRange = [40, 600];
    const pitchAmt = sampleKickFlavor(clampedFlavor, 'pitchAmt');
    const pitchDec = sampleKickFlavor(clampedFlavor, 'pitchDec');
    body.pitchEnv = { amount: pitchAmt, decay: pitchDec };
    glyph.addLayer(body);

    // Layer 3: Optional click transient (noise)
    const click = new GlyphLayer('click', 'noise');
    click.envelope.attack = 0.001;
    click.envelope.decay = 0.008;
    click.envelope.release = 0.01;
    click.envelope.gain = sampleKickFlavor(clampedFlavor, 'clickGain');
    click.filter.type = 'highpass';
    click.filter.frequency = 2500;
    click.filter.safeRange = [2000, 16000];
    glyph.addLayer(click);
}

export function applyKickFlavorToLayers(glyph, flavor = defaults.kickFlavor) {
    if (!glyph?.layers?.length) return;
    const clamped = clamp01(flavor);
    glyph.layers.forEach(layer => {
        if (layer.id === 'body') {
            const pitchAmt = sampleKickFlavor(clamped, 'pitchAmt');
            const pitchDec = sampleKickFlavor(clamped, 'pitchDec');
            layer.pitchEnv = { amount: pitchAmt, decay: pitchDec };
            layer.envelope.decay = sampleKickFlavor(clamped, 'bodyDecay');
            layer.envelope.release = Math.max(0.02, layer.envelope.decay * 0.6);
            layer.envelope.gain = sampleKickFlavor(clamped, 'bodyGain');
            if (layer.filter) {
                layer.filter.frequency = Math.max(120, sampleKickFlavor(clamped, 'filter'));
            }
        } else if (layer.id === 'kick') {
            if (layer.filter) {
                layer.filter.frequency = sampleKickFlavor(clamped, 'filter');
            }
            layer.envelope.decay = 0.18 + sampleKickFlavor(clamped, 'bodyDecay') * 0.5;
        } else if (layer.id === 'click') {
            layer.envelope.gain = sampleKickFlavor(clamped, 'clickGain');
        }
    });
}

/**
 * Create a kick drum glyph
 * @param {string} id - Unique glyph ID
 * @param {number} x - X position
 * @param {number} y - Y position
 * @param {number} step - Step index in the loop
 * @returns {Glyph} The created kick glyph
 */
export function create(id, x, y, step = 0) {
    const glyph = new Glyph(id, x, y, step, 'kick');
    glyph.kickFlavor = defaults.kickFlavor;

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
    glyph.kickFlavor = defaults.kickFlavor;

    // Create audio layers
    createLayers(glyph, glyph.kickFlavor);

    return glyph;
}
