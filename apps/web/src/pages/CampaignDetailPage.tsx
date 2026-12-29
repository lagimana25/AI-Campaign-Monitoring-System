import { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  Banknote,
  FileText,
  MousePointerClick,
  Pencil,
  Percent,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  SquarePen,
  Target,
  TrendingUp,
  TriangleAlert,
} from 'lucide-react';
import { api, errorMessage, isApiError } from '../lib/api';
import type { Severity } from '../lib/types';
import { formatCurrency, formatDate, formatDateTime, formatNumber, formatPercent } from '../lib/format';
import { SEVERITY_ORDER } from '../lib/labels';
import { useAuth } from '../auth/AuthProvider';
import { useMetaOptions } from '../lib/useMetaOptions';
import { CampaignStatusBadge, ChannelLabel, MonitoringBadge, SeverityBadge } from '../components/Badge';
import { StatCard } from '../components/StatCard';
import { PerformanceChart, type ChartPoint } from '../components/PerformanceChart';
import { AnomalyCard } from '../components/AnomalyCard';
import { SeriesTable } from '../components/SeriesTable';
import { CampaignFormModal } from '../components/CampaignFormModal';
import { EmptyState, ErrorState, LoadingBlock } from '../components/States';
import { FALLBACK_CHANNELS } from '../lib/labels';

export default function CampaignDetailPage() {
  const { campaignId = '' } = useParams();
  const [searchParams] = useSearchParams();
  const highlightId = searchParams.get('anomali');
  const { user } = useAuth();
  const isStaff = user?.role === 'marketing_staff';
  const isAdmin = user?.role === 'admin';
  const meta = useMetaOptions();
  const [editOpen, setEditOpen] = useState(false);

  const query = useQuery({
    queryKey: ['campaign', campaignId],
    queryFn: () => api.campaign(campaignId),
    enabled: Boolean(campaignId),
  });

  const detail = query.data;

  const chartData: ChartPoint[] = useMemo(
    () =>
      (detail?.series ?? []).map((point) => ({
        date: point.date,
        cost: point.cost,
        conversions: point.conversions,
        clicks: point.clicks,
        impressions: point.impressions,
        anomalyCount: point.detection?.is_anomaly ? 1 : 0,
        anomalySeverity: point.detection?.is_anomaly ? point.detection.severity : null,
      })),
    [detail],
  );

  // Gulir ke anomali yang dituju dari dashboard / hasil analisis.
  const anomalyCount = detail?.anomalies.length ?? 0;
  useEffect(() => {
    if (!highlightId || !detail) return;
    const timer = window.setTimeout(() => {
      const element = document.getElementById(`anomali-${highlightId}`);
      if (element) element.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 200);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [highlightId, anomalyCount, detail?.campaign.id]);

  if (query.isLoading && !detail) {
    return (
      <div className="space-y-6">
        <div className="skeleton h-5 w-36" />
        <div className="card space-y-4 p-5">
          <div className="skeleton h-8 w-2/3 max-w-xl" />
          <div className="skeleton h-4 w-1/2 max-w-md" />
        </div>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((index) => (
            <div key={index} className="card space-y-3 p-5">
              <div className="skeleton h-3 w-24" />
              <div className="skeleton h-7 w-36" />
              <div className="skeleton h-3 w-40" />
            </div>
          ))}
        </div>
        <div className="card p-5">
          <LoadingBlock label="Memuat detail kampanye…" />
        </div>
      </div>
    );
  }

  if (query.isError && !detail) {
    const notFound = isApiError(query.error) && query.error.status === 404;
    return (
      <div className="space-y-5">
        <Link
          to="/kampanye"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted transition-colors hover:text-accent"
        >
          <ArrowLeft aria-hidden="true" className="size-3.5" />
          Semua kampanye
        </Link>
        <ErrorState
          title={notFound ? 'Kampanye tidak ditemukan' : 'Detail kampanye gagal dimuat'}
          message={
            notFound
              ? 'Kampanye yang Anda cari tidak ada atau sudah dihapus oleh Admin. Periksa kembali daftar kampanye.'
              : errorMessage(query.error)
          }
          onRetry={notFound ? undefined : () => query.refetch()}
          secondaryAction={
            <Link to="/kampanye" className="btn btn-secondary">
              Kembali ke Daftar Kampanye
            </Link>
          }
        />
      </div>
    );
  }

  if (!detail) return null;

  const { campaign, summary } = detail;
  const openAnomalies = detail.anomalies.filter((item) => item.follow_up_status !== 'done').length;
  const severityCounts: Record<Severity, number> = { high: 0, medium: 0, low: 0 };
  detail.anomalies.forEach((item) => {
    severityCounts[item.severity] += 1;
  });
  const budgetUsed = summary.budget_used_pct;
  const overBudget = summary.budget_remaining < 0;
  const severityLabels: Record<Severity, string> = { high: 'Tinggi', medium: 'Sedang', low: 'Rendah' };

  return (
    <div className="space-y-6">
      <div>
        <Link
          to="/kampanye"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted transition-colors hover:text-accent"
        >
          <ArrowLeft aria-hidden="true" className="size-3.5" />
          Semua kampanye
        </Link>

        <section className="card relative mt-3 overflow-hidden">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[linear-gradient(135deg,#f2efff_0%,#ffffff_48%)]"
          />
          <div className="relative flex flex-col gap-4 p-4 sm:p-5 xl:flex-row xl:items-start xl:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-[1.5rem] font-semibold leading-tight tracking-[-0.03em] text-ink sm:text-[1.75rem]">
                  {campaign.name}
                </h1>
                <MonitoringBadge status={campaign.monitoring_status} label={campaign.monitoring_status_label} />
                <CampaignStatusBadge status={campaign.status} label={campaign.status_label} />
              </div>
              <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[13px] text-muted">
                <span className="font-semibold text-ink-soft">{campaign.client_name}</span>
                <span aria-hidden="true" className="text-line-strong">
                  ·
                </span>
                <ChannelLabel channel={campaign.channel} />
                <span aria-hidden="true" className="text-line-strong">
                  ·
                </span>
                <span className="num text-xs">
                  {formatDate(campaign.start_date)} – {formatDate(campaign.end_date)}
                </span>
                <span aria-hidden="true" className="text-line-strong">
                  ·
                </span>
                <span>
                  Anggaran <span className="num font-semibold text-ink-soft">{formatCurrency(campaign.total_budget)}</span>
                </span>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {isStaff && (
                <>
                  <Link to={`/input-performa?kampanye=${campaign.id}`} className="btn btn-secondary">
                    <SquarePen aria-hidden="true" className="size-4" />
                    Input Performa
                  </Link>
                  <Link to={`/analisis?kampanye=${campaign.id}`} className="btn btn-primary">
                    <Sparkles aria-hidden="true" className="size-4" />
                    Analisis AI
                  </Link>
                </>
              )}
              {isAdmin && (
                <button type="button" className="btn btn-secondary" onClick={() => setEditOpen(true)}>
                  <Pencil aria-hidden="true" className="size-4" />
                  Edit Kampanye
                </button>
              )}
              <Link to={`/laporan?tab=kampanye&kampanye=${campaign.id}`} className="btn btn-secondary">
                <FileText aria-hidden="true" className="size-4" />
                Laporan
              </Link>
            </div>
          </div>
        </section>
      </div>

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Ringkasan metrik kampanye">
        <StatCard
          label="Total Biaya"
          value={formatCurrency(summary.cost)}
          icon={Banknote}
          tone="default"
          hint={
            <>
              <span className={overBudget ? 'font-semibold text-danger' : ''}>
                {formatNumber(budgetUsed, 1)}% anggaran terpakai
              </span>
              {overBudget
                ? ` · melebihi anggaran ${formatCurrency(Math.abs(summary.budget_remaining))}`
                : ` · sisa ${formatCurrency(summary.budget_remaining)}`}
            </>
          }
          footer={
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-neutral-soft" aria-hidden="true">
              <div
                className={overBudget ? 'h-full rounded-full bg-danger' : 'h-full rounded-full bg-accent'}
                style={{ width: `${Math.min(100, Math.max(0, budgetUsed))}%` }}
              />
            </div>
          }
        />
        <StatCard
          label="Total Konversi"
          value={formatNumber(summary.conversions)}
          icon={Target}
          tone="accent"
          hint={`CPA ${formatCurrency(summary.cpa)} · Conversion rate ${formatPercent(summary.cvr, 2)}`}
        />
        <StatCard
          label="CTR"
          value={formatPercent(summary.ctr, 2)}
          icon={MousePointerClick}
          tone="info"
          hint={`${formatNumber(summary.clicks)} klik dari ${formatNumber(summary.impressions)} impresi`}
        />
        <StatCard
          label="CPC"
          value={formatCurrency(summary.cpc)}
          icon={Percent}
          tone="warn"
          hint={`Biaya per klik · ${formatNumber(summary.records_count)} baris data harian`}
        />
      </section>

      {/* Ringkasan anomali */}
      <section className="card flex flex-col gap-4 p-4 sm:p-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-start gap-3">
          <span
            className={`grid size-10 shrink-0 place-items-center rounded-xl ${
              openAnomalies > 0 ? 'bg-danger-soft text-danger' : 'bg-success-soft text-success'
            }`}
          >
            {openAnomalies > 0 ? (
              <ShieldAlert aria-hidden="true" className="size-5" />
            ) : (
              <ShieldCheck aria-hidden="true" className="size-5" />
            )}
          </span>
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-ink">Status Anomali</h2>
            <p className="mt-0.5 text-xs leading-relaxed text-muted">
              {detail.anomalies.length > 0
                ? `${formatNumber(detail.anomalies.length)} anomali terdeteksi · ${formatNumber(openAnomalies)} belum selesai ditindaklanjuti`
                : campaign.detection_count > 0
                  ? `${formatNumber(campaign.detection_count)} baris pernah dianalisis, tidak ada anomali yang tercatat.`
                  : 'Belum ada hasil analisis AI untuk kampanye ini.'}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {SEVERITY_ORDER.map((severity) => (
            <SeverityBadge
              key={severity}
              severity={severity}
              label={`${severityLabels[severity]} · ${formatNumber(severityCounts[severity])}`}
            />
          ))}
          <span className="mx-1 hidden h-5 w-px bg-line sm:block" aria-hidden="true" />
          <span className="text-xs text-muted">
            {campaign.last_analyzed_at ? (
              <>
                Terakhir dianalisis{' '}
                <span className="font-semibold text-ink-soft">{formatDateTime(campaign.last_analyzed_at)}</span>
              </>
            ) : (
              'Belum pernah dianalisis'
            )}
          </span>
        </div>
      </section>

      {/* Grafik */}
      <section className="card min-w-0 p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-[#7257e8] to-[#5b42d0] text-white shadow-[0_8px_18px_-8px_rgb(114_87_232/0.85)]">
              <TrendingUp aria-hidden="true" className="size-[18px]" />
            </span>
            <div>
              <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-ink">Tren Harian Biaya &amp; Konversi</h2>
              <p className="mt-0.5 text-xs text-muted">
                {detail.series.length > 0
                  ? `${formatNumber(detail.series.length)} hari data · ${formatRangeFromSeries(detail.series[0]?.date, detail.series[detail.series.length - 1]?.date)}`
                  : 'Belum ada data performa'}
              </p>
            </div>
          </div>
        </div>
        {detail.series.length === 0 ? (
          <div className="mt-4">
            <EmptyState
              icon={TriangleAlert}
              compact
              title="Belum ada data performa"
              description={
                isStaff
                  ? 'Input data performa harian secara manual atau unggah CSV minimal 14 hari agar analisis AI dapat dijalankan.'
                  : 'Marketing Staff belum menginput data performa untuk kampanye ini.'
              }
              action={
                isStaff ? (
                  <Link to={`/input-performa?kampanye=${campaign.id}`} className="btn btn-primary btn-sm">
                    <SquarePen aria-hidden="true" className="size-4" />
                    Input Performa
                  </Link>
                ) : undefined
              }
            />
          </div>
        ) : (
          <div className="mt-4">
            <PerformanceChart data={chartData} height={320} />
            <p className="mt-2 text-[11.5px] leading-relaxed text-muted">
              Titik merah menandai tanggal yang terdeteksi sebagai anomali oleh model Isolation Forest.{' '}
              {isStaff
                ? 'Klik menu Analisis AI untuk memproses ulang data terbaru.'
                : 'Hasil analisis dijalankan oleh Marketing Staff; Admin memantau hasil dan status tindak lanjutnya.'}
            </p>
          </div>
        )}
      </section>

      {/* Daftar anomali */}
      <section className="space-y-3.5" aria-label="Daftar anomali">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <p className="eyebrow text-[10px]">Anomaly Detection</p>
            <h2 className="mt-1 text-lg font-semibold tracking-[-0.02em] text-ink">Anomali Terdeteksi</h2>
            <p className="mt-0.5 text-xs text-muted">
              {isStaff
                ? 'Setiap anomali memuat alasan dari model, saran tindak lanjut, dan status penanganannya.'
                : 'Admin memantau hasil deteksi dan status tindak lanjut; perubahan status dan catatan dilakukan Marketing Staff.'}
            </p>
          </div>
          {detail.anomalies.length > 0 && (
            <p className="text-xs text-muted">
              {formatNumber(detail.anomalies.length)} anomali · {formatNumber(openAnomalies)} terbuka ·{' '}
              {formatNumber(detail.anomalies.length - openAnomalies)} selesai
            </p>
          )}
        </div>

        {detail.anomalies.length === 0 ? (
          campaign.detection_count === 0 ? (
            <EmptyState
              icon={Sparkles}
              title="Belum ada hasil analisis"
              description={
                isStaff
                  ? 'Jalankan analisis AI setelah data minimal 14 hari terkumpul untuk mendeteksi anomali pada kampanye ini.'
                  : 'Marketing Staff belum menjalankan analisis AI untuk kampanye ini. Hasil analisis akan muncul di sini.'
              }
              action={
                isStaff && campaign.data_days > 0 ? (
                  <Link to={`/analisis?kampanye=${campaign.id}`} className="btn btn-primary btn-sm">
                    <Sparkles aria-hidden="true" className="size-4" />
                    Jalankan Analisis AI
                  </Link>
                ) : undefined
              }
            />
          ) : (
            <EmptyState
              icon={ShieldCheck}
              title="Tidak ada anomali"
              description="Model tidak menemukan pola yang menyimpang dari data historis kampanye ini pada analisis terakhir."
            />
          )
        ) : (
          <div className="space-y-3">
            {detail.anomalies.map((anomaly) => (
              <AnomalyCard
                key={anomaly.id}
                anomaly={anomaly}
                canEdit={isStaff}
                highlight={highlightId === anomaly.id}
              />
            ))}
          </div>
        )}
      </section>

      {/* Tabel data harian */}
      <section className="card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-[linear-gradient(180deg,#ffffff_0%,#f9fafb_100%)] px-4 py-4 sm:px-5">
          <div>
            <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-ink">Data Performa Harian</h2>
            <p className="mt-0.5 text-xs text-muted">
              {detail.series.length > 0
                ? `${formatNumber(detail.series.length)} baris · urut dari tanggal terbaru · CTR, CPC, CPA, dan conversion rate dihitung otomatis`
                : 'Belum ada baris data performa'}
            </p>
          </div>
        </div>
        <SeriesTable series={detail.series} />
      </section>

      <CampaignFormModal
        open={editOpen}
        campaign={campaign}
        channels={meta.data?.channels ?? FALLBACK_CHANNELS}
        clients={meta.data?.clients ?? []}
        onClose={() => setEditOpen(false)}
      />
    </div>
  );
}

function formatRangeFromSeries(from?: string, to?: string): string {
  if (!from || !to) return '—';
  return `${formatDate(from)} – ${formatDate(to)}`;
}
