import React from 'react';

const Background = () => {
  return (
    <div className="obsidian-bg fixed inset-0 -z-10 overflow-hidden pointer-events-none" aria-hidden="true">
      {/* Static obsidian ambient glow — zero animated blur layers for crisp performance */}
      <div
        className="absolute inset-0"
        style={{
          backgroundImage: [
            'radial-gradient(ellipse 60% 50% at 12% 8%, rgba(168, 85, 247, 0.14), transparent 62%)',
            'radial-gradient(ellipse 55% 48% at 88% 92%, rgba(34, 211, 238, 0.12), transparent 60%)',
            'radial-gradient(ellipse 40% 35% at 50% 45%, rgba(99, 102, 241, 0.05), transparent 70%)'
          ].join(', ')
        }}
      />

      {/* Subtle architectural voxel grid fading softly toward the edges */}
      <div
        className="absolute inset-0 opacity-35"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(148, 163, 210, 0.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(148, 163, 210, 0.06) 1px, transparent 1px)',
          backgroundSize: '28px 28px',
          maskImage: 'radial-gradient(ellipse 80% 70% at 50% 42%, #000 25%, transparent 100%)',
          WebkitMaskImage: 'radial-gradient(ellipse 80% 70% at 50% 42%, #000 25%, transparent 100%)'
        }}
      />
    </div>
  );
};

export default Background;
