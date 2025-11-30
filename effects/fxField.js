export class FxField {
    constructor() {
        // Stateless for now, just helper methods
    }

    static clamp(value, min = 0, max = 1) {
        return Math.max(min, Math.min(max, value));
    }

    static calculateModulation(soundGlyph, fxGlyphs) {
        const modulation = {
            reverb: 0,
            delay: 0,
            distortion: 0,
            reverbSend: 0,
            delaySend: 0,
            distortionSend: 0,
            delayTime: 0,
            delayFeedback: 0,
            distortionDrive: 0
        };

        if (!fxGlyphs || fxGlyphs.length === 0) return modulation;

        const getWorldPos = (glyph) => glyph.visual.worldPosition || {
            x: glyph.visual.x,
            y: glyph.visual.y,
            z: glyph.visual.z || 0
        };

        const time = (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;
        fxGlyphs.forEach(fx => {
            const soundPos = getWorldPos(soundGlyph);
            const fxPos = getWorldPos(fx);
            const dx = soundPos.x - fxPos.x;
            const dy = soundPos.y - fxPos.y;
            const dz = soundPos.z - (fxPos.z || 0);
            const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
            const soundRadius = soundGlyph.visual?.radius || 0;
            const effectiveRadius = (fx.visual?.radius || 0) + soundRadius;

            if (distance < effectiveRadius) {
                // Normalized influence (1.0 at center, 0.0 at edge)
                const influence = 1.0 - (distance / fx.visual.radius);
                const envelope = Math.exp(-distance / Math.max(0.55, fx.decay || 1.2));
                const pulse = Math.sin(time * (fx.modRate || 0.2) + (fx.modPhase || 0)) * 0.5 + 0.5;
                const depth = fx.modDepth ?? 0.4;
                const wetBase = (fx.amount ?? 1) * envelope * (0.35 + depth * pulse);
                const sendValue = FxField.clamp(wetBase * (fx.maxWet ?? 1));
                const scaledInfluence = FxField.clamp(influence * (fx.amount ?? 1) * (fx.maxWet ?? 1));

                if (fx.type === 'reverb') {
                    modulation.reverb = Math.max(modulation.reverb, scaledInfluence);
                    modulation.reverbSend = Math.max(modulation.reverbSend, sendValue);
                } else if (fx.type === 'delay') {
                    modulation.delay = Math.max(modulation.delay, scaledInfluence);
                    modulation.delaySend = Math.max(modulation.delaySend, sendValue * 0.9);
                    if (typeof fx.delayTime === 'number') {
                        modulation.delayTime = Math.max(modulation.delayTime, fx.delayTime);
                    }
                    if (typeof fx.delayFeedback === 'number') {
                        modulation.delayFeedback = Math.max(modulation.delayFeedback, fx.delayFeedback);
                    }
                } else if (fx.type === 'distortion') {
                    modulation.distortion = Math.max(modulation.distortion, scaledInfluence);
                    modulation.distortionSend = Math.max(modulation.distortionSend, sendValue * 0.75);
                    if (typeof fx.distortionDrive === 'number') {
                        modulation.distortionDrive = Math.max(modulation.distortionDrive, fx.distortionDrive);
                    }
                }
                const prevWet = fx._wetness ?? 0;
                fx._wetness = FxField.clamp(prevWet * 0.85 + sendValue * 0.15);
            }
        });

        const macro = modulation.macroState || {};
        const glyphTransition = Math.max(0, Math.min(1, modulation.transitionProgress ?? (soundGlyph?._transitionProgress ?? 0)));
        const smearBoost = Math.min(1, macro.smear ?? 0);
        const snapBoost = Math.min(1, macro.snap ?? 0);
        const weightBoost = Math.min(1, macro.weight ?? 0);
        const chaosBoost = Math.min(1, macro.chaos ?? 0);

        const stageBoostBase = ((modulation.progressionStage ?? 1) / 4) * 0.25;
        const reverbActive = modulation.reverb > 0 || modulation.reverbSend > 0;
        const transitionComponent = reverbActive ? glyphTransition * 0.75 : 0;
        const stageBoost = reverbActive ? stageBoostBase * modulation.reverb : 0;
        const reverbSend = FxField.clamp(
            (reverbActive ? Math.max(modulation.reverb, transitionComponent) : 0) +
            (reverbActive ? smearBoost * 0.25 + weightBoost * 0.15 + 0.05 + stageBoost : 0)
        );
        const delayActive = modulation.delay > 0;
        const delayBase = delayActive
            ? Math.max(modulation.delay, glyphTransition * 0.6) + snapBoost * 0.2 + glyphTransition * 0.15 + weightBoost * 0.1
            : 0;
        const delaySend = FxField.clamp(delayBase);
        const distortionActive = modulation.distortion > 0;
        const distortionBase = distortionActive
            ? Math.max(modulation.distortion, glyphTransition * 0.5) + chaosBoost * 0.6
            : 0;
        const distortionSend = FxField.clamp(distortionBase, 0, 0.8);

        modulation.reverbSend = Math.max(modulation.reverbSend, reverbSend);
        modulation.delaySend = Math.max(modulation.delaySend, delaySend);
        modulation.distortionSend = Math.max(modulation.distortionSend, distortionSend);

        return modulation;
    }
}
