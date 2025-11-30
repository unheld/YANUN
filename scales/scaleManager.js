const BASE_NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export const SCALE_PRESETS = {
    major: {
        label: 'Major',
        intervals: [0, 2, 4, 5, 7, 9, 11]
    },
    minor: {
        label: 'Minor',
        intervals: [0, 2, 3, 5, 7, 8, 10]
    },
    dorian: {
        label: 'Dorian',
        intervals: [0, 2, 3, 5, 7, 9, 10]
    },
    mixolydian: {
        label: 'Mixolydian',
        intervals: [0, 2, 4, 5, 7, 9, 10]
    },
    pentatonic: {
        label: 'Pentatonic',
        intervals: [0, 2, 4, 7, 9]
    }
};

export const ROOT_NOTES = [...BASE_NOTE_NAMES];

const ROLE_DEGREE_OVERRIDES = {
    kick: [0],
    snare: [0],
    hat: [2],
    bass: [0, 2, 4, 5]
};

function normalizeScaleName(name) {
    return Object.prototype.hasOwnProperty.call(SCALE_PRESETS, name) ? name : 'major';
}

export function getRootMidi(rootNote = 'C', octave = 3) {
    const normalized = rootNote.toUpperCase();
    const semitone = BASE_NOTE_NAMES.indexOf(normalized);
    const octaveValue = Number.isFinite(octave) ? parseInt(octave, 10) : 3;
    const safeSemitone = semitone >= 0 ? semitone : 0;
    const safeOctave = Number.isNaN(octaveValue) ? 3 : octaveValue;
    return (safeOctave + 1) * 12 + safeSemitone;
}

export function getScaleIntervals(scaleName) {
    const safeName = normalizeScaleName(scaleName);
    return SCALE_PRESETS[safeName].intervals;
}

export function midiToFrequency(midi) {
    if (!Number.isFinite(midi)) {
        return 440;
    }
    return 440 * Math.pow(2, (midi - 69) / 12);
}

export function formatMidiNoteName(midi) {
    const rounded = Math.round(midi);
    const octave = Math.floor(rounded / 12) - 1;
    const note = BASE_NOTE_NAMES[((rounded % 12) + 12) % 12];
    return `${note}${octave}`;
}

function normalizeInterval(interval) {
    return ((Math.round(interval) % 12) + 12) % 12;
}

export function formatChordNameFromNotes(notes = []) {
    if (!Array.isArray(notes) || notes.length === 0) return '';
    const sorted = [...notes].map(n => Math.round(n)).sort((a, b) => a - b);
    const root = sorted[0];
    const intervals = sorted
        .map(n => normalizeInterval(n - root))
        .filter(i => i !== 0);

    const has = (semitone) => intervals.includes(normalizeInterval(semitone));
    const third = has(3) ? 'min' : (has(4) ? 'maj' : null);
    const fifth = has(7) ? '5' : (has(6) ? 'b5' : (has(8) ? '#5' : null));
    let quality = '';

    if (!third) {
        if (has(5) && has(2)) {
            quality = 'sus9';
        } else if (has(5)) {
            quality = 'sus4';
        } else if (has(2)) {
            quality = 'sus2';
        } else if (has(7)) {
            quality = '5';
        }
    } else if (third === 'min') {
        quality = (fifth === 'b5') ? 'dim' : 'min';
    } else if (third === 'maj') {
        quality = (fifth === '#5') ? 'aug' : '';
    }

    if (has(10)) {
        quality += '7';
    } else if (has(11)) {
        quality += quality ? 'maj7' : 'maj7';
    }

    if (has(2) && !quality.includes('9') && !quality.includes('sus')) {
        quality += 'add9';
    }

    return `${formatMidiNoteName(root)}${quality}`;
}

export function applyScaleToGlyph(glyph, scaleState) {
    if (!glyph || glyph.kind !== 'sound') return;

    const intervals = getScaleIntervals(scaleState.scaleName);
    if (!intervals.length) return;
    const degreeInput = glyph.noteSettings?.degree ?? 0;
    const octaveOverride = glyph.noteSettings?.octaveOffset ?? 0;
    const transpose = glyph.noteSettings?.transpose ?? 0;

    const degree = Math.round(degreeInput);
    const intervalCount = intervals.length;
    const degreeOctaves = Math.floor(degree / intervalCount);
    const baseDegree = degree - degreeOctaves * intervalCount;

    let mappedBaseDegree = baseDegree;
    const overrideList = ROLE_DEGREE_OVERRIDES[glyph.type];
    if (overrideList && overrideList.length) {
        const safeList = overrideList.map(val => ((val % intervalCount) + intervalCount) % intervalCount);
        const index = ((baseDegree % safeList.length) + safeList.length) % safeList.length;
        mappedBaseDegree = safeList[index];
    }

    const normalizedDegree = mappedBaseDegree + degreeOctaves * intervalCount;
    const wrappedDegree = ((normalizedDegree % intervalCount) + intervalCount) % intervalCount;
    const finalOctaveShift = Math.floor(normalizedDegree / intervalCount);

    // Use per-bar root note if specified, otherwise use global
    const effectiveRootNote = glyph.noteSettings?.barRootNote || scaleState.rootNote;
    const rootMidi = getRootMidi(effectiveRootNote, scaleState.rootOctave);

    const octaveShift = finalOctaveShift + octaveOverride;
    const rawMidi = rootMidi + intervals[wrappedDegree] + octaveShift * 12 + transpose;
    const midiMin = glyph.noteSettings?.midiMin;
    const midiMax = glyph.noteSettings?.midiMax;
    const clampedMidi = Number.isFinite(midiMin) && Number.isFinite(midiMax)
        ? Math.min(midiMax, Math.max(midiMin, rawMidi))
        : rawMidi;

    let targetMidi = clampedMidi;
    if (glyph.type === 'pad' && glyph.chord) {
        const chordIntervals = Array.isArray(glyph.chord.intervals) && glyph.chord.intervals.length
            ? glyph.chord.intervals
            : [0, 2, 4];
        const chordDegrees = chordIntervals.map(offset => (glyph.chord.degree ?? normalizedDegree) + offset);
        const chordNotes = voiceChord({
            notes: degreesToChord({
                rootNote: scaleState.rootNote,
                rootOctave: scaleState.rootOctave,
                scaleName: scaleState.scaleName,
                degrees: chordDegrees,
                octave: glyph.noteSettings?.octaveOffset ?? 0,
                transpose: glyph.noteSettings?.transpose ?? 0
            }),
            inversion: glyph.chord.inversion ?? 0,
            spread: glyph.chord.spread ?? 0
        });
        const chordRoot = chordNotes?.[0];
        if (Array.isArray(chordNotes) && chordNotes.length) {
            glyph.chord.degrees = chordDegrees;
            glyph.chord.notes = chordNotes;
            glyph.chord.rootMidi = chordRoot;
            glyph.chord.label = formatChordNameFromNotes(chordNotes);
            if (Number.isFinite(chordRoot)) {
                targetMidi = chordRoot;
            }
        }
    }

    glyph.midiNote = targetMidi;

    glyph.layers.forEach(layer => {
        if (layer.sourceType !== 'osc') return;
        const pitchOffset = layer.pitchOffset || 0;
        layer.oscConfig.frequency = midiToFrequency(targetMidi + pitchOffset);
    });
}

export function applyScaleToLoop(loop, scaleState) {
    if (!loop || !loop.glyphs) return;
    loop.glyphs.forEach(glyph => applyScaleToGlyph(glyph, scaleState));
}

export function degreesToChord({
    rootNote = 'C',
    rootOctave = 3,
    scaleName = 'major',
    degrees = [],
    octave = 0,
    transpose = 0
}) {
    const intervals = getScaleIntervals(scaleName);
    const intervalCount = Math.max(1, intervals.length);
    const rootMidi = getRootMidi(rootNote, rootOctave + octave);

    const notes = degrees.map(degree => {
        const safeDegree = Math.round(degree);
        const degreeOctaves = Math.floor(safeDegree / intervalCount);
        const wrapped = ((safeDegree % intervalCount) + intervalCount) % intervalCount;
        const interval = intervals[wrapped] ?? 0;
        const midi = rootMidi + interval + degreeOctaves * 12 + transpose;
        return Math.max(0, Math.min(127, midi));
    });

    return notes.sort((a, b) => a - b);
}

export function transposeNotes(notes, semitones = 0) {
    const delta = Number.isFinite(semitones) ? semitones : 0;
    return (notes || []).map(n => Math.max(0, Math.min(127, Math.round(n + delta))));
}

export function voiceChord({
    notes = [],
    inversion = 0,
    spread = 0
}) {
    if (!Array.isArray(notes) || notes.length === 0) return [];
    const voiced = [...notes].sort((a, b) => a - b);

    const invCount = Math.max(0, Math.floor(inversion));
    for (let i = 0; i < invCount; i++) {
        const lowest = voiced.shift();
        if (lowest == null) break;
        voiced.push(lowest + 12);
    }

    const spreadSteps = Math.max(-2, Math.min(2, Math.round(spread)));
    if (spreadSteps !== 0 && voiced.length > 1) {
        const stepSize = spreadSteps * 12;
        for (let i = 0; i < voiced.length; i++) {
            voiced[i] = Math.max(0, Math.min(127, voiced[i] + Math.round(stepSize * (i / Math.max(1, voiced.length - 1)))));
        }
    }

    return voiced.sort((a, b) => a - b);
}

export function getScaleOptions() {
    return Object.entries(SCALE_PRESETS).map(([value, info]) => ({
        value,
        label: info.label
    }));
}
