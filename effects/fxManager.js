import { FxGlyph } from '../core/dataModel.js';
import { randomBetween } from '../utils/randomUtils.js';

const FX_TYPES = ['reverb', 'delay', 'distortion'];

const FX_CONFIG = {
    reverb: {
        color: '#b0b0b0',
        radius: () => 90 + Math.random() * 60,
        shape: 'ring',
        amountRange: [0.6, 1.0],
        decayRange: [1.8, 2.6],
        modRateRange: [0.05, 0.25],
        modDepthRange: [0.4, 0.75],
        maxWet: 1.0,
        baseGlow: 0.8
    },
    delay: {
        color: '#33ccff',
        radius: () => 70 + Math.random() * 40,
        shape: 'torus',
        amountRange: [0.4, 0.8],
        decayRange: [0.8, 1.6],
        modRateRange: [0.15, 0.45],
        modDepthRange: [0.3, 0.65],
        maxWet: 0.85,
        baseGlow: 0.6,
        delayTime: 0.35,
        delayFeedback: 0.4
    },
    distortion: {
        color: '#ff8844',
        radius: () => 80 + Math.random() * 50,
        shape: 'octa',
        amountRange: [0.25, 0.6],
        decayRange: [0.6, 1.4],
        modRateRange: [0.1, 0.35],
        modDepthRange: [0.2, 0.5],
        maxWet: 0.75,
        baseGlow: 0.5,
        distortionDrive: 1.2
    }
};

const randomInRange = (range, fallback = [0.4, 0.8]) => {
    const [minVal, maxVal] = range || fallback;
    const min = Math.min(minVal, maxVal);
    const max = Math.max(minVal, maxVal);
    return randomBetween(min, max);
};

export function createFxManager({
    playView,
    getCanvasCenter = () => ({ x: 0, y: 0 }),
    getVisibleCanvasSize = () => ({ width: 0, height: 0 }),
    randomizeFxSettings
} = {}) {
    const fxGlyphs = [];
    let randomizeFxSettingsRef = typeof randomizeFxSettings === 'function' ? randomizeFxSettings : null;

    const setRandomizeFxSettings = (fn) => {
        if (typeof fn === 'function') {
            randomizeFxSettingsRef = fn;
        }
    };

    const resetFxGlyphs = () => {
        fxGlyphs.forEach(glyph => playView.removeGlyph(glyph));
        fxGlyphs.length = 0;

        const { x: cx = 0, y: cy = 0 } = getCanvasCenter() || {};
        FX_TYPES.forEach((type, index) => {
            const config = FX_CONFIG[type] || FX_CONFIG.reverb;
            const angle = (index / FX_TYPES.length) * Math.PI * 2 + (Math.random() * 0.3);
            const spread = 80 + Math.random() * 60;
            const x = cx + Math.cos(angle) * spread;
            const y = cy + Math.sin(angle) * spread;
            const radius = config.radius();
            const fxId = `fx-${type}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
            const fx = new FxGlyph(fxId, x, y, radius, type);
            fx.visual.color = config.color;
            fx.visual.shape = config.shape || 'ring';
            fx.visual.z = (Math.random() * 120) - 60;
            fx.amount = randomInRange(config.amountRange, [0.4, 0.8]);
            fx.decay = randomInRange(config.decayRange, [1.2, 2.0]);
            fx.modRate = randomInRange(config.modRateRange, [0.1, 0.3]);
            fx.modDepth = randomInRange(config.modDepthRange, [0.3, 0.6]);
            fx.modPhase = Math.random() * Math.PI * 2;
            fx.maxWet = config.maxWet ?? 1.0;
            fx.delayTime = config.delayTime ?? 0.28;
            fx.delayFeedback = config.delayFeedback ?? 0.45;
            fx.distortionDrive = config.distortionDrive ?? 1.0;
            fx.baseGlow = config.baseGlow ?? 0.6;
            if (randomizeFxSettingsRef) {
                randomizeFxSettingsRef(fx);
            }
            playView.addGlyph(fx);
            fxGlyphs.push(fx);
        });
    };

    return {
        fxGlyphs,
        resetFxGlyphs,
        setRandomizeFxSettings,
        FX_TYPES,
        FX_CONFIG
    };
}
