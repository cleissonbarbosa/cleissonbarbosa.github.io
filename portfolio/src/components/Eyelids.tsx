import { animate, motion, useInView, useMotionValue, useTransform } from 'framer-motion';
import { useEffect, useId, useRef } from 'react';

import { hero } from '../content';

// Curves in portrait pixels, from the outer corner to the inner corner.
// The upper lid travels farther. Both lids meet on the same curve.
const upper = 'M370 786 C376 745 414 718 459 719 C511 719 551 746 557 802';
const lower = 'M374 826 C402 845 440 851 473 850 C518 849 558 833 557 802';
const shut = 'M370 803 C396 818 437 827 466 826 C510 825 540 817 557 802';

export function Eyelids() {
  const id = useId();
  const ref = useRef<SVGSVGElement>(null);
  const inView = useInView(ref);
  const closed = useMotionValue(0);
  const opacity = useTransform(closed, [0, 0.18], [0, 1]);
  const lash = useTransform(closed, [0, 1], [upper, shut]);
  const rim = useTransform(closed, [0, 1], [lower, shut]);
  // Overlap the skin just outside each corner to keep the joining seam invisible.
  const top = useTransform(lash, (edge) => `${edge} L610 805 V650 H320 V805 L370 804 Z`);
  const bottom = useTransform(rim, (edge) => `${edge} L610 799 V910 H320 V801 L370 802 Z`);

  useEffect(() => {
    if (!inView) return;

    let timer: number;
    function schedule(second = false) {
      const delay = second ? 160 + Math.random() * 100 : 2600 + Math.random() * 3400;
      timer = window.setTimeout(() => {
        // Fast close, a short pause, then a slower release. A double never chains.
        animate(closed, [0, 1, 1, 0], {
          duration: 0.22 + Math.random() * 0.05,
          times: [0, 0.32, 0.45, 1],
          ease: ['easeInOut', 'linear', 'easeOut'],
          onComplete: () => schedule(!second && Math.random() < 0.12)
        });
      }, delay);
    }

    const pause = () => {
      window.clearTimeout(timer);
      closed.jump(0);
    };
    const onVisibility = () => (document.hidden ? pause() : schedule());
    onVisibility();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      pause();
    };
  }, [closed, inView]);

  return (
    <svg
      ref={ref}
      aria-hidden="true"
      viewBox={`0 0 ${hero.portrait.width} ${hero.portrait.height}`}
      className="pointer-events-none absolute inset-0 w-full"
    >
      <defs>
        <radialGradient id={`${id}-fade`}>
          <stop offset="0.8" stopColor="white" />
          <stop offset="1" stopColor="white" stopOpacity="0" />
        </radialGradient>
        <mask id={`${id}-socket`} maskUnits="userSpaceOnUse" x="322" y="660" width="286" height="230">
          <ellipse cx="464" cy="780" rx="132" ry="105" fill={`url(#${id}-fade)`} />
        </mask>
        <filter id={`${id}-shadow`} filterUnits="userSpaceOnUse" x="340" y="680" width="250" height="200">
          <feGaussianBlur stdDeviation="5" />
        </filter>
      </defs>
      <motion.g data-blink="" style={{ opacity }}>
        {/* The opposite eye is mirrored and sits four pixels lower in the portrait. */}
        {['#f3ad89', '#ffca9c'].map((light, i) => (
          <g key={light} transform={i ? 'translate(1243 4) scale(-1 1)' : undefined}>
            <radialGradient
              id={`${id}-skin-${i}`}
              gradientUnits="userSpaceOnUse"
              cx="465"
              cy="792"
              fy="770"
              r="122"
            >
              <stop stopColor={light} />
              <stop offset="0.6" stopColor={i ? '#f89e71' : '#d48666'} />
              <stop offset="1" stopColor={i ? '#bf613d' : '#85432f'} />
            </radialGradient>
            <g mask={`url(#${id}-socket)`} fill="none" strokeLinecap="round">
              <g fill={`url(#${id}-skin-${i})`}>
                <motion.path d={bottom} />
                <motion.path d={top} />
              </g>
              <motion.path d={rim} stroke="#391609" strokeWidth="4" />
              <motion.path
                d={lash}
                stroke="#672614"
                strokeOpacity="0.6"
                strokeWidth="19"
                filter={`url(#${id}-shadow)`}
              />
              <motion.path d={lash} stroke="#200e0b" strokeWidth="9" />
            </g>
          </g>
        ))}
      </motion.g>
    </svg>
  );
}
