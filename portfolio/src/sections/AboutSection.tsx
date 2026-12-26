import { AnimatedText } from '../components/AnimatedText';
import { ContactButton } from '../components/ContactButton';
import { FadeIn } from '../components/FadeIn';
import { about } from '../content';

const decorations = [
  {
    src: about.decorations.topLeft,
    position: 'left-[5%] top-6 w-[31vw] sm:left-[2%] sm:top-[6%] sm:w-[min(16vw,220px)]',
    tilt: '-rotate-12',
    delay: 0.1,
    x: -80
  },
  {
    src: about.decorations.bottomLeft,
    position: 'bottom-8 left-[7%] w-[28vw] sm:bottom-[8%] sm:w-[min(17vw,210px)]',
    tilt: 'rotate-6',
    delay: 0.25,
    x: -80
  },
  {
    src: about.decorations.topRight,
    position: 'right-[6%] top-10 w-[28vw] sm:right-[2%] sm:top-[10%] sm:w-[min(15vw,200px)]',
    tilt: 'rotate-12',
    delay: 0.15,
    x: 80
  },
  {
    src: about.decorations.bottomRight,
    position: 'bottom-10 right-[6%] w-[30vw] sm:bottom-[10%] sm:w-[min(17vw,220px)]',
    tilt: '-rotate-6',
    delay: 0.3,
    x: 80
  }
];

export function AboutSection() {
  return (
    <section
      id="sobre"
      className="relative flex min-h-screen flex-col items-center justify-center px-5 py-[calc(31vw+4rem)] sm:px-8 sm:py-20 md:px-10"
    >
      {decorations.map(({ src, position, tilt, delay, x }) => (
        <FadeIn
          key={src}
          delay={delay}
          duration={0.9}
          x={x}
          y={0}
          className={`pointer-events-none absolute ${position}`}
        >
          <img
            src={src}
            alt=""
            width={480}
            height={480}
            loading="lazy"
            className={`h-auto w-full ${tilt}`}
          />
        </FadeIn>
      ))}

      <div className="relative flex flex-col items-center gap-16 sm:gap-20 md:gap-24">
        <div className="flex flex-col items-center gap-10 sm:gap-14 md:gap-16">
          <FadeIn y={40}>
            <h2 className="hero-heading text-center text-[clamp(3rem,12vw,160px)] font-black uppercase leading-none tracking-tight">
              {about.heading}
            </h2>
          </FadeIn>
          <AnimatedText
            text={about.text}
            className="max-w-[560px] text-center text-[clamp(1rem,2vw,1.35rem)] font-medium leading-relaxed text-mist"
          />
        </div>
        <FadeIn>
          <ContactButton />
        </FadeIn>
      </div>
    </section>
  );
}
