import { useMemo, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ArrowUpRight, Banknote, Download, Layers, Megaphone, RotateCcw, Target, TrendingUp, TriangleAlert } from 'lucide-react';
import clsx from 'clsx';
import { api, errorMessage } from '../../lib/api';
import type { OverviewReport } from '../../lib/types';
import { formatCurrency, formatDate, formatNumber, formatRange } from '../../lib/format';
import { FALLBACK_CHANNELS } from '../../lib/labels';
import { ChannelLabel, MonitoringBadge } from '../Badge';
import { PerformanceChart, type ChartPoint } from '../PerformanceChart';
import { StatCard } from '../StatCard';
import { EmptyState, ErrorState } from '../States';
import { useToast } from '../Toast';

interface OverviewFilters {
  from: string;
  to: string;
  channel: string;
  client: string;
}

const EMPTY: OverviewFilters = { from: '', to: '', channel: 'all', client: 'all' };

export function OverviewReportTab({ onOpenCampaign }: { onOpenCampaign: (campaignId: string) => void }) {
  const { notify } = useToast();
  const [filters, setFilters] = useState<OverviewFilters>(EMPTY);
  const [exporting, setExporting] = useState(false);

  const params = useMemo(
    () => ({
      from: filters.from || undefined,
      to: filters.to || undefined,
      channel: filters.channel === 'all' ? undefined : filters.channel,
      client: filters.client === 'all' ? undefined : filters.client,
    }),
    [filters],
  );

  const query = useQuery({
    queryKey: ['reports', 'overview', params],
    queryFn: () => api.overviewReport(params),
    placeholderData: keepPreviousData,
  });

  const data = query.data;
  const channels = data?.filters.channels ?? FALLBACK_CHANNELS;
  const clients = data?.filters.clients ?? [];
  const hasFilter = Boolean(filters.from || filters.to || filters.channel !== 'all' || filters.client !== 'all');

  const update = (key: keyof OverviewFilters, value: string) => {
    setFilters((current) => {
      const next = { ...current, [key]: value };
      if (key === 'from' && next.from && next.to && next.from > next.to) next.to = next.from;
      if (key === 'to' && next.from && next.to && next.to < next.from) next.from = next.to;
      return next;
    });
  };

  const handleExport = async () => {
    setExporting(true);
    try {
      const filename = await api.exportOverviewReport(params);
      notify('success', `Laporan keseluruhan diekspor: ${filename}`);
    } catch (error) {
      notify('error', errorMessage(error, 'Gagal mengekspor laporan keseluruhan.'));
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-5">
      <section className="card p-4 sm:p-5" aria-label="Filter laporan keseluruhan">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-end">
          <div className="grid grid-cols-2 gap-3 sm:flex sm:items-end">
            <div>
              <label htmlFor="ov-from" className="label">
                Dari tanggal
              </label>
              <input
                id="ov-from"
                type="date"
                className="input sm:w-[150px]"
                value={filters.from}
                max={filters.to || undefined}
                onChange={(event) => update('from', event.target.value)}
              />
            </div>
            <div>
              <label htmlFor="ov-to" className="label">
                Sampai tanggal
              </label>
              <input
                id="ov-to"
                type="date"
                className="input sm:w-[150px]"
                value={filters.to}
                min={filters.from || undefined}
                onChange={(event) => update('to', event.target.value)}
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:w-[360px]">
            <div>
              <label htmlFor="ov-channel" className="label">
                Kanal
              </label>
              <select id="ov-channel" className="select" value={filters.channel} onChange={(event) => update('channel', event.target.value)}>
                <option value="all">Semua kanal</option>
                {channels.map((channel) => (
                  <option key={channel} value={channel}>
                    {channel}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="ov-client" className="label">
                Klien
              </label>
              <select id="ov-client" className="select" value={filters.client} onChange={(event) => update('client', event.target.value)}>
                <option value="all">Semua klien</option>
                {clients.map((client) => (
                  <option key={client} value={client}>
                    {client}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center xl:ml-auto">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setFilters(EMPTY)}
              disabled={!hasFilter}
            >
              <RotateCcw aria-hidden="true" className="size-4" />
              30 Hari Terakhir
            </button>
            <button type="button" className="btn btn-primary" onClick={handleExport} disabled={exporting || !data}>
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
                {formatDate(data.period.from)} – {formatDate(data.period.to)}
              </span>
              . Tanpa rentang tanggal, laporan mencakup 30 hari terakhir dari data yang tersedia. Ekspor CSV memuat rincian
              seluruh kampanye sesuai filter aktif.
            </>
          ) : (
            'Tanpa rentang tanggal, laporan mencakup 30 hari terakhir dari data yang tersedia.'
          )}
        </p>
      </section>

      {query.isLoading && !data && (
        <div className="space-y-4" aria-hidden="true">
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
          title="Laporan keseluruhan gagal dimuat"
          message={errorMessage(query.error)}
          onRetry={() => query.refetch()}
          secondaryAction={
            hasFilter ? (
              <button type="button" className="btn btn-secondary" onClick={() => setFilters(EMPTY)}>
                Atur ulang filter
              </button>
            ) : undefined
          }
        />
      )}

      {data && <OverviewContent data={data} onOpenCampaign={onOpenCampaign} />}
    </div>
  );
}

function OverviewContent({
  data,
  onOpenCampaign,
}: {
  data: OverviewReport;
  onOpenCampaign: (campaignId: string) => void;
}) {
  const { summary, by_channel: byChannel, period_series: periodSeries, campaigns } = data;
  const otherStatus = summary.not_analyzed_campaigns + summary.insufficient_campaigns;

  const chartData: ChartPoint[] = periodSeries.map((point) => ({
    date: point.date,
    cost: point.cost,
    conversions: point.conversions,
    clicks: point.clicks,
    impressions: point.impressions,
    anomalyCount: point.anomalies,
  }));

  return (
    <>
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Ringkasan laporan keseluruhan">
        <StatCard
          label="Kampanye Terpantau"
          value={formatNumber(summary.total_campaigns)}
          icon={Layers}
          tone="accent"
          hint={`${formatNumber(summary.normal_campaigns)} normal · ${formatNumber(summary.anomaly_campaigns)} anomali · ${formatNumber(otherStatus)} belum lengkap/belum dianalisis`}
        />
        <StatCard
          label="Total Biaya Periode"
          value={formatCurrency(summary.total_cost)}
          icon={Banknote}
          tone="default"
          hint={`Akumulasi biaya ${formatRange(data.period.from, data.period.to)}`}
        />
        <StatCard
          label="Total Konversi Periode"
          value={formatNumber(summary.total_conversions)}
          icon={Target}
          tone="default"
          hint="Akumulasi konversi seluruh kampanye sesuai filter"
        />
        <StatCard
          label="Anomali Periode"
          value={formatNumber(summary.total_anomalies)}
          icon={TriangleAlert}
          tone={summary.open_anomalies > 0 ? 'danger' : 'default'}
          hint={
            summary.open_anomalies > 0
              ? `${formatNumber(summary.open_anomalies)} anomali belum selesai ditindaklanjuti`
              : 'Seluruh anomali pada periode ini sudah selesai ditindaklanjuti'
          }
        />
      </section>

      <section className="card min-w-0 p-4 sm:p-5">
        <div className="flex items-start gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-accent-soft text-accent">
            <TrendingUp aria-hidden="true" className="size-[18px]" />
          </span>
          <div>
            <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-ink">Tren Biaya, Konversi &amp; Anomali</h2>
            <p className="mt-0.5 text-xs text-muted">
              Total harian seluruh kampanye sesuai filter · titik merah menandai tanggal dengan anomali terdeteksi
            </p>
          </div>
        </div>
        <div className="mt-4">
          <PerformanceChart
            data={chartData}
            height={300}
            emptyMessage="Belum ada data performa pada periode, kanal, dan klien yang dipilih."
          />
        </div>
      </section>

      <section className="card overflow-hidden">
        <div className="flex items-start gap-3 border-b border-line px-4 py-4 sm:px-5">
          <span className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-info-soft text-info">
            <Layers aria-hidden="true" className="size-[18px]" />
          </span>
          <div>
            <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-ink">Rekap per Kanal</h2>
            <p className="mt-0.5 text-xs text-muted">Distribusi status monitoring dan performa pada periode laporan</p>
          </div>
        </div>
        {byChannel.length === 0 ? (
          <div className="p-5">
            <EmptyState compact icon={Layers} title="Tidak ada data kanal" description="Belum ada kampanye yang cocok dengan filter." />
          </div>
        ) : (
          <div className="table-scroll">
            <table className="data min-w-[980px]">
              <thead>
                <tr>
                  <th>Kanal</th>
                  <th className="right">Kampanye</th>
                  <th className="right">Normal</th>
                  <th className="right">Anomali</th>
                  <th className="right">Belum Dianalisis</th>
                  <th className="right">Data Belum Cukup</th>
                  <th className="right">Biaya Periode</th>
                  <th className="right">Konversi</th>
                  <th className="right">Anomali</th>
                  <th className="right">Terbuka</th>
                </tr>
              </thead>
              <tbody>
                {byChannel.map((row) => (
                  <tr key={row.channel}>
                    <td>
                      <ChannelLabel channel={row.channel} />
                    </td>
                    <td className="right num-cell font-semibold text-ink">{formatNumber(row.total_campaigns)}</td>
                    <td className="right num-cell">{formatNumber(row.normal)}</td>
                    <td className={clsx('right num-cell', row.anomaly > 0 && 'font-semibold text-danger')}>{formatNumber(row.anomaly)}</td>
                    <td className="right num-cell">{formatNumber(row.not_analyzed)}</td>
                    <td className="right num-cell">{formatNumber(row.insufficient_data)}</td>
                    <td className="right num-cell">{formatCurrency(row.period_cost)}</td>
                    <td className="right num-cell">{formatNumber(row.period_conversions)}</td>
                    <td className="right num-cell">{formatNumber(row.period_anomalies)}</td>
                    <td className={clsx('right num-cell', row.open_anomalies > 0 && 'font-semibold text-danger')}>
                      {formatNumber(row.open_anomalies)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-4 sm:px-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-accent-soft text-accent">
                <Megaphone aria-hidden="true" className="size-[18px]" />
              </span>
              <div>
                <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-ink">Rincian per Kampanye</h2>
                <p className="mt-0.5 text-xs text-muted">
                  {campaigns.length} kampanye · klik “Laporan Kampanye” untuk melihat rincian dan mengekspor laporan per kampanye
                </p>
              </div>
            </div>
          </div>
        </div>
        {campaigns.length === 0 ? (
          <div className="p-5">
            <EmptyState compact icon={Layers} title="Tidak ada kampanye" description="Ubah filter untuk melihat kampanye lain." />
          </div>
        ) : (
          <div className="table-scroll">
            <table className="data data-dense min-w-[1040px]">
              <thead>
                <tr>
                  <th>Kampanye</th>
                  <th>Kanal</th>
                  <th>Status Monitoring</th>
                  <th className="right">Hari Data</th>
                  <th className="right">Biaya Periode</th>
                  <th className="right">Konversi</th>
                  <th className="right">Klik</th>
                  <th className="right">Anomali</th>
                  <th className="right">Terbuka</th>
                  <th>Terakhir Dianalisis</th>
                  <th className="right">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {campaigns.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <p className="font-semibold text-ink">{item.name}</p>
                      <p className="mt-0.5 text-xs text-muted">{item.client_name}</p>
                    </td>
                    <td>
                      <ChannelLabel channel={item.channel} />
                    </td>
                    <td>
                      <MonitoringBadge status={item.monitoring_status} label={item.monitoring_status_label} />
                    </td>
                    <td className="right num-cell">{formatNumber(item.data_days)}</td>
                    <td className="right num-cell font-medium text-ink">{formatCurrency(item.period_cost)}</td>
                    <td className="right num-cell">{formatNumber(item.period_conversions)}</td>
                    <td className="right num-cell">{formatNumber(item.period_clicks)}</td>
                    <td className="right num-cell">{formatNumber(item.period_anomalies)}</td>
                    <td className={clsx('right num-cell', item.open_anomalies > 0 && 'font-semibold text-danger')}>
                      {formatNumber(item.open_anomalies)}
                    </td>
                    <td className="text-xs whitespace-nowrap text-muted">
                      {item.analysis_last_analyzed_at ? formatDate(item.analysis_last_analyzed_at.slice(0, 10)) : 'Belum dianalisis'}
                    </td>
                    <td className="right">
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => onOpenCampaign(item.id)}>
                        Laporan Kampanye
                        <ArrowUpRight aria-hidden="true" className="size-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
