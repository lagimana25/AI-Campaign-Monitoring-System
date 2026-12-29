import { Link } from 'react-router-dom';
import { ArrowRight, CalendarRange, CheckCircle2, Clock3, Lightbulb, Sparkles, UserRound } from 'lucide-react';
import type { AnalysisRunResponse } from '../lib/types';
import { formatDate, formatDateTime, formatNumber, formatScore } from '../lib/format';
import { SEVERITY_LABELS, SEVERITY_ORDER } from '../lib/labels';
import { Badge, SeverityBadge } from './Badge';

export function AnalysisResult({ result }: { result: AnalysisRunResponse }) {
  const periodText =
    result.period.date_from || result.period.date_to
      ? `${result.period.date_from ? formatDate(result.period.date_from) : 'awal data'} – ${result.period.date_to ? formatDate(result.period.date_to) : 'akhir data'}`
      : 'Seluruh data kampanye';
  const totals = result.totals;

  return (
    <section className="space-y-5" aria-label="Hasil analisis AI">
      <div className="relative overflow-hidden rounded-[14px] border border-accent-line/80 bg-white shadow-xs">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-[linear-gradient(135deg,#f2efff_0%,#ffffff_62%)]"
        />
        <div className="relative p-4 sm:p-5">
          <div className="flex items-start gap-3">
            <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-accent text-white shadow-[0_8px_20px_-8px_rgb(114_87_232/0.85)]">
              <Sparkles aria-hidden="true" className="size-5" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-[17px] font-semibold tracking-[-0.015em] text-ink">Hasil Analisis AI</h2>
                <span className="badge badge-accent">Selesai</span>
              </div>
              <p className="mt-1 text-sm leading-relaxed text-ink-soft">{result.message}</p>
            </div>
          </div>
          <div className="mt-3.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-xl border border-line bg-white/80 px-3.5 py-2.5 text-xs text-muted">
            <p className="inline-flex items-center gap-1.5">
              <Clock3 aria-hidden="true" className="size-3.5" />
              {formatDateTime(result.analyzed_at)}
            </p>
            <p className="inline-flex items-center gap-1.5">
              <UserRound aria-hidden="true" className="size-3.5" />
              Oleh <span className="font-semibold text-ink-soft">{result.analyzed_by.full_name}</span>
            </p>
            <p className="inline-flex items-center gap-1.5">
              <CalendarRange aria-hidden="true" className="size-3.5" />
              {periodText}
            </p>
          </div>

          <dl className="relative mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
            <Tile label="Kampanye diminta" value={formatNumber(totals.campaigns_requested)} />
            <Tile label="Selesai dianalisis" value={formatNumber(totals.campaigns_analyzed)} tone="success" />
            <Tile
              label="Data belum cukup"
              value={formatNumber(totals.campaigns_insufficient)}
              tone={totals.campaigns_insufficient > 0 ? 'warn' : 'default'}
            />
            <Tile label="Baris dianalisis" value={formatNumber(totals.records_analyzed)} />
            <Tile
              label="Anomali ditemukan"
              value={formatNumber(totals.anomalies_found)}
              tone={totals.anomalies_found > 0 ? 'danger' : 'default'}
            />
          </dl>
        </div>
      </div>

      <div className="space-y-3.5">
        {result.campaigns.map((item) => (
          <article key={item.campaign_id} className="card overflow-hidden">
            <div className="flex flex-col gap-3 border-b border-line px-4 py-4 sm:px-5 lg:flex-row lg:items-center lg:justify-between">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-[15px] font-semibold leading-snug tracking-[-0.01em] text-ink">{item.campaign_name}</h3>
                  {item.status === 'analyzed' ? (
                    <Badge tone="success">Selesai Dianalisis</Badge>
                  ) : (
                    <Badge tone="warn">Data Belum Cukup</Badge>
                  )}
                </div>
                <p className="mt-1 text-xs text-muted">
                  {item.client_name} · {item.channel}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted">
                <span>
                  <span className="num font-semibold text-ink">{formatNumber(item.days_analyzed)}</span> hari
                </span>
                <span aria-hidden="true" className="text-line-strong">·</span>
                <span>
                  <span className="num font-semibold text-ink">{formatNumber(item.records_analyzed)}</span> baris dianalisis
                </span>
                {item.status === 'analyzed' && (
                  <>
                    <span aria-hidden="true" className="text-line-strong">·</span>
                    <span>
                      <span className="num font-semibold text-ink">{formatNumber(item.anomalies_found)}</span> anomali
                    </span>
                    <Link to={`/kampanye/${item.campaign_id}`} className="btn btn-ghost btn-sm ml-auto lg:ml-1">
                      Detail Kampanye
                      <ArrowRight aria-hidden="true" className="size-3.5" />
                    </Link>
                  </>
                )}
              </div>
            </div>

            {item.status !== 'analyzed' ? (
              <div className="px-4 py-4 sm:px-5">
                <div className="flex items-start gap-2.5 rounded-xl border border-warn-line bg-warn-soft px-3.5 py-3 text-sm leading-relaxed text-warn-ink">
                  <Clock3 aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                  <p>
                    {item.message ??
                      `Data belum cukup: tersedia ${item.days_analyzed} hari, minimal ${item.minimum_days} hari untuk analisis.`}
                  </p>
                </div>
              </div>
            ) : (
              <div className="px-4 py-4 sm:px-5">
                <div className="flex flex-wrap items-center gap-2">
                  {SEVERITY_ORDER.map((severity) => (
                    <SeverityBadge
                      key={severity}
                      severity={severity}
                      label={`${SEVERITY_LABELS[severity]} · ${formatNumber(item.by_severity[severity] ?? 0)}`}
                    />
                  ))}
                  <span className="text-xs text-muted">
                    {formatNumber(Math.max(item.records_analyzed - item.anomalies_found, 0))} baris berperilaku normal
                  </span>
                </div>

                {item.anomalies.length === 0 ? (
                  <div className="mt-3 flex items-start gap-2.5 rounded-xl border border-success-line bg-success-soft px-3.5 py-3 text-sm text-success-ink">
                    <CheckCircle2 aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                    <p>Tidak ada anomali terdeteksi pada kampanye ini untuk rentang yang dianalisis.</p>
                  </div>
                ) : (
                  <ul className="mt-3 space-y-2.5">
                    {item.anomalies.map((anomaly) => (
                      <li key={anomaly.id} className="rounded-xl border border-line bg-surface-soft/80 p-3.5 sm:p-4">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                          <SeverityBadge severity={anomaly.severity} label={anomaly.severity_label} />
                          <span className="num text-[13px] font-semibold text-ink">{formatDate(anomaly.date)}</span>
                          <span className="text-[11.5px] text-muted">
                            Skor <span className="num font-semibold text-ink-soft">{formatScore(anomaly.anomaly_score)}</span>
                          </span>
                          <Link
                            to={`/kampanye/${item.campaign_id}?anomali=${anomaly.id}`}
                            className="ml-auto inline-flex items-center gap-1 text-xs font-semibold text-accent underline-offset-2 transition-colors hover:text-accent-hover hover:underline"
                          >
                            Buka di detail kampanye
                            <ArrowRight aria-hidden="true" className="size-3.5" />
                          </Link>
                        </div>
                        <div className="mt-3 grid gap-2.5 lg:grid-cols-2">
                          <div className="rounded-xl border border-line bg-white px-3.5 py-3">
                            <p className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-muted">
                              Alasan anomali
                            </p>
                            <p className="mt-1.5 text-[13px] leading-relaxed text-ink">{anomaly.reason}</p>
                          </div>
                          <div className="rounded-xl border border-accent-line bg-[linear-gradient(135deg,#f2efff_0%,#f9fafb_100%)] px-3.5 py-3">
                            <p className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-accent-ink">
                              <span className="grid size-5 place-items-center rounded-md bg-accent text-white">
                                <Lightbulb aria-hidden="true" className="size-3" />
                              </span>
                              Rekomendasi AI
                            </p>
                            <p className="mt-1.5 text-[13px] leading-relaxed text-ink">{anomaly.recommendation}</p>
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}

function Tile({
  label,
  value,
  tone = 'default',
}: {
  label: string;
  value: string;
  tone?: 'default' | 'accent' | 'success' | 'warn' | 'danger';
}) {
  const tones: Record<string, string> = {
    default: 'border-line bg-white/85',
    accent: 'border-accent-line bg-accent-soft/70',
    success: 'border-success-line bg-success-soft/80',
    warn: 'border-warn-line bg-warn-soft/80',
    danger: 'border-danger-line bg-danger-soft/80',
  };
  const valueTones: Record<string, string> = {
    default: 'text-ink',
    accent: 'text-accent-ink',
    success: 'text-success-ink',
    warn: 'text-warn-ink',
    danger: 'text-danger',
  };
  return (
    <div className={`rounded-xl border px-3.5 py-3 ${tones[tone]}`}>
      <dt className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-muted">{label}</dt>
      <dd className={`num mt-1 text-[22px] font-bold leading-none tracking-[-0.04em] ${valueTones[tone]}`}>{value}</dd>
    </div>
  );
}
