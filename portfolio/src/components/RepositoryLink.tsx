import type { ReactNode } from 'react';

import { repositories, type ProjectName } from '../content';

type RepositoryLinkProps = {
  project: ProjectName;
  className: string;
  children: ReactNode;
};

export function RepositoryLink({ project, className, children }: RepositoryLinkProps) {
  const label = `${project} no GitHub (abre em nova aba)`;
  return (
    <a
      href={repositories[project]}
      target="_blank"
      rel="noopener noreferrer"
      title={label}
      className={`group block overflow-hidden focus-visible:outline-white ${className}`}
    >
      <span className="sr-only">{label}</span>
      {children}
    </a>
  );
}
