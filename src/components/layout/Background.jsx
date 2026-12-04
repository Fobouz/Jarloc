import React from 'react';

const Background = () => {
  return (
    <div className="fixed inset-0 -z-10 overflow-hidden pointer-events-none" aria-hidden="true">
      {/* Static gradients keep the ambient lighting steady without animated blur layers. */}
      <div className="absolute inset-0" style={{ backgroundImage: 'radial-gradient(ellipse at top left, hsla(var(--hue-primary), 80%, 60%, 0.1), transparent 55%), radial-gradient(ellipse at bottom right, hsla(var(--hue-secondary), 80%, 60%, 0.1), transparent 55%)' }}></div>

      {/* Grid Pattern Overlay */}
      <div className="absolute inset-0 bg-[linear-gradient(to_right,#80808012_1px,transparent_1px),linear-gradient(to_bottom,#80808012_1px,transparent_1px)] bg-[size:24px_24px] opacity-30"></div>
    </div >
  );
};

export default Background;
