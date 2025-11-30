import { Glyph, GlyphLayer } from '../core/dataModel.js';

// Flavor curve points (0 = tiny click, 0.33 = classic, 0.66 = tonal/foley, 1 = dubstep)
const FLAVOR_POINTS = [
    { f: 0.0, toneDecay: 0.02, noiseDecay: 0.05, toneGain: 0.12, noiseGain: 0.18 },
    { f: 0.33, toneDecay: 0.12, noiseDecay: 0.18, toneGain: 0.4, noiseGain: 0.65 },
    { f: 0.66, toneDecay: 0.22, noiseDecay: 0.12, toneGain: 0.55, noiseGain: 0.35 },
    { f: 1.0, toneDecay: 0.36, noiseDecay: 0.45, toneGain: 0.75, noiseGain: 0.85 }
];

// Pitch sweep curve (semitone amount, seconds decay)
// 0   : glitchy click (2-3 st, 5-10 ms)
// 0.33: classic snap (4-8 st, 10-25 ms)
// 0.66: tonal/foley (0-2 st, short)
// 1.0 : dubstep whack (7-12 st, 20-40 ms)
const PITCH_POINTS = [
    { f: 0.0, amountMin: 2, amountMax: 3, decayMin: 0.005, decayMax: 0.01 },
    { f: 0.33, amountMin: 4, amountMax: 8, decayMin: 0.01, decayMax: 0.025 },
    { f: 0.66, amountMin: 0, amountMax: 2, decayMin: 0.008, decayMax: 0.016 },
    { f: 1.0, amountMin: 7, amountMax: 12, decayMin: 0.02, decayMax: 0.04 }
];

const clamp01 = (value) => Math.max(0, Math.min(1, value));

const lerp = (a, b, t) => a + (b - a) * t;

const sampleFlavorCurve = (flavor, key) => {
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

const samplePitchCurve = (flavor) => {
    const f = clamp01(flavor);
    for (let i = 0; i < PITCH_POINTS.length - 1; i++) {
        const a = PITCH_POINTS[i];
        const b = PITCH_POINTS[i + 1];
        if (f >= a.f && f <= b.f) {
            const t = (f - a.f) / (b.f - a.f || 1e-6);
            const amount = lerp(a.amountMin, b.amountMin, t) + Math.random() * (lerp(a.amountMax, b.amountMax, t) - lerp(a.amountMin, b.amountMin, t));
            const decay = lerp(a.decayMin, b.decayMin, t) + Math.random() * (lerp(a.decayMax, b.decayMax, t) - lerp(a.decayMin, b.decayMin, t));
            return { amount, decay };
        }
    }
    const last = PITCH_POINTS[PITCH_POINTS.length - 1];
    return { amount: last.amountMax, decay: last.decayMax };
};

// Helpers requested: decay and gain pairs from snareFlavor
export const getSnareDecay = (flavor = 0.5) => ({
    toneDecay: sampleFlavorCurve(flavor, 'toneDecay'),
    noiseDecay: sampleFlavorCurve(flavor, 'noiseDecay')
});

export const getSnareGain = (flavor = 0.5) => ({
    toneGain: sampleFlavorCurve(flavor, 'toneGain'),
    noiseGain: sampleFlavorCurve(flavor, 'noiseGain')
});

export const applySnareFlavorToLayers = (glyph, flavor = 0.5) => {
    if (!glyph?.layers?.length) return;
    // Let velocity bias flavor: louder pushes toward dub/classic, softer toward click/tonal
    const vel = Number.isFinite(glyph?.velocity) ? glyph.velocity : 0.85;
    const velBias = (vel - 0.5) * 0.3; // -0.15..+0.15
    const clamped = clamp01(flavor + velBias);
    const { toneDecay, noiseDecay } = getSnareDecay(clamped);
    const { toneGain, noiseGain } = getSnareGain(clamped);
    // Noise filter: clicky = tighter/brighter, dubstep = wider/warmer
    const noiseFreq =
        2000 +
        clamped * 2200 -                     // open up with flavor
        (clamped < 0.4 ? 200 : 0);           // extra brightness for clicky
    const noiseQ = 0.8 + (1 - clamped) * 2;  // higher Q when clicky, wider when dubby

    glyph.layers.forEach(layer => {
        if (layer.id === 'tone') {
            layer.envelope.decay = toneDecay;
            layer.envelope.release = Math.max(0.03, toneDecay * 0.6);
            layer.envelope.gain = toneGain;
            const { amount, decay } = samplePitchCurve(clamped);
            layer.pitchEnv = { amount, decay };
            // Subtle stereo life: widen with flavor
            const panJitter = (Math.random() - 0.5) * 0.1;
            layer.pan = Math.max(-0.4, Math.min(0.4, (layer.pan || 0) + (clamped - 0.5) * 0.2 + panJitter));
        } else if (layer.id === 'noise') {
            layer.envelope.decay = noiseDecay;
            layer.envelope.release = Math.max(0.04, noiseDecay * 0.65);
            layer.envelope.gain = noiseGain;
            if (layer.filter) {
                layer.filter.frequency = Math.max(500, Math.min(12000, noiseFreq));
                // Micro-variation: flavor plus small jitter to avoid stasis
                const qJitter = (Math.random() - 0.5) * 0.3;
                layer.filter.Q = Math.max(0.5, Math.min(6, noiseQ + qJitter));
            }
        }
    });
};

// Visual configuration for snare drum
export const visual = {
    color: '#ffaa33', // Orange for snares
    shape: 'box',
    radius: 16,
    wireframe: false,
    z: 0 // Will be randomized on creation
};

// Note settings for snare drum
export const noteSettings = {
    degree: 2,
    octaveOffset: -1,
    midiMin: 48, // Mid register to keep body audible
    midiMax: 100
};

// Default parameters
export const defaults = {
    velocity: 0.85,
    lengthSteps: 1,
    snareFlavor: 0.45
};

/**
 * Create audio layers for snare drum
 * @param {Glyph} glyph - The glyph to add layers to
 */
export function createLayers(glyph, flavor = defaults.snareFlavor) {
    // Layer 1: Tone
    const tone = new GlyphLayer('tone', 'osc');
    tone.oscConfig.waveform = 'triangle';
    tone.pitchOffset = 0;
    tone.envelope.attack = 0.01;
    tone.envelope.decay = 0.15; // Will be overridden by flavor
    tone.envelope.release = 0.09;
    tone.envelope.gain = 0.5;
    tone.filter.safeRange = [150, 4000];
    glyph.addLayer(tone);

    // Layer 2: Noise body
    const noise = new GlyphLayer('noise', 'sample');
    noise.sampleConfig.sampleName = 'snare_test';
    noise.envelope.attack = 0.01;
    noise.envelope.decay = 0.2; // Will be overridden by flavor
    noise.envelope.release = 0.1;
    noise.envelope.gain = 0.7;
    noise.filter.type = 'bandpass';
    noise.filter.frequency = 1500;
    noise.filter.safeRange = [800, 8000];
    glyph.addLayer(noise);

    applySnareFlavorToLayers(glyph, flavor);
}

/**
 * Create a snare drum glyph
 * @param {string} id - Unique glyph ID
 * @param {number} x - X position
 * @param {number} y - Y position
 * @param {number} step - Step index in the loop
 * @returns {Glyph} The created snare glyph
 */
export function create(id, x, y, step = 0) {
    const glyph = new Glyph(id, x, y, step, 'snare');
    glyph.snareFlavor = defaults.snareFlavor;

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
    glyph.snareFlavor = defaults.snareFlavor;

    // Create audio layers
    createLayers(glyph, glyph.snareFlavor);

    return glyph;
}
