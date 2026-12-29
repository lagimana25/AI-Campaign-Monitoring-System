import { useQuery } from '@tanstack/react-query';
import { BadgeCheck, BrainCircuit, CircleAlert, Cpu, FlaskConical } from 'lucide-react';
import { api } from '../lib/api';
import { formatDateTime, formatNumber, formatPercent } from '../lib/format';

export function ModelInfoCard() {
  const query = useQuery({
    queryKey: ['meta', 'model-evaluation'],
    queryFn: api.modelEvaluation,
    staleTime: 5 * 60_000,
    retry: false,
  });

  const data = query.data;
  if (query.isLoading) {
    return (
      <div className="card space-y-3 p-5" aria-hidden="true">
        <div className="skeleton h-4 w-40" />
        <div className="skeleton h-16 w-full" />
        <div className="skeleton h-24 w-full" />
      </div>
    );
  }
  if (!data) return null;

  const passed = data.target.passed;

  return (
    <div className="card overflow-hidden">
      <div className="flex items-start gap-3 bg-[linear-gradient(135deg,#111827_0%,#0b1220_100%)] px-4 py-4 text-white sm:px-5">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent text-white shadow-[0_6px_16px_-6px_rgb(114_87_232/0.85)]">
          <BrainCircuit aria-hidden="true" className="size-5" />
        </span>
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-white">Model Deteksi Anomali</h2>
          <p className="mt-0.5 text-[11.5px] leading-relaxed text-white/50">
            {data.model.name} · {data.model.library} · {data.model.scaling}
          </p>
        </div>
      </div>

      <div className="space-y-4 px-4 py-4 sm:px-5">
        <div>
          <p className="text-[10.5px] font-semibold uppercase tracking-[0.09em] text-muted">Evaluasi pada data dummy berlabel</p>
          <dl className="mt-2.5 grid grid-cols-3 gap-2.5">
            <Metric label="Recall" value={formatPercent(data.overall.recall, 1)} highlight />
            <Metric label="Precision" value={formatPercent(data.overall.precision, 1)} />
            <Metric label="F1-Score" value={formatPercent(data.overall.f1, 1)} />
          </dl>
          <div
            className={`mt-2.5 flex items-start gap-2 rounded-xl border px-3 py-2.5 text-xs leading-relaxed ${
              passed ? 'border-success-line bg-success-soft text-success-ink' : 'border-danger-line bg-danger-soft text-danger-ink'
            }`}
          >
            {passed ? (
              <BadgeCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            ) : (
              <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            )}
            <span>
              Target recall minimal {formatPercent(data.target.recall_min, 0)}{' '}
              <span className="font-bold">{passed ? 'tercapai' : 'belum tercapai'}</span>. True positive {data.overall.tp}, false
              positive {data.overall.fp}, false negative {data.overall.fn}.
            </span>
          </div>
        </div>

        <div>
          <p className="text-[10.5px] font-semibold uppercase tracking-[0.09em] text-muted">Pola anomali yang diuji</p>
          <ul className="mt-2.5 space-y-2.5">
            {data.per_anomaly_type.map((item) => {
              const pct = item.injected > 0 ? Math.min(100, Math.max(0, (item.detected / item.injected) * 100)) : 0;
              return (
                <li key={item.anomaly_type}>
                  <div className="flex items-center justify-between gap-3 text-xs">
                    <span className="text-ink-soft">{item.label}</span>
                    <span className="num shrink-0 font-semibold text-ink">
                      {item.detected}/{item.injected}
                      <span className="ml-1.5 font-normal text-muted">({formatPercent(item.recall, 0)})</span>
                    </span>
                  </div>
                  <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-neutral-soft" aria-hidden="true">
                    <div className="h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
                  </div>
                </li>
              );
            })}
          </ul>
        </div>

        <div className="rounded-xl border border-line bg-surface-soft px-3.5 py-3">
          <p className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.09em] text-muted">
            <Cpu aria-hidden="true" className="size-3.5" />
            Parameter model (per kampanye)
          </p>
          <dl className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
            <Param label="n_estimators" value={String(data.model.n_estimators)} />
            <Param label="contamination" value={String(data.model.contamination)} />
            <Param label="random_state" value={String(data.model.random_state)} />
            <Param label="Minimal hari" value={String(data.model.min_days)} />
          </dl>
          <details className="mt-3 text-xs">
            <summary className="cursor-pointer font-semibold text-accent marker:text-muted hover:text-accent-hover">
              Lihat {data.model.features.length} fitur yang digunakan
            </summary>
            <p className="mt-1.5 font-mono text-[11px] leading-relaxed text-ink-soft">{data.model.features.join(', ')}</p>
            <p className="mt-1.5 text-[11px] leading-relaxed text-muted">
              Perubahan biaya dan konversi dihitung terhadap rata-rata 7 hari sebelumnya.
            </p>
          </details>
        </div>

        <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-muted">
          <FlaskConical aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-warn" />
          <span>
            Dataset evaluasi: {formatNumber(data.dataset.campaigns)} kampanye, {formatNumber(data.dataset.records)} baris,{' '}
            {formatNumber(data.dataset.injected_anomalies)} anomali berlabel. Laporan dibuat {formatDateTime(data.generated_at)}.
          </span>
        </p>
      </div>
    </div>
  );
}

function Metric({ label, value, highlight = false }: { label: string; value: string; highlight?: boolean }) {
  return (
    <div className={`rounded-xl border px-3 py-2.5 ${highlight ? 'border-accent-line bg-accent-soft' : 'border-line bg-surface-soft'}`}>
      <dt className="text-[10.5px] font-semibold text-muted">{label}</dt>
      <dd className={`num mt-0.5 text-[17px] font-bold tracking-[-0.03em] ${highlight ? 'text-accent-ink' : 'text-ink'}`}>{value}</dd>
    </div>
  );
}

function Param({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <dt className="font-mono text-[11px] text-muted">{label}</dt>
      <dd className="num font-semibold text-ink">{value}</dd>
    </div>
  );
}
