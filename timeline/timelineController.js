export function createTimelineController({
    loop,
    playView,
    schedulerRef,
    barBeatsContainer,
    barStepsContainer,
    loopBeatsInput,
    loopBeatsValue,
    loopBpmInput,
    loopBpmNumberInput,
    defaultBeatsPerBar = 4,
    getLoopBars = () => 1
} = {}) {
    const getScheduler = () => {
        if (typeof schedulerRef === 'function') return schedulerRef();
        if (schedulerRef && typeof schedulerRef.get === 'function') return schedulerRef.get();
        return schedulerRef?.current || null;
    };

    const updateProgressDisplay = () => {
        const scheduler = getScheduler();
        const currentStep = scheduler ? scheduler.currentStep : 0;
        playView.updateProgress(currentStep, loop.totalSteps);
    };

    const syncGlyphsToTimeline = () => {
        playView.updateLoopSteps(loop.totalSteps, loop.barStepCounts);
        playView.glyphs.forEach(glyph => {
            playView.syncGlyphStepFromPosition(glyph);
        });
        const scheduler = getScheduler();
        if (scheduler) {
            scheduler.currentStep = scheduler.currentStep % Math.max(1, loop.totalSteps);
        }
        updateProgressDisplay();
    };

    const renderBarBeatInputs = () => {
        if (!barBeatsContainer) return;
        barBeatsContainer.innerHTML = '';
        const barBeats = loop.barBeats || [];
        const ROOT_NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

        barBeats.forEach((beats, index) => {
            const wrapper = document.createElement('div');
            wrapper.className = 'bar-step-item';

            const label = document.createElement('span');
            label.textContent = `Bar ${index + 1}`;
            label.className = 'bar-step-label';

            const input = document.createElement('input');
            input.type = 'number';
            input.min = '1';
            input.max = '16';
            input.value = beats.toString();
            input.className = 'bar-step-input';
            input.addEventListener('change', (e) => {
                const parsed = parseInt(e.target.value, 10);
                if (!Number.isFinite(parsed)) return;
                loop.setBeatsForBar(index, parsed);
                syncGlyphsToTimeline();
                renderBarBeatInputs();
                renderBarStepInputs();
            });

            // Root note selector
            const rootSelect = document.createElement('select');
            rootSelect.className = 'bar-root-select';
            const currentRoot = loop.barRootNotes?.[index] || 'C';
            ROOT_NOTES.forEach((note) => {
                const option = document.createElement('option');
                option.value = note;
                option.textContent = note;
                if (note === currentRoot) option.selected = true;
                rootSelect.appendChild(option);
            });
            rootSelect.addEventListener('change', (e) => {
                loop.setRootNoteForBar(index, e.target.value);
            });

            wrapper.appendChild(label);
            wrapper.appendChild(input);
            wrapper.appendChild(rootSelect);
            barBeatsContainer.appendChild(wrapper);
        });
    };

    const setBarSteps = (barIndex, steps) => {
        loop.setStepsForBar(barIndex, steps);
        syncGlyphsToTimeline();
        renderBarStepInputs();
        renderBarBeatInputs();
    };

    const renderBarStepInputs = () => {
        if (!barStepsContainer) return;
        barStepsContainer.innerHTML = '';
        const barSteps = loop.barStepCounts || [];
        barSteps.forEach((steps, index) => {
            const wrapper = document.createElement('div');
            wrapper.className = 'bar-step-item';

            const label = document.createElement('span');
            label.textContent = `Bar ${index + 1}`;
            label.className = 'bar-step-label';

            const input = document.createElement('input');
            input.type = 'number';
            input.min = '1';
            input.max = '64';
            input.value = steps.toString();
            input.className = 'bar-step-input';
            input.addEventListener('change', (e) => {
                const parsed = parseInt(e.target.value, 10);
                if (!Number.isFinite(parsed)) return;
                setBarSteps(index, parsed);
            });

            wrapper.appendChild(label);
            wrapper.appendChild(input);
            barStepsContainer.appendChild(wrapper);
        });
    };

    const snapshotTimeline = () => ({
        beatsPerBar: loop.beatsPerBar,
        barSteps: loop.barStepCounts ? [...loop.barStepCounts] : null,
        barBeats: loop.barBeats ? [...loop.barBeats] : null,
        barGrooves: loop.barGrooves ? [...loop.barGrooves] : null,
        barRootNotes: loop.barRootNotes ? [...loop.barRootNotes] : null
    });

    const restoreTimeline = (snap) => {
        if (!snap) return;
        loop.beatsPerBar = Math.max(1, snap.beatsPerBar || defaultBeatsPerBar);
        if (snap.barSteps && snap.barSteps.length) {
            loop.setBarCount(snap.barSteps.length);
            snap.barSteps.forEach((steps, idx) => loop.setStepsForBar(idx, steps));
        } else if (snap.barBeats && snap.barBeats.length) {
            loop.setBarCount(snap.barBeats.length);
        }
        if (snap.barBeats && snap.barBeats.length) {
            snap.barBeats.forEach((beats, idx) => loop.setBeatsForBar(idx, beats));
        }
        if (snap.barGrooves && snap.barGrooves.length) {
            snap.barGrooves.forEach((groove, idx) => loop.setGrooveForBar(idx, groove));
        }
        if (snap.barRootNotes && snap.barRootNotes.length) {
            snap.barRootNotes.forEach((note, idx) => loop.setRootNoteForBar(idx, note));
        }
        syncGlyphsToTimeline();
        renderBarStepInputs();
        renderBarBeatInputs();
    };

    const clampBpm = (value, min, max) => {
        const parsed = Number(value);
        if (!Number.isFinite(parsed)) return loop.bpm;
        const effectiveMin = Number.isFinite(min) ? min : Math.round(loop.bpm || 0);
        const effectiveMax = Number.isFinite(max) ? max : Math.max(effectiveMin, parsed);
        return Math.max(effectiveMin, Math.min(effectiveMax, Math.round(parsed)));
    };

    const setLoopBpm = (value, min, max) => {
        const effectiveMin = Number.isFinite(min) ? min : Math.round(loop.bpm || 0);
        const effectiveMax = Number.isFinite(max) ? max : Math.max(effectiveMin, Math.round(loop.bpm || 0) + 1);
        const clamped = clampBpm(value, effectiveMin, effectiveMax);
        loop.bpm = clamped;
        if (loopBpmInput) {
            loopBpmInput.value = clamped.toString();
            loopBpmInput.min = effectiveMin.toString();
            loopBpmInput.max = effectiveMax.toString();
        }
        if (loopBpmNumberInput) {
            loopBpmNumberInput.value = clamped.toString();
            loopBpmNumberInput.min = effectiveMin.toString();
            loopBpmNumberInput.max = effectiveMax.toString();
        }
    };

    const setLoopBeats = (value) => {
        const bars = Math.max(1, Math.round(value));
        const beatsPerBar = Math.max(1, loop.beatsPerBar || defaultBeatsPerBar);
        loop.beatsPerBar = beatsPerBar;
        loop.setBarCount(bars);

        playView.updateLoopSteps(loop.totalSteps, loop.barStepCounts);
        playView.glyphs.forEach(glyph => {
            playView.syncGlyphStepFromPosition(glyph);
        });

        if (loopBeatsValue) loopBeatsValue.textContent = bars.toString();
        if (loopBeatsInput) loopBeatsInput.value = bars.toString();
        const scheduler = getScheduler();
        if (scheduler) {
            scheduler.currentStep = scheduler.currentStep % Math.max(1, loop.totalSteps);
        }
        renderBarStepInputs();
        renderBarBeatInputs();
        updateProgressDisplay();
    };

    const initTimelineUi = ({ bpmMin, bpmMax }) => {
        if (loopBeatsInput) {
            loopBeatsInput.value = getLoopBars().toString();
        }
        setLoopBeats(getLoopBars());
        setLoopBpm(loop.bpm, bpmMin, bpmMax);
        renderBarStepInputs();
        renderBarBeatInputs();
        updateProgressDisplay();
    };

    return {
        syncGlyphsToTimeline,
        renderBarBeatInputs,
        renderBarStepInputs,
        snapshotTimeline,
        restoreTimeline,
        setBarSteps,
        setLoopBeats,
        setLoopBpm,
        clampBpm: (value, min, max) => clampBpm(value, min, max),
        initTimelineUi,
        updateProgressDisplay
    };
}
