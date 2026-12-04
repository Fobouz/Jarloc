import { useEffect, useRef, useState } from 'react';
import { createTranslationClock } from '../core/translation/timing.js';

export function useTranslationTimer() {
    const clock = useRef(null);
    if (clock.current === null) clock.current = createTranslationClock();
    const [timing, setTiming] = useState(() => createTranslationClock().snapshot());
    useEffect(() => {
        if (timing.status !== 'running') return;
        const interval = setInterval(() => setTiming(clock.current.snapshot()), 500);
        return () => clearInterval(interval);
    }, [timing.status]);
    const act = (method, ...args) => { clock.current[method](...args); setTiming(clock.current.snapshot()); };
    return { timing, startTimer: total => act('start', total), completeTimerUnit: () => act('complete'), pauseTimer: () => act('pause'), resumeTimer: () => act('resume'), finishTimer: status => act('finish', status), resetTimer: () => act('reset') };
}
