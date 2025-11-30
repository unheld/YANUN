// Shared random utilities to keep RNG behavior centralized
export const randInt = (min, max) => {
    const lower = Math.min(min, max);
    const upper = Math.max(min, max);
    return Math.floor(Math.random() * (upper - lower + 1)) + lower;
};

export const randomBetween = (min, max) => {
    const lower = Math.min(min, max);
    const upper = Math.max(min, max);
    return lower + Math.random() * (upper - lower);
};

export const clampRange = (value, min = 0, max = 1) => {
    return Math.max(min, Math.min(max, value));
};

export const shuffleArray = (array, rand = Math.random) => {
    const copy = array.slice();
    for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
};

export const wrapStepIndex = (stepIndex, totalSteps = 1) => {
    const total = Math.max(1, totalSteps);
    const sanitized = Math.floor(stepIndex || 0);
    return ((sanitized % total) + total) % total;
};
