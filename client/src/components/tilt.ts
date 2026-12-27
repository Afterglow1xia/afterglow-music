import type { PointerEvent } from 'react';

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Lightweight 3D perspective tilt + specular sheen pointer handlers.
 * Sets --tilt-x, --tilt-y, --sheen-x, --sheen-y on the hovered element.
 */
export function createTiltHandlers(maxDeg = 9) {
  const onPointerMove = (event: PointerEvent<HTMLElement>) => {
    if (event.pointerType === 'touch' || prefersReducedMotion()) return;
    const el = event.currentTarget;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const px = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    const py = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));
    const tiltY = (px - 0.5) * 2 * maxDeg;
    const tiltX = (0.5 - py) * 2 * maxDeg;
    el.style.setProperty('--tilt-x', `${tiltX.toFixed(2)}deg`);
    el.style.setProperty('--tilt-y', `${tiltY.toFixed(2)}deg`);
    el.style.setProperty('--sheen-x', `${(px * 100).toFixed(1)}%`);
    el.style.setProperty('--sheen-y', `${(py * 100).toFixed(1)}%`);
    el.dataset.tilting = '1';
  };

  const onPointerLeave = (event: PointerEvent<HTMLElement>) => {
    const el = event.currentTarget;
    el.style.setProperty('--tilt-x', '0deg');
    el.style.setProperty('--tilt-y', '0deg');
    el.style.setProperty('--sheen-x', '50%');
    el.style.setProperty('--sheen-y', '50%');
    delete el.dataset.tilting;
  };

  return { onPointerMove, onPointerLeave };
}

export const cardTilt = createTiltHandlers(8);
export const stageTilt = createTiltHandlers(11);
