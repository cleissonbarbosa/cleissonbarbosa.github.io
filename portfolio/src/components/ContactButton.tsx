import { contactHref } from '../content';

export function ContactButton() {
  return (
    <a
      href={contactHref}
      className="contact-button inline-block whitespace-nowrap rounded-full px-8 py-3 text-xs font-medium uppercase tracking-widest text-white transition-[filter] duration-200 hover:brightness-125 sm:px-10 sm:py-3.5 sm:text-sm md:px-12 md:py-4 md:text-base"
    >
      Fale comigo
    </a>
  );
}
