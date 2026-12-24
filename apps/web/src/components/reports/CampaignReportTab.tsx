import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowUpRight,
  Banknote,
  Download,
  Megaphone,
  MousePointerClick,
  Percent,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Table2,
  Target,
  TrendingUp,
  TriangleAlert,
} from 'lucide-react';
import clsx from 'clsx';
import { api, errorMessage } from '../../lib/api';
import type { CampaignReport, FollowUpStatus } from '../../lib/types';
import {
  formatCurrency,
  formatDate,
  formatDateTime,
  formatNumber,
  formatPercent,
} from '../../lib/format';
import { FOLLOW_UP_LABELS, SEVERITY_LABELS, SEVERITY_ORDER } from '../../lib/labels';
import { useAuth } from '../../auth/AuthProvider';
import { useMetaOptions } from '../../lib/useMetaOptions';
import {
  Badge,
  CampaignStatusBadge,
  ChannelLabel,
  FollowUpBadge,
  MonitoringBadge,
  SeverityBadge,
} from '../Badge';
import { PerformanceChart, type ChartPoint } from '../PerformanceChart';
import { SeriesTable } from '../SeriesTable';
import { StatCard } from '../StatCard';
import { EmptyState, ErrorState, InlineAlert } from '../States';
import { useToast } from '../Toast';

const FOLLOW_UP_ORDER: FollowUpStatus[] = ['new', 'reviewing', 'done'];

export function CampaignReportTab({
  campaignId,
  onSelectCampaign,
}: {
  campaignId: string | null;
  onSelectCampaign: (campaignId: string) => void;
}) {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const isStaff = user?.role === 'marketing_staff';
  const { notify } = useToast();
  const meta = useMetaOptions();

  const campaigns = useMemo(() => meta.data?.campaigns ?? [], [meta.data]);
  const metaLoaded = Boolean(meta.data);

  // Pakai kampanye dari URL bila valid; jika tidak, jatuh ke kampanye pertama.
  const activeId =
    campaignId && (!metaLoaded || campaigns.some((item) => item.id === campaignId))
      ? campaignId
      : (campaigns[0]?.id ?? '');

  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [showDaily, setShowDaily] = useState(false);
  const [exporting, setExporting] = useState(false);

  // Selaraskan URL bila kampanye di URL kosong/tidak ditemukan.
  useEffect(() => {
    if (!metaLoaded || !activeId || activeId === campaignId) return;
    onSelectCampaign(activeId);
  }, [metaLoaded, activeId, campaignId, onSelectCampaign]);

  // Rentang tanggal diatur ulang saat berpindah kampanye.
  useEffect(() => {
    setDateFrom('');
    setDateTo('');
  }, [activeId]);

  const params = useMemo(
    () => ({ from: dateFrom || undefined, to: dateTo || undefined }),
    [dateFrom, dateTo],
  );

  const hasDateFilter = Boolean(dateFrom || dateTo);

  const query = useQuery({
    queryKey: ['reports', 'campaign', activeId, params],
    queryFn: () => api.campaignReport(activeId, params),
    enabled: Boolean(activeId),
    // Pertahankan data sebelumnya hanya saat filter tanggal berubah pada kampanye yang sama.
    placeholderData: (previousData, previousQuery) =>
      previousQuery?.queryKey[2] === activeId ? previousData : undefined,
    staleTime: 15_000,
  });

  const data = query.data;

  const handleFromChange = (value: string) => {
    setDateFrom(value);
    if (value && dateTo && value > dateTo) setDateTo(value);
  };

  const handleToChange = (value: string) => {
    setDateTo(value);
    if (value && dateFrom && value < dateFrom) setDateFrom(value);
  };

  const resetDates = () => {
    setDateFrom('');
    setDateTo('');
  };

  const handleSelectCampaign = (nextId: string) => {
    if (nextId === activeId) return;
    resetDates();
    onSelectCampaign(nextId);
  };

  const handleExport = async () => {
    if (!activeId || exporting) return;
    setExporting(true);
    try {
      const filename = await api.exportCampaignReport(activeId, params);
      notify('success', `Laporan kampanye diekspor: ${filename}`);
    } catch (error) {
      notify('error', errorMessage(error, 'Gagal mengekspor laporan kampanye.'));
    } finally {
      setExporting(false);
    }
  };

  if (meta.isLoading && !meta.data) {
    return (
      <div className="space-y-5" aria-hidden="true">
        <div className="card flex flex-col gap-3 p-4 sm:p-5 xl:flex-row xl:items-end">
          <div className="flex-1 space-y-2">
            <div className="skeleton h-3 w-20" />
            <div className="skeleton h-10 w-full xl:max-w-[420px]" />
          </div>
          <div className="skeleton h-10 w-full sm:w-[150px]" />
          <div className="skeleton h-10 w-full sm:w-[150px]" />
          <div className="skeleton h-10 w-full sm:w-[260px]" />
        </div>
        <div className="card space-y-3 p-5">
          <div className="skeleton h-6 w-2/3 max-w-md" />
          <div className="skeleton h-3 w-1/2 max-w-sm" />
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
          <div className="skeleton h-[300px] w-full" />
        </div>
      </div>
    );
  }

  if (meta.isError && !meta.data) {
    return (
      <ErrorState
        title="Daftar kampanye gagal dimuat"
        message={errorMessage(meta.error, 'Daftar kampanye tidak dapat dimuat. Silakan coba lagi.')}
        onRetry={() => meta.refetch()}
      />
    );
  }

  if (campaigns.length === 0) {
    return (
      <div className="card p-5">
        <EmptyState
          icon={Megaphone}
          title="Belum ada kampanye untuk dilaporkan"
          description={
            isAdmin
              ? 'Tambahkan kampanye terlebih dahulu, lalu data performa dan hasil analisis AI akan tersedia di laporan ini.'
              : 'Admin belum menambahkan kampanye. Laporan dapat dilihat setelah kampanye tersedia di sistem.'
          }
          action={
            isAdmin ? (
              <Link to="/kampanye" className="btn btn-primary btn-sm">
                Kelola Kampanye
              </Link>
            ) : undefined
          }
        />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <section className="card p-4 sm:p-5" aria-label="Filter laporan per kampanye">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-end">
          <div className="min-w-0 flex-1">
            <label htmlFor="rep-campaign" className="label">
              Kampanye
            </label>
            <select
              id="rep-campaign"
              className="select xl:max-w-[440px]"
              value={activeId}
              onChange={(event) => handleSelectCampaign(event.target.value)}
            >
              {campaigns.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name} — {item.client_name}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:flex sm:items-end">
            <div>
              <label htmlFor="rep-from" className="label">
                Dari tanggal
              </label>
              <input
                id="rep-from"
                type="date"
                className="input sm:w-[150px]"
                value={dateFrom}
                max={dateTo || undefined}
                onChange={(event) => handleFromChange(event.target.value)}
              />
            </div>
            <div>
              <label htmlFor="rep-to" className="label">
                Sampai tanggal
              </label>
              <input
                id="rep-to"
                type="date"
                className="input sm:w-[150px]"
                value={dateTo}
                min={dateFrom || undefined}
                onChange={(event) => handleToChange(event.target.value)}
              />
            </div>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center xl:ml-auto">
            <button type="button" className="btn btn-secondary" onClick={resetDates} disabled={!hasDateFilter}>
              <RotateCcw aria-hidden="true" className="size-4" />
              Seluruh Data
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleExport}
              disabled={exporting || !data || query.isFetching}
            >
              <Download aria-hidden="true" className="size-4" />
              {exporting ? 'Mengekspor…' : 'Ekspor CSV'}
            </button>
          </div>
        </div>
        <p className="mt-3 text-xs leading-relaxed text-muted">
          {data ? (
            <>
              Periode laporan{' '}
              <span className="font-semibold text-ink-soft">
                {data.period.from || data.period.to
                  ? `${formatDate(data.period.from)} – ${formatDate(data.period.to)}`
                  : 'belum ada data'}
              </span>
              . Tanpa rentang tanggal, laporan mencakup seluruh data kampanye. Ekspor CSV memuat data harian, status AI,
              alasan, saran, dan tindak lanjut.
            </>
          ) : (
            'Tanpa rentang tanggal, laporan mencakup seluruh data kampanye yang tersedia.'
          )}
        </p>
      </section>

      {query.isLoading && !data && (
        <div className="space-y-5" aria-hidden="true">
          <div className="card space-y-3 p-5">
            <div className="skeleton h-6 w-2/3 max-w-md" />
            <div className="skeleton h-3 w-1/2 max-w-sm" />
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
            <div className="skeleton h-[300px] w-full" />
          </div>
        </div>
      )}

      {query.isError && !data && (
        <ErrorState
          title="Laporan kampanye gagal dimuat"
          message={errorMessage(query.error, 'Laporan kampanye tidak dapat dimuat. Silakan coba lagi.')}
          onRetry={() => query.refetch()}
          secondaryAction={
            hasDateFilter ? (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  resetDates();
                }}
              >
                Tampilkan seluruh data
              </button>
            ) : undefined
          }
        />
      )}

      {query.isError && data && (
        <InlineAlert
          tone="danger"
          title="Gagal memuat ulang laporan"
          action={
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => query.refetch()}>
              Coba lagi
            </button>
          }
        >
          {errorMessage(query.error)}
        </InlineAlert>
      )}

      {data && (
        <div className={clsx('space-y-5 transition-opacity', query.isFetching && 'opacity-70')}>
          <CampaignReportContent
            data={data}
            isStaff={isStaff}
            showDaily={showDaily}
            onToggleDaily={() => setShowDaily((current) => !current)}
            hasDateFilter={hasDateFilter}
            onResetDates={resetDates}
          />
        </div>
      )}
    </div>
  );
}

function CampaignReportContent({
  data,
  isStaff,
  showDaily,
  onToggleDaily,
  hasDateFilter,
  onResetDates,
}: {
  data: CampaignReport;
  isStaff: boolean;
  showDaily: boolean;
  onToggleDaily: () => void;
  hasDateFilter: boolean;
  onResetDates: () => void;
}) {
  const { campaign, summary, series, anomalies, analysis, period } = data;

  const chartData: ChartPoint[] = series.map((point) => ({
    date: point.date,
    cost: point.cost,
    conversions: point.conversions,
    clicks: point.clicks,
    impressions: point.impressions,
    anomalyCount: point.detection?.is_anomaly ? 1 : 0,
    anomalySeverity: point.detection?.is_anomaly ? point.detection.severity : null,
  }));

  const hasOpen = summary.open_anomalies > 0;
  const resolvedCount = Math.max(0, summary.anomalies_count - summary.open_anomalies);
  const periodLabel =
    period.from || period.to
      ? `${formatDate(period.from)} – ${formatDate(period.to)}`
      : 'belum ada data';

  const anomalySummaryText =
    summary.records_count === 0
      ? 'Belum ada data performa pada periode ini.'
      : summary.analyzed_count === 0
        ? `${formatNumber(summary.records_count)} baris data pada periode ini belum dianalisis AI.`
        : `${formatNumber(summary.anomalies_count)} anomali terdeteksi · ${formatNumber(summary.open_anomalies)} belum selesai ditindaklanjuti · ${formatNumber(summary.analyzed_count)} dari ${formatNumber(summary.records_count)} baris telah dianalisis AI${
            summary.unanalyzed_count > 0
              ? `, ${formatNumber(summary.unanalyzed_count)} baris belum dianalisis`
              : ''
          }.`;

  const analysisHref = `/analisis?kampanye=${campaign.id}`;
  const detailHref = `/kampanye/${campaign.id}`;

  return (
    <>
      {/* Identitas kampanye */}
      <section className="card relative overflow-hidden p-4 sm:p-5" aria-label="Identitas kampanye">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[linear-gradient(135deg,#f4f1ff_0%,#ffffff_46%)]"
        />
        <div className="relative flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-semibold leading-tight tracking-[-0.03em] text-ink sm:text-xl">
                {campaign.name}
              </h2>
              <MonitoringBadge status={campaign.monitoring_status} label={campaign.monitoring_status_label} />
              <CampaignStatusBadge status={campaign.status} label={campaign.status_label} />
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-muted">
              <span className="font-semibold text-ink-soft">{campaign.client_name}</span>
              <span aria-hidden="true">·</span>
              <ChannelLabel channel={campaign.channel} />
              <span aria-hidden="true">·</span>
              <span className="num text-[13px]">
                {formatDate(campaign.start_date)} – {formatDate(campaign.end_date)}
              </span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-muted">
              {analysis.last_analyzed_at ? (
                <>
                  Terakhir dianalisis{' '}
                  <span className="font-semibold text-ink-soft">{formatDateTime(analysis.last_analyzed_at)}</span>
                  {analysis.last_analyzed_by_name ? ` oleh ${analysis.last_analyzed_by_name}` : ''} · Model{' '}
                  <span className="font-semibold text-ink-soft">{analysis.model}</span>
                </>
              ) : (
                'Belum ada hasil analisis AI untuk kampanye ini.'
              )}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link to={detailHref} className="btn btn-secondary btn-sm">
              Buka Detail Kampanye
              <ArrowUpRight aria-hidden="true" className="size-3.5" />
            </Link>
            {isStaff && (
              <Link to={analysisHref} className="btn btn-secondary btn-sm">
                <Sparkles aria-hidden="true" className="size-4" />
                Analisis AI
              </Link>
            )}
          </div>
        </div>
      </section>

      {/* Ringkasan metrik sesuai filter periode */}
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Ringkasan metrik kampanye">
        <StatCard
          label="Total Biaya"
          value={formatCurrency(summary.cost)}
          icon={Banknote}
          tone="default"
          hint={`${formatNumber(summary.records_count)} baris data · anggaran ${formatCurrency(campaign.total_budget)}`}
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
          hint="Biaya per klik pada periode laporan"
        />
      </section>

      {/* Ringkasan anomali & tindak lanjut */}
      <section
        className="card flex flex-col gap-4 p-4 sm:p-5 xl:flex-row xl:items-center xl:justify-between"
        aria-label="Ringkasan anomali dan tindak lanjut"
      >
        <div className="flex items-start gap-3">
          <span
            className={clsx(
              'grid size-10 shrink-0 place-items-center rounded-xl',
              hasOpen ? 'bg-danger-soft text-danger' : 'bg-success-soft text-success',
            )}
          >
            {hasOpen ? (
              <ShieldAlert aria-hidden="true" className="size-5" />
            ) : (
              <ShieldCheck aria-hidden="true" className="size-5" />
            )}
          </span>
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-ink">Ringkasan Anomali &amp; Tindak Lanjut</h2>
            <p className="mt-0.5 text-xs leading-relaxed text-muted">{anomalySummaryText}</p>
          </div>
        </div>
        <div className="flex flex-col gap-2.5 xl:items-end">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-bold uppercase tracking-[0.08em] text-muted">Keparahan</span>
            {SEVERITY_ORDER.map((severity) => (
              <SeverityBadge
                key={severity}
                severity={severity}
                label={`${SEVERITY_LABELS[severity]} · ${formatNumber(summary.by_severity[severity] ?? 0)}`}
              />
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-bold uppercase tracking-[0.08em] text-muted">Tindak lanjut</span>
            {FOLLOW_UP_ORDER.map((status) => (
              <Badge
                key={status}
                tone={status === 'new' ? 'info' : status === 'reviewing' ? 'warn' : 'success'}
                dot={status !== 'done'}
              >
                {FOLLOW_UP_LABELS[status]} · {formatNumber(summary.follow_up_counts[status] ?? 0)}
              </Badge>
            ))}
          </div>
        </div>
      </section>

      {/* Tren biaya & konversi */}
      <section className="card min-w-0 p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex items-start gap-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-accent-soft text-accent">
              <TrendingUp aria-hidden="true" className="size-[18px]" />
            </span>
            <div>
              <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-ink">
                Tren Biaya, Konversi &amp; Anomali
              </h2>
              <p className="mt-0.5 text-xs text-muted">
                {series.length > 0
                  ? `${formatNumber(series.length)} hari data · ${periodLabel} · titik merah menandai tanggal dengan anomali`
                  : 'Belum ada data performa pada periode yang dipilih'}
              </p>
            </div>
          </div>
          {anomalies.length > 0 && (
            <Badge tone="danger">
              <TriangleAlert aria-hidden="true" className="size-3.5" />
              {formatNumber(anomalies.length)} anomali
            </Badge>
          )}
        </div>
        <div className="mt-4">
          <PerformanceChart
            data={chartData}
            height={300}
            emptyMessage={
              hasDateFilter
                ? 'Belum ada data performa pada periode yang dipilih. Atur ulang rentang tanggal atau pilih “Seluruh Data”.'
                : 'Belum ada data performa untuk kampanye ini.'
            }
          />
        </div>
      </section>

      {/* Tabel anomali */}
      <section className="card overflow-hidden">
        <div className="flex flex-wrap items-end justify-between gap-2 border-b border-line px-4 py-4 sm:px-5">
          <div>
            <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-ink">Daftar Anomali</h2>
            <p className="mt-0.5 text-xs text-muted">
              {anomalies.length > 0
                ? `${formatNumber(anomalies.length)} anomali · urut dari tanggal terbaru · alasan dan saran dihasilkan model Isolation Forest`
                : 'Alasan, saran, dan status tindak lanjut setiap anomali tampil di sini.'}
            </p>
          </div>
          {anomalies.length > 0 && (
            <p className="text-xs text-muted">
              {formatNumber(summary.open_anomalies)} terbuka · {formatNumber(resolvedCount)} selesai
            </p>
          )}
        </div>

        {anomalies.length === 0 ? (
          <div className="p-4 sm:p-5">
            {summary.records_count === 0 ? (
              <EmptyState
                compact
                icon={TriangleAlert}
                title="Belum ada data performa"
                description={
                  hasDateFilter
                    ? 'Tidak ada data performa kampanye pada rentang tanggal yang dipilih. Atur ulang rentang tanggal atau tampilkan seluruh data.'
                    : 'Marketing Staff belum menginput data performa untuk kampanye ini.'
                }
                action={
                  hasDateFilter ? (
                    <button type="button" className="btn btn-secondary btn-sm" onClick={onResetDates}>
                      <RotateCcw aria-hidden="true" className="size-4" />
                      Tampilkan Seluruh Data
                    </button>
                  ) : undefined
                }
              />
            ) : summary.analyzed_count === 0 ? (
              <EmptyState
                compact
                icon={Sparkles}
                title="Belum ada hasil analisis pada periode ini"
                description={
                  isStaff
                    ? 'Jalankan Analisis AI setelah data minimal 14 hari terkumpul untuk mendeteksi anomali pada periode ini.'
                    : 'Marketing Staff belum menjalankan analisis AI untuk data pada periode ini.'
                }
                action={
                  isStaff ? (
                    <Link to={analysisHref} className="btn btn-primary btn-sm">
                      <Sparkles aria-hidden="true" className="size-4" />
                      Jalankan Analisis AI
                    </Link>
                  ) : undefined
                }
              />
            ) : (
              <EmptyState
                compact
                icon={ShieldCheck}
                title="Tidak ada anomali pada periode ini"
                description={
                  summary.unanalyzed_count > 0
                    ? `Model tidak menemukan pola yang menyimpang dari ${formatNumber(summary.analyzed_count)} baris yang telah dianalisis. ${formatNumber(summary.unanalyzed_count)} baris belum dianalisis.`
                    : 'Model tidak menemukan pola yang menyimpang dari data historis kampanye ini pada periode yang dipilih.'
                }
              />
            )}
          </div>
        ) : (
          <div className="table-scroll">
            <table className="data min-w-[1280px]">
              <thead>
                <tr>
                  <th>Tanggal</th>
                  <th>Keparahan</th>
                  <th className="right">Skor</th>
                  <th>Alasan Anomali</th>
                  <th>Saran Evaluasi</th>
                  <th>Tindak Lanjut</th>
                  <th>Catatan</th>
                  <th>Dianalisis</th>
                  <th className="right">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {anomalies.map((item) => (
                  <tr key={item.id}>
                    <td className="whitespace-nowrap align-top">
                      <span className="num text-[13px] font-semibold text-ink">{formatDate(item.date)}</span>
                    </td>
                    <td className="whitespace-nowrap align-top">
                      <SeverityBadge severity={item.severity} label={item.severity_label} />
                    </td>
                    <td className="right num-cell align-top font-semibold text-ink">
                      {formatNumber(item.anomaly_score, 4)}
                    </td>
                    <td className="min-w-[220px] max-w-[300px] whitespace-normal align-top text-[13px] leading-relaxed text-ink">
                      {item.reason || '—'}
                    </td>
                    <td className="min-w-[240px] max-w-[320px] whitespace-normal align-top text-[13px] leading-relaxed text-ink-soft">
                      {item.recommendation || '—'}
                    </td>
                    <td className="whitespace-nowrap align-top">
                      <FollowUpBadge status={item.follow_up_status} label={item.follow_up_label} />
                    </td>
                    <td className="min-w-[180px] max-w-[260px] whitespace-normal align-top text-[13px] leading-relaxed text-ink-soft">
                      {item.follow_up_note ? item.follow_up_note : <span className="text-muted">Belum ada catatan</span>}
                    </td>
                    <td className="whitespace-nowrap align-top text-xs leading-relaxed text-muted">
                      <span className="block">{formatDateTime(item.analyzed_at)}</span>
                      {item.analyzed_by_name && <span className="block">oleh {item.analyzed_by_name}</span>}
                    </td>
                    <td className="right whitespace-nowrap align-top">
                      <Link to={`${detailHref}?anomali=${item.id}`} className="btn btn-ghost btn-sm">
                        {isStaff ? 'Tindak Lanjut' : 'Lihat'}
                        <ArrowUpRight aria-hidden="true" className="size-3.5" />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Data harian */}
      <section className="space-y-3" aria-label="Data harian kampanye">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-ink">Data Harian</h2>
            <p className="mt-0.5 text-xs text-muted">
              Rincian biaya, impresi, klik, konversi, dan metrik turunan per hari pada periode laporan.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-secondary shrink-0"
            onClick={onToggleDaily}
            aria-expanded={showDaily}
            aria-controls="laporan-data-harian"
            disabled={series.length === 0}
          >
            <Table2 aria-hidden="true" className="size-4" />
            {showDaily ? 'Sembunyikan Data Harian' : `Tampilkan Data Harian (${formatNumber(series.length)})`}
          </button>
        </div>
        {showDaily && (
          <div id="laporan-data-harian" className="card overflow-hidden">
            <SeriesTable series={series} emptyMessage="Belum ada data performa pada periode yang dipilih." />
          </div>
        )}
      </section>
    </>
  );
}
