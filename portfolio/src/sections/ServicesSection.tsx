import { FadeIn } from '../components/FadeIn';
import { services } from '../content';

export function ServicesSection() {
  return (
    <section
      id="servicos"
      className="rounded-t-[40px] bg-white px-5 py-20 text-ink sm:rounded-t-[50px] sm:px-8 sm:py-24 md:rounded-t-[60px] md:px-10 md:py-32"
    >
      <h2 className="mb-16 text-center text-[clamp(3rem,12vw,160px)] font-black uppercase leading-none tracking-tight sm:mb-20 md:mb-28">
        Serviços
      </h2>

      <ul className="mx-auto max-w-5xl">
        {services.map(({ name, description }, index) => (
          <FadeIn
            as="li"
            key={name}
            delay={index * 0.1}
            className="flex items-center gap-6 border-b border-ink/15 py-8 first:border-t sm:gap-10 sm:py-10 md:gap-14 md:py-12"
          >
            <span
              aria-hidden="true"
              className="w-[1.25em] shrink-0 text-[clamp(3rem,10vw,140px)] font-black tabular-nums leading-none"
            >
              {String(index + 1).padStart(2, '0')}
            </span>
            <div className="flex min-w-0 flex-col gap-2 md:gap-3">
              <h3 className="text-[clamp(1rem,2.2vw,2.1rem)] font-medium uppercase leading-tight">
                {name}
              </h3>
              <p className="max-w-2xl text-[clamp(0.85rem,1.6vw,1.25rem)] font-light leading-relaxed opacity-60">
                {description}
              </p>
            </div>
          </FadeIn>
        ))}
      </ul>
    </section>
  );
}
