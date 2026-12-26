import { motion, useReducedMotion, useScroll, useTransform, type MotionValue } from 'framer-motion';
import { useRef } from 'react';

import { FadeIn } from '../components/FadeIn';
import { LiveProjectButton } from '../components/LiveProjectButton';
import { RepositoryLink } from '../components/RepositoryLink';
import { projects, type Picture, type Project, type ProjectName } from '../content';

// The spec's clamp() heights, reduced on short screens so that a pinned card
// (offset, header and padding take about 456px) still fits in the viewport.
const TOP_HEIGHT =
  'h-[max(110px,min(clamp(130px,16vw,230px),calc((100svh_-_456px)*0.42)))]';
const BOTTOM_HEIGHT =
  'h-[max(140px,min(clamp(160px,22vw,340px),calc((100svh_-_456px)*0.58)))]';
type CardImageProps = { project: ProjectName; picture: Picture; className: string };

function CardImage({ project, picture, className }: CardImageProps) {
  return (
    <RepositoryLink
      project={project}
      className={`relative w-full rounded-[40px] sm:rounded-[50px] md:rounded-[60px] ${className}`}
    >
      <img
        src={picture.src}
        alt={picture.alt}
        loading="lazy"
        className={`h-full w-full object-cover motion-safe:transition-transform motion-safe:group-hover:scale-[1.03] ${picture.cropFromTop ? 'object-top' : ''}`}
      />
    </RepositoryLink>
  );
}

type ProjectCardProps = {
  project: Project;
  index: number;
  total: number;
  progress: MotionValue<number>;
};

function ProjectCard({ project, index, total, progress }: ProjectCardProps) {
  const reducedMotion = useReducedMotion();
  const targetScale = 1 - (total - 1 - index) * 0.03;
  const scale = useTransform(progress, [index / total, 1], [1, targetScale]);
  const [top, bottom, tall] = project.pictures;

  return (
    <li className="sticky top-24 h-[85vh] md:top-32">
      <motion.article
        className="relative mx-auto max-w-7xl origin-top rounded-[40px] border-2 border-mist bg-ink px-4 pb-4 pt-8 sm:rounded-[50px] sm:p-6 md:rounded-[60px] md:p-8"
        style={{ top: index * 28, scale: reducedMotion ? 1 : scale }}
      >
        <div className="mb-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-4 px-2 sm:mb-6 md:px-4">
          <div className="flex min-w-0 items-center gap-4 sm:gap-6 md:gap-8">
            <span
              aria-hidden="true"
              className="text-[clamp(3rem,10vw,140px)] font-black tabular-nums leading-none text-mist"
            >
              {String(index + 1).padStart(2, '0')}
            </span>
            <div className="flex min-w-0 flex-col">
              <p className="text-[clamp(0.85rem,1.6vw,1.25rem)] font-light leading-snug text-mist/60">
                {project.category}
              </p>
              <h3 className="text-[clamp(1.25rem,2.6vw,2.4rem)] font-medium uppercase leading-tight text-mist">
                {project.name}
              </h3>
            </div>
          </div>
          <LiveProjectButton href={project.href} projectName={project.name} />
        </div>

        <div className="flex gap-3 md:gap-4">
          <div className="flex w-2/5 flex-col gap-3 md:gap-4">
            <CardImage project={project.name} picture={top} className={TOP_HEIGHT} />
            <CardImage project={project.name} picture={bottom} className={BOTTOM_HEIGHT} />
          </div>
          {/* Absolute, so the left column alone sets the height of the row. */}
          <div className="relative w-3/5">
            <div className="absolute inset-0">
              <CardImage project={project.name} picture={tall} className="h-full" />
            </div>
          </div>
        </div>
      </motion.article>
    </li>
  );
}

export function ProjectsSection() {
  const listRef = useRef<HTMLUListElement>(null);
  const { scrollYProgress } = useScroll({ target: listRef, offset: ['start start', 'end end'] });

  return (
    <section
      id="projetos"
      className="relative z-10 -mt-10 rounded-t-[40px] bg-ink px-5 pb-10 pt-20 sm:-mt-12 sm:rounded-t-[50px] sm:px-8 sm:pt-24 md:-mt-14 md:rounded-t-[60px] md:px-10 md:pt-32"
    >
      <FadeIn y={40}>
        <h2 className="hero-heading mb-16 text-center text-[clamp(3rem,12vw,160px)] font-black uppercase leading-none tracking-tight sm:mb-20 md:mb-28">
          Projetos
        </h2>
      </FadeIn>

      <ul ref={listRef}>
        {projects.map((project, index) => (
          <ProjectCard
            key={project.name}
            project={project}
            index={index}
            total={projects.length}
            progress={scrollYProgress}
          />
        ))}
      </ul>
    </section>
  );
}
