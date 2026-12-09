import React from 'react';

const ProgressBar = ({ progress, label, color = 'var(--gradient-brand)' }) => {
    const safeProgress = Math.max(0, Math.min(100, Number(progress) || 0));
    return (
        <div className="w-full">
            {label && (
                <div className="flex justify-between mb-1.5 text-xs text-[var(--color-text-muted)]">
                    <span>{label}</span>
                    <span className="font-mono tabular-nums text-[var(--color-text-secondary)]">{Math.round(safeProgress)}%</span>
                </div>
            )}
            <div className="h-2 bg-[var(--surface-inset)] rounded-full overflow-hidden border border-[var(--glass-border)]">
                <div
                    className="h-full transition-all duration-300 ease-out relative rounded-full"
                    style={{ width: `${safeProgress}%`, background: color }}
                >
                    <div className="absolute inset-0 bg-white/20 animate-[shimmer_2s_infinite]" />
                </div>
            </div>
        </div>
    );
};

export default ProgressBar;
