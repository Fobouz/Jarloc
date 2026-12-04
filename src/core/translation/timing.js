// Active processing time excludes pauses. A stopped clock cannot be resumed;
// a new operation starts a new clock, independent of old translation results.
export function createTranslationClock(now = Date.now) {
    let state = { status: 'idle', elapsedMs: 0, activeSince: null, completed: 0, total: 0 };
    const settle = () => {
        if (state.activeSince !== null) state.elapsedMs += Math.max(0, now() - state.activeSince);
        state.activeSince = null;
    };
    return {
        start(total) { state = { status: 'running', elapsedMs: 0, activeSince: now(), completed: 0, total }; },
        complete() { if (['running', 'paused'].includes(state.status)) state.completed = Math.min(state.total, state.completed + 1); },
        pause() { if (state.status === 'running') { settle(); state.status = 'paused'; } },
        resume() { if (state.status === 'paused') { state.activeSince = now(); state.status = 'running'; } },
        finish(status = 'done') { if (['running', 'paused'].includes(state.status)) { settle(); state.status = status; } },
        reset() { state = { status: 'idle', elapsedMs: 0, activeSince: null, completed: 0, total: 0 }; },
        snapshot() {
            const elapsedMs = state.elapsedMs + (state.activeSince === null ? 0 : Math.max(0, now() - state.activeSince));
            const speed = elapsedMs > 0 ? state.completed * 60000 / elapsedMs : 0;
            const etaSeconds = speed > 0 && state.status === 'running' ? Math.ceil(Math.max(0, state.total - state.completed) * 60 / speed) : null;
            return { ...state, elapsedMs, speed, etaSeconds };
        }
    };
}
