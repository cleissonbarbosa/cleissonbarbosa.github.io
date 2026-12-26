import { useReducedMotion } from 'framer-motion';
import { useEffect, useId, useRef } from 'react';

import { hero } from '../content';
import { Eyelids } from './Eyelids';

// Landmarks in the portrait's native pixels. The irises look up and
// slightly inwards at rest, so each needs its own offset to look straight ahead.
const eyes = [
  {
    socket: 'M381 825 C362 764 412 717 480 724 C523 726 551 759 554 796 C560 851 448 862 381 825Z',
    iris: { cx: 490.5, cy: 771.5, rx: 49.5, ry: 49 },
    centerOffset: -20,
    shade: '#6f7593'
  },
  {
    socket: 'M689 802 C690 758 716 727 768 726 C831 724 882 767 864 830 C806 870 689 855 689 802Z',
    iris: { cx: 758, cy: 775.5, rx: 50.5, ry: 49.5 },
    centerOffset: 19,
    shade: '#bf8e7d'
  }
];

export function Avatar() {
  const id = useId();
  const overlay = useRef<SVGSVGElement>(null);
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    const layer = overlay.current;
    if (!layer || reducedMotion) return;

    const irises = layer.querySelectorAll<SVGGElement>('[data-iris]');
    const reset = () => {
      irises.forEach((iris) => iris.style.removeProperty('transform'));
      layer.style.opacity = '0';
    };

    const follow = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return;
      const { left, top, width, height } = layer.getBoundingClientRect();
      if (top + height < 0 || top > window.innerHeight || !width) return;

      const dx = event.clientX - (left + width * (624 / hero.portrait.width));
      const dy = event.clientY - (top + height * (787 / hero.portrait.height));
      // Restrict the gaze to an ellipse and ease into its limits.
      const distance = Math.hypot(dx, dy, width * 0.35);
      const x = (30 * dx) / distance;
      const y = 14 + (24 * dy) / distance;
      layer.style.opacity = '1';
      irises.forEach((iris, i) => {
        iris.style.transform = `translate(${x + eyes[i].centerOffset}px, ${y}px)`;
      });
    };

    window.addEventListener('pointermove', follow, { passive: true });
    document.documentElement.addEventListener('pointerleave', reset);
    window.addEventListener('blur', reset);
    return () => {
      window.removeEventListener('pointermove', follow);
      document.documentElement.removeEventListener('pointerleave', reset);
      window.removeEventListener('blur', reset);
    };
  }, [reducedMotion]);

  return (
    <div className="relative">
      <img {...hero.portrait} className="h-auto w-full" />
      {!reducedMotion && (
        <svg
          aria-hidden="true"
          ref={overlay}
          viewBox={`0 0 ${hero.portrait.width} ${hero.portrait.height}`}
          className="pointer-events-none absolute inset-0 w-full opacity-0 transition-opacity duration-100"
        >
          <defs>
            <linearGradient id={`${id}-lid`} x2="0" y2="1">
              <stop stopColor="#240f0b" stopOpacity=".75" />
              <stop offset=".14" stopColor="#240f0b" stopOpacity=".2" />
              <stop offset=".4" stopColor="#240f0b" stopOpacity="0" />
            </linearGradient>
          </defs>
          {eyes.map(({ socket, iris, shade }, i) => {
            const eye = `${id}-${i}`;
            return (
              <g key={eye}>
                <defs>
                  <clipPath id={`${eye}-socket`}>
                    <path d={socket} />
                  </clipPath>
                  <clipPath id={`${eye}-iris`}>
                    <ellipse {...iris} />
                  </clipPath>
                  <radialGradient id={`${eye}-white`} cx="62%" cy="44%" r="65%">
                    <stop stopColor="#fff5e8" />
                    <stop offset=".46" stopColor="#ecd6ca" />
                    <stop offset="1" stopColor={shade} />
                  </radialGradient>
                </defs>
                <g clipPath={`url(#${eye}-socket)`}>
                  <path d={socket} fill={`url(#${eye}-white)`} />
                  <g data-iris="" className="transition-transform duration-100 ease-out">
                    <image
                      href={hero.portrait.src}
                      width={hero.portrait.width}
                      height={hero.portrait.height}
                      clipPath={`url(#${eye}-iris)`}
                    />
                  </g>
                  <path d={socket} fill={`url(#${id}-lid)`} />
                  {i === 0 && (
                    <path
                      d="M385 786 Q387 771 397 758"
                      stroke="#d6f1ff"
                      strokeWidth="2.5"
                      fill="none"
                    />
                  )}
                </g>
              </g>
            );
          })}
        </svg>
      )}
      {!reducedMotion && <Eyelids />}
    </div>
  );
}
