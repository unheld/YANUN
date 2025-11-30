// Golden Ratio (φ) utilities for organic parameter scaling

export const PHI = 1.618033988749895;
export const PHI_INV = 1 / PHI; // ≈ 0.618

/**
 * Apply φ-based exponential curve to a normalized value (0-1)
 * Creates natural-feeling transitions
 */
export function phiCurve(x) {
    // Use φ as the exponential base for organic scaling
    return Math.pow(x, PHI_INV);
}

/**
 * Scale a value using φ ratio between min and max
 */
export function phiScale(value, min, max) {
    const range = max - min;
    return min + (phiCurve(value) * range);
}

/**
 * Create φ-balanced ADSR envelope from base time
 * Uses golden ratio to distribute envelope stages naturally
 */
export function phiEnvelope(baseTime = 0.1) {
    return {
        attack: baseTime * PHI_INV * PHI_INV,  // Shortest
        decay: baseTime * PHI_INV,              // Short
        sustain: PHI_INV,                        // φ-based level
        release: baseTime                        // Base time
    };
}

/**
 * Map a macro value (0-1) to a parameter range with φ curve
 */
export function phiMap(macro, min, max, invert = false) {
    const normalized = invert ? (1 - macro) : macro;
    return phiScale(normalized, min, max);
}
