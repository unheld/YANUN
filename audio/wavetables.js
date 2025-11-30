/**
 * Wavetable definitions and helpers for advanced synthesis
 * Now using algorithmic generation for high-resolution waveforms.
 */

const HARMONICS = 128; // High resolution for rich low-end

// Helper to create empty arrays
const createArrays = () => ({
    real: new Float32Array(HARMONICS),
    imag: new Float32Array(HARMONICS)
});

// --- Generators ---

// Standard Sawtooth (1/n)
const genSaw = (warmth = 0) => {
    const { real, imag } = createArrays();
    for (let i = 1; i < HARMONICS; i++) {
        // Warmth rolls off highs faster
        const amp = (1 / i) * Math.pow(1 - (i / HARMONICS), warmth * 2);
        imag[i] = amp;
    }
    return { real, imag };
};

// Pulse Wave (variable duty cycle)
const genPulse = (duty) => {
    const { real, imag } = createArrays();
    for (let i = 1; i < HARMONICS; i++) {
        // Fourier series for pulse: (2/n*pi) * sin(n*pi*duty)
        imag[i] = (2 / (i * Math.PI)) * Math.sin(i * Math.PI * duty);
    }
    return { real, imag };
};

// FM-style (Bessel-ish approximation or just harmonic clusters)
const genFM = (ratio, index) => {
    const { real, imag } = createArrays();
    // Simple simulation: carrier=1, mod=ratio. Sidebands at 1 ± k*ratio
    imag[1] = 1.0; // Carrier
    for (let k = 1; k < 10; k++) {
        const sideband = 1 + k * ratio;
        if (sideband < HARMONICS && sideband === Math.floor(sideband)) {
            // Amplitude decays with order (simulating Bessel J_k(index))
            // This is a rough aesthetic approximation, not exact math
            const amp = (index / k) * 0.5;
            imag[sideband] = amp * (k % 2 === 0 ? 1 : -1);
        }
    }
    return { real, imag };
};

// Formant/Vowel (Spectral Peaks)
const genFormant = (f1, f2) => {
    const { real, imag } = createArrays();
    // Create bumps around f1 and f2 (harmonic indices)
    for (let i = 1; i < HARMONICS; i++) {
        const d1 = (i - f1) / 2; // Width divisor
        const d2 = (i - f2) / 3;
        const amp = Math.exp(-d1 * d1) + 0.5 * Math.exp(-d2 * d2);
        imag[i] = amp;
        // Randomize phase for "air"
        real[i] = (Math.random() - 0.5) * 0.1;
    }
    return { real, imag };
};

// Reese / Detuned Stack
const genReese = () => {
    const { real, imag } = createArrays();
    // Sawtooth base but with phase scrambling to simulate detuning
    for (let i = 1; i < HARMONICS; i++) {
        imag[i] = 1 / i;
        // Random phase is key for the "reese" movement when summed, 
        // but in a single wavetable it just changes the timbre shape.
        // To really get reese, we usually need unison oscillators.
        // However, we can simulate a "captured" reese moment by boosting subs.
        if (i === 1) imag[i] = 1.2; // Boost fundamental
        if (i === 2) imag[i] = 0.6; // Boost octave
    }
    return { real, imag };
};


// Helper to create a PeriodicWave from real/imag arrays
export function createPeriodicWave(context, type) {
    const def = WAVETABLES[type];
    if (!def) return null;

    // If it's already a PeriodicWave (cached), return it
    if (def.wave) return def.wave;

    let real, imag;

    // Generate if dynamic
    if (def.gen) {
        const arrays = def.gen();
        real = arrays.real;
        imag = arrays.imag;
    } else {
        // Legacy/Static support
        real = new Float32Array(def.real || HARMONICS);
        imag = new Float32Array(def.imag || HARMONICS);
    }

    const wave = context.createPeriodicWave(real, imag);
    def.wave = wave; // Cache it

    return wave;
}

// Wavetable Definitions
export const WAVETABLES = {
    // --- CLASSIC ANALOG ---
    super_saw: { gen: () => genSaw(0) },
    warm_saw: { gen: () => genSaw(0.5) },
    square_sub: {
        gen: () => {
            const { real, imag } = createArrays();
            for (let i = 1; i < HARMONICS; i += 2) imag[i] = 1 / i;
            imag[1] = 1.5; // Boost fundamental
            return { real, imag };
        }
    },

    // --- PULSE / ACID (Great for Bass) ---
    pulse_10: { gen: () => genPulse(0.10) }, // Very thin, nasal
    pulse_25: { gen: () => genPulse(0.25) }, // Classic acid
    pulse_40: { gen: () => genPulse(0.40) }, // Hollow-ish
    hollow: { gen: () => genPulse(0.40) }, // Alias for stylized hollow tone

    // --- BASS SPECIALTIES ---
    reese_phat: { gen: genReese },
    reese: { gen: genReese },

    organ_sub: {
        gen: () => {
            const { real, imag } = createArrays();
            imag[1] = 1.0;
            imag[2] = 0.5; // Octave
            imag[4] = 0.25; // 2 Octaves
            imag[3] = 0.1; // Fifth
            return { real, imag };
        }
    },

    dirty_bass: {
        gen: () => {
            const { real, imag } = createArrays();
            for (let i = 1; i < 16; i++) {
                imag[i] = (1 / i) * (Math.random() * 0.5 + 0.5); // Noisy saw
            }
            imag[1] = 1.2; // Solid root
            return { real, imag };
        }
    },

    // --- FM / METALLIC ---
    fm_slap: { gen: () => genFM(2, 2.5) }, // Ratio 2:1 (Octave)
    fm_bell: { gen: () => genFM(3.5, 1.5) }, // Non-integer ratio
    metallic: { gen: () => genFM(1.414, 3) }, // Tritone-ish

    // --- VOWELS / FORMANTS ---
    vowel_ah: { gen: () => genFormant(4, 8) },  // Low/Mid peaks
    vowel_ee: { gen: () => genFormant(2, 20) }, // Low/High peaks
    vowel_oo: { gen: () => genFormant(2, 4) },  // Low peaks
};
