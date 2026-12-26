import { motion, useScroll, useTransform, type MotionValue } from 'framer-motion';
import { useRef } from 'react';

type CharProps = {
  char: string;
  progress: MotionValue<number>;
  range: [number, number];
};

function Char({ char, progress, range }: CharProps) {
  const opacity = useTransform(progress, range, [0.2, 1]);

  return (
    <span className="relative inline-block">
      <span className="opacity-0">{char}</span>
      <motion.span className="absolute left-0 top-0" style={{ opacity }}>
        {char}
      </motion.span>
    </span>
  );
}

type AnimatedTextProps = { text: string; className?: string };

/** Reveals the text character by character as it scrolls through the viewport. */
export function AnimatedText({ text, className }: AnimatedTextProps) {
  const ref = useRef<HTMLParagraphElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start 0.8', 'end 0.2'] });

  let position = 0;

  return (
    <p ref={ref} className={className}>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">
        {text.split(' ').map((word, wordIndex) => {
          const start = position;
          position += word.length + 1;

          // Each word is its own box so that lines never break inside it.
          return (
            <span key={wordIndex}>
              <span className="inline-block whitespace-nowrap">
                {[...word].map((char, charIndex) => (
                  <Char
                    key={charIndex}
                    char={char}
                    progress={scrollYProgress}
                    range={[
                      (start + charIndex) / text.length,
                      (start + charIndex + 1) / text.length
                    ]}
                  />
                ))}
              </span>{' '}
            </span>
          );
        })}
      </span>
    </p>
  );
}
