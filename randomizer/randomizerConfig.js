// Central place for randomizer-related constants and helpers

export const COLOR_PALETTES = {
    kick: ['#ff3366', '#ff4d1f', '#ff1a4c', '#ff137b'],
    snare: ['#ffaa33', '#ffcc5c', '#fd9e73', '#ff8d4f'],
    hat: ['#33ffff', '#88f7ff', '#77e0ff', '#66d9ff'],
    bass: ['#9933ff', '#7a0dff', '#aa66ff', '#6a22ff']
};

export const RANDOMIZER_CONFIG = {
    glyphLifespanRange: [4, 32],
    maxSoundGlyphs: 256
};

export const getPaletteColor = (type) => {
    const palette = COLOR_PALETTES[type] || ['#00bcd4'];
    return palette[Math.floor(Math.random() * palette.length)];
};
