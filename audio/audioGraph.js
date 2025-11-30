let graph = null;

function createImpulseResponse(audioCtx, duration, decay, reverse) {
    if (!audioCtx) return null;

    const sampleRate = audioCtx.sampleRate;
    const length = Math.floor(sampleRate * duration);
    const impulse = audioCtx.createBuffer(2, length, sampleRate);
    const left = impulse.getChannelData(0);
    const right = impulse.getChannelData(1);

    for (let i = 0; i < length; i++) {
        const n = reverse ? length - i : i;
        // Exponential decay for smoother tail
        const env = Math.pow(1 - n / length, decay) * Math.exp(-3 * n / length);

        // Decorrelated stereo noise
        left[i] = (Math.random() * 2 - 1) * env;
        right[i] = (Math.random() * 2 - 1) * env;
    }

    return impulse;
}

function createDistortionCurve(amount = 400) {
    const samples = 44100;
    const curve = new Float32Array(samples);
    const k = typeof amount === 'number' ? amount : 400;
    const deg = Math.PI / 180;

    for (let i = 0; i < samples; i++) {
        const x = (i * 2) / samples - 1;
        curve[i] = ((3 + k) * x * 20 * deg) / (Math.PI + k * Math.abs(x));
    }

    return curve;
}

function buildAudioGraph() {
    if (graph) return graph;

    const AudioContext = window.AudioContext || window.webkitAudioContext;
    const audioCtx = new AudioContext();

    const masterGain = audioCtx.createGain();
    masterGain.gain.value = 0.8;

    const masterCompressor = audioCtx.createDynamicsCompressor();
    masterCompressor.threshold.value = -12; // Raised from -24 for more headroom
    masterCompressor.knee.value = 30;
    masterCompressor.ratio.value = 4; // Lowered from 12 for gentler compression
    masterCompressor.attack.value = 0.003;
    masterCompressor.release.value = 0.25;

    const masterLimiter = audioCtx.createDynamicsCompressor();
    masterLimiter.threshold.value = -0.5; // Ceiling
    masterLimiter.knee.value = 0; // Hard knee
    masterLimiter.ratio.value = 20; // Limiting ratio
    masterLimiter.attack.value = 0.001; // Fast attack
    masterLimiter.release.value = 0.1; // Fast release

    const masterFilter = audioCtx.createBiquadFilter();
    masterFilter.type = 'lowshelf';
    masterFilter.frequency.value = 200;
    masterFilter.gain.value = 0;

    const glyphBus = audioCtx.createGain();
    glyphBus.gain.value = 1.0;

    const reverbBus = audioCtx.createGain();
    reverbBus.gain.value = 1.0;
    const reverbNode = audioCtx.createConvolver();
    reverbNode.buffer = createImpulseResponse(audioCtx, 2.0, 2.0, false);
    reverbBus.connect(reverbNode);
    reverbNode.connect(masterFilter);

    const delayBus = audioCtx.createGain();
    delayBus.gain.value = 1.0;
    const delayNode = audioCtx.createDelay(1.0);
    delayNode.delayTime.value = 0.28;
    const delayFeedback = audioCtx.createGain();
    delayFeedback.gain.value = 0.45;
    delayBus.connect(delayNode);
    delayNode.connect(delayFeedback);
    delayFeedback.connect(delayNode);
    delayFeedback.connect(masterFilter); // Fixed connection (was delayNode -> masterFilter in original?)
    // Original was delayNode.connect(masterFilter). Let's keep that if it was correct, but usually output goes to filter.
    // Let's check original lines 79: delayNode.connect(masterFilter);
    // So I should keep delayNode.connect(masterFilter).
    delayNode.connect(masterFilter);

    const distortionBus = audioCtx.createGain();
    distortionBus.gain.value = 0.7;
    const distortionNode = audioCtx.createWaveShaper();
    distortionNode.curve = createDistortionCurve(600);
    distortionNode.oversample = '4x';
    distortionBus.connect(distortionNode);
    distortionNode.connect(masterFilter);

    glyphBus.connect(masterFilter);
    masterFilter.connect(masterCompressor);
    masterCompressor.connect(masterLimiter); // New connection
    masterLimiter.connect(masterGain);       // New connection
    masterGain.connect(audioCtx.destination);

    if (audioCtx.state === 'suspended') {
        audioCtx.resume();
    }

    graph = {
        audioCtx,
        masterGain,
        masterCompressor,
        masterLimiter,
        masterFilter,
        glyphBus,
        reverbBus,
        reverbNode,
        delayBus,
        delayNode,
        delayFeedback,
        distortionBus,
        distortionNode
    };

    return graph;
}

export async function initAudioGraph() {
    if (graph) return graph;
    const createdGraph = buildAudioGraph();
    if (createdGraph.audioCtx.state === 'suspended') {
        await createdGraph.audioCtx.resume();
    }
    return createdGraph;
}

export function getAudioGraph() {
    if (!graph) {
        throw new Error('Audio graph is not initialized');
    }
    return graph;
}

export function updateReverbTail(duration = 2.0, decay = 2.0) {
    if (!graph || !graph.reverbNode || !graph.audioCtx) return;
    graph.reverbNode.buffer = createImpulseResponse(graph.audioCtx, duration, decay, false);
}
