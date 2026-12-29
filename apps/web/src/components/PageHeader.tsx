import type { ReactNode } from 'react';

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
      <div className="min-w-0">
        <div className="mb-2 flex items-center gap-2" aria-hidden="true">
          <span className="h-1 w-6 rounded-full bg-accent" />
          <span className="h-1 w-2 rounded-full bg-accent/35" />
        </div>
        <h1 className="text-[1.65rem] font-semibold leading-tight tracking-[-0.035em] text-ink sm:text-[1.95rem]">
          {title}
        </h1>
        {description && <p className="mt-2 max-w-2xl text-[13.5px] leading-relaxed text-muted">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
