import { applyScaleToGlyph, getScaleIntervals, formatMidiNoteName } from '../scales/scaleManager.js';
import { BASS_RANGE_CONFIG, applyBassRange } from '../scales/bassConfig.js';
import { WAVETABLES } from '../audio/wavetables.js';

export class EditView {
    constructor(containerId) {
        this.container = document.getElementById(containerId);
        this.content = document.getElementById('edit-content');
        this.selectedGlyph = null;
        this.scaleState = null;
        this.stepSyncHandler = null;
    }

    setGlyph(glyph) {
        this.selectedGlyph = glyph;
        this.render();
    }

    setScaleState(scaleState) {
        this.scaleState = scaleState;
    }

    setStepSyncHandler(handler) {
        this.stepSyncHandler = handler;
    }

    getActiveScaleState() {
        return this.scaleState || { rootNote: 'C', rootOctave: 3, scaleName: 'major' };
    }

    render() {
        if (!this.selectedGlyph) {
            this.content.innerHTML = '<p>Select a glyph to edit</p>';
            return;
        }

        const glyph = this.selectedGlyph;
        const activeScaleState = this.getActiveScaleState();
        const scaleIntervals = getScaleIntervals(activeScaleState.scaleName);
        const intervalCount = Math.max(1, scaleIntervals.length);
        const degreeValue = glyph.noteSettings?.degree ?? 0;
        const normalizedDegree = ((degreeValue % intervalCount) + intervalCount) % intervalCount;
        const chordLabel = glyph.type === 'pad' && glyph.chord?.label ? glyph.chord.label : '';
        const chordModeLabel = glyph.type === 'pad' && !chordLabel && glyph.chordMode && glyph.chordMode !== 'none'
            ? ` (${glyph.chordMode})`
            : '';
        const noteLabel = chordLabel || `${formatMidiNoteName(glyph.midiNote)}${chordModeLabel}`;
        let html = `
    <div class="edit-group">
                <label>ID</label>
                <input type="text" value="${glyph.id}" disabled>
            </div>
            <div class="edit-group">
                <label>Type</label>
                <input type="text" value="${glyph.kind}" disabled>
            </div>
            <div class="edit-group">
                <label>Note</label>
                <div class="note-picker">
                    <button type="button" class="note-btn" data-note-delta="-1">-</button>
                    <input type="text" value="${noteLabel}" disabled>
                    <button type="button" class="note-btn" data-note-delta="1">+</button>
                </div>
                <div class="note-degree-info">
                    Degree ${normalizedDegree + 1} / ${intervalCount}
                </div>
            </div>
            <div class="edit-group">
                <label>MIDI Note (0-127)</label>
                <input type="number" id="inp-midi-note" value="${glyph.midiNote}" min="0" max="127">
            </div>
            <div class="edit-group">
                <label>X Position</label>
                <input type="number" id="inp-x" value="${Math.round(glyph.visual.x)}">
            </div>
            <div class="edit-group">
                <label>Y Position</label>
                <input type="number" id="inp-y" value="${Math.round(glyph.visual.y)}">
            </div>
            <div class="edit-group">
                <label>Z Position</label>
                <input type="number" id="inp-z" value="${Math.round(glyph.visual.z)}">
            </div>
            <div class="edit-group">
                <label>Radius</label>
                <input type="number" id="inp-radius" value="${glyph.visual.radius}" min="10" max="100">
            </div>
`;

        if (glyph.type === 'bass') {
            const rangeOptions = Object.entries(BASS_RANGE_CONFIG)
                .map(([value, info]) => `< option value = "${value}" ${glyph.bassRange === value ? 'selected' : ''}> ${info.label}</option > `)
                .join('');
            html += `
    <div class="edit-group">
                    <label>Bass Range</label>
                    <select id="inp-bass-range">
                        ${rangeOptions}
                    </select>
                </div>
    `;
        }

        if (glyph.kind === 'sound') {
            html += `<h3> Layers</h3>`;
            glyph.layers.forEach((layer, index) => {
                const drumSampleLimits = { kick: 24, snare: 25, hat: 6 };
                const sampleName = layer.sampleConfig?.sampleName || '';
                const drumType = ['kick', 'snare', 'hat'].includes(glyph.type) ? glyph.type : null;
                const match = drumType ? sampleName.match(/samples\/(kicks|snares|hats)\/(\d+)\.mp3/i) : null;
                const sampleIndex = match ? parseInt(match[2], 10) : null;
                const sampleMax = drumType ? drumSampleLimits[drumType] || null : null;
                html += `
    <div style = " border-top: 10px solid var(--panel-border); padding-top: 10px; margin-top: 10px;">
        <div class="edit-group">
            <label>Layer ${index + 1}</label>
            <select class="inp-source-type" data-layer="${index}">
                <option value="osc" ${layer.sourceType === 'osc' ? 'selected' : ''}>Oscillator</option>
                <option value="noise" ${layer.sourceType === 'noise' ? 'selected' : ''}>Noise</option>
                <option value="sample" ${layer.sourceType === 'sample' ? 'selected' : ''}>Sample</option>
            </select>
        </div>
                        ${layer.sourceType === 'osc' ? `
                        <div class="edit-group">
                            <label>Waveform</label>
                            <select class="inp-waveform" data-layer="${index}">
                                <optgroup label="Standard">
                                    <option value="sine" ${layer.oscConfig.waveform === 'sine' && !layer.oscConfig.wavetable ? 'selected' : ''}>Sine</option>
                                    <option value="square" ${layer.oscConfig.waveform === 'square' && !layer.oscConfig.wavetable ? 'selected' : ''}>Square</option>
                                    <option value="sawtooth" ${layer.oscConfig.waveform === 'sawtooth' && !layer.oscConfig.wavetable ? 'selected' : ''}>Sawtooth</option>
                                    <option value="triangle" ${layer.oscConfig.waveform === 'triangle' && !layer.oscConfig.wavetable ? 'selected' : ''}>Triangle</option>
                                </optgroup>
                                <optgroup label="Wavetables">
                                    ${Object.keys(WAVETABLES).map(wt => `
                                        <option value="${wt}" ${layer.oscConfig.wavetable === wt ? 'selected' : ''}>${wt.charAt(0).toUpperCase() + wt.slice(1)}</option>
                                    `).join('')}
                                </optgroup>
                            </select>
                        </div>
                        <div class="edit-group">
                            <label>Frequency</label>
                            <input type="number" class="inp-freq" data-layer="${index}" value="${layer.oscConfig.frequency}">
                        </div>
                        <div class="edit-group">
                            <label>Pitch Offset</label>
                            <input type="number" class="inp-pitch-offset" data-layer="${index}" min="-12" max="12" step="0.5" value="${layer.pitchOffset || 0}">
                        </div>
                        ` : ''
                    }
                        ${layer.sourceType === 'sample' ? `
                        <div class="edit-group">
                            <label>Sample</label>
                            <div class="sample-picker">
                                <input type="text" class="inp-sample-name" data-layer="${index}" value="${sampleName}">
                                ${sampleIndex && sampleMax ? `<input type="number" class="inp-sample-index" data-layer="${index}" data-drum-type="${drumType}" min="1" max="${sampleMax}" value="${sampleIndex}">` : ''}
                            </div>
                        </div>
                        <div class="edit-group">
                            <label>Playback Rate</label>
                            <input type="number" class="inp-playback-rate" data-layer="${index}" value="${layer.sampleConfig.playbackRate || 1.0}" step="0.1">
                        </div>
                        ` : ''
                    }
                         <div class="edit-group">
                            <label>Filter Type</label>
                            <select class="inp-filter-type" data-layer="${index}">
                                <option value="lowpass" ${layer.filter.type === 'lowpass' ? 'selected' : ''}>Lowpass</option>
                                <option value="highpass" ${layer.filter.type === 'highpass' ? 'selected' : ''}>Highpass</option>
                                <option value="bandpass" ${layer.filter.type === 'bandpass' ? 'selected' : ''}>Bandpass</option>
                            </select>
                        </div>
                        <div class="edit-group">
                            <label>Filter Freq</label>
                            <input type="number" class="inp-filter-freq" data-layer="${index}" value="${layer.filter.frequency}">
                        </div>
                    </div >
    `;
            });
        } else if (glyph.kind === 'fx') {
            const fxWet = glyph.maxWet ?? glyph.amount ?? 1.0;
            const fxDecay = glyph.decay ?? 2.0;
            const delayTime = glyph.delayTime ?? 0.28;
            const delayFeedback = glyph.delayFeedback ?? 0.45;
            const distortionDrive = glyph.distortionDrive ?? 1.0;
            const modRate = glyph.modRate ?? 0.15;
            const modDepth = glyph.modDepth ?? 0.4;
            html += `
    <div class="edit-group">
                    <label>FX Type</label>
                    <input type="text" value="${glyph.type}" disabled>
                </div>
                <div class="edit-group">
                    <label>Wet Level</label>
                    <input type="range" id="fx-wet" min="0" max="1" step="0.01" value="${fxWet}">
                </div>
                <div class="edit-group">
                    <label>Decay</label>
                    <input type="number" id="fx-decay" min="0.1" max="10" step="0.1" value="${fxDecay}">
                </div>
                <div class="edit-group">
                    <label>Mod Rate</label>
                    <input type="number" id="fx-mod-rate" min="0.01" max="2" step="0.01" value="${modRate}">
                </div>
                <div class="edit-group">
                    <label>Mod Depth</label>
                    <input type="number" id="fx-mod-depth" min="0" max="1" step="0.01" value="${modDepth}">
                </div>
                ${glyph.type === 'delay' ? `
                <div class="edit-group">
                    <label>Delay Time (s)</label>
                    <input type="number" id="fx-delay-time" min="0.05" max="1.2" step="0.01" value="${delayTime}">
                </div>
                <div class="edit-group">
                    <label>Feedback</label>
                    <input type="number" id="fx-delay-feedback" min="0" max="0.99" step="0.01" value="${delayFeedback}">
                </div>
                ` : ''
                }
                ${glyph.type === 'distortion' ? `
                <div class="edit-group">
                    <label>Drive</label>
                    <input type="number" id="fx-distortion-drive" min="0.2" max="4" step="0.1" value="${distortionDrive}">
                </div>
                ` : ''
                }
`;
        }

        this.content.innerHTML = html;
        this.attachListeners();
    }

    attachListeners() {
        if (!this.selectedGlyph) return;

        const inpX = document.getElementById('inp-x');
        const inpY = document.getElementById('inp-y');
        const inpRadius = document.getElementById('inp-radius');

        if (inpX) {
            inpX.addEventListener('input', (e) => {
                const value = parseFloat(e.target.value);
                if (!Number.isFinite(value)) return;
                this.selectedGlyph.visual.x = value;
                if (typeof this.stepSyncHandler === 'function') {
                    this.stepSyncHandler(this.selectedGlyph);
                }
            });
        }
        if (inpY) {
            inpY.addEventListener('input', (e) => {
                this.selectedGlyph.visual.y = parseFloat(e.target.value);
            });
        }
        const inpZ = document.getElementById('inp-z');
        if (inpZ) {
            inpZ.addEventListener('input', (e) => {
                this.selectedGlyph.visual.z = parseFloat(e.target.value);
            });
        }
        if (inpRadius) {
            inpRadius.addEventListener('input', (e) => {
                let value = parseFloat(e.target.value);
                value = Math.max(10, Math.min(100, value));
                this.selectedGlyph.visual.radius = value;
                e.target.value = value;
            });
        }

        if (this.selectedGlyph.kind === 'fx') {
            const fxWetInput = document.getElementById('fx-wet');
            if (fxWetInput) {
                fxWetInput.addEventListener('input', (e) => {
                    const value = Math.max(0, Math.min(1, parseFloat(e.target.value)));
                    if (!Number.isFinite(value)) return;
                    this.selectedGlyph.maxWet = value;
                    this.selectedGlyph.amount = value;
                });
            }
            const fxDecayInput = document.getElementById('fx-decay');
            if (fxDecayInput) {
                fxDecayInput.addEventListener('input', (e) => {
                    const value = parseFloat(e.target.value);
                    if (!Number.isFinite(value)) return;
                    this.selectedGlyph.decay = value;
                });
            }
            const modRateInput = document.getElementById('fx-mod-rate');
            if (modRateInput) {
                modRateInput.addEventListener('input', (e) => {
                    this.selectedGlyph.modRate = parseFloat(e.target.value) || 0;
                });
            }
            const modDepthInput = document.getElementById('fx-mod-depth');
            if (modDepthInput) {
                modDepthInput.addEventListener('input', (e) => {
                    this.selectedGlyph.modDepth = parseFloat(e.target.value) || 0;
                });
            }
            const delayTimeInput = document.getElementById('fx-delay-time');
            if (delayTimeInput) {
                delayTimeInput.addEventListener('input', (e) => {
                    this.selectedGlyph.delayTime = parseFloat(e.target.value) || this.selectedGlyph.delayTime;
                });
            }
            const delayFeedbackInput = document.getElementById('fx-delay-feedback');
            if (delayFeedbackInput) {
                delayFeedbackInput.addEventListener('input', (e) => {
                    this.selectedGlyph.delayFeedback = parseFloat(e.target.value) || this.selectedGlyph.delayFeedback;
                });
            }
            const distortionDriveInput = document.getElementById('fx-distortion-drive');
            if (distortionDriveInput) {
                distortionDriveInput.addEventListener('input', (e) => {
                    this.selectedGlyph.distortionDrive = parseFloat(e.target.value) || this.selectedGlyph.distortionDrive;
                });
            }
        }

        const sourceTypes = document.querySelectorAll('.inp-source-type');
        sourceTypes.forEach(el => {
            el.addEventListener('change', (e) => {
                const index = parseInt(e.target.dataset.layer);
                this.selectedGlyph.layers[index].sourceType = e.target.value;
                this.render();
            });
        });

        const waveforms = document.querySelectorAll('.inp-waveform');
        waveforms.forEach(el => {
            el.addEventListener('change', (e) => {
                const index = parseInt(e.target.dataset.layer);
                const value = e.target.value;
                const layer = this.selectedGlyph.layers[index];

                if (WAVETABLES[value]) {
                    // It's a wavetable
                    layer.oscConfig.wavetable = value;
                    // Keep waveform as fallback or just ignore it
                } else {
                    // It's a standard waveform
                    layer.oscConfig.waveform = value;
                    layer.oscConfig.wavetable = null; // Clear wavetable
                }
            });
        });

        const freqs = document.querySelectorAll('.inp-freq');
        freqs.forEach(el => {
            el.addEventListener('input', (e) => {
                const index = parseInt(e.target.dataset.layer);
                this.selectedGlyph.layers[index].oscConfig.frequency = parseFloat(e.target.value);
            });
        });

        const pitchOffsets = document.querySelectorAll('.inp-pitch-offset');
        pitchOffsets.forEach(el => {
            el.addEventListener('input', (e) => {
                const index = parseInt(e.target.dataset.layer);
                const value = parseFloat(e.target.value);
                if (Number.isNaN(value)) return;
                const layer = this.selectedGlyph.layers[index];
                if (!layer) return;
                layer.pitchOffset = value;
                applyScaleToGlyph(this.selectedGlyph, this.getActiveScaleState());
                this.render();
            });
        });

        const sampleNames = document.querySelectorAll('.inp-sample-name');
        sampleNames.forEach(el => {
            el.addEventListener('change', (e) => {
                const index = parseInt(e.target.dataset.layer);
                this.selectedGlyph.layers[index].sampleConfig.sampleName = e.target.value;
                this.render();
            });
        });

        const sampleIndexes = document.querySelectorAll('.inp-sample-index');
        sampleIndexes.forEach(el => {
            el.addEventListener('input', (e) => {
                const index = parseInt(e.target.dataset.layer);
                const drumType = e.target.dataset.drumType;
                const min = parseInt(e.target.min || '1', 10);
                const max = parseInt(e.target.max || '1', 10);
                const raw = parseInt(e.target.value, 10);
                const clamped = Math.max(min, Math.min(max, Number.isFinite(raw) ? raw : min));
                e.target.value = clamped;
                if (!drumType || !this.selectedGlyph.layers[index]?.sampleConfig) return;
                const folder = drumType === 'hat' ? 'hats' : `${drumType}s`;
                this.selectedGlyph.layers[index].sampleConfig.sampleName = `samples/${folder}/${clamped}.mp3`;
                this.render();
            });
        });

        const playbackRates = document.querySelectorAll('.inp-playback-rate');
        playbackRates.forEach(el => {
            el.addEventListener('input', (e) => {
                const index = parseInt(e.target.dataset.layer);
                this.selectedGlyph.layers[index].sampleConfig.playbackRate = parseFloat(e.target.value);
            });
        });

        const filterTypes = document.querySelectorAll('.inp-filter-type');
        filterTypes.forEach(el => {
            el.addEventListener('change', (e) => {
                const index = parseInt(e.target.dataset.layer);
                this.selectedGlyph.layers[index].filter.type = e.target.value;
            });
        });

        const filterFreqs = document.querySelectorAll('.inp-filter-freq');
        filterFreqs.forEach(el => {
            el.addEventListener('input', (e) => {
                const index = parseInt(e.target.dataset.layer);
                this.selectedGlyph.layers[index].filter.frequency = parseFloat(e.target.value);
            });
        });

        const noteButtons = this.content.querySelectorAll('.note-btn');
        noteButtons.forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.preventDefault();
                const delta = parseInt(btn.dataset.noteDelta, 10) || 0;
                this.selectedGlyph.noteSettings.degree = (this.selectedGlyph.noteSettings.degree || 0) + delta;
                if (this.selectedGlyph.chord) {
                    this.selectedGlyph.chord.degree = this.selectedGlyph.noteSettings.degree;
                }
                applyScaleToGlyph(this.selectedGlyph, this.getActiveScaleState());
                this.render();
            });
        });

        const inpMidiNote = document.getElementById('inp-midi-note');
        if (inpMidiNote) {
            inpMidiNote.addEventListener('input', (e) => {
                let val = parseInt(e.target.value, 10);
                if (!Number.isNaN(val)) {
                    val = Math.max(0, Math.min(127, val));
                    this.selectedGlyph.midiNote = val;
                    // Disable scale locking if manually setting note? 
                    // For now just set it, but next scale apply might overwrite it if we don't handle it.
                    // Ideally we should probably set a flag or just let the user fight the scale system if they want.
                }
            });
        }

        const bassRangeSelect = document.getElementById('inp-bass-range');
        if (bassRangeSelect) {
            bassRangeSelect.addEventListener('change', (e) => {
                const value = e.target.value;
                applyBassRange(this.selectedGlyph, value);
                this.render();
            });
        }
    }

    updateUI() {
        if (!this.selectedGlyph) return;

        const inpX = document.getElementById('inp-x');
        const inpY = document.getElementById('inp-y');
        const inpRadius = document.getElementById('inp-radius');

        if (inpX && document.activeElement !== inpX) {
            inpX.value = Math.round(this.selectedGlyph.visual.x);
        }
        if (inpY && document.activeElement !== inpY) {
            inpY.value = Math.round(this.selectedGlyph.visual.y);
        }
        if (inpRadius && document.activeElement !== inpRadius) {
            inpRadius.value = this.selectedGlyph.visual.radius;
        }
    }
}
