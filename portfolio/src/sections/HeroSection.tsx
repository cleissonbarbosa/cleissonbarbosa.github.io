import { Avatar } from '../components/Avatar';
import { ContactButton } from '../components/ContactButton';
import { FadeIn } from '../components/FadeIn';
import { Magnet } from '../components/Magnet';
import { hero, navLinks } from '../content';

export function HeroSection() {
  return (
    <section
      className="relative flex h-screen min-h-[340px] flex-col supports-[height:100svh]:h-[100svh]"
      style={{ overflowX: 'clip' }}
    >
      <FadeIn
        as="nav"
        y={-20}
        className="relative z-20 flex justify-between px-6 pt-6 md:px-10 md:pt-8"
      >
        {navLinks.map(({ label, href }) => (
          <a
            key={label}
            href={href}
            className="-my-3 py-3 text-sm font-medium uppercase tracking-wider text-mist transition-opacity duration-200 hover:opacity-70 md:text-lg lg:text-[1.4rem]"
          >
            {label}
          </a>
        ))}
      </FadeIn>

      {/* No overflow-hidden wrapper: on narrow phones it hides the whole offset heading, so
          whileInView never fires. The section already clips the x axis. */}
      <FadeIn delay={0.15} y={40}>
        <h1 className="hero-heading hero-greeting mt-6 w-full text-center text-[11.8vw] font-black uppercase leading-none tracking-tight sm:mt-4 md:mt-2">
          {hero.heading}
        </h1>
      </FadeIn>

      <div className="hero-stage">
        <FadeIn delay={0.25} y={30} className="hero-portrait">
          <Magnet strength={14}>
            <Avatar />
          </Magnet>
        </FadeIn>
      </div>

      <div className="hero-actions z-20 flex items-end justify-between gap-4 px-[clamp(1.5rem,3vw,2.5rem)] pb-7 sm:pb-8 md:pb-10">
        <FadeIn delay={0.35} y={20}>
          <p className="max-w-[160px] text-[clamp(0.75rem,1.4vw,1.5rem)] font-light uppercase leading-snug tracking-wide text-mist lg:max-w-[260px]">
            {hero.tagline}
          </p>
        </FadeIn>
        <FadeIn delay={0.5} y={20}>
          <ContactButton />
        </FadeIn>
      </div>
    </section>
  );
}
