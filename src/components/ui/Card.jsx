import React from 'react';

const Card = ({ children, className = '', title, actions }) => {
    return (
        <div className={`glass-panel p-5 transition-colors duration-200 ${className}`}>
            {(title || actions) && (
                <div className="flex justify-between items-center mb-4 border-b border-[var(--glass-border)] pb-2.5">
                    {title && <h3 className="text-lg font-semibold text-gradient">{title}</h3>}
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
