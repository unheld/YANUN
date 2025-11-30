/**
 * Glyph Templates - Factory functions for creating different glyph types
 * 
 * This file now serves as a registry that imports from individual glyph modules.
 * Each glyph type (kick, snare, hat, bass, pad) has its own module in js/glyphs/
 * containing all visual, audio, and behavioral logic for that sound.
 */

import * as Kick from './kick.js';
import * as Snare from './snare.js';
import * as Hat from './hat.js';
import * as Bass from './bass.js';
import * as Pad from './pad.js';

/**
 * Main template registry for creating glyphs
 * Provides backward-compatible interface with original GlyphTemplates
 */
export const GlyphTemplates = {
    createKick: Kick.create,
    createSnare: Snare.create,
    createClosedHat: (id, x, y, step) => Hat.create(id, x, y, step, 'closed'),
    createOpenHat: (id, x, y, step) => Hat.create(id, x, y, step, 'open'),
    createBass: Bass.create,
    createPad: Pad.create
};

/**
 * Export individual glyph modules for direct access
 * Useful for accessing visual configs, defaults, or custom logic
 */
export const GlyphModules = {
    Kick,
    Snare,
    Hat,
    Bass,
    Pad
};
