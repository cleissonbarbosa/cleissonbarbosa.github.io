import { motion, useReducedMotion, useScroll, useTransform } from 'framer-motion';
import { ArrowUpRight } from 'lucide-react';
import { useRef } from 'react';

import { RepositoryLink } from '../components/RepositoryLink';
import { marqueeRows } from '../content';

// On phones the rows form a single two-column grid.
const allCovers = marqueeRows.flat();
const wideCover = allCovers.length % 2 ? allCovers.at(-1)?.name : undefined;

export function MarqueeSection() {
  const sectionRef = useRef<HTMLElement>(null);
  const reducedMotion = useReducedMotion();
  const { scrollYProgress } = useScroll({
    target: sectionRef,
    offset: ['start end', 'end start']
  });

  // The two rows drift apart at the edges of the viewport and align in the middle.
  const top = useTransform(scrollYProgress, [0, 0.35, 0.65, 1], ['-10%', '-1%', '1%', '10%']);
  const bottom = useTransform(scrollYProgress, [0, 0.35, 0.65, 1], ['10%', '1%', '-1%', '-10%']);

  return (
    <section
      ref={sectionRef}
      aria-label="Galeria de projetos"
      className="mx-auto grid max-w-[1720px] grid-cols-2 gap-3 px-4 pb-10 pt-16 md:grid-cols-1 md:gap-4 md:px-10 md:pt-24"
    >
      {marqueeRows.map((covers, index) => (
        <motion.ul
          key={index}
          className="contents md:grid md:auto-cols-fr md:grid-flow-col md:gap-4"
          style={{ x: reducedMotion ? 0 : index === 0 ? top : bottom }}
        >
          {covers.map(({ name, src, alt, lightTitle }) => (
            <li key={name} className={name === wideCover ? 'col-span-2 md:col-span-1' : undefined}>
              <RepositoryLink
                project={name}
                className={`relative rounded-2xl [container-type:inline-size] ${lightTitle ? 'text-white' : 'text-ink'}`}
              >
                <img
                  src={src}
                  alt={alt}
                  width={900}
                  height={600}
                  loading="lazy"
                  className={`h-auto w-full object-cover ${name === wideCover ? 'aspect-[3/2]' : 'aspect-square sm:aspect-[3/2]'}`}
                />
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 bottom-0 flex items-center justify-between px-[6%] pb-[4.5%] text-[clamp(0.8rem,7.5cqw,2.5rem)] font-semibold leading-none tracking-tight"
                >
                  {name}
                  <ArrowUpRight className="size-[1em] shrink-0 motion-safe:transition-transform motion-safe:group-hover:-translate-y-1 motion-safe:group-hover:translate-x-1" />
                </span>
              </RepositoryLink>
            </li>
          ))}
        </motion.ul>
      ))}
    </section>
  );
}
