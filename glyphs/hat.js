import { Glyph, GlyphLayer } from '../core/dataModel.js';

// Flavor curve (0 = tight/clicky, 1 = splashy/washy)
const FLAVOR_POINTS = [
    { f: 0.0, decay: 0.015, gain: 0.25, filter: 14000, q: 3.0, pan: 0.02 },
    { f: 0.33, decay: 0.04, gain: 0.35, filter: 11500, q: 2.2, pan: 0.08 },
    { f: 0.66, decay: 0.08, gain: 0.4, filter: 9000, q: 1.6, pan: 0.15 },
    { f: 1.0, decay: 0.16, gain: 0.5, filter: 7500, q: 1.2, pan: 0.25 }
];

const clamp01 = (value) => Math.max(0, Math.min(1, value));
const lerp = (a, b, t) => a + (b - a) * t;

const sampleFlavor = (flavor, key) => {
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

// Visual configuration for closed hat
export const closedVisual = {
    color: '#33ffff',
    shape: 'octa',
    radius: 12,
    wireframe: false,
    z: 0
};

// Visual configuration for open hat
export const openVisual = {
    color: '#33ffff',
    shape: 'octa',
    radius: 24,
    wireframe: true,
    z: 0
};

// Note settings for hats
export const noteSettings = {
    degree: 4,
    octaveOffset: -1,
    midiMin: 60, // Hats live higher
    midiMax: 120
};

// Default parameters for closed hat
export const closedDefaults = {
    velocity: 0.55,
    lengthSteps: 1,
    hatFlavor: 0.4
};

// Default parameters for open hat
export const openDefaults = {
    velocity: 0.8,
    lengthSteps: 2,
    hatFlavor: 0.6 // Slightly washier by default for opens
};

export const applyHatFlavorToLayers = (glyph, flavor = 0.5, variantOverride = null) => {
    if (!glyph?.layers?.length) return;
    const vel = Number.isFinite(glyph?.velocity) ? glyph.velocity : 0.6;
    const velBias = (vel - 0.5) * 0.25; // -0.125..+0.125
    const clamped = clamp01(flavor + velBias);
    const decayBase = sampleFlavor(clamped, 'decay');
    const gainBase = sampleFlavor(clamped, 'gain');
    const filterBase = sampleFlavor(clamped, 'filter');
    const qBase = sampleFlavor(clamped, 'q');
    const panBase = sampleFlavor(clamped, 'pan');
    // Playback rate tilt: higher velocity/flavor brightens
    const rateTilt = 1 + (vel - 0.5) * 0.1 + (clamped - 0.5) * 0.08;
    const rateScale = Math.max(0.85, Math.min(1.25, rateTilt));
    // Stereo motion depth: more for splashy flavors
    const panLfoDepth = 0.03 + clamped * 0.08; // 0.03..0.11
    const getBaseRate = (layer) => {
        if (!layer?.sampleConfig) return 1;
        if (layer.sampleConfig._basePlaybackRate == null) {
            layer.sampleConfig._basePlaybackRate = layer.sampleConfig.playbackRate || 1;
        }
        return layer.sampleConfig._basePlaybackRate;
    };
    const getBasePan = (layer) => {
        if (layer._basePan == null) {
            layer._basePan = layer.pan || 0;
        }
        return layer._basePan;
    };

    const variant = variantOverride || glyph.hatVariant || 'closed';
    const decayMult = variant === 'open' ? 2.0 : 1.0;
    const gainMult = variant === 'open' ? 1.2 : 1.0;
    const filterTilt = variant === 'open' ? -1200 : 0; // open hats slightly darker
    const panTilt = variant === 'open' ? 0.05 : 0;

    glyph.layers.forEach(layer => {
        if (layer.id === 'noise') {
            const decay = decayBase * decayMult;
            layer.envelope.decay = decay;
            layer.envelope.release = Math.max(0.01, decay * 0.75);
            layer.envelope.gain = gainBase * gainMult;
            layer.sampleConfig.playbackRate = getBaseRate(layer) * rateScale;
            if (layer.filter) {
                const freqJitter = (Math.random() - 0.5) * 800;
                const qJitter = (Math.random() - 0.5) * 0.25;
                layer.filter.frequency = Math.max(2000, Math.min(18000, filterBase + filterTilt + freqJitter));
                layer.filter.Q = Math.max(0.5, Math.min(6, qBase + qJitter));
            }
            const panJitter = (Math.random() - 0.5) * 0.1;
            const basePan = getBasePan(layer);
            layer.pan = Math.max(-0.5, Math.min(0.5, basePan + panBase + panTilt + panJitter - 0.05));
            // Subtle LFO-like wander: a tiny random offset per apply to emulate motion
            const wander = (Math.random() - 0.5) * panLfoDepth;
            layer.pan = Math.max(-0.6, Math.min(0.6, layer.pan + wander));
        } else if (layer.id === 'shimmer') {
            // Optionally drop shimmer on clicky flavors for contrast
            if (variant === 'open') {
                const dropChance = clamped < 0.3 ? 0.25 : (clamped < 0.5 ? 0.12 : 0.05);
                if (Math.random() < dropChance) {
                    layer.enabled = false;
                    return;
                }
            }
            layer.enabled = true;

            const decay = decayBase * 2.4;
            layer.envelope.decay = decay;
            layer.envelope.release = Math.max(0.05, decay * 0.7);
            // Shimmer presence varies with flavor and velocity
            const gainTilt = 0.6 + clamped * 0.6 + vel * 0.3; // ~0.6..1.5
            layer.envelope.gain = gainBase * 0.75 * gainTilt;
            layer.sampleConfig.playbackRate = getBaseRate(layer) * rateScale;
            // Tiny flavor-driven pitch sweep: up for tight, down for washy
            const pitchBlend = (clamped - 0.5) * 2; // -1..1
            const amount = pitchBlend < 0
                ? Math.abs(pitchBlend) * 3     // tighter -> up 0..3 st
                : -Math.abs(pitchBlend) * 5;   // washy -> down 0..5 st
            const decayPitch = 0.015 + Math.abs(pitchBlend) * 0.03;
            layer.pitchEnv = { amount, decay: decayPitch };
            if (layer.filter) {
                const freqJitter = (Math.random() - 0.5) * 600;
                layer.filter.frequency = Math.max(1500, Math.min(16000, (filterBase * 0.75) + freqJitter));
                layer.filter.Q = Math.max(0.5, Math.min(5, qBase * 0.8));
            }
            const panJitter = (Math.random() - 0.5) * 0.15;
            const basePan = getBasePan(layer);
            layer.pan = Math.max(-0.7, Math.min(0.7, basePan + panBase * 1.2 + panTilt + panJitter));
            const wander = (Math.random() - 0.5) * (panLfoDepth * 1.1);
            layer.pan = Math.max(-0.75, Math.min(0.75, layer.pan + wander));
        }
    });
};

/**
 * Create audio layers for hat
 * @param {Glyph} glyph - The glyph to add layers to
 * @param {string} variant - 'closed' or 'open'
 */
export function createLayers(glyph, variant = 'closed') {
    const isOpen = variant === 'open';

    // Main noise layer
    const noise = new GlyphLayer('noise', 'sample');
    noise.sampleConfig.sampleName = 'hihat_test';
    noise.sampleConfig.playbackRate = isOpen ? 1.0 : 1.6;
    noise.envelope.attack = 0.001;
    noise.envelope.decay = isOpen ? 0.3 : 0.02;
    noise.envelope.release = isOpen ? 0.35 : 0.025;
    noise.envelope.sustain = isOpen ? 0.5 : 0.0;
    noise.envelope.gain = isOpen ? 0.45 : 0.35;
    noise.filter.type = 'highpass';
    noise.filter.frequency = isOpen ? 5000 : 14000; // Will be overridden by flavor
    noise.filter.safeRange = [4000, 20000];
    glyph.addLayer(noise);

    // Open hat gets an additional shimmer layer
    if (isOpen) {
        const shimmer = new GlyphLayer('shimmer', 'sample');
        shimmer.sampleConfig.sampleName = 'hihat_test';
        shimmer.sampleConfig.playbackRate = 0.9;
        shimmer.envelope.attack = 0.01;
        shimmer.envelope.decay = 0.5; // Will be overridden by flavor
        shimmer.envelope.release = 0.6;
        shimmer.envelope.gain = 0.3;
        shimmer.filter.type = 'highpass';
        shimmer.filter.frequency = 4500; // Will be overridden by flavor
        shimmer.filter.safeRange = [3000, 20000];
        // Flavor-driven shimmer pitch blip; set in applyHatFlavorToLayers
        glyph.addLayer(shimmer);
    }

    applyHatFlavorToLayers(glyph, glyph.hatFlavor ?? (isOpen ? openDefaults.hatFlavor : closedDefaults.hatFlavor), variant);
}

/**
 * Create a hat glyph (closed or open)
 * @param {string} id - Unique glyph ID
 * @param {number} x - X position
 * @param {number} y - Y position
 * @param {number} step - Step index in the loop
 * @param {string} variant - 'closed' or 'open'
 * @returns {Glyph} The created hat glyph
 */
export function create(id, x, y, step = 0, variant = 'closed') {
    const isOpen = variant === 'open';
    const glyph = new Glyph(id, x, y, step, 'hat');
    glyph.hatVariant = variant;
    glyph.hatFlavor = isOpen ? openDefaults.hatFlavor : closedDefaults.hatFlavor;

    // Apply visual settings based on variant
    const visualConfig = isOpen ? openVisual : closedVisual;
    Object.assign(glyph.visual, {
        ...visualConfig,
        z: (Math.random() * 120) - 60 // Randomize depth
    });

    // Apply note settings
    Object.assign(glyph.noteSettings, noteSettings);

    // Apply defaults based on variant
    const defaults = isOpen ? openDefaults : closedDefaults;
    glyph.velocity = defaults.velocity;
    glyph.lengthSteps = defaults.lengthSteps;

    // Create audio layers
    createLayers(glyph, variant);

    return glyph;
}
