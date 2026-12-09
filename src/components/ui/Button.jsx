import React from 'react';

const Button = ({
    children,
    onClick,
    variant = 'primary', // primary, secondary, danger, ghost
    className = '',
    disabled = false,
    icon = null,
    type = 'button',
    ...props
}) => {
    const baseStyles =
        'glass-button px-4 py-2 rounded-[10px] text-[13px] font-medium inline-flex items-center justify-center gap-2 transition-all duration-200 disabled:opacity-100 disabled:bg-white/[0.06] disabled:border-white/[0.12] disabled:text-slate-400 disabled:shadow-none disabled:cursor-not-allowed';

    const variants = {
        primary:
            'text-white bg-gradient-to-r from-purple-600/85 via-indigo-500/80 to-cyan-500/75 border-purple-400/50 hover:from-purple-500/95 hover:to-cyan-400/90 hover:border-purple-300/70 shadow-[0_4px_18px_rgba(168,85,247,0.28)]',
        secondary:
            'text-cyan-50 bg-cyan-500/12 border-cyan-400/40 hover:bg-cyan-500/22 hover:border-cyan-300/70 hover:shadow-[0_0_16px_rgba(34,211,238,0.22)]',
        danger:
            'text-rose-100 bg-rose-500/12 border-rose-500/45 hover:bg-rose-500/24 hover:border-rose-400/70 hover:shadow-[0_0_16px_rgba(251,113,133,0.22)]',
        ghost:
            'text-slate-200 bg-white/[0.03] border-white/[0.1] hover:bg-white/[0.08] hover:border-white/[0.2] hover:shadow-none'
    };

    return (
        <button
            type={type}
            {...props}
            onClick={onClick}
            disabled={disabled}
            className={`${baseStyles} ${variants[variant] || variants.primary} ${className}`}
        >
            {icon && <span className="inline-flex items-center" aria-hidden="true">{icon}</span>}
            {children}
        </button>
    );
};

export default Button;
