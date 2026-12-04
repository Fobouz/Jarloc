import React from 'react';

const Button = ({
    children,
    onClick,
    variant = 'primary', // primary, secondary, danger, ghost
    className = '',
    disabled = false,
    icon = null,
    ...props
}) => {

    const baseStyles = "glass-button px-6 py-2 rounded-lg font-medium flex items-center justify-center gap-2 transition-all duration-300 disabled:opacity-100 disabled:bg-white/10 disabled:border-white/20 disabled:text-white/50 disabled:cursor-not-allowed";

    const variants = {
        primary: "text-white border-[var(--color-primary)] hover:bg-[var(--color-primary-glow)]",
        secondary: "border-[var(--color-secondary)] hover:bg-[var(--color-secondary-glow)]",
        danger: "border-red-500 hover:bg-red-500/20 text-red-100",
        ghost: "border-transparent hover:bg-white/5"
    };

    return (
        <button
            {...props}
            onClick={onClick}
            disabled={disabled}
            className={`${baseStyles} ${variants[variant]} ${className}`}
        >
            {icon && <span className="text-lg">{icon}</span>}
            {children}
        </button>
    );
};

export default Button;
