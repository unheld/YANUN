export class AssetManager {
    constructor(audioContext) {
        this.audioCtx = audioContext;
        this.buffers = new Map();

        // Sample catalogs for each drum type
        this.sampleCatalog = {
            kick: [],
            snare: [],
            hat: []
        };

        this.isPreloaded = false;
    }

    /**
     * Load an audio file, decode it, and store it under `name`.
     * Returns the AudioBuffer or null on failure.
     */
    async loadSample(name, url) {
        try {
            const response = await fetch(url);
            if (!response.ok) {
                throw new Error(`HTTP ${response.status} for ${url}`);
            }

            const arrayBuffer = await response.arrayBuffer();
            const audioBuffer = await this.audioCtx.decodeAudioData(arrayBuffer);
            this.buffers.set(name, audioBuffer);
            return audioBuffer;
        } catch (error) {
            console.error(`Failed to load sample ${name}:`, error);
            return null; // explicit failure signal
        }
    }

    getBuffer(name) {
        return this.buffers.get(name);
    }

    // Helper to generate test buffers if no files are present
    generateTestBuffer(name, type = "noise", duration = 0.5) {
        const sampleRate = this.audioCtx.sampleRate;
        const frameCount = Math.floor(sampleRate * duration);
        const buffer = this.audioCtx.createBuffer(1, frameCount, sampleRate);
        const data = buffer.getChannelData(0);

        if (type === "noise") {
            // Simple white noise
            for (let i = 0; i < frameCount; i++) {
                data[i] = Math.random() * 2 - 1;
            }
        } else if (type === "impulse") {
            // Decaying tone / impulse
            for (let i = 0; i < frameCount; i++) {
                const t = i / sampleRate;
                data[i] = (1 - i / frameCount) * Math.sin(i * 0.1) * Math.exp(-t * 6);
            }
        } else if (type === "kick") {
            // Heavy drum & bass kick: more consistent phase + pitch drop
            let phase = 0;
            let phase2 = 0;
            const startFreq = 180;
            const endFreq = 40;

            for (let i = 0; i < frameCount; i++) {
                const t = i / sampleRate;

                // Amplitude envelope
                const decay = Math.exp(-t * 10);

                // Pitch envelope: fast drop from startFreq to endFreq
                const env = 1 - Math.exp(-t * 35);
                const freq = startFreq + (endFreq - startFreq) * env;

                const phaseInc = (2 * Math.PI * freq) / sampleRate;
                phase += phaseInc;
                phase2 += phaseInc * 2;

                const tone = Math.sin(phase) * decay;
                const harmonic = Math.sin(phase2) * decay * 0.25;

                // Tiny bit of noise for attack
                const noise = (Math.random() * 2 - 1) * 0.08 * Math.exp(-t * 60);

                data[i] = tone + harmonic + noise;
            }
        } else if (type === "snare") {
            // Drum & bass snare – tighter, more “crack”
            for (let i = 0; i < frameCount; i++) {
                const t = i / sampleRate;

                // Noise with fast decay
                const noiseDecay = Math.exp(-t * 35);
                let noise = (Math.random() * 2 - 1) * noiseDecay * 0.6;

                // Crude high-pass: subtract a smoothed previous sample
                if (i > 0) {
                    const smooth = (data[i - 1] || 0) * 0.9;
                    noise -= smooth * 0.7;
                }

                // Body around 180–220 Hz
                const bodyEnv = Math.exp(-t * 18);
                const body = Math.sin(2 * Math.PI * 190 * t) * bodyEnv * 0.5;

                // Mid snap around 400–450 Hz
                const snapEnv = Math.exp(-t * 25);
                const snap = Math.sin(2 * Math.PI * 420 * t) * snapEnv * 0.3;

                // Very short transient click
                const transient = Math.exp(-t * 180) * 0.9;

                data[i] = noise + body + snap + transient;
            }
        } else if (type === "hat") {
            // Simple DnB-ish hi-hat: noisy + metallic ring
            for (let i = 0; i < frameCount; i++) {
                const t = i / sampleRate;
                const decay = Math.exp(-t * 70); // very quick
                const baseNoise = Math.random() * 2 - 1;
                const ring = Math.sin(2 * Math.PI * 8000 * t) * 0.7;
                data[i] = baseNoise * ring * decay;
            }
        } else {
            // Fallback: silence (or you could default to noise)
            for (let i = 0; i < frameCount; i++) {
                data[i] = 0;
            }
        }

        this.buffers.set(name, buffer);
        return buffer;
    }

    /**
     * Build catalog of available samples based on known file structure
     */
    buildSampleCatalog() {
        // Kick samples: 1-24
        for (let i = 1; i <= 24; i++) {
            this.sampleCatalog.kick.push(`samples/kicks/${i}.mp3`);
        }

        // Snare samples: 1-25
        for (let i = 1; i <= 25; i++) {
            this.sampleCatalog.snare.push(`samples/snares/${i}.mp3`);
        }

        // Hat samples: 1-6
        for (let i = 1; i <= 6; i++) {
            this.sampleCatalog.hat.push(`samples/hats/${i}.mp3`);
        }

        console.log('Sample catalog built:', {
            kicks: this.sampleCatalog.kick.length,
            snares: this.sampleCatalog.snare.length,
            hats: this.sampleCatalog.hat.length
        });
    }

    /**
     * Get random sample path for a drum type
     * @param {string} drumType - 'kick', 'snare', or 'hat'
     * @returns {string|null} Sample path or null if no samples available
     */
    getRandomSamplePath(drumType) {
        const catalog = this.sampleCatalog[drumType] || [];
        if (!catalog.length) return null;
        const idx = Math.floor(Math.random() * catalog.length);
        return catalog[idx];
    }

    /**
     * Preload all samples from catalog
     * @param {Function} onProgress - Optional callback for progress updates (loaded, total)
     * @returns {Promise} Resolves when all samples are loaded
     */
    async preloadAllSamples(onProgress = null) {
        if (this.isPreloaded) {
            console.log('Samples already preloaded');
            return;
        }

        const allPaths = [
            ...this.sampleCatalog.kick,
            ...this.sampleCatalog.snare,
            ...this.sampleCatalog.hat
        ];

        const total = allPaths.length;
        let loaded = 0;

        console.log(`Preloading ${total} samples...`);

        const loadPromises = allPaths.map(async (path) => {
            try {
                await this.loadSample(path, path);
                loaded++;
                if (onProgress) {
                    onProgress(loaded, total);
                }
            } catch (error) {
                console.warn(`Failed to load sample: ${path}`, error);
            }
        });

        await Promise.all(loadPromises);
        this.isPreloaded = true;
        console.log(`Preloaded ${loaded}/${total} samples successfully`);
    }
}
