import { useReducedMotion } from 'framer-motion';
import { useEffect, useRef, type ReactNode } from 'react';

type MagnetProps = {
  children: ReactNode;
  className?: string;
  /** How far from the element's edge, in px, the cursor starts pulling it. */
  padding?: number;
  /** Divides the cursor's distance: higher moves less. */
  strength?: number;
  activeTransition?: string;
  inactiveTransition?: string;
};

export function Magnet({
  children,
  className,
  padding = 150,
  strength = 3,
  activeTransition = 'transform 0.3s ease-out',
  inactiveTransition = 'transform 0.6s ease-in-out'
}: MagnetProps) {
  const areaRef = useRef<HTMLDivElement>(null);
  const targetRef = useRef<HTMLDivElement>(null);
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    if (reducedMotion) return;

    const onMouseMove = (event: MouseEvent) => {
      const area = areaRef.current;
      const target = targetRef.current;
      if (!area || !target) return;

      // The outer element never moves, so its box is a stable reference.
      const { left, top, width, height } = area.getBoundingClientRect();
      const dx = event.clientX - (left + width / 2);
      const dy = event.clientY - (top + height / 2);
      const active = Math.abs(dx) < width / 2 + padding && Math.abs(dy) < height / 2 + padding;

      target.style.transition = active ? activeTransition : inactiveTransition;
      target.style.transform = active
        ? `translate3d(${dx / strength}px, ${dy / strength}px, 0)`
        : 'translate3d(0, 0, 0)';
    };

    window.addEventListener('mousemove', onMouseMove, { passive: true });
    return () => window.removeEventListener('mousemove', onMouseMove);
  }, [reducedMotion, padding, strength, activeTransition, inactiveTransition]);

  return (
    <div ref={areaRef} className={className}>
      <div ref={targetRef} style={{ willChange: 'transform' }}>
        {children}
      </div>
    </div>
  );
}
