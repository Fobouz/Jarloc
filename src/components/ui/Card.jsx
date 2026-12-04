import React from 'react';

const Card = ({ children, className = '', title, actions }) => {
    return (
        <div className={`glass-panel p-6 transition-all duration-300 hover:shadow-[0_0_20px_rgba(0,0,0,0.3)] ${className}`}>
            {(title || actions) && (
                <div className="flex justify-between items-center mb-4 border-b border-[var(--glass-border)] pb-2">
                    {title && <h3 className="text-xl font-semibold text-gradient">{title}</h3>}
                    {actions && <div className="flex gap-2">{actions}</div>}
                </div>
            )}
            <div className="relative z-10 flex-1 min-h-0 overflow-hidden">
                {children}
            </div>
        </div>
    );
};

export default Card;
