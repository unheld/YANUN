/**
 * LightFieldCanvas - 2D light field visualization layer
 * Inspired by Lux WebGL demo (taylorpetrick.com/portfolio/webgl/lux)
 * Renders soft glowing lights behind 3D glyphs
 */
export class LightFieldCanvas {
    constructor(canvasId) {
        this.canvas = document.getElementById(canvasId);
        if (!this.canvas) {
            throw new Error(`Canvas with id "${canvasId}" not found`);
        }

        this.ctx = this.canvas.getContext('2d');
        this.width = 0;
        this.height = 0;
    }

    resize(width, height) {
        this.width = width;
        this.height = height;
        this.canvas.width = width;
        this.canvas.height = height;
    }

    /**
     * Render light field for all glyphs
     * @param {Array} glyphs - Array of glyph objects
     * @param {MacroState} macroState - Macro state for Weight parameter
     */
    render(glyphs, macroState) {
        if (!this.ctx || this.width === 0 || this.height === 0) {
            return;
        }

        // Clear canvas
        this.ctx.fillStyle = '#000000';
        this.ctx.fillRect(0, 0, this.width, this.height);

        // Use lighter composite mode for additive blending
        this.ctx.globalCompositeOperation = 'lighter';

        const weight = macroState?.weight ?? 0.5;

        // Render each glyph as a light source
        glyphs.forEach(glyph => {
            if (glyph.kind !== 'sound') return;

            const x = glyph.visual.x || 0;
            const y = glyph.visual.y || 0;
            const velocity = glyph.velocity ?? 1.0;
            const baseRadius = (glyph.visual.radius || 30) * 3; // Larger for soft glow

            // Intensity formula: velocity × weight × base brightness
            const baseBrightness = 0.6;
            const intensity = velocity * weight * baseBrightness;

            // Parse color
        const color = this.parseColor(glyph.visual.color || '#00bcd4');

            // Draw radial gradient
            this.drawLight(x, y, baseRadius, color, intensity);
        });

        // Reset composite operation
        this.ctx.globalCompositeOperation = 'source-over';
    }

    /**
     * Draw a single light with radial gradient
     */
    drawLight(x, y, radius, color, intensity) {
        const gradient = this.ctx.createRadialGradient(x, y, 0, x, y, radius);

        // Inner glow (bright)
        const innerAlpha = Math.min(1, intensity * 0.8);
        gradient.addColorStop(0, `rgba(${color.r}, ${color.g}, ${color.b}, ${innerAlpha})`);

        // Mid glow
        const midAlpha = Math.min(1, intensity * 0.4);
        gradient.addColorStop(0.4, `rgba(${color.r}, ${color.g}, ${color.b}, ${midAlpha})`);

        // Outer glow (fade out)
        gradient.addColorStop(1, `rgba(${color.r}, ${color.g}, ${color.b}, 0)`);

        this.ctx.fillStyle = gradient;
        this.ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    }

    /**
     * Parse CSS color to RGB
     */
    parseColor(cssColor) {
        // Create temporary element to parse color
        const temp = document.createElement('div');
        const safeColor = (typeof cssColor === 'string' && cssColor.trim() && cssColor.toLowerCase() !== 'undefined')
            ? cssColor
            : '#00bcd4';
        temp.style.color = safeColor;
        document.body.appendChild(temp);

        const computed = window.getComputedStyle(temp).color;
        document.body.removeChild(temp);

        // Extract RGB values from "rgb(r, g, b)" format
        const match = computed.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
        if (match) {
            return {
                r: parseInt(match[1], 10),
                g: parseInt(match[2], 10),
                b: parseInt(match[3], 10)
            };
        }

        // Fallback
        return { r: 0, g: 188, b: 212 };
    }
}
