import { randInt, randomBetween } from '../utils/randomUtils.js';

const MACRO_KEYS = ['weight', 'snap', 'smear', 'chaos', 'air'];

const clamp = (value, min, max) => {
    return Math.min(max, Math.max(min, value));
};

const smoothStep = (t) => {
    return t * t * (3 - 2 * t);
};

export class MacroAutomator {
    constructor(macroState, loop) {
        this.macroState = macroState;
        this.loop = loop;
        this.lastBeat = -1;
        this.cycleStartBeat = 0;
        this.durationBeats = 4;
        this.direction = 1;
        this.startValues = this.captureValues();
        this.targetValues = { ...this.startValues };
        this.startCycle(0);
    }

    captureValues() {
        const snapshot = {};
        MACRO_KEYS.forEach(key => {
            snapshot[key] = this.macroState[key] ?? 0.5;
        });
        return snapshot;
    }

    startCycle(beat) {
        this.cycleStartBeat = beat;
        this.durationBeats = randInt(1, 32);
        this.startValues = this.captureValues();
        this.direction = Math.random() > 0.4 ? 1 : -1;
        this.targetValues = {};
        MACRO_KEYS.forEach(key => {
            const current = this.startValues[key];
            const delta = randomBetween(0.2, 0.6);
            const pinch = key === 'snap' ? -1 : 1;
            this.targetValues[key] = clamp(current + delta * this.direction * pinch, 0, 1);
        });
    }

    advance(beatIndex) {
        if (!this.loop || beatIndex === this.lastBeat) return;
        this.lastBeat = beatIndex;
        const elapsed = beatIndex - this.cycleStartBeat;
        let progress = Math.max(0, Math.min(1, elapsed / Math.max(1, this.durationBeats)));
        const eased = smoothStep(progress);

        MACRO_KEYS.forEach(key => {
            const start = this.startValues[key];
            const target = this.targetValues[key];
            const value = start + (target - start) * eased;
            this.macroState.set(key, clamp(value, 0, 1));
        });

        if (progress >= 1) {
            this.startCycle(beatIndex + 1);
        }
    }
}
