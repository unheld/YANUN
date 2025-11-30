import * as THREE from 'three';
import { getScaleIntervals } from '../scales/scaleManager.js';
import { FxField } from '../effects/fxField.js';
import { formatMidiNoteName } from '../scales/scaleManager.js';
import { LightFieldCanvas } from './lightField.js';

const WHITE_COLOR = new THREE.Color(0xffffff);
const TEMP_BASE_COLOR = new THREE.Color();
const TEMP_GLOW_COLOR = new THREE.Color();
const SELECTED_HIGHLIGHT = new THREE.Color(0xffff44);
const FX_SPRITE_CONFIG = {
    reverb: { color: '#b0b0b0' },
    delay: { color: '#33ccff' },
    distortion: { color: '#ff8844' }
};

function ensureColor(value) {
    if (value instanceof THREE.Color) {
        return value.clone();
    }
    return new THREE.Color(value || '#ffffff');
}

function resolveBaseMesh(glyph) {
    let base = glyph._baseMesh;
    if (base) return base;
    const mesh = glyph._mesh;
    if (mesh && mesh.isMesh) {
        return mesh;
    }
    if (mesh && mesh.children && mesh.children.length) {
        return mesh.children.find(child => child.isMesh || child.isLineSegments) || mesh.children[0];
    }
    return null;
}

function createDecorEntry(geometry, options = {}) {
    const baseColor = ensureColor(options.color || '#ffffff');
    const material = new THREE.MeshStandardMaterial({
        color: baseColor.clone(),
        emissive: ensureColor(options.emissiveColor || baseColor),
        emissiveIntensity: options.emissiveIntensity ?? 0.35,
        transparent: true,
        opacity: options.opacity ?? 0.45,
        depthWrite: options.depthWrite ?? false,
        side: options.doubleSided ? THREE.DoubleSide : THREE.FrontSide
    });

    const mesh = new THREE.Mesh(geometry, material);
    if (options.rotation) {
        mesh.rotation.copy(options.rotation);
    }

    const entry = {
        mesh,
        params: options,
        _tmpBaseColor: new THREE.Color(),
        _tmpAccentColor: new THREE.Color(),
        _tmpGlowColor: new THREE.Color()
    };

    let pendingPatchBuildTimeout = null;
    entry.animate = function (glyph, baseRadius, pulse, delta) {
        const params = entry.params;
        const scaleBase = baseRadius * (params.scale || 1);
        const pulseFactor = 1 + (pulse || 0) * (params.pulseScale || 0);

        mesh.scale.set(
            scaleBase * (params.scaleX ?? 1) * pulseFactor,
            scaleBase * (params.scaleY ?? 1) * pulseFactor,
            scaleBase * (params.scaleZ ?? 1) * pulseFactor
        );

        mesh.position.set(
            (params.offsetX || 0) * baseRadius,
            (params.offsetY || 0) * baseRadius,
            (params.offsetZ || 0) * baseRadius
        );

        if (params.rotateAxis) {
            mesh.rotation[params.rotateAxis] += (params.rotateSpeed || 0.2) * delta;
        }

        const baseColor = entry._tmpBaseColor.set(glyph.visual.color || '#ffffff');
        const accentColor = entry._tmpAccentColor.copy(baseColor);
        const accentMix = params.accentMix ?? 0;
        if (accentMix > 0) {
            accentColor.lerp(WHITE_COLOR, accentMix);
        }

        mesh.material.color.copy(accentColor);

        const glowColor = entry._tmpGlowColor.copy(accentColor);
        if (params.glowMix != null) {
            glowColor.lerp(WHITE_COLOR, params.glowMix);
        }
        mesh.material.emissive.copy(glowColor);
        mesh.material.emissiveIntensity = (params.emissiveIntensity ?? 0.35) + (params.pulseGlow || 0) * (pulse || 0);
    };

    return entry;
}

function createRingDecor(options = {}) {
    const geometry = new THREE.TorusGeometry(
        1,
        options.tube ?? 0.08,
        options.radialSegments ?? 24,
        options.tubularSegments ?? 128
    );
    return createDecorEntry(geometry, options);
}

function createDiskDecor(options = {}) {
    const geometry = new THREE.CylinderGeometry(1, 1, 0.08, 32, 1);
    const entry = createDecorEntry(geometry, options);
    if (options.rotation) {
        entry.mesh.rotation.copy(options.rotation);
    } else {
        entry.mesh.rotation.x = Math.PI / 2;
    }
    return entry;
}

function createColumnDecor(options = {}) {
    const geometry = new THREE.CylinderGeometry(0.35, 0.35, 1, 24, 1);
    return createDecorEntry(geometry, options);
}

const WAVE_SHAPE_FUNCS = {
    sine: (theta) => Math.sin(theta),
    triangle: (theta) => {
        const norm = ((theta / (Math.PI * 2)) % 1 + 1) % 1;
        return 1 - 4 * Math.abs(norm - 0.5);
    },
    sawtooth: (theta) => {
        const norm = ((theta / (Math.PI * 2)) % 1 + 1) % 1;
        return 2 * norm - 1;
    },
    square: (theta) => {
        const value = Math.sin(theta);
        return value >= 0 ? 1 : -1;
    },
    pulse: (theta) => {
        const norm = ((theta / (Math.PI * 2)) % 1 + 1) % 1;
        return norm < 0.25 || norm > 0.75 ? 1 : -1;
    }
};

function midiNoteToFrequency(midiNote = 60) {
    if (!Number.isFinite(midiNote)) {
        midiNote = 60;
    }
    return 440 * Math.pow(2, (midiNote - 69) / 12);
}

function getGlyphLfoState(glyph) {
    let maxDepth = 0;
    let maxRate = 0;
    const layers = glyph?.layers || [];
    layers.forEach(layer => {
        const lfo = layer?.lfo;
        if (lfo && lfo.enabled) {
            maxDepth = Math.max(maxDepth, lfo.depth || 0);
            maxRate = Math.max(maxRate, lfo.rate || 0);
        }
    });
    return { depth: maxDepth, rate: maxRate };
}

function getLayerWaveShape(layer) {
    if (!layer) return WAVE_SHAPE_FUNCS.sine;
    const waveform = (layer.oscConfig?.waveform || 'sine').toLowerCase();
    return WAVE_SHAPE_FUNCS[waveform] || WAVE_SHAPE_FUNCS.sine;
}

function updateWaveformDecor(entry, glyph, baseRadius, pulse, delta) {
    const params = entry.params;
    const segments = entry.segmentCount;
    const positions = entry.mesh.geometry.attributes.position.array;
    const freqHz = Math.min(320, Math.max(30, midiNoteToFrequency(glyph.midiNote)));
    const direction = params.direction || 1;
    const fadeMultiplier = glyph._visualFade ?? 1;
    const modulation = glyph._lastModulation || {};
    const playing = (glyph._visualPulse || 0) > 0.02;
    const timeScale = playing ? delta * (freqHz / 120) : 0;
    const previousPhase = entry._wavePhase ?? glyph._waveformPhase ?? 0;
    const phase = playing ? (previousPhase + timeScale) % 1 : previousPhase;
    entry._wavePhase = phase;
    glyph._waveformPhase = phase;

    const layer = entry.sourceLayer || (glyph.layers && glyph.layers[params.layerIndex]) || glyph.layers?.[0] || null;
    const shapeFunc = entry._shapeFunc || getLayerWaveShape(layer);
    entry._shapeFunc = shapeFunc;

    const lfo = getGlyphLfoState(layer || glyph);
    const lfoMod = lfo.depth ? (Math.sin(phase * Math.PI * 2 * Math.max(lfo.rate, 0.6)) * 0.5 + 0.5) * lfo.depth * 0.6 : 0;
    const velocity = Math.min(1, Math.max(0.2, modulation.velocity ?? glyph.velocity ?? 1));
    const lengthFactor = Math.min(4, modulation.lengthSteps ?? 1);
    const stepSecs = modulation.secondsPerStep ?? 0.125;
    const envelopeBoost = Math.min(2, lengthFactor * stepSecs * 2);
    const amplitudeBase = (params.amplitudeScale ?? 0.6) * velocity * (1 + lfoMod + envelopeBoost * 0.5);
    const pulseFactor = playing ? (1 + (pulse || 0) * 0.3) : 0.01;
    const amplitude = amplitudeBase * pulseFactor;
    const width = baseRadius * (params.widthFactor ?? 2.6) * (1 + (pulse || 0) * 0.2) * (1 + envelopeBoost * 0.3);
    const verticalScale = params.verticalScale ?? 0.45;
    const cycleCount = params.cycleCount ?? Math.max(2, Math.round(freqHz / 50));
    const offsetY = (params.offsetY ?? -0.1) * baseRadius;
    const offsetZ = (params.offsetZ ?? -0.05) * baseRadius;
    const drift = params.drift ?? 0.03;
    const thickness = baseRadius * (params.thickness ?? (params.lineWidth ? params.lineWidth * 0.02 : 0.3));
    const phaseOffset = (params.phaseShift ?? 0) + (params.layerPhaseOffset ?? 0);
    const detunePhase = ((layer?.oscConfig?.detune ?? 0) / 100) * 0.005 * Math.PI;

    const tailDuration = params.tailDuration ?? 0.6;
    if (playing) {
        entry._tailFade = 1;
    } else {
        entry._tailFade = Math.max(0, (entry._tailFade ?? 0) - delta / Math.max(0.1, tailDuration));
    }
    const tailVisible = (entry._tailFade ?? 0) > 0.02;
    entry.mesh.visible = playing || tailVisible;

    entry.mesh.position.z = offsetZ;
    entry.mesh.rotation.z = params.rotationZ ?? 0;

    for (let i = 0; i <= segments; i++) {
        const t = i / segments;
        const wavePhase = (t * cycleCount * Math.PI * 2 * direction) + (phase * Math.PI * 2) + phaseOffset + detunePhase;
        const waveform = shapeFunc(wavePhase);
        const x = (t - 0.5) * width;
        const tailStrength = entry._tailFade ?? 0;
        const strength = (playing ? 1 : tailStrength) * fadeMultiplier;
        const y = waveform * amplitude * baseRadius * verticalScale * strength + offsetY;
        const baseZ = (Math.sin((t + phase) * Math.PI * 2) * drift * baseRadius) * (params.waveDrift ?? 1);
        const zTop = baseZ + thickness * 0.5 + offsetZ;
        const zBottom = baseZ - thickness * 0.5 + offsetZ;
        const index = i * 6;
        positions[index] = x;
        positions[index + 1] = y;
        positions[index + 2] = zTop;
        positions[index + 3] = x;
        positions[index + 4] = y;
        positions[index + 5] = zBottom;
    }

    entry.mesh.geometry.attributes.position.needsUpdate = true;
    const opacityBase = playing ? 0.45 : 0.15;
    const tailOpacityBoost = (entry._tailFade ?? 0) * (params.tailOpacityBoost ?? 0.35);
    entry.mesh.material.opacity = Math.min(1, (opacityBase + amplitude * (playing ? 0.6 : 0.3) + tailOpacityBoost) * fadeMultiplier);
    entry.mesh.geometry.computeVertexNormals();
    const baseColor = ensureColor(glyph.visual.color || '#ffffff');
    entry.mesh.material.color.copy(baseColor);
    if (entry.mesh.material.emissive) {
        entry.mesh.material.emissive.copy(baseColor);
    }
}

function createWaveformDecor(glyph, options = {}) {
    const segments = Math.max(16, options.segments || 64);
    const vertexCount = (segments + 1) * 2;
    const geometry = new THREE.BufferGeometry();
    const buffer = new Float32Array(vertexCount * 3);
    geometry.setAttribute('position', new THREE.BufferAttribute(buffer, 3));

    const indices = [];
    for (let i = 0; i < segments; i++) {
        const a = i * 2;
        const b = i * 2 + 1;
        const c = (i + 1) * 2;
        const d = (i + 1) * 2 + 1;
        indices.push(a, b, c, c, b, d);
    }
    geometry.setIndex(indices);
    geometry.computeVertexNormals();

    const glyphColor = options.color || glyph.visual.color || '#ffffff';
    const material = new THREE.MeshStandardMaterial({
        color: glyphColor,
        emissive: glyphColor,
        emissiveIntensity: options.emissiveIntensity ?? 0.8,
        transparent: true,
        opacity: options.opacity ?? 0.7,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        metalness: 0.2,
        roughness: 0.3
    });

    const mesh = new THREE.Mesh(geometry, material);
    mesh.rotation.x = Math.PI / 2;
    mesh.frustumCulled = false;

    const entry = {
        mesh,
        params: { ...options, color: glyphColor },
        segmentCount: segments,
        sourceLayer: glyph.layers && Number.isFinite(options.layerIndex) ? glyph.layers[options.layerIndex] : glyph.layers?.[0] || null,
        animate(glyph, baseRadius, pulse, delta) {
            updateWaveformDecor(entry, glyph, baseRadius, pulse, delta);
        }
    };
    return entry;
}

function createBassWaveformDecor(glyph) {
    const baseOptions = {
        color: glyph.visual.color,
        opacity: 0.7,
        lineWidth: 5,
        widthFactor: 12.5,
        verticalScale: 10,
        amplitudeScale: 8,
        cycleCount: 1,
        offsetY: -0.1,
        offsetZ: -0.08,
        segments: 128,
        waveDrift: 0.2,
        tailDuration: 0.9,
        tailOpacityBoost: 0.4
    };

    const entries = [];
    const oscLayers = glyph.layers ? glyph.layers.filter(layer => layer.sourceType === 'osc') : [];
    const primaryLayerIndex = oscLayers.length ? glyph.layers.indexOf(oscLayers[0]) : 0;
    entries.push(createWaveformDecor(glyph, { ...baseOptions, layerIndex: primaryLayerIndex }));

    oscLayers.slice(1, 3).forEach((layer, idx) => {
        const layerIndex = glyph.layers.indexOf(layer);
        entries.push(createWaveformDecor(glyph, {
            ...baseOptions,
            layerIndex,
            widthFactor: baseOptions.widthFactor * (1 + (idx + 1) * 0.08),
            amplitudeScale: baseOptions.amplitudeScale * (0.75 - idx * 0.15),
            opacity: baseOptions.opacity * 0.55,
            tailDuration: baseOptions.tailDuration * 0.75,
            phaseShift: 0.18 * (idx + 1),
            layerPhaseOffset: 0.12 * (idx + 1),
            waveDrift: baseOptions.waveDrift * 1.4
        }));
    });

    if (oscLayers.length <= 1) {
        entries.push(createWaveformDecor(glyph, {
            ...baseOptions,
            amplitudeScale: baseOptions.amplitudeScale * 0.7,
            opacity: baseOptions.opacity * 0.5,
            widthFactor: baseOptions.widthFactor * 1.2,
            phaseShift: 0.3,
            tailDuration: baseOptions.tailDuration * 0.8
        }));
    }

    return entries;
}

function getGlyphGeometry(shape = 'sphere') {
    switch (shape) {
        case 'torus':
            return new THREE.TorusGeometry(1, 0.35, 32, 64);
        case 'torusKnot':
            return new THREE.TorusKnotGeometry(1, 0.4, 128, 32);
        case 'box':
            return new THREE.BoxGeometry(1.5, 1.5, 1.5);
        case 'cylinder':
            return new THREE.CylinderGeometry(1, 1, 1.8, 32);
        case 'octa':
            return new THREE.OctahedronGeometry(1, 0);
        default:
            return new THREE.SphereGeometry(1, 32, 32);
    }
}

const GLYPH_DECOR_BUILDERS = {
    kick(glyph) {
        return [
            createRingDecor({
                accentMix: 0.5,
                glowMix: 0.6,
                scale: 1.4,
                pulseScale: 0.3,
                rotateAxis: 'z',
                rotateSpeed: 0.35,
                offsetY: -0.03,
                opacity: 0.7,
                tube: 0.06
            }),
            createRingDecor({
                accentMix: 0.35,
                scale: 0.95,
                pulseScale: 0.4,
                rotateAxis: 'x',
                rotateSpeed: -0.2,
                offsetY: 0.03,
                opacity: 0.55,
                tube: 0.04
            }),
            createDiskDecor({
                accentMix: 0.6,
                glowMix: 0.7,
                scale: 0.45,
                pulseScale: 0.5,
                offsetY: 0.04,
                opacity: 0.65,
                rotation: new THREE.Euler(Math.PI / 2, 0, Math.PI / 4)
            })
        ];
    },
    snare(glyph) {
        return [
            createRingDecor({
                accentMix: 0.45,
                scale: 1.25,
                pulseScale: 0.25,
                rotateAxis: 'y',
                rotateSpeed: 0.3,
                offsetY: 0.05,
                opacity: 0.55,
                tube: 0.05
            }),
            createRingDecor({
                accentMix: 0.3,
                scale: 0.8,
                pulseScale: 0.4,
                rotateAxis: 'x',
                rotateSpeed: -0.35,
                offsetY: -0.02,
                opacity: 0.6,
                tube: 0.04
            }),
            createDiskDecor({
                accentMix: 0.5,
                scale: 0.7,
                pulseScale: 0.45,
                offsetY: 0.08,
                opacity: 0.6
            })
        ];
    },
    hat(glyph) {
        return [
            createRingDecor({
                accentMix: 0.5,
                scale: 1.1,
                pulseScale: 0.4,
                rotateAxis: 'z',
                rotateSpeed: 0.5,
                offsetY: -0.04,
                opacity: 0.65,
                tube: 0.03
            }),
            createDiskDecor({
                accentMix: 0.65,
                scale: 0.55,
                pulseScale: 0.3,
                offsetY: -0.06,
                opacity: 0.7
            })
        ];
    },
    bass(glyph) {
        return createBassWaveformDecor(glyph);
    },
    pad(glyph) {
        return [
            createRingDecor({
                accentMix: 0.6,
                glowMix: 0.5,
                scale: 1.6,
                pulseScale: 0.2,
                rotateAxis: 'z',
                rotateSpeed: 0.12,
                opacity: 0.35,
                tube: 0.045
            }),
            createRingDecor({
                accentMix: 0.4,
                scale: 1.3,
                pulseScale: 0.25,
                rotateAxis: 'x',
                rotateSpeed: -0.18,
                opacity: 0.45,
                tube: 0.05
            }),
            createRingDecor({
                accentMix: 0.45,
                scale: 0.9,
                pulseScale: 0.5,
                rotateAxis: 'y',
                rotateSpeed: 0.35,
                opacity: 0.5,
                tube: 0.06
            })
        ];
    },
    default(glyph) {
        return [
            createRingDecor({
                accentMix: 0.35,
                scale: 1.1,
                pulseScale: 0.3,
                rotateAxis: 'z',
                rotateSpeed: 0.25,
                opacity: 0.5
            })
        ];
    }
};

function flattenDecorEntries(entries) {
    const flat = [];
    const stack = Array.isArray(entries) ? [...entries] : [entries];
    while (stack.length) {
        const item = stack.shift();
        if (!item) continue;
        if (Array.isArray(item)) {
            stack.unshift(...item);
            continue;
        }
        flat.push(item);
    }
    return flat;
}

function buildGlyphDecor(glyph) {
    if (!glyph) return [];
    const builder = GLYPH_DECOR_BUILDERS[glyph.type] || GLYPH_DECOR_BUILDERS.default;
    const result = typeof builder === 'function' ? builder(glyph) : [];
    return flattenDecorEntries(result);
}

export class PlayView {
    constructor(canvasId, audioEngine, macroState) {
        this.canvas = document.getElementById(canvasId);
        this.audioEngine = audioEngine;
        this.macroState = macroState;
        this.glyphs = [];
        this.currentStep = undefined;
        this.totalSteps = undefined;
        this.selectedGlyph = null;
        this.selectedGlyphs = new Set();
        this.duplicateSourceGlyph = null;
        this.onGlyphDuplicate = null;
        this.onBarSettingsChange = null;
        this.loop = null;
        this.scaleState = null;
        this.loopTotalSteps = 0;
        this.quantizeSteps = 0;

        this.isDragging = false;
        this.draggedGlyph = null;
        this.dragPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
        this.dragOffset = new THREE.Vector3();
        this.dragPoint = new THREE.Vector3();
        this.isResizing = false;
        this.resizeStartRadius = 0;

        this.scene = new THREE.Scene();
        this.camera = new THREE.PerspectiveCamera(60, 1, 0.1, 2000);
        this.camera.position.set(0, 0, 600);

        this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true });
        this.renderer.setPixelRatio(window.devicePixelRatio);
        this.renderer.setClearColor(0x000000, 0); // Alpha 0 = transparent!

        this.ambientLight = new THREE.AmbientLight(0xffffff, 0.5);
        this.directionalLight = new THREE.DirectionalLight(0xffffff, 0.7);
        this.directionalLight.position.set(0, 200, 300);
        this.scene.add(this.ambientLight, this.directionalLight);

        this.stepIndicator = this.createStepIndicator();
        this.scene.add(this.stepIndicator);

        this.pointer = new THREE.Vector2();
        this.raycaster = new THREE.Raycaster();
        this.clock = new THREE.Clock();
        this.glyphTips = new Map();
        this.tipContainer = this.createGlyphTipContainer();
        this.canvas.parentElement.appendChild(this.tipContainer);
        this.selectionBox = this.createSelectionBox();
        this.canvas.parentElement.appendChild(this.selectionBox);
        this.barOverlay = this.createBarOverlay();
        this.canvas.parentElement.appendChild(this.barOverlay);
        this.expandedBarIndex = null;
        this.tipDragActive = false;
        this.tipDragGlyph = null;
        this.tipDragOffset = { x: 0, y: 0 };
        this._removalQueue = new Set();
        this.selectionStart = null;
        this.selectionCurrent = null;
        this.isSelecting = false;

        // Initialize light field canvas
        // this.lightField = new LightFieldCanvas('light-field-canvas');

        this.resize();

        window.addEventListener('resize', () => this.resize());
        this.canvas.addEventListener('mousedown', (e) => this.handleMouseDown(e));
        window.addEventListener('mousemove', (e) => this.handleMouseMove(e));
        window.addEventListener('mousemove', (e) => this.handleGlyphTipDrag(e));
        window.addEventListener('mouseup', () => this.handleMouseUp());
        window.addEventListener('mouseup', () => this.endTipDrag());

        this.animate = this.animate.bind(this);
        requestAnimationFrame(this.animate);
    }

    resize() {
        const width = this.canvas.parentElement.clientWidth;
        const height = this.canvas.parentElement.clientHeight;
        this.renderer.setSize(width, height);
        this.camera.aspect = width / height;
        this.camera.updateProjectionMatrix();
        // this.lightField.resize(width, height);
        this.updateStepIndicator();
        this.updateBarOverlays();
    }

    setLoop(loop) {
        this.loop = loop;
        this.loopTotalSteps = loop ? loop.totalSteps : 0;
        this.loopBarSteps = loop?.barStepCounts ? [...loop.barStepCounts] : null;
        this.updateBarOverlays();
    }

    updateLoopSteps(totalSteps, barSteps = null) {
        this.loopTotalSteps = totalSteps;
        this.loopBarSteps = Array.isArray(barSteps) ? [...barSteps] : this.loopBarSteps;
        this.updateBarOverlays();
    }

    _getBarSteps() {
        if (Array.isArray(this.loopBarSteps) && this.loopBarSteps.length) {
            return this.loopBarSteps.map((count) => Math.max(1, count));
        }
        if (this.loopTotalSteps) {
            return [this.loopTotalSteps];
        }
        return [1];
    }

    _getStepPlacement(stepIndex) {
        const totalSteps = Math.max(1, this.loopTotalSteps || 1);
        const clampedStep = ((stepIndex % totalSteps) + totalSteps) % totalSteps;
        const barSteps = this._getBarSteps();
        const barWidth = this.canvas.width / barSteps.length;

        let accumulated = 0;
        for (let i = 0; i < barSteps.length; i++) {
            const stepsInBar = barSteps[i];
            if (clampedStep < accumulated + stepsInBar) {
                const stepInBar = clampedStep - accumulated;
                const stepWidth = barWidth / stepsInBar;
                const centerX = Math.max(0, Math.min(this.canvas.width, i * barWidth + stepWidth * (stepInBar + 0.5)));
                return {
                    centerX,
                    stepWidth,
                    barIndex: i,
                    stepInBar,
                    stepsInBar
                };
            }
            accumulated += stepsInBar;
        }
        const lastIndex = barSteps.length - 1;
        const stepsInLastBar = barSteps[lastIndex];
        const fallbackWidth = barWidth / stepsInLastBar;
        return {
            centerX: Math.max(0, Math.min(this.canvas.width, lastIndex * barWidth + fallbackWidth * 0.5)),
            stepWidth: fallbackWidth,
            barIndex: lastIndex,
            stepInBar: 0,
            stepsInBar: stepsInLastBar
        };
    }

    _getStepIndexFromX(x) {
        const clampedX = Math.max(0, Math.min(this.canvas.width, x));
        const barSteps = this._getBarSteps();
        const barWidth = this.canvas.width / barSteps.length;
        const barIndex = Math.max(0, Math.min(barSteps.length - 1, Math.floor(clampedX / Math.max(1, barWidth))));
        const stepsInBar = barSteps[barIndex] || 1;
        const withinBarX = clampedX - barIndex * barWidth;
        const normalizedWithin = stepsInBar > 0 ? withinBarX / Math.max(1, barWidth) : 0;
        const stepInBar = Math.max(0, Math.min(stepsInBar - 1, Math.floor(normalizedWithin * stepsInBar)));
        const startStep = barSteps.slice(0, barIndex).reduce((sum, n) => sum + n, 0);
        return startStep + stepInBar;
    }

    updateBarOverlays() {
        if (!this.barOverlay) return;
        this.barOverlay.innerHTML = '';
        const barSteps = this._getBarSteps();
        if (!barSteps.length || this.canvas.width === 0 || this.canvas.height === 0) return;
        const barWidth = this.canvas.width / barSteps.length;
        for (let i = 0; i < barSteps.length; i++) {
            if (this.expandedBarIndex === i) {
                const highlight = document.createElement('div');
                highlight.className = 'bar-highlight';
                highlight.style.position = 'absolute';
                highlight.style.left = `${Math.floor(i * barWidth)}px`;
                highlight.style.top = '0px';
                highlight.style.width = `${Math.ceil(barWidth)}px`;
                highlight.style.height = `${Math.ceil(this.canvas.height)}px`;
                highlight.style.pointerEvents = 'none';
                // Add beat/step grid lines and label for clarity
                const beatsInBar = this.loop?.barBeats?.[i] ?? this.loop?.beatsPerBar ?? 4;
                const stepsInBar = barSteps[i] || Math.max(1, Math.round(beatsInBar * (this.loop?.stepsPerBeat || 1)));
                const grooveValue = this.loop?.barGrooves?.[i] || 'straight';
                // Beat lines
                for (let b = 1; b < beatsInBar; b++) {
                    const line = document.createElement('div');
                    line.className = 'bar-grid-line beat-line';
                    line.style.left = `${(b / beatsInBar) * 100}%`;
                    line.style.height = '100%';
                    highlight.appendChild(line);
                }
                // Step lines (fainter)
                for (let s = 1; s < stepsInBar; s++) {
                    const line = document.createElement('div');
                    line.className = 'bar-grid-line step-line';
                    line.style.left = `${(s / stepsInBar) * 100}%`;
                    line.style.height = '100%';
                    highlight.appendChild(line);
                }
                // Label
                const label = document.createElement('div');
                label.className = 'bar-grid-label';
                label.textContent = `Beats: ${beatsInBar} | Steps: ${stepsInBar} | Feel: ${grooveValue}`;
                highlight.appendChild(label);
                this.barOverlay.appendChild(highlight);

                // Bar menu content
                const menu = document.createElement('div');
                menu.className = 'bar-menu';
                menu.style.position = 'absolute';
                menu.style.left = `${Math.floor(i * barWidth)}px`;
                menu.style.top = '0px';
                menu.style.width = `${Math.ceil(Math.max(120, barWidth))}px`;
                menu.style.pointerEvents = 'auto';

                const beatsValue = this.loop?.barBeats?.[i] ?? this.loop?.beatsPerBar ?? 4;
                const stepsValue = this.loopBarSteps?.[i] ?? Math.max(1, Math.round((this.loop?.beatsPerBar || 4) * (this.loop?.stepsPerBeat || 1)));

                const buildRow = (labelText, value, onChange) => {
                    const row = document.createElement('div');
                    row.className = 'bar-menu-row';
                    const label = document.createElement('span');
                    label.textContent = labelText;
                    const input = document.createElement('input');
                    input.type = 'number';
                    input.min = '1';
                    input.max = '64';
                    input.value = String(value);
                    input.addEventListener('change', (e) => {
                        const parsed = parseInt(e.target.value, 10);
                        if (!Number.isFinite(parsed)) return;
                        onChange(parsed);
                    });
                    row.appendChild(label);
                    row.appendChild(input);
                    return row;
                };

                menu.appendChild(buildRow('Beats', beatsValue, (val) => {
                    if (typeof this.onBarSettingsChange === 'function') {
                        this.onBarSettingsChange(i, { beats: val });
                    }
                }));

                menu.appendChild(buildRow('Steps', stepsValue, (val) => {
                    if (typeof this.onBarSettingsChange === 'function') {
                        this.onBarSettingsChange(i, { steps: val });
                    }
                }));

                const grooveRow = document.createElement('div');
                grooveRow.className = 'bar-menu-row';
                const grooveLabel = document.createElement('span');
                grooveLabel.textContent = 'Feel';
                const grooveSelect = document.createElement('select');
                ['straight', 'swing', 'shuffle', 'human'].forEach(key => {
                    const opt = document.createElement('option');
                    opt.value = key;
                    opt.textContent = key.toUpperCase();
                    if (key === grooveValue) opt.selected = true;
                    grooveSelect.appendChild(opt);
                });
                grooveSelect.addEventListener('change', (e) => {
                    const val = e.target.value;
                    if (typeof this.onBarSettingsChange === 'function') {
                        this.onBarSettingsChange(i, { groove: val });
                    }
                });
                grooveRow.appendChild(grooveLabel);
                grooveRow.appendChild(grooveSelect);
                menu.appendChild(grooveRow);

                // Root note selector
                const rootNoteRow = document.createElement('div');
                rootNoteRow.className = 'bar-menu-row';
                const rootLabel = document.createElement('span');
                rootLabel.textContent = 'Root';
                const rootSelect = document.createElement('select');

                // Get notes in the current scale
                const ALL_NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
                let availableNotes = ALL_NOTES;

                if (this.scaleState) {
                    const scaleIntervals = getScaleIntervals(this.scaleState.scaleName || 'major');
                    const rootIndex = ALL_NOTES.indexOf(this.scaleState.rootNote || 'C');
                    if (rootIndex >= 0) {
                        availableNotes = scaleIntervals.map(interval =>
                            ALL_NOTES[(rootIndex + interval) % 12]
                        );
                    }
                }

                const currentRoot = this.loop?.barRootNotes?.[i] || 'C';
                availableNotes.forEach(note => {
                    const opt = document.createElement('option');
                    opt.value = note;
                    opt.textContent = note;
                    if (note === currentRoot) opt.selected = true;
                    rootSelect.appendChild(opt);
                });
                rootSelect.addEventListener('change', (e) => {
                    const val = e.target.value;
                    if (typeof this.onBarSettingsChange === 'function') {
                        this.onBarSettingsChange(i, { rootNote: val });
                    }
                });
                rootNoteRow.appendChild(rootLabel);
                rootNoteRow.appendChild(rootSelect);
                menu.appendChild(rootNoteRow);

                const randomizeBtn = document.createElement('button');
                randomizeBtn.textContent = 'Randomize';
                randomizeBtn.className = 'bar-menu-random';
                randomizeBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const randBeats = Math.floor(Math.random() * 64) + 1;
                    const randSteps = Math.floor(Math.random() * (64 - randBeats + 1)) + randBeats;
                    const grooveOptions = ['straight', 'swing', 'shuffle', 'human'];
                    const randGroove = grooveOptions[Math.floor(Math.random() * grooveOptions.length)];
                    if (typeof this.onBarSettingsChange === 'function') {
                        this.onBarSettingsChange(i, {
                            beats: randBeats,
                            steps: randSteps,
                            groove: randGroove
                        });
                    }
                    this.expandedBarIndex = i;
                    this.updateBarOverlays();
                });

                menu.appendChild(randomizeBtn);

                this.barOverlay.appendChild(menu);
            }

            const marker = document.createElement('div');
            marker.className = 'bar-marker';
            marker.style.position = 'absolute';
            marker.style.width = '10px';
            marker.style.height = '10px';
            marker.style.left = `${Math.floor(i * barWidth)}px`;
            marker.style.top = '0px';
            marker.dataset.barIndex = i.toString();
            marker.style.pointerEvents = 'auto';
            marker.addEventListener('click', (event) => {
                event.stopPropagation();
                this.expandedBarIndex = this.expandedBarIndex === i ? null : i;
                this.updateBarOverlays();
            });
            this.barOverlay.appendChild(marker);
        }
    }

    syncGlyphStepFromPosition(glyph) {
        if (!glyph) return;
        if (!this.loopTotalSteps || this.canvas.width === 0) {
            glyph.stepIndex = 0;
            return;
        }

        const clampedX = Math.max(0, Math.min(glyph.visual.x, this.canvas.width));
        glyph.stepIndex = this._getStepIndexFromX(clampedX) % Math.max(1, this.loopTotalSteps);
    }

    setQuantizeSteps(steps) {
        this.quantizeSteps = Math.max(0, Math.floor(steps) || 0);
    }

    getVisualXFromStep(stepIndex) {
        if (!this.loopTotalSteps || this.canvas.width === 0) return 0;
        const placement = this._getStepPlacement(stepIndex);
        return placement.centerX;
    }

    applyQuantizeToGlyph(glyph) {
        if (!glyph || !this.loopTotalSteps || !this.quantizeSteps) return;
        const step = glyph.stepIndex || 0;
        const resolution = Math.min(this.loopTotalSteps, Math.max(1, this.quantizeSteps));
        const snapped = Math.round(step / resolution) * resolution;
        const wrapped = ((snapped % this.loopTotalSteps) + this.loopTotalSteps) % this.loopTotalSteps;
        glyph.stepIndex = wrapped;
        glyph.visual.x = this.getVisualXFromStep(wrapped);
    }

    createGlyphTipContainer() {
        const container = document.createElement('div');
        container.className = 'glyph-tip-container';
        return container;
    }

    createSelectionBox() {
        const box = document.createElement('div');
        box.className = 'glyph-selection-rect';
        box.style.display = 'none';
        box.style.position = 'absolute';
        return box;
    }

    createBarOverlay() {
        const overlay = document.createElement('div');
        overlay.className = 'bar-overlay-container';
        overlay.style.position = 'absolute';
        overlay.style.pointerEvents = 'none';
        overlay.style.top = '0';
        overlay.style.left = '0';
        overlay.style.right = '0';
        overlay.style.bottom = '0';
        overlay.style.zIndex = '2';
        return overlay;
    }

    ensureGlyphTipElement(glyph) {
        if (!glyph || glyph.kind !== 'sound') return null;
        let tip = this.glyphTips.get(glyph.id);
        if (!tip) {
            tip = document.createElement('div');
            tip.className = 'glyph-tip';
            tip.style.pointerEvents = 'auto';
            tip.addEventListener('mousedown', (event) => {
                event.stopPropagation();
                this.beginTipDrag(glyph, event);
            });
            this.tipContainer.appendChild(tip);
            this.glyphTips.set(glyph.id, tip);
        }
        return tip;
    }

    updateGlyphTipElement(glyph) {
        const tip = this.ensureGlyphTipElement(glyph);
        if (!tip) return;

        const noteLabel = Number.isFinite(glyph.midiNote) ? formatMidiNoteName(glyph.midiNote) : 'N/A';
        const steps = Math.max(1, glyph.lengthSteps || 1);
        const velocityPercent = Math.round(((glyph.velocity ?? 1) * 100));
        const stepLabel = Number.isFinite(glyph.stepIndex) ? Math.round(glyph.stepIndex) : 0;
        const modulation = glyph._lastModulation || {};
        const reverbPercent = Math.round((modulation.reverbSend ?? 0) * 100);
        const delayPercent = Math.round((modulation.delaySend ?? 0) * 100);
        const distortionPercent = Math.round((modulation.distortionSend ?? 0) * 100);
        const stepTimeLabel = Number.isFinite(modulation.secondsPerStep) ? `${modulation.secondsPerStep.toFixed(3)}s` : 'waiting';
        tip.innerHTML = `
            <div class="glyph-tip-title">${(glyph.type || glyph.kind || 'glyph').toUpperCase()}</div>
            <div>Note: ${noteLabel}</div>
            <div>Length: ${steps} step${steps === 1 ? '' : 's'}</div>
            <div>Vel: ${velocityPercent}%</div>
            <div>Step: ${stepLabel}</div>
            <div class="glyph-tip-mods">Reverb: ${reverbPercent}% | Delay: ${delayPercent}% | Distortion: ${distortionPercent}%</div>
            <div class="glyph-tip-mods">Step time: ${stepTimeLabel}</div>
        `;

        tip.style.display = 'block';
        const tipWidth = tip.offsetWidth || 120;
        const tipHeight = tip.offsetHeight || 60;
        const canvasWidth = this.canvas.clientWidth || this.canvas.width || 0;
        const canvasHeight = this.canvas.clientHeight || this.canvas.height || 0;
        if (!canvasWidth || !canvasHeight) {
            tip.style.display = 'none';
            return;
        }

        const margin = 10;
        const clampedX = Math.min(Math.max(glyph.visual.x, margin), Math.max(canvasWidth - tipWidth - margin, margin));
        const preferredY = glyph.visual.y - tipHeight - 12;
        const clampedY = Math.min(Math.max(preferredY, margin), Math.max(canvasHeight - tipHeight - margin, margin));
        const canvasOffsetX = this.canvas.offsetLeft || 0;
        const canvasOffsetY = this.canvas.offsetTop || 0;
        tip.style.left = `${canvasOffsetX + clampedX}px`;
        tip.style.top = `${canvasOffsetY + clampedY}px`;
    }

    removeGlyphTip(glyph) {
        const tip = this.glyphTips.get(glyph.id);
        if (tip) {
            tip.remove();
            this.glyphTips.delete(glyph.id);
        }
    }

    beginTipDrag(glyph, event) {
        this.tipDragActive = true;
        this.tipDragGlyph = glyph;
        const rect = this.canvas.getBoundingClientRect();
        const pointerX = event.clientX - rect.left;
        const pointerY = event.clientY - rect.top;
        this.tipDragOffset.x = pointerX - glyph.visual.x;
        this.tipDragOffset.y = pointerY - glyph.visual.y;
        this.setSelectedGlyph(glyph);
    }

    handleGlyphTipDrag(event) {
        if (!this.tipDragActive || !this.tipDragGlyph) return;
        const rect = this.canvas.getBoundingClientRect();
        const pointerX = event.clientX - rect.left;
        const pointerY = event.clientY - rect.top;
        const newX = Math.max(0, Math.min(this.canvas.width, pointerX - this.tipDragOffset.x));
        const newY = Math.max(0, Math.min(this.canvas.height, pointerY - this.tipDragOffset.y));
        this.tipDragGlyph.visual.x = newX;
        this.tipDragGlyph.visual.y = newY;
        this.syncGlyphStepFromPosition(this.tipDragGlyph);
        this.updateGlyphVisual(this.tipDragGlyph);
    }

    endTipDrag() {
        this.tipDragActive = false;
        this.tipDragGlyph = null;
    }

    setSelectedGlyph(glyph) {
        this.selectedGlyph = glyph;
    }

    clearSelection() {
        this.selectedGlyphs.clear();
        this.setSelectedGlyph(null);
    }

    setSelectedGlyphs(glyphs) {
        this.selectedGlyphs.clear();
        const validGlyphs = Array.isArray(glyphs) ? glyphs.filter(Boolean) : [];
        if (!validGlyphs.length) {
            this.setSelectedGlyph(null);
            return;
        }
        validGlyphs.forEach((glyph) => this.selectedGlyphs.add(glyph));
        this.setSelectedGlyph(validGlyphs[0]);
    }

    startSelection(point) {
        this.isSelecting = true;
        this.selectionStart = { ...point };
        this.selectionCurrent = { ...point };
        this.selectionBox.style.display = 'block';
        this.updateSelectionBox();
        this.clearSelection();
        if (this.onGlyphSelected) {
            this.onGlyphSelected(null);
        }
    }

    updateSelectionBox() {
        if (!this.selectionStart || !this.selectionCurrent) return;
        const minX = Math.min(this.selectionStart.x, this.selectionCurrent.x);
        const minY = Math.min(this.selectionStart.y, this.selectionCurrent.y);
        const maxX = Math.max(this.selectionStart.x, this.selectionCurrent.x);
        const maxY = Math.max(this.selectionStart.y, this.selectionCurrent.y);
        const offsetX = this.canvas.offsetLeft || 0;
        const offsetY = this.canvas.offsetTop || 0;
        this.selectionBox.style.left = `${offsetX + minX}px`;
        this.selectionBox.style.top = `${offsetY + minY}px`;
        this.selectionBox.style.width = `${Math.max(1, maxX - minX)}px`;
        this.selectionBox.style.height = `${Math.max(1, maxY - minY)}px`;
    }

    getSelectionBounds() {
        if (!this.selectionStart || !this.selectionCurrent) return null;
        const minX = Math.min(this.selectionStart.x, this.selectionCurrent.x);
        const minY = Math.min(this.selectionStart.y, this.selectionCurrent.y);
        const maxX = Math.max(this.selectionStart.x, this.selectionCurrent.x);
        const maxY = Math.max(this.selectionStart.y, this.selectionCurrent.y);
        return { minX, minY, maxX, maxY };
    }

    finishSelection() {
        this.isSelecting = false;
        this.selectionBox.style.display = 'none';
        const bounds = this.getSelectionBounds();
        this.selectionStart = null;
        this.selectionCurrent = null;
        const selected = [];
        if (bounds) {
            this.glyphs.forEach((glyph) => {
                if (glyph.kind !== 'sound') return;
                const x = glyph.visual?.x ?? 0;
                const y = glyph.visual?.y ?? 0;
                if (x >= bounds.minX && x <= bounds.maxX && y >= bounds.minY && y <= bounds.maxY) {
                    selected.push(glyph);
                }
            });
        }
        this.setSelectedGlyphs(selected);
        if (this.onGlyphSelected) {
            this.onGlyphSelected(this.selectedGlyph);
        }
    }

    addGlyph(glyph) {
        this.glyphs.push(glyph);
        const mesh = this.createGlyphMesh(glyph);
        glyph._mesh = mesh;
        this.scene.add(mesh);
        this.updateGlyphVisual(glyph);
        this.syncGlyphStepFromPosition(glyph);
    }

    removeGlyph(glyph) {
        if (!glyph) return;
        const index = this.glyphs.indexOf(glyph);
        if (index > -1) {
            this.glyphs.splice(index, 1);
        }
        if (glyph._mesh) {
            this.scene.remove(glyph._mesh);
            glyph._mesh = null;
        }
        this.removeGlyphTip(glyph);
        if (this.selectedGlyphs.has(glyph)) {
            this.selectedGlyphs.delete(glyph);
        }
        if (this.selectedGlyph === glyph) {
            this.setSelectedGlyph(null);
        }
    }

    handleMouseDown(event) {
        const visualPoint = this.getPointerVisualPosition(event);
        this.setPointerFromEvent(event);
        this.raycaster.setFromCamera(this.pointer, this.camera);

        const meshes = this.glyphs.map(g => g._mesh).filter(Boolean);
        const intersections = this.raycaster.intersectObjects(meshes, true);
        const hitObject = intersections.length ? intersections[0].object : null;
        const hitGlyph = hitObject?.userData?.glyph ?? null;

        if (event.shiftKey) {
            let duplicateSource = this.duplicateSourceGlyph;
            if (hitGlyph && hitGlyph.kind === 'sound') {
                duplicateSource = hitGlyph;
                this.duplicateSourceGlyph = hitGlyph;
                this.setSelectedGlyph(hitGlyph);
                if (this.onGlyphSelected) this.onGlyphSelected(hitGlyph);
            } else if (!duplicateSource && this.selectedGlyph && this.selectedGlyph.kind === 'sound') {
                duplicateSource = this.selectedGlyph;
                this.duplicateSourceGlyph = duplicateSource;
            }

            if (duplicateSource && typeof this.onGlyphDuplicate === 'function') {
                this.onGlyphDuplicate(duplicateSource, visualPoint);
                event.preventDefault();
                return;
            }
        } else {
            this.duplicateSourceGlyph = null;
        }

        if (!hitGlyph && !event.shiftKey) {
            this.startSelection(visualPoint);
            return;
        }

        if (hitGlyph) {
            const maintainGroupDrag = this.selectedGlyphs.size > 1 && this.selectedGlyphs.has(hitGlyph);
            if (!maintainGroupDrag) {
                this.setSelectedGlyphs([hitGlyph]);
            } else {
                this.setSelectedGlyph(hitGlyph);
            }
            if (this.onGlyphSelected) this.onGlyphSelected(hitGlyph);

            // Check if we hit the resize handle
            if (hitObject.userData.isResizeHandle) {
                this.isResizing = true;
                this.draggedGlyph = hitGlyph;
                this.resizeStartRadius = hitGlyph.visual.radius || 150;
                this.resizeStartMouseY = event.clientY; // Store screen Y
                return;
            }

            this.isDragging = true;
            this.draggedGlyph = hitGlyph;
            const normal = new THREE.Vector3();
            this.camera.getWorldDirection(normal);
            const planeConstant = -normal.dot(hitGlyph._mesh.position);
            this.dragPlane.set(normal, planeConstant);

            const intersectionPoint = new THREE.Vector3();
            const intersectionHit = this.raycaster.ray.intersectPlane(this.dragPlane, intersectionPoint);
            if (intersectionHit) {
                this.dragOffset.copy(intersectionPoint).sub(hitGlyph._mesh.position);
            } else {
                this.dragOffset.set(0, 0, 0);
            }

            if (hitGlyph.kind === 'sound') {
                this.triggerGlyph(hitGlyph);
            }
        } else {
            this.setSelectedGlyph(null);
            if (this.onGlyphSelected) this.onGlyphSelected(null);
        }
    }

    handleMouseMove(event) {
        if (this.isSelecting) {
            this.selectionCurrent = this.getPointerVisualPosition(event);
            this.updateSelectionBox();
            return;
        }

        if ((!this.isDragging && !this.isResizing) || !this.draggedGlyph) return;

        if (this.isResizing) {
            // Mouse Up (negative delta Y) -> Bigger
            // Mouse Down (positive delta Y) -> Smaller
            // So we subtract deltaY from startRadius
            const deltaY = event.clientY - this.resizeStartMouseY;
            const sensitivity = 2.0; // Adjust as needed

            // Moving mouse UP (negative deltaY) should increase radius
            // Moving mouse DOWN (positive deltaY) should decrease radius
            // So: new = start - delta
            const newRadius = this.resizeStartRadius - (deltaY * sensitivity);

            this.draggedGlyph.visual.radius = Math.max(50, Math.min(600, newRadius));
            this.updateGlyphVisual(this.draggedGlyph);
            return;
        }

        this.setPointerFromEvent(event);
        this.raycaster.setFromCamera(this.pointer, this.camera);

        const intersectionPoint = new THREE.Vector3();
        const intersectionHit = this.raycaster.ray.intersectPlane(this.dragPlane, intersectionPoint);
        if (!intersectionHit) return;

        const targetWorld = new THREE.Vector3().copy(intersectionPoint).sub(this.dragOffset);
        const visual = this.getVisualFromWorld(targetWorld);
        const prevX = this.draggedGlyph.visual.x;
        const prevY = this.draggedGlyph.visual.y;
        this.draggedGlyph.visual.x = visual.x;
        this.draggedGlyph.visual.y = visual.y;
        const deltaX = visual.x - prevX;
        const deltaY = visual.y - prevY;
        this.updateGlyphVisual(this.draggedGlyph);
        this.syncGlyphStepFromPosition(this.draggedGlyph);

        if (this.selectedGlyphs.size > 1) {
            this.selectedGlyphs.forEach(glyph => {
                if (glyph === this.draggedGlyph) return;
                glyph.visual.x += deltaX;
                glyph.visual.y += deltaY;
                this.updateGlyphVisual(glyph);
                this.syncGlyphStepFromPosition(glyph);
            });
        }
    }

    handleMouseUp() {
        if (this.isSelecting) {
            this.finishSelection();
            return;
        }
        if (this.isDragging && this.draggedGlyph) {
            this.applyQuantizeToGlyph(this.draggedGlyph);
            this.syncGlyphStepFromPosition(this.draggedGlyph);
            this.updateGlyphVisual(this.draggedGlyph);
        }
        this.isDragging = false;
        this.isResizing = false;
        this.draggedGlyph = null;
    }

    triggerGlyph(glyph) {
        if (!glyph || glyph.kind !== 'sound') return;

        glyph._visualPulse = 1.0;
        const fxGlyphs = this.glyphs.filter(g => g.kind === 'fx');
        const modulation = FxField.calculateModulation(glyph, fxGlyphs);

        // Add the same properties as the scheduler does
        modulation.midiNote = glyph.midiNote;
        modulation.velocity = Number.isFinite(glyph.velocity) ? glyph.velocity : 1.0;
        modulation.lengthSteps = Math.max(1, glyph.lengthSteps || 1);
        modulation.secondsPerStep = 0.125; // Default to 120 BPM, 16th notes
        // Include the patch sample path so drum previews play the assigned sample
        const drumType = glyph.type === 'hat-open' ? 'hat' : glyph.type;
        if (['kick', 'snare', 'hat'].includes(drumType)) {
            const sampleLayer = (glyph.layers || []).find(l => l?.sourceType === 'sample' && l.sampleConfig?.sampleName);
            const layerSample = sampleLayer?.sampleConfig?.sampleName;
            const patchSamples = this.loop?.patchSamples;
            const patchSample = patchSamples ? patchSamples[drumType] : null;
            modulation._patchSamplePath = layerSample || patchSample || null;
            if (sampleLayer?.sampleConfig?.playbackRate != null) {
                modulation.samplePlaybackRate = sampleLayer.sampleConfig.playbackRate;
            }
        }

        if (this.audioEngine) {
            this.audioEngine.triggerGlyph(glyph, modulation);
        }
    }

    animate() {
        const delta = this.clock.getDelta();
        this.glyphs.forEach(glyph => this.updateGlyphVisual(glyph, delta));
        if (this._removalQueue.size) {
            const toRemove = Array.from(this._removalQueue);
            this._removalQueue.clear();
            toRemove.forEach(glyph => this.removeGlyph(glyph));
        }
        this.updateStepIndicator();

        // Render light field first, then Three.js scene on top
        // this.lightField.render(this.glyphs, this.macroState);
        this.renderer.render(this.scene, this.camera);

        requestAnimationFrame(this.animate);
    }

    updateProgress(step, totalSteps) {
        this.currentStep = step;
        this.totalSteps = totalSteps;
        this.updateStepIndicator();
    }

    updateStepIndicator() {
        if (!this.stepIndicator || !this.totalSteps) {
            this.stepIndicator.visible = false;
            return;
        }

        const width = this.canvas.width;
        const height = this.canvas.height;
        const stepIndex = Number.isFinite(this.currentStep) ? this.currentStep : 0;
        const placement = this._getStepPlacement(stepIndex);
        const stepWidth = placement.stepWidth;
        const centerX = -width / 2 + placement.centerX;

        this.stepIndicator.visible = true;
        this.stepIndicator.scale.set(stepWidth, height, 1);
        this.stepIndicator.position.x = centerX;
    }

    createStepIndicator() {
        const geometry = new THREE.PlaneGeometry(1, 1);
        const material = new THREE.MeshBasicMaterial({
            color: 0xffffff,
            transparent: true,
            opacity: 0.08,
            depthWrite: false
        });
        const mesh = new THREE.Mesh(geometry, material);
        mesh.position.z = -100;
        mesh.renderOrder = 0;
        mesh.visible = false;
        return mesh;
    }

    createGradientTexture(colorStr) {
        const size = 64;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');

        const center = size / 2;
        const gradient = ctx.createRadialGradient(center, center, 0, center, center, center);

        const color = new THREE.Color(colorStr);
        const r = Math.floor(color.r * 255);
        const g = Math.floor(color.g * 255);
        const b = Math.floor(color.b * 255);

        gradient.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0.8)`);
        gradient.addColorStop(0.4, `rgba(${r}, ${g}, ${b}, 0.4)`);
        gradient.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);

        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, size, size);

        const texture = new THREE.CanvasTexture(canvas);
        return texture;
    }

    createGlyphMesh(glyph) {
        if (glyph.kind === 'fx') {
            const group = new THREE.Group();
            group.userData.glyph = glyph;

            const fxConfig = FX_SPRITE_CONFIG[glyph.type] || FX_SPRITE_CONFIG.reverb;
            const texture = this.createGradientTexture(glyph.visual.color || fxConfig.color);
            const material = new THREE.SpriteMaterial({
                map: texture,
                transparent: true,
                depthWrite: false,
                blending: THREE.AdditiveBlending
            });
            const sprite = new THREE.Sprite(material);
            sprite.userData.glyph = glyph;
            group.add(sprite);
            glyph._baseMesh = sprite;

            const ringGeo = new THREE.RingGeometry(1, 1.1, 64);
            const ringMat = new THREE.MeshBasicMaterial({
                color: 0x888888,
                side: THREE.DoubleSide,
                transparent: true,
                opacity: 0.6
            });
            const ring = new THREE.Mesh(ringGeo, ringMat);
            ring.userData.glyph = glyph;
            ring.userData.isResizeHandle = true;
            group.add(ring);
            glyph._resizeRing = ring;

            glyph._decor = [];
            return group;
        }

        const group = new THREE.Group();
        group.userData.glyph = glyph;

        const geometry = getGlyphGeometry(glyph.visual.shape);
        const baseMaterial = new THREE.MeshStandardMaterial({
            color: new THREE.Color(glyph.visual.color),
            emissive: 0x000000,
            roughness: 0,
            metalness: 0, // to do: different textures per glyph
            wireframe: !!glyph.visual.wireframe
        });
        const baseMesh = new THREE.Mesh(geometry, baseMaterial);
        group.add(baseMesh);
        baseMesh.userData.glyph = glyph;

        const decorEntries = buildGlyphDecor(glyph);
        glyph._decor = decorEntries;
        decorEntries.forEach(entry => {
            entry.mesh.userData.glyph = glyph;
            group.add(entry.mesh);
        });

        glyph._baseMesh = baseMesh;
        return group;
    }

    updateGlyphVisual(glyph, delta = 0) {
        if (!glyph._mesh) return;

        const mesh = glyph._mesh;
        const world = this.getWorldPositionFromVisual(glyph.visual);
        mesh.position.set(world.x, world.y, world.z);
        glyph.visual.worldPosition = { ...world };

        const baseRadius = glyph.visual.radius || 30;
        const pulse = glyph._visualPulse || 0;
        const pulseScale = 1 + pulse * 0.4;
        let fadeMultiplier = 1;
        if (glyph._fadeOut) {
            const durationMs = Math.max(100, glyph._fadeDurationMs || 2200);
            glyph._fadeElapsedMs = (glyph._fadeElapsedMs || 0) + delta * 1000;
            fadeMultiplier = Math.max(0, 1 - glyph._fadeElapsedMs / durationMs);
            glyph._fadeRemaining = fadeMultiplier;
            glyph._visualFade = fadeMultiplier;
            if (fadeMultiplier <= 0) {
                this.scheduleGlyphRemoval(glyph);
                return;
            }
        } else {
            glyph._fadeRemaining = 1;
            glyph._fadeElapsedMs = 0;
            glyph._visualFade = 1;
        }

        const baseMesh = resolveBaseMesh(glyph);
        if (baseMesh && baseMesh.material) {
            if (glyph.kind === 'fx') {
                baseMesh.scale.set(baseRadius * pulseScale, baseRadius * pulseScale, baseRadius * 0.25 * pulseScale);
                const wetness = Math.min(1, glyph._wetness ?? 0);
                const fxOpacity = Math.max(0.3, 0.35 + wetness * 0.65);
                baseMesh.material.opacity = fxOpacity;
                baseMesh.material.transparent = true;
                if (baseMesh.material.emissive) {
                    baseMesh.material.emissiveIntensity = Math.max(0.4, 0.7 + wetness * 0.5);
                }

                if (glyph._resizeRing) {
                    // Ensure constant thickness for the ring
                    // We do NOT scale the ring mesh. We regenerate the geometry.
                    glyph._resizeRing.scale.set(1, 1, 1); // Reset scale

                    const currentRadius = baseRadius;
                    // Check if we need to update geometry (optimization: only if radius changed significantly)
                    if (!glyph._lastRingRadius || Math.abs(glyph._lastRingRadius - currentRadius) > 0.5) {
                        glyph._resizeRing.geometry.dispose();
                        // 2.5 units thickness approx 10px
                        glyph._resizeRing.geometry = new THREE.RingGeometry(currentRadius, currentRadius + 2.5, 64);
                        glyph._lastRingRadius = currentRadius;
                    }
                }
            } else {
                baseMesh.scale.set(baseRadius * pulseScale, baseRadius * pulseScale, baseRadius * pulseScale);
            }
            if ('wireframe' in baseMesh.material) {
                baseMesh.material.wireframe = !!glyph.visual.wireframe;
            }

            const accentColor = TEMP_BASE_COLOR.set(glyph.visual.color || '#00bcd4');
            const material = baseMesh.material;
            if (material.color) {
                material.color.copy(accentColor);
            }
            const isGlyphSelected = this.selectedGlyphs.has(glyph);
            const glow = TEMP_GLOW_COLOR.copy(accentColor).lerp(WHITE_COLOR, 0.65);
            if (material.emissive) {
                material.emissive.copy(isGlyphSelected ? SELECTED_HIGHLIGHT : glow);
            }
            const transitionGlow = Math.min(0.9, glyph._transitionGlow || 0);
            const baseIntensity = isGlyphSelected ? 1.0 : 0.35;
            const targetIntensity = Math.min(1.6, baseIntensity + transitionGlow);
            if (material.emissive) {
                material.emissiveIntensity = targetIntensity;
            }
            if (fadeMultiplier < 1) {
                material.transparent = true;
                material.opacity = fadeMultiplier;
            } else if (material.transparent) {
                material.opacity = 1;
                material.transparent = false;
            }
        }

        if (glyph._decor) {
            glyph._decor.forEach(entry => {
                entry.animate(glyph, baseRadius, pulse, delta);
            });
        }

        if (glyph._visualPulse > 0) {
            glyph._visualPulse = Math.max(0, glyph._visualPulse - delta * 2);
        }
        this.updateGlyphTipElement(glyph);
    }

    scheduleGlyphRemoval(glyph) {
        if (!glyph) return;
        this._removalQueue.add(glyph);
    }

    fadeOutGlyph(glyph, durationMs = 2200) {
        if (!glyph || glyph._fadeOut) return;
        glyph._fadeOut = true;
        glyph._fadeDurationMs = durationMs;
        glyph._fadeRemaining = 1;
        glyph._fadeElapsedMs = 0;
    }

    getWorldPositionFromVisual(visual) {
        const width = this.canvas.width;
        const height = this.canvas.height;
        return {
            x: visual.x - width / 2,
            y: height / 2 - visual.y,
            z: visual.z || 0
        };
    }

    getVisualFromWorld(world) {
        const width = this.canvas.width;
        const height = this.canvas.height;
        return {
            x: world.x + width / 2,
            y: height / 2 - world.y
        };
    }

    setPointerFromEvent(event) {
        const rect = this.canvas.getBoundingClientRect();
        this.pointer.set(
            ((event.clientX - rect.left) / rect.width) * 2 - 1,
            -((event.clientY - rect.top) / rect.height) * 2 + 1
        );
    }

    getPointerVisualPosition(event) {
        if (!this.canvas) {
            return { x: 0, y: 0 };
        }
        const rect = this.canvas.getBoundingClientRect();
        const rawX = event.clientX - rect.left;
        const rawY = event.clientY - rect.top;
        return {
            x: Math.max(0, Math.min(rect.width, rawX)),
            y: Math.max(0, Math.min(rect.height, rawY))
        };
    }
}

