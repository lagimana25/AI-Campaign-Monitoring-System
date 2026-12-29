import { useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  Info,
  Lightbulb,
  Megaphone,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  SquarePen,
  Target,
  TrendingUp,
  TriangleAlert,
  Users,
  Wallet,
} from 'lucide-react';
import { api, errorMessage } from '../lib/api';
import type { DashboardResponse, Detection } from '../lib/types';
import { formatCurrency, formatDate, formatDateTime, formatDeltaPct, formatNumber, formatRange, initials } from '../lib/format';
import { FALLBACK_CHANNELS } from '../lib/labels';
import { useAuth } from '../auth/AuthProvider';
import { useMetaOptions } from '../lib/useMetaOptions';
import { PageHeader } from '../components/PageHeader';
import { StatCard, buildDelta } from '../components/StatCard';
import { Badge, ChannelLabel, FollowUpBadge, MonitoringBadge, RoleBadge, SeverityBadge } from '../components/Badge';
import { PerformanceChart, type ChartPoint } from '../components/PerformanceChart';
import { EmptyState, ErrorState, InlineAlert } from '../components/States';
import { BackupRestoreCard } from '../components/BackupRestoreCard';

interface Filters {
  from: string;
  to: string;
  channel: string;
}

const EMPTY_FILTERS: Filters = { from: '', to: '', channel: 'all' };

export default function DashboardPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);

  const params = useMemo(
    () => ({
      from: filters.from || undefined,
      to: filters.to || undefined,
      channel: filters.channel === 'all' ? undefined : filters.channel,
    }),
    [filters],
  );

  const query = useQuery({
    queryKey: ['dashboard', params],
    queryFn: () => api.dashboard(params),
    placeholderData: keepPreviousData,
  });

  const data = query.data;
  const channels = data?.filters.channels ?? FALLBACK_CHANNELS;
  const hasFilter = Boolean(filters.from || filters.to || filters.channel !== 'all');

  const updateFilter = (key: keyof Filters, value: string) => {
    setFilters((current) => {
      const next = { ...current, [key]: value };
      if (key === 'from' && next.from && next.to && next.from > next.to) next.to = next.from;
      if (key === 'to' && next.from && next.to && next.to < next.from) next.from = next.to;
      return next;
    });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={isAdmin ? 'Dashboard Admin' : 'Dashboard Marketing'}
        description={
          isAdmin
            ? 'Pantau kondisi keseluruhan sistem: kampanye, anomali terbuka, aktivitas analisis tim, dan komposisi pengguna. Kelola data master serta laporan keseluruhan dari sini.'
            : 'Pantau performa kampanye, kesiapan analisis AI, dan rekomendasi tindak lanjut. Mulai dari input performa harian lalu jalankan analisis AI untuk kampanye yang sudah siap.'
        }
        actions={
          isAdmin ? (
            <>
              <Link to="/laporan?tab=overview" className="btn btn-secondary">
                <ClipboardList aria-hidden="true" className="size-4" />
                Laporan Keseluruhan
              </Link>
              <Link to="/pengguna" className="btn btn-primary">
                <Users aria-hidden="true" className="size-4" />
                Kelola Pengguna
              </Link>
            </>
          ) : (
            <>
              <Link to="/input-performa" className="btn btn-secondary">
                <SquarePen aria-hidden="true" className="size-4" />
                Input Performa
              </Link>
              <Link to="/analisis" className="btn btn-primary">
                <Sparkles aria-hidden="true" className="size-4" />
                Analisis AI
              </Link>
            </>
          )
        }
      />

      {/* Filter periode & kanal */}
      <section
        className="card relative overflow-hidden p-4 sm:p-5"
        aria-label="Filter dashboard"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-[linear-gradient(180deg,rgb(242_239_255/0.65),transparent)]"
        />
        <div className="relative flex flex-col gap-3 lg:flex-row lg:items-end">
          <div className="grid grid-cols-2 gap-3 sm:flex sm:items-end">
            <div>
              <label htmlFor="dash-from" className="label">
                Dari tanggal
              </label>
              <input
                id="dash-from"
                type="date"
                className="input sm:w-[158px]"
                value={filters.from}
                max={filters.to || undefined}
                onChange={(event) => updateFilter('from', event.target.value)}
              />
            </div>
            <div>
              <label htmlFor="dash-to" className="label">
                Sampai tanggal
              </label>
              <input
                id="dash-to"
                type="date"
                className="input sm:w-[158px]"
                value={filters.to}
                min={filters.from || undefined}
                onChange={(event) => updateFilter('to', event.target.value)}
              />
            </div>
          </div>
          <div className="sm:w-[204px]">
            <label htmlFor="dash-channel" className="label">
              Kanal
            </label>
            <select
              id="dash-channel"
              className="select"
              value={filters.channel}
              onChange={(event) => updateFilter('channel', event.target.value)}
            >
              <option value="all">Semua kanal</option>
              {channels.map((channel) => (
                <option key={channel} value={channel}>
                  {channel}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-2 sm:justify-end lg:ml-auto">
            <button
              type="button"
              className="btn btn-secondary w-full sm:w-auto"
              onClick={() => setFilters(EMPTY_FILTERS)}
              disabled={!hasFilter}
              title="Atur ulang filter ke 30 hari terakhir"
            >
              <RotateCcw aria-hidden="true" className="size-4" />
              30 Hari Terakhir
            </button>
          </div>
        </div>
        <p className="relative mt-3 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs leading-relaxed text-muted">
          <span className="inline-flex items-center gap-1.5">
            <span
              className={`size-1.5 rounded-full ${hasFilter ? 'bg-accent' : 'bg-success'}`}
              aria-hidden="true"
            />
            {hasFilter ? 'Filter aktif' : 'Rentang bawaan'}
          </span>
          <span aria-hidden="true">·</span>
          {data ? (
            <>
              Menampilkan{' '}
              <span className="font-semibold text-ink-soft">
                {formatDate(data.period.from)} – {formatDate(data.period.to)}
              </span>{' '}
              ({data.period.days} hari). Data tersedia{' '}
              {data.available_period.from && data.available_period.to
                ? formatRange(data.available_period.from, data.available_period.to)
                : '—'}
              .
            </>
          ) : (
            'Tanpa rentang tanggal, dashboard menampilkan 30 hari terakhir dari data yang tersedia.'
          )}
        </p>
      </section>

      {query.isLoading && !data && <DashboardSkeleton />}

      {query.isError && !data && (
        <ErrorState
          title="Dashboard gagal dimuat"
          message={errorMessage(query.error, 'Terjadi kesalahan saat memuat ringkasan dashboard.')}
          onRetry={() => query.refetch()}
          secondaryAction={
            hasFilter ? (
              <button type="button" className="btn btn-secondary" onClick={() => setFilters(EMPTY_FILTERS)}>
                Atur ulang filter
              </button>
            ) : undefined
          }
        />
      )}

      {data && (
        <>
          {query.isError && (
            <p className="rounded-2xl border border-warn-line bg-warn-soft px-4 py-2.5 text-xs text-warn-ink" role="status">
              Gagal memperbarui data terbaru. Menampilkan data terakhir yang berhasil dimuat.
            </p>
          )}
          <DashboardContent data={data} isAdmin={isAdmin} />
        </>
      )}
    </div>
  );
}

function SectionHeading({
  icon,
  title,
  subtitle,
  tone = 'accent',
}: {
  icon: ReactNode;
  title: string;
  subtitle?: ReactNode;
  tone?: 'accent' | 'info' | 'danger' | 'success';
}) {
  const tones: Record<string, string> = {
    accent: 'bg-accent-soft text-accent',
    info: 'bg-info-soft text-info',
    danger: 'bg-danger-soft text-danger',
    success: 'bg-success-soft text-success',
  };
  return (
    <div className="flex items-start gap-3">
      <span className={`grid size-10 shrink-0 place-items-center rounded-xl ${tones[tone]}`}>{icon}</span>
      <div className="min-w-0">
        <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-ink">{title}</h2>
        {subtitle && <p className="mt-0.5 text-xs leading-relaxed text-muted">{subtitle}</p>}
      </div>
    </div>
  );
}

function DashboardContent({ data, isAdmin }: { data: DashboardResponse; isAdmin: boolean }) {
  const { summary, trend, campaigns, alerts } = data;

  const chartData: ChartPoint[] = trend.map((point) => ({
    date: point.date,
    cost: point.cost,
    conversions: point.conversions,
    clicks: point.clicks,
    impressions: point.impressions,
  }));

  return (
    <>
      {isAdmin ? <AdminSummary data={data} /> : <MarketingSummary data={data} />}

      <section className="grid gap-5 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <div className="card min-w-0 p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <SectionHeading
              icon={<TrendingUp aria-hidden="true" className="size-[18px]" />}
              title="Grafik Performa Kampanye"
              subtitle={
                <>
                  Tren biaya &amp; konversi harian sesuai filter · {formatNumber(summary.data_rows)} baris data ·{' '}
                  {formatNumber(summary.total_clicks)} klik · {formatNumber(summary.total_impressions)} impresi
                </>
              }
            />
          </div>
          <div className="mt-4">
            <PerformanceChart
              data={chartData}
              height={356}
              emptyMessage="Belum ada data performa pada periode dan kanal yang dipilih."
            />
          </div>
        </div>

        <AlertsCard alerts={alerts} isAdmin={isAdmin} />
      </section>

      {isAdmin ? (
        <AdminActivitySection />
      ) : (
        <>
          <MarketingReadinessSection />
          <RecentActivitySection />
        </>
      )}

      <CampaignStatusSection campaigns={campaigns} isAdmin={isAdmin} />

      {isAdmin && <BackupRestoreCard />}

      <p className="flex items-start gap-2.5 rounded-2xl border border-line bg-surface-soft px-4 py-3 text-xs leading-relaxed text-muted">
        <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-accent" />
        <span>
          <span className="font-semibold text-ink-soft">Cara membaca status:</span> kampanye berstatus{' '}
          <span className="font-semibold text-danger">Anomali</span> selama masih ada anomali yang belum selesai
          ditindaklanjuti, dan kembali <span className="font-semibold text-success">Normal</span> setelah semua anomali
          ditandai Selesai. <span className="font-semibold text-ink-soft">Data Belum Cukup</span> berarti data harian
          kurang dari 14 hari.
        </span>
      </p>
    </>
  );
}

function AdminSummary({ data }: { data: DashboardResponse }) {
  const { summary, campaigns } = data;
  const usersQuery = useQuery({
    queryKey: ['users'],
    queryFn: api.users,
    staleTime: 15_000,
  });
  const users = usersQuery.data?.users ?? [];
  const adminCount = users.filter((item) => item.role === 'admin').length;
  const staffCount = users.length - adminCount;

  return (
    <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Ringkasan monitoring Admin">
      <StatCard
        label="Kampanye Aktif"
        value={formatNumber(summary.active_campaigns)}
        icon={Megaphone}
        tone="accent"
        hint={`${campaigns.length} kampanye sesuai filter periode & kanal`}
      />
      <StatCard
        label="Total Biaya"
        value={formatCurrency(summary.total_cost)}
        icon={Wallet}
        tone="default"
        delta={buildDelta(summary.cost_change_pct, formatDeltaPct(summary.cost_change_pct), 'neutral')}
        hint={`Periode sebelumnya ${formatCurrency(summary.previous_period.total_cost)}`}
      />
      <StatCard
        label="Anomali Aktif"
        value={formatNumber(summary.active_anomalies)}
        icon={TriangleAlert}
        tone={summary.active_anomalies > 0 ? 'danger' : 'accent'}
        hint={
          summary.active_anomalies > 0
            ? 'Belum selesai ditindaklanjuti oleh Marketing Staff'
            : 'Tidak ada anomali terbuka pada periode dan kanal ini'
        }
      />
      <StatCard
        label="Pengguna Terdaftar"
        value={usersQuery.isLoading && !usersQuery.data ? '—' : formatNumber(users.length)}
        icon={Users}
        tone="info"
        hint={
          usersQuery.isError && !usersQuery.data
            ? 'Data pengguna gagal dimuat'
            : `${formatNumber(adminCount)} Admin · ${formatNumber(staffCount)} Marketing Staff`
        }
      />
    </section>
  );
}

function MarketingSummary({ data }: { data: DashboardResponse }) {
  const { summary } = data;
  const meta = useMetaOptions();
  const metaCampaigns = meta.data?.campaigns ?? [];
  const minDays = meta.data?.limits.min_analysis_days ?? 14;
  const readyCount = metaCampaigns.filter((campaign) => campaign.data_days >= minDays).length;
  const notReadyCount = metaCampaigns.length - readyCount;

  return (
    <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Ringkasan operasional Marketing">
      <StatCard
        label="Total Biaya"
        value={formatCurrency(summary.total_cost)}
        icon={Wallet}
        tone="default"
        delta={buildDelta(summary.cost_change_pct, formatDeltaPct(summary.cost_change_pct), 'neutral')}
        hint={`Periode sebelumnya ${formatCurrency(summary.previous_period.total_cost)}`}
      />
      <StatCard
        label="Total Konversi"
        value={formatNumber(summary.total_conversions)}
        icon={Target}
        tone="accent"
        delta={buildDelta(summary.conversions_change_pct, formatDeltaPct(summary.conversions_change_pct), 'good-up')}
        hint={`Periode sebelumnya ${formatNumber(summary.previous_period.total_conversions)} konversi`}
      />
      <StatCard
        label="Anomali Aktif"
        value={formatNumber(summary.active_anomalies)}
        icon={TriangleAlert}
        tone={summary.active_anomalies > 0 ? 'danger' : 'accent'}
        hint={
          summary.active_anomalies > 0
            ? 'Buka detail kampanye untuk mencatat tindak lanjut'
            : 'Tidak ada anomali terbuka pada periode dan kanal ini'
        }
      />
      <StatCard
        label="Siap Dianalisis"
        value={meta.data ? `${formatNumber(readyCount)}/${formatNumber(metaCampaigns.length)}` : '—'}
        icon={Sparkles}
        tone="accent"
        hint={
          meta.isError && !meta.data
            ? 'Kesiapan data gagal dimuat'
            : meta.data
              ? notReadyCount > 0
                ? `${formatNumber(notReadyCount)} kampanye belum mencapai ${minDays} hari data`
                : `Semua kampanye memiliki minimal ${minDays} hari data`
              : 'Memuat kesiapan data kampanye…'
        }
      />
    </section>
  );
}

function AlertsCard({ alerts, isAdmin }: { alerts: DashboardResponse['alerts']; isAdmin: boolean }) {
  return (
    <div className="card flex min-w-0 flex-col p-4 sm:p-5">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-3">
          <span className="relative grid size-10 shrink-0 place-items-center rounded-xl bg-[linear-gradient(135deg,#7257e8_0%,#5b42d0_100%)] text-white shadow-[0_8px_18px_-8px_rgb(114_87_232/0.85)]">
            <Sparkles aria-hidden="true" className="size-[18px]" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-ink">AI Insights &amp; Anomali</h2>
              <span className="badge badge-accent">AI</span>
            </div>
            <p className="mt-0.5 text-xs leading-relaxed text-muted">
              {isAdmin
                ? 'Anomali terbuka yang perlu ditindaklanjuti Marketing Staff beserta hasil deteksi model'
                : 'Anomali terbuka beserta alasan dan saran optimasi dari model'}
            </p>
          </div>
        </div>
        {alerts.total > 0 && (
          <span className="badge badge-danger shrink-0">
            <span className="badge-dot" aria-hidden="true" />
            {formatNumber(alerts.total)} terbuka
          </span>
        )}
      </div>

      {alerts.items.length === 0 ? (
        <div className="mt-4 flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-line-strong bg-surface-soft px-5 py-10 text-center">
          <span className="grid size-12 place-items-center rounded-2xl border border-success-line bg-success-soft text-success">
            <CheckCircle2 aria-hidden="true" className="size-5" />
          </span>
          <p className="mt-3 text-sm font-semibold text-ink">Tidak ada anomali terbuka</p>
          <p className="mt-1 max-w-[260px] text-xs leading-relaxed text-muted">
            {isAdmin
              ? 'Semua anomali pada periode ini sudah selesai ditindaklanjuti atau belum terdeteksi.'
              : 'Tidak ada rekomendasi yang perlu ditindaklanjuti pada periode dan kanal ini.'}
          </p>
        </div>
      ) : (
        <ul className="mt-3.5 max-h-[318px] space-y-2.5 overflow-y-auto pr-1">
          {alerts.items.map((item) => (
            <li key={item.id}>
              <AlertItemCard item={item} isAdmin={isAdmin} />
            </li>
          ))}
        </ul>
      )}
      {alerts.total > alerts.items.length && (
        <p className="mt-3 text-[11.5px] text-muted">
          Menampilkan {alerts.items.length} dari {formatNumber(alerts.total)} anomali terbuka. Buka detail kampanye
          untuk melihat seluruh anomali.
        </p>
      )}
      <p className="mt-auto border-t border-line pt-3 text-[11.5px] leading-relaxed text-muted">
        {isAdmin
          ? 'Admin memantau status anomali; pembaruan status dan catatan tindak lanjut dilakukan oleh Marketing Staff.'
          : 'Buka detail kampanye untuk mengubah status tindak lanjut dan menulis catatan.'}
      </p>
    </div>
  );
}

function AlertItemCard({ item, isAdmin }: { item: Detection; isAdmin: boolean }) {
  return (
    <Link
      to={`/kampanye/${item.campaign_id}?anomali=${item.id}`}
      className="group block rounded-2xl border border-line bg-white px-3.5 py-3 transition-all duration-150 hover:-translate-y-0.5 hover:border-accent-line hover:bg-accent-soft/30 hover:shadow-xs"
    >
      <div className="flex flex-wrap items-center gap-2">
        <SeverityBadge severity={item.severity} label={item.severity_label} />
        <span className="num text-[11px] text-muted">{formatDate(item.date)}</span>
        <span className="ml-auto">
          <FollowUpBadge status={item.follow_up_status} label={item.follow_up_label} />
        </span>
      </div>
      <p className="mt-2 text-sm font-semibold leading-snug text-ink transition-colors group-hover:text-accent-ink">
        {item.campaign_name}
      </p>
      <p className="mt-0.5 text-[11.5px] text-muted">
        {item.client_name} · {item.channel}
      </p>
      <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-ink-soft">{item.reason}</p>
      {!isAdmin && item.recommendation && (
        <p className="mt-1.5 flex items-start gap-1.5 text-xs leading-relaxed text-accent-ink">
          <Lightbulb aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          <span className="line-clamp-2">{item.recommendation}</span>
        </p>
      )}
    </Link>
  );
}

function ActivityListCard({
  queryKey,
  eyebrow,
  title,
  subtitle,
  emptyTitle,
  emptyDescription,
}: {
  queryKey: readonly unknown[];
  eyebrow: string;
  title: string;
  subtitle: string;
  emptyTitle: string;
  emptyDescription: string;
}) {
  const activityQuery = useQuery({
    queryKey,
    queryFn: () => api.detections({ only_anomalies: false, limit: 6 }),
    staleTime: 15_000,
  });
  const items = activityQuery.data?.detections ?? [];

  return (
    <div className="card min-w-0 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-info-soft text-info">
            <Activity aria-hidden="true" className="size-[18px]" />
          </span>
          <div className="min-w-0">
            <p className="eyebrow text-[10px]">{eyebrow}</p>
            <h2 className="mt-0.5 text-[15px] font-semibold tracking-[-0.01em] text-ink">{title}</h2>
            <p className="mt-0.5 text-xs leading-relaxed text-muted">{subtitle}</p>
          </div>
        </div>
        <Link to="/kampanye" className="btn btn-secondary btn-sm">
          Lihat Kampanye
          <ArrowRight aria-hidden="true" className="size-3.5" />
        </Link>
      </div>

      {activityQuery.isLoading && !activityQuery.data && (
        <div className="mt-4 space-y-2.5" aria-hidden="true">
          {[0, 1, 2, 3].map((index) => (
            <div key={index} className="skeleton h-12 w-full" />
          ))}
        </div>
      )}

      {activityQuery.isError && !activityQuery.data && (
        <InlineAlert
          tone="danger"
          className="mt-4"
          action={
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => activityQuery.refetch()}>
              Coba lagi
            </button>
          }
        >
          {errorMessage(activityQuery.error, 'Aktivitas analisis gagal dimuat.')}
        </InlineAlert>
      )}

      {activityQuery.data && items.length === 0 && (
        <div className="mt-4">
          <EmptyState compact icon={Sparkles} title={emptyTitle} description={emptyDescription} />
        </div>
      )}

      {activityQuery.data && items.length > 0 && (
        <ul className="mt-3.5 grid gap-2 sm:grid-cols-2">
          {items.map((item) => (
            <li key={item.id}>
              <Link
                to={`/kampanye/${item.campaign_id}${item.is_anomaly ? `?anomali=${item.id}` : ''}`}
                className="flex h-full flex-wrap items-center gap-x-3 gap-y-1.5 rounded-2xl border border-line bg-surface-soft px-3.5 py-3 transition-colors hover:border-accent-line hover:bg-white"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-semibold text-ink">{item.campaign_name}</span>
                  <span className="mt-0.5 block truncate text-[11.5px] text-muted">
                    {item.analyzed_by_name ?? 'Sistem'} · {formatDateTime(item.analyzed_at)}
                  </span>
                </span>
                {item.is_anomaly ? (
                  <SeverityBadge severity={item.severity} label={item.severity_label} />
                ) : (
                  <Badge tone="success">Normal</Badge>
                )}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function RecentActivitySection() {
  return (
    <ActivityListCard
      queryKey={['detections', 'staff-activity']}
      eyebrow="Recent Campaign Activity"
      title="Aktivitas Kampanye Terbaru"
      subtitle="Hasil deteksi terbaru dari seluruh kampanye yang Anda pantau"
      emptyTitle="Belum ada aktivitas kampanye"
      emptyDescription="Hasil analisis AI dan deteksi anomali terbaru akan muncul di sini."
    />
  );
}

function AdminActivitySection() {
  const usersQuery = useQuery({
    queryKey: ['users'],
    queryFn: api.users,
    staleTime: 15_000,
  });
  const users = usersQuery.data?.users ?? [];

  return (
    <section className="grid gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
      <ActivityListCard
        queryKey={['detections', 'admin-activity']}
        eyebrow="Recent Campaign Activity"
        title="Aktivitas Analisis Tim"
        subtitle="Hasil analisis terbaru seluruh kampanye beserta pelakunya"
        emptyTitle="Belum ada aktivitas analisis"
        emptyDescription="Hasil analisis AI yang dijalankan Marketing Staff akan tercatat di sini."
      />

      <div className="card min-w-0 p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <SectionHeading
            icon={<ShieldCheck aria-hidden="true" className="size-[18px]" />}
            title="Tim & Kewenangan Role"
            subtitle="Akun terdaftar dan batas akses tiap role"
          />
          <Link to="/pengguna" className="btn btn-secondary btn-sm">
            Kelola
            <ArrowRight aria-hidden="true" className="size-3.5" />
          </Link>
        </div>

        {usersQuery.isLoading && !usersQuery.data && (
          <div className="mt-4 space-y-2.5" aria-hidden="true">
            {[0, 1, 2].map((index) => (
              <div key={index} className="skeleton h-11 w-full" />
            ))}
          </div>
        )}

        {usersQuery.isError && !usersQuery.data && (
          <InlineAlert
            tone="danger"
            className="mt-4"
            action={
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => usersQuery.refetch()}>
                Coba lagi
              </button>
            }
          >
            {errorMessage(usersQuery.error, 'Data pengguna gagal dimuat.')}
          </InlineAlert>
        )}

        {usersQuery.data && (
          <ul className="mt-3.5 space-y-2">
            {users.map((item) => (
              <li
                key={item.id}
                className="flex items-center gap-3 rounded-2xl border border-line bg-surface-soft px-3 py-2.5"
              >
                <span
                  className={`grid size-9 shrink-0 place-items-center rounded-full text-[11px] font-bold ${
                    item.role === 'admin' ? 'bg-navy text-white' : 'bg-accent-soft text-accent-ink'
                  }`}
                  aria-hidden="true"
                >
                  {initials(item.full_name)}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-semibold text-ink">{item.full_name}</p>
                  <p className="truncate text-[11.5px] text-muted">{item.email}</p>
                </div>
                <RoleBadge role={item.role} label={item.role_label} />
              </li>
            ))}
          </ul>
        )}

        <div className="mt-3.5 space-y-2 rounded-2xl border border-line bg-white p-3.5 text-[11.5px] leading-relaxed">
          <div className="flex items-start gap-2">
            <RoleBadge role="admin" label="Admin" />
            <p className="min-w-0 flex-1 text-ink-soft">
              Kelola pengguna &amp; data kampanye, pantau dashboard, aktivitas analisis, dan laporan keseluruhan.
            </p>
          </div>
          <div className="flex items-start gap-2">
            <RoleBadge role="marketing_staff" label="Marketing Staff" />
            <p className="min-w-0 flex-1 text-ink-soft">
              Input performa, impor CSV, jalankan analisis AI, tindak lanjuti anomali, dan buka laporan kampanye.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

function MarketingReadinessSection() {
  const meta = useMetaOptions();
  const campaigns = meta.data?.campaigns ?? [];
  const minDays = meta.data?.limits.min_analysis_days ?? 14;
  const notReady = campaigns.filter((campaign) => campaign.data_days < minDays);
  const ready = campaigns.filter((campaign) => campaign.data_days >= minDays);

  return (
    <section className="card overflow-hidden" aria-label="Kesiapan analisis AI">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-[linear-gradient(180deg,#ffffff_0%,#f9fafb_100%)] px-4 py-4 sm:px-5">
        <div className="flex items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
            <Sparkles aria-hidden="true" className="size-[18px]" />
          </span>
          <div>
            <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-ink">Kesiapan Analisis AI</h2>
            <p className="mt-0.5 text-xs leading-relaxed text-muted">
              Minimal {minDays} hari data per kampanye sebelum model Isolation Forest dapat dijalankan.
            </p>
          </div>
        </div>
        <Link to="/analisis" className="btn btn-primary btn-sm">
          <Sparkles aria-hidden="true" className="size-4" />
          Buka Analisis AI
        </Link>
      </div>

      {meta.isLoading && !meta.data && (
        <div className="grid gap-5 p-4 sm:p-5 lg:grid-cols-2" aria-hidden="true">
          {[0, 1].map((index) => (
            <div key={index} className="space-y-2.5">
              <div className="skeleton h-4 w-32" />
              {[0, 1, 2].map((row) => (
                <div key={row} className="skeleton h-14 w-full" />
              ))}
            </div>
          ))}
        </div>
      )}

      {meta.isError && !meta.data && (
        <div className="p-4 sm:p-5">
          <InlineAlert
            tone="danger"
            action={
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => meta.refetch()}>
                Coba lagi
              </button>
            }
          >
            {errorMessage(meta.error, 'Kesiapan data kampanye gagal dimuat.')}
          </InlineAlert>
        </div>
      )}

      {meta.data && (
        <div className="grid gap-5 p-4 sm:p-5 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
          <div className="min-w-0">
            <h3 className="eyebrow">
              Perlu dilengkapi ({formatNumber(notReady.length)})
            </h3>
            {notReady.length === 0 ? (
              <p className="mt-3 flex items-start gap-2 rounded-2xl border border-success-line bg-success-soft px-4 py-3 text-xs leading-relaxed text-success-ink">
                <CheckCircle2 aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" />
                Semua {formatNumber(campaigns.length)} kampanye sudah memiliki minimal {minDays} hari data dan siap
                dianalisis.
              </p>
            ) : (
              <ul className="mt-3 space-y-2">
                {notReady.slice(0, 5).map((campaign) => (
                  <li
                    key={campaign.id}
                    className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-line bg-surface-soft px-3.5 py-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <Link
                        to={`/kampanye/${campaign.id}`}
                        className="block truncate text-[13px] font-semibold text-ink transition-colors hover:text-accent"
                      >
                        {campaign.name}
                      </Link>
                      <p className="mt-0.5 text-[11.5px] text-muted">
                        {campaign.client_name} · <span className="num">{formatNumber(campaign.data_days)}</span>/
                        {minDays} hari data
                      </p>
                    </div>
                    <Link
                      to={`/input-performa?kampanye=${campaign.id}`}
                      className="btn btn-secondary btn-sm"
                      aria-label={`Input performa untuk ${campaign.name}`}
                    >
                      <SquarePen aria-hidden="true" className="size-3.5" />
                      Input Performa
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            {notReady.length > 5 && (
              <p className="mt-2 text-[11.5px] text-muted">
                +{formatNumber(notReady.length - 5)} kampanye lain belum mencapai {minDays} hari data. Lihat di menu
                Input Performa.
              </p>
            )}
          </div>

          <div className="min-w-0 rounded-2xl border border-line bg-surface-soft p-3.5">
            <h3 className="eyebrow">
              Sudah siap ({formatNumber(ready.length)})
            </h3>
            {ready.length === 0 ? (
              <p className="mt-3 text-xs leading-relaxed text-muted">
                Belum ada kampanye yang mencapai {minDays} hari data. Lengkapi data performa terlebih dahulu.
              </p>
            ) : (
              <ul className="mt-2.5 divide-y divide-line">
                {ready.slice(0, 5).map((campaign) => (
                  <li key={campaign.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-2">
                    <div className="min-w-0 flex-1">
                      <Link
                        to={`/kampanye/${campaign.id}`}
                        className="block truncate text-[13px] font-semibold text-ink transition-colors hover:text-accent"
                      >
                        {campaign.name}
                      </Link>
                      <p className="mt-0.5 text-[11.5px] text-muted">
                        <span className="num">{formatNumber(campaign.data_days)}</span> hari data
                      </p>
                    </div>
                    <MonitoringBadge status={campaign.monitoring_status} label={campaign.monitoring_status_label} />
                  </li>
                ))}
              </ul>
            )}
            {ready.length > 5 && (
              <p className="mt-2 text-[11.5px] text-muted">
                +{formatNumber(ready.length - 5)} kampanye lain sudah siap dianalisis.
              </p>
            )}
            <Link to="/analisis" className="btn btn-secondary btn-sm mt-3 w-full">
              <Sparkles aria-hidden="true" className="size-3.5" />
              Jalankan Analisis AI
            </Link>
          </div>
        </div>
      )}
    </section>
  );
}

function CampaignStatusSection({
  campaigns,
  isAdmin,
}: {
  campaigns: DashboardResponse['campaigns'];
  isAdmin: boolean;
}) {
  return (
    <section className="card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-[linear-gradient(180deg,#ffffff_0%,#f9fafb_100%)] px-4 py-4 sm:px-5">
        <SectionHeading
          icon={<Megaphone aria-hidden="true" className="size-[18px]" />}
          title="Ringkasan Performa Kampanye"
          subtitle={`${campaigns.length} kampanye · diurutkan dari yang paling perlu perhatian`}
        />
        <Link to="/kampanye" className="btn btn-secondary btn-sm">
          {isAdmin ? 'Kelola Kampanye' : 'Semua Kampanye'}
          <ArrowRight aria-hidden="true" className="size-3.5" />
        </Link>
      </div>

      {campaigns.length === 0 ? (
        <div className="p-5">
          <EmptyState
            icon={Megaphone}
            compact
            title="Tidak ada kampanye sesuai filter"
            description={
              isAdmin
                ? 'Ubah filter periode atau kanal, atau tambahkan kampanye baru melalui menu Kampanye.'
                : 'Ubah filter periode atau kanal untuk melihat status kampanye lainnya.'
            }
          />
        </div>
      ) : (
        <div className="table-scroll">
          <table className="data min-w-[880px]">
            <thead>
              <tr>
                <th>Kampanye</th>
                <th>Kanal</th>
                <th>Status Monitoring</th>
                <th className="right">Hari Data</th>
                <th className="right">Biaya Periode</th>
                <th className="right">Konversi</th>
                <th>Anomali</th>
                <th className="right">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {campaigns.map((campaign) => (
                <tr key={campaign.id}>
                  <td>
                    <Link
                      to={`/kampanye/${campaign.id}`}
                      className="font-semibold text-ink decoration-accent/40 underline-offset-2 transition-colors hover:text-accent hover:underline"
                    >
                      {campaign.name}
                    </Link>
                    <p className="mt-0.5 text-xs text-muted">{campaign.client_name}</p>
                  </td>
                  <td>
                    <ChannelLabel channel={campaign.channel} />
                  </td>
                  <td>
                    <MonitoringBadge
                      status={campaign.monitoring_status}
                      label={campaign.monitoring_status_label}
                    />
                  </td>
                  <td className="right num-cell">{formatNumber(campaign.data_days)}</td>
                  <td className="right num-cell font-medium text-ink">{formatCurrency(campaign.period_cost)}</td>
                  <td className="right num-cell font-semibold text-ink">
                    {formatNumber(campaign.period_conversions)}
                  </td>
                  <td>
                    {campaign.open_anomaly_count > 0 ? (
                      <span className="badge badge-danger">{formatNumber(campaign.open_anomaly_count)} terbuka</span>
                    ) : campaign.anomaly_count > 0 ? (
                      <span className="text-xs text-muted">Selesai ditindaklanjuti</span>
                    ) : (
                      <span className="text-xs text-muted">—</span>
                    )}
                  </td>
                  <td className="right">
                    <Link to={`/kampanye/${campaign.id}`} className="btn btn-ghost btn-sm">
                      Detail
                      <ArrowRight aria-hidden="true" className="size-3.5" />
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-5" aria-hidden="true">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((index) => (
          <div key={index} className="card space-y-3 p-5">
            <div className="skeleton h-3 w-24" />
            <div className="skeleton h-7 w-36" />
            <div className="skeleton h-3 w-40" />
          </div>
        ))}
      </div>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <div className="card space-y-4 p-5">
          <div className="skeleton h-4 w-44" />
          <div className="skeleton h-[312px] w-full" />
        </div>
        <div className="card space-y-3 p-5">
          <div className="skeleton h-4 w-36" />
          {[0, 1, 2].map((index) => (
            <div key={index} className="skeleton h-[92px] w-full" />
          ))}
        </div>
      </div>
      <div className="card space-y-3 p-5">
        <div className="skeleton h-4 w-36" />
        {[0, 1, 2, 3].map((index) => (
          <div key={index} className="skeleton h-9 w-full" />
        ))}
      </div>
    </div>
  );
}
