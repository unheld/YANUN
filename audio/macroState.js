import { phiMap, PHI_INV } from '../utils/phiUtils.js';

/**
 * MacroState - High-level parameter control
 * Maps 5 macro knobs to multiple layer parameters
 */
export class MacroState {
    constructor() {
        // All macros normalized 0-1
        this.weight = 0;  // Density/thickness
        this.snap = 0;    // Attack sharpness
        this.smear = 0;   // Time blur/release
        this.chaos = 0;   // Randomization
        this.air = 0;     // Brightness
    }

    /**
     * Apply macro state to a GlyphLayer
     * Modifies layer parameters based on macro values
     */
    applyToLayer(layer) {
        // WEIGHT: Affects gain and filter resonance
        const gainMult = phiMap(this.weight, 0.5, 1.2);
        layer.envelope.gain *= gainMult;
        layer.filter.Q = phiMap(this.weight, 0.5, 3.0);

        // SNAP: Affects envelope attack and decay
        const snapFactor = 1 - this.snap; // Invert: high snap = short times
        layer.envelope.attack *= phiMap(snapFactor, 0.5, 2.0);
        layer.envelope.decay *= phiMap(snapFactor, 0.5, 2.0);

        // SMEAR: Affects release and sustain
        layer.envelope.release *= phiMap(this.smear, 0.5, 3.0);
        layer.envelope.sustain = Math.min(1.0, layer.envelope.sustain + (this.smear * 0.3));

        // CHAOS: Affects detune (for oscillators)
        if (layer.sourceType === 'osc') {
            const chaosDetune = phiMap(this.chaos, 0, 15);
            layer.oscConfig.detune += (Math.random() - 0.5) * chaosDetune;
        }

        // AIR: Affects filter cutoff frequency
        if (layer.filter.type === 'lowpass') {
            layer.filter.frequency *= phiMap(this.air, 0.7, 1.5);
        } else if (layer.filter.type === 'highpass') {
            layer.filter.frequency *= phiMap(this.air, 0.5, 1.2, true); // Inverted
        }
    }

    /**
     * Get reverb send amount based on Smear macro
     */
    getReverbSend() {
        return phiMap(this.smear, 0.0, 0.5);
    }

    /**
     * Create a glyph with macro-applied characteristics
     */
    applyToGlyph(glyph) {
        glyph.layers.forEach(layer => this.applyToLayer(layer));
    }

    /**
     * Set macro value with clamping
     */
    set(name, value) {
        const clamped = Math.max(0, Math.min(1, value));
        if (this.hasOwnProperty(name)) {
            this[name] = clamped;
        }
    }
}
