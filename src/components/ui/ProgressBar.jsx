import React from 'react';

const ProgressBar = ({ progress, label, color = 'var(--color-primary)' }) => {
    return (
        <div className="w-full">
            {label && (
                <div className="flex justify-between mb-1 text-sm text-[var(--color-text-muted)]">
                    <span>{label}</span>
                    <span>{Math.round(progress)}%</span>
                </div>
            )}
            <div className="h-2 bg-[rgba(0,0,0,0.3)] rounded-full overflow-hidden border border-[var(--glass-border)]">
                <div
                    className="h-full transition-all duration-500 ease-out relative"
                    style={{ width: `${progress}%`, backgroundColor: color }}
                >
                    <div className="absolute inset-0 bg-white/20 animate-[shimmer_2s_infinite]"></div>
                </div>
            </div>
        </div>
    );
};

export default ProgressBar;
