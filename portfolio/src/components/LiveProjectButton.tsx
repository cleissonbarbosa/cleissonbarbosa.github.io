import { ArrowUpRight } from 'lucide-react';

type LiveProjectButtonProps = { href: string; projectName: string };

export function LiveProjectButton({ href, projectName }: LiveProjectButtonProps) {
  return (
    <a
      href={href}
      className="inline-flex items-center gap-2 whitespace-nowrap rounded-full border-2 border-mist px-8 py-3 text-sm font-medium uppercase tracking-widest text-mist transition-colors duration-200 hover:bg-mist/10 sm:px-10 sm:py-3.5 sm:text-base"
    >
      Ver projeto
      <span className="sr-only">{` ${projectName}`}</span>
      <ArrowUpRight aria-hidden="true" className="-mr-1 size-[1.15em]" />
    </a>
  );
}
