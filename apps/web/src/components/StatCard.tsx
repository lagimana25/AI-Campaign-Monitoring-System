import type { ReactNode } from 'react';
import { ArrowDownRight, ArrowUpRight, Minus, type LucideIcon } from 'lucide-react';

type Tone = 'default' | 'accent' | 'danger' | 'warn' | 'info';

export interface StatDelta {
  text: string;
  direction: 'up' | 'down' | 'flat';
  sentiment: 'good' | 'bad' | 'neutral';
}

const ICON_TONES: Record<Tone, string> = {
  default: 'bg-neutral-soft text-ink-soft ring-1 ring-neutral-line',
  accent:
    'bg-[linear-gradient(135deg,#7264ff_0%,#4b3bf0_100%)] text-white shadow-[0_8px_18px_-8px_rgb(91_75_255/0.85)]',
  danger: 'bg-danger-soft text-danger ring-1 ring-danger-line/70',
  warn: 'bg-warn-soft text-warn ring-1 ring-warn-line/70',
  info: 'bg-info-soft text-info ring-1 ring-info-line/70',
};

const GLOWS: Record<Tone, string> = {
  default: '',
  accent: 'bg-[radial-gradient(closest-side,rgb(124_108_255/0.14),transparent)]',
  danger: 'bg-[radial-gradient(closest-side,rgb(220_38_38/0.12),transparent)]',
  warn: 'bg-[radial-gradient(closest-side,rgb(217_119_6/0.12),transparent)]',
  info: 'bg-[radial-gradient(closest-side,rgb(59_130_246/0.1),transparent)]',
};

const DELTA_TONES: Record<StatDelta['sentiment'], string> = {
  good: 'bg-success-soft text-success-ink',
  bad: 'bg-danger-soft text-danger',
  neutral: 'bg-neutral-soft text-ink-soft',
};

export function DeltaPill({ delta }: { delta: StatDelta }) {
  const Icon = delta.direction === 'up' ? ArrowUpRight : delta.direction === 'down' ? ArrowDownRight : Minus;
  return (
    <span
      className={`inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[11.5px] font-semibold ${DELTA_TONES[delta.sentiment]}`}
    >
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
    <div className="card card-interactive relative flex min-w-0 flex-col overflow-hidden p-4 sm:p-5">
      {tone !== 'default' && (
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute -right-12 -top-14 size-36 rounded-full ${GLOWS[tone]}`}
        />
      )}
      <div className="relative flex items-start justify-between gap-3">
        <p className="pt-1 text-[11px] font-semibold uppercase tracking-[0.09em] text-muted">{label}</p>
        {Icon && (
          <span className={`grid size-10 shrink-0 place-items-center rounded-xl ${ICON_TONES[tone]}`}>
            <Icon aria-hidden="true" className="size-[18px]" />
          </span>
        )}
      </div>
      <div className="relative mt-2 flex flex-wrap items-center gap-x-2 gap-y-1">
        <p className="stat-value text-ink">{value}</p>
        {delta && <DeltaPill delta={delta} />}
      </div>
      {hint && <div className="relative mt-2 text-xs leading-relaxed text-muted">{hint}</div>}
      {footer && <div className="relative mt-3">{footer}</div>}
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
