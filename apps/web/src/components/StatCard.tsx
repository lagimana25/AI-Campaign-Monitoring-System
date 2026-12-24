import type { ReactNode } from 'react';
import { ArrowDownRight, ArrowUpRight, Minus, type LucideIcon } from 'lucide-react';

type Tone = 'default' | 'accent' | 'danger' | 'warn' | 'info';

export interface StatDelta {
  text: string;
  direction: 'up' | 'down' | 'flat';
  sentiment: 'good' | 'bad' | 'neutral';
}

const ICON_TONES: Record<Tone, string> = {
  default: 'bg-neutral-soft text-ink-soft',
  accent: 'bg-accent-soft text-accent',
  danger: 'bg-danger-soft text-danger',
  warn: 'bg-warn-soft text-warn',
  info: 'bg-info-soft text-info',
};

const DELTA_TONES: Record<StatDelta['sentiment'], string> = {
  good: 'bg-success-soft text-success-ink',
  bad: 'bg-danger-soft text-danger',
  neutral: 'bg-neutral-soft text-ink-soft',
};

export function DeltaPill({ delta }: { delta: StatDelta }) {
  const Icon = delta.direction === 'up' ? ArrowUpRight : delta.direction === 'down' ? ArrowDownRight : Minus;
  return (
    <span className={`inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[11.5px] font-semibold ${DELTA_TONES[delta.sentiment]}`}>
      <Icon aria-hidden="true" className="size-3.5" />
      <span className="num">{delta.text}</span>
    </span>
  );
}

export function StatCard({
  label,
  value,
  icon: Icon,
  tone = 'default',
  delta,
  hint,
  footer,
}: {
  label: string;
  value: ReactNode;
  icon?: LucideIcon;
  tone?: Tone;
  delta?: StatDelta | null;
  hint?: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <div className="card card-interactive flex min-w-0 flex-col p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <p className="pt-0.5 text-[11.5px] font-semibold uppercase tracking-[0.07em] text-muted">{label}</p>
        {Icon && (
          <span className={`grid size-9 shrink-0 place-items-center rounded-[10px] ${ICON_TONES[tone]}`}>
            <Icon aria-hidden="true" className="size-[18px]" />
          </span>
        )}
      </div>
      <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1">
        <p className="stat-value text-ink">{value}</p>
        {delta && <DeltaPill delta={delta} />}
      </div>
      {hint && <div className="mt-2 text-xs leading-relaxed text-muted">{hint}</div>}
      {footer && <div className="mt-3">{footer}</div>}
    </div>
  );
}

/** Menyusun informasi delta dari persentase perubahan (angka sudah dalam persen). */
export function buildDelta(
  pct: number | null | undefined,
  formatted: string | null,
  sentimentFor: 'neutral' | 'good-up' | 'good-down' = 'neutral',
): StatDelta | null {
  if (pct === null || pct === undefined || !formatted) return null;
  if (pct === 0) return { text: formatted, direction: 'flat', sentiment: 'neutral' };
  const direction: StatDelta['direction'] = pct > 0 ? 'up' : 'down';
  let sentiment: StatDelta['sentiment'] = 'neutral';
  if (sentimentFor === 'good-up') sentiment = pct > 0 ? 'good' : 'bad';
  if (sentimentFor === 'good-down') sentiment = pct < 0 ? 'good' : 'bad';
  return { text: formatted, direction, sentiment };
}
