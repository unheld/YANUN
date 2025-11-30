// ---------------------------------------------------------------------------
// LOOP: timing container for glyphs
// ---------------------------------------------------------------------------
export class Loop {
    constructor(bpm = 120, beats = 2, stepsPerBeat = 1, beatsPerBar = 4, barStepCounts = null, barBeats = null, barGrooves = null, barRootNotes = null) {
        this.bpm = bpm;
        this.stepsPerBeat = stepsPerBeat;
        this.beatsPerBar = Math.max(1, beatsPerBar || 4);
        this.glyphs = [];

        const initialBars = Math.max(1, Math.ceil((beats || 1) / this.beatsPerBar));
        const defaultStepsPerBar = Math.max(1, Math.round(this.stepsPerBeat * this.beatsPerBar));

        this.barBeats = Array.isArray(barBeats) && barBeats.length
            ? barBeats.map((b) => Math.max(1, Math.round(b || this.beatsPerBar)))
            : Array.from({ length: initialBars }, () => this.beatsPerBar);

        this.barStepCounts = Array.isArray(barStepCounts) && barStepCounts.length
            ? barStepCounts.map((count) => Math.max(1, Math.round(count || defaultStepsPerBar)))
            : Array.from({ length: initialBars }, () => defaultStepsPerBar);

        this.barGrooves = Array.isArray(barGrooves) && barGrooves.length
            ? barGrooves.map((g) => g || 'straight')
            : Array.from({ length: initialBars }, () => 'straight');

        this.barRootNotes = Array.isArray(barRootNotes) && barRootNotes.length
            ? barRootNotes.map((note) => note || 'C')
            : Array.from({ length: initialBars }, () => 'C');

        // Per-patch sample assignments (one sample per drum type for entire patch)
        this.patchSamples = {
            kick: null,    // e.g., 'samples/kicks/12.mp3'
            snare: null,   // e.g., 'samples/snares/7.mp3'
            hat: null      // e.g., 'samples/hats/3.mp3'
        };

        this._syncBeatsFromBars();
    }

    _syncBeatsFromBars() {
        // Keep beats in sync with per-bar beats; fall back to global if absent
        if (Array.isArray(this.barBeats) && this.barBeats.length) {
            this.beats = this.barBeats.reduce((sum, b) => sum + Math.max(1, b || 0), 0);
        } else {
            const bars = this.bars;
            this.beats = bars * this.beatsPerBar;
        }
    }

    setBarCount(count) {
        const barCount = Math.max(1, Math.round(count || 1));
        const defaultStepsPerBar = Math.max(1, Math.round(this.stepsPerBeat * this.beatsPerBar));
        const nextSteps = [];
        const nextBeats = [];
        const nextGrooves = [];
        const nextRootNotes = [];
        for (let i = 0; i < barCount; i++) {
            const existing = this.barStepCounts?.[i];
            const existingBeats = this.barBeats?.[i];
            nextSteps.push(Math.max(1, Math.round(existing || defaultStepsPerBar)));
            nextBeats.push(Math.max(1, Math.round(existingBeats || this.beatsPerBar)));
            nextGrooves.push((this.barGrooves && this.barGrooves[i]) ? this.barGrooves[i] : 'straight');
            nextRootNotes.push((this.barRootNotes && this.barRootNotes[i]) ? this.barRootNotes[i] : 'C');
        }
        this.barStepCounts = nextSteps;
        this.barBeats = nextBeats;
        this.barGrooves = nextGrooves;
        this.barRootNotes = nextRootNotes;
        this._syncBeatsFromBars();
    }

    setStepsForBar(index, steps) {
        if (!Array.isArray(this.barStepCounts)) {
            this.setBarCount(1);
        }
        const idx = Math.max(0, Math.floor(index));
        const clamped = Math.max(1, Math.round(steps));
        // Grow if needed
        if (idx >= this.barStepCounts.length) {
            this.setBarCount(idx + 1);
        }
        this.barStepCounts[idx] = clamped;
        this._syncBeatsFromBars();
    }

    setBeatsForBar(index, beats) {
        if (!Array.isArray(this.barBeats)) {
            this.setBarCount(1);
        }
        const idx = Math.max(0, Math.floor(index));
        const clamped = Math.max(1, Math.round(beats));
        if (idx >= this.barBeats.length) {
            this.setBarCount(idx + 1);
        }
        this.barBeats[idx] = clamped;
        this._syncBeatsFromBars();
    }

    setGrooveForBar(index, grooveKey) {
        if (!Array.isArray(this.barGrooves)) {
            this.setBarCount(1);
        }
        const idx = Math.max(0, Math.floor(index));
        if (idx >= this.barGrooves.length) {
            this.setBarCount(idx + 1);
        }
        this.barGrooves[idx] = grooveKey || 'straight';
    }

    setRootNoteForBar(index, rootNote) {
        if (!Array.isArray(this.barRootNotes)) {
            this.setBarCount(1);
        }
        const idx = Math.max(0, Math.floor(index));
        if (idx >= this.barRootNotes.length) {
            this.setBarCount(idx + 1);
        }
        this.barRootNotes[idx] = rootNote || 'C';
    }

    getBarStartStep(barIndex) {
        const idx = Math.max(0, Math.floor(barIndex));
        const list = Array.isArray(this.barStepCounts) && this.barStepCounts.length
            ? this.barStepCounts
            : [this.stepsPerBar];
        let sum = 0;
        for (let i = 0; i < list.length && i < idx; i++) {
            sum += Math.max(1, list[i]);
        }
        return sum;
    }

    getBarInfoForStep(stepIndex) {
        const total = this.totalSteps || 1;
        const clamped = ((Math.floor(stepIndex) % total) + total) % total;
        const bars = Array.isArray(this.barStepCounts) && this.barStepCounts.length
            ? this.barStepCounts.map((c) => Math.max(1, c))
            : [Math.max(1, this.stepsPerBar)];
        const beatsList = Array.isArray(this.barBeats) && this.barBeats.length
            ? this.barBeats.map((b) => Math.max(1, b))
            : Array.from({ length: bars.length }, () => this.beatsPerBar);
        let accumulated = 0;
        for (let i = 0; i < bars.length; i++) {
            const stepsInBar = bars[i];
            const beatsInBar = beatsList[i] || this.beatsPerBar;
            if (clamped < accumulated + stepsInBar) {
                const stepInBar = clamped - accumulated;
                return {
                    barIndex: i,
                    stepInBar,
                    stepsInBar,
                    beatsInBar,
                    barStartStep: accumulated,
                    barEndStep: accumulated + stepsInBar
                };
            }
            accumulated += stepsInBar;
        }
        // Fallback to last bar if something went wrong
        const lastIndex = bars.length - 1;
        const lastSteps = bars[lastIndex];
        const lastBeats = beatsList[lastIndex] || this.beatsPerBar;
        return {
            barIndex: lastIndex,
            stepInBar: Math.max(0, Math.min(lastSteps - 1, clamped)),
            stepsInBar: lastSteps,
            beatsInBar: lastBeats,
            barStartStep: total - lastSteps,
            barEndStep: total
        };
    }

    getSecondsPerStep(stepIndex) {
        const barInfo = this.getBarInfoForStep(stepIndex);
        const beatsInBar = Math.max(1, barInfo.beatsInBar || this.beatsPerBar);
        const secondsPerBar = this.secondsPerBeat * beatsInBar;
        return secondsPerBar / Math.max(1, barInfo.stepsInBar);
    }

    getStepInfo(stepIndex) {
        const barInfo = this.getBarInfoForStep(stepIndex);
        return {
            ...barInfo,
            secondsPerStep: this.getSecondsPerStep(stepIndex)
        };
    }

    getBeatIndexForStep(stepIndex) {
        const barInfo = this.getBarInfoForStep(stepIndex);
        const beatsInBar = Math.max(1, barInfo.beatsInBar || this.beatsPerBar);
        const beatsPerStep = beatsInBar / Math.max(1, barInfo.stepsInBar);
        const beatOffset = Math.floor(barInfo.stepInBar * beatsPerStep);
        const beatsBefore = Array.isArray(this.barBeats) && this.barBeats.length
            ? this.barBeats.slice(0, barInfo.barIndex).reduce((sum, b) => sum + Math.max(1, b), 0)
            : barInfo.barIndex * this.beatsPerBar;
        return beatsBefore + beatOffset;
    }

    get bars() {
        if (Array.isArray(this.barStepCounts) && this.barStepCounts.length) {
            return this.barStepCounts.length;
        }
        if (Array.isArray(this.barBeats) && this.barBeats.length) {
            return this.barBeats.length;
        }
        return Math.max(1, Math.ceil(this.beats / this.beatsPerBar));
    }

    get stepsPerBar() {
        return Math.max(1, this.beatsPerBar * this.stepsPerBeat);
    }

    get totalSteps() {
        if (Array.isArray(this.barStepCounts) && this.barStepCounts.length) {
            return this.barStepCounts.reduce((sum, count) => sum + Math.max(1, count || 0), 0);
        }
        return this.beats * this.stepsPerBeat;
    }

    get secondsPerBeat() {
        return 60 / this.bpm;
    }

    get secondsPerStep() {
        return this.secondsPerBeat / this.stepsPerBeat;
    }

    get durationSeconds() {
        return this.totalSteps * this.secondsPerStep;
    }

    addGlyph(glyph) {
        this.glyphs.push(glyph);
        return glyph;
    }

    removeGlyphById(id) {
        const idx = this.glyphs.findIndex(g => g.id === id);
        if (idx >= 0) {
            this.glyphs.splice(idx, 1);
        }
    }

    getGlyphsAtStep(stepIndex) {
        return this.glyphs.filter(g => g.stepIndex === stepIndex);
    }

    clear() {
        this.glyphs.length = 0;
    }
}

// ---------------------------------------------------------------------------
// GLYPH: one playable visual/audio object
// ---------------------------------------------------------------------------
export class Glyph {
    constructor(id, x, y, stepIndex = 0, type = "generic") {
        this.id = id;
        this.kind = "sound"; // 'sound' | 'fx' | 'silence'
        this.type = type;

        // Timing
        this.stepIndex = stepIndex;
        this.lengthSteps = 1;

        // Visual properties
        this.visual = {
            x: x,
            y: y,
            z: 0,
            radius: 30,
            color: "#00bcd4",
            shape: "circle" // 'sphere' | 'box' | 'cylinder' | 'torus' | 'octa' | 'ring'
        };

        // Audio layers
        this.layers = [];

        // Musical/note mapping info (for fractal → scale mapping etc.)
        this.noteSettings = {
            degree: 0,
            octaveOffset: 0,
            transpose: 0
        };
        this.midiNote = 60;
        this.velocity = 1.0;
        this.bassRange = "mid"; // 'sub' | 'mid' | 'air' etc.

        // Per-glyph FX send defaults (for scheduleGlyph modulation)
        this.fx = {
            reverbSend: 0.2,
            delaySend: 0.1,
            distortionSend: 0.0
        };
    }

    addLayer(layer) {
        this.layers.push(layer);
        return layer;
    }
}

// ---------------------------------------------------------------------------
// GLYPH LAYER: one voice within a glyph (osc/noise/sample)
// ---------------------------------------------------------------------------
export class GlyphLayer {
    constructor(id, type = "osc") {
        this.id = id;
        this.enabled = true;
        this.sourceType = type; // 'osc' | 'noise' | 'sample'

        // Oscillator config
        this.oscConfig = {
            waveform: "sine", // 'sine', 'square', 'sawtooth', 'triangle'
            frequency: 440,
            detune: 0
        };

        // Sample config (works with AssetManager fallback generator)
        this.sampleConfig = {
            sampleName: "kick_test",
            playbackRate: 1.0,
            baseNote: 60,
            duration: 0.5,      // seconds for synthetic fallback
            fallbackType: null  // 'kick' | 'snare' | 'hat' | 'noise' etc. (null = infer from name)
        };

        // Envelope
        this.envelope = {
            attack: 0.01,
            decay: 0.2,
            sustain: 0,
            release: 0.1,
            gain: 0.5
        };

        // Filter
        this.filter = {
            type: "lowpass", // 'lowpass', 'highpass', 'bandpass', etc.
            frequency: 20000,
            Q: 1
        };

        // Pan / pitch
        this.pan = 0; // -1 (left) to 1 (right)
        this.pitchOffset = 0; // semitones relative to glyph base note

        // Optional pitch envelope (used by engine if amount != 0)
        this.pitchEnv = null;
        // example if you want defaults:
        // this.pitchEnv = { amount: 0, decay: 0.05 };

        // LFO (Low Frequency Oscillator) for filter modulation
        this.lfo = {
            enabled: false,
            rate: 0.25,        // Beat-synced: 0.25 = 1/4 note, 0.5 = 1/2 note, 1 = whole note, 2 = 2 bars, etc.
            depth: 0,          // 0-1, amount of modulation
            shape: 'sine',     // 'sine', 'square', 'saw', 'triangle', 'exponential'
            target: 'filter',  // 'filter', 'Q', 'both'
            phase: 0           // 0-1, starting phase offset
        };
    }
}

// ---------------------------------------------------------------------------
// FX GLYPH: spatial modulator for reverb/delay/distortion fields
// ---------------------------------------------------------------------------
export class FxGlyph {
    constructor(id, x, y, radius = 150, type = "reverb") {
        this.id = id;
        this.kind = "fx";
        this.type = type; // 'reverb', 'delay', 'distortion'

        this.visual = {
            x: x,
            y: y,
            z: 0,
            radius: radius,
            color: "#ff4081", // Pinkish for FX
            shape: "ring"
        };

        // Optional intensity per FX type (if you want to blend types later)
        this.amount = 1.0;
        this.decay = 2.0;
        this.modRate = 0.15;
        this.modDepth = 0.4;
        this.modPhase = 0;
        this.maxWet = 1.0;
        this.delayTime = 0.28;
        this.delayFeedback = 0.45;
        this.distortionDrive = 1.0;
    }
}
