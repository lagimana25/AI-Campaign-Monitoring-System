import { useMemo } from 'react';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceDot,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { Severity } from '../lib/types';
import { formatCompactCurrency, formatCurrency, formatDate, formatDateShort, formatNumber } from '../lib/format';
import { SEVERITY_LABELS } from '../lib/labels';

export interface ChartPoint {
  date: string;
  cost: number;
  conversions: number;
  clicks?: number;
  impressions?: number;
  anomalyCount?: number;
  anomalySeverity?: Severity | null;
}

interface TooltipEntry {
  payload?: ChartPoint;
}

function ChartTooltip({ active, payload }: { active?: boolean; payload?: ReadonlyArray<TooltipEntry> }) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  if (!point) return null;
  const anomalies = point.anomalyCount ?? 0;
  return (
    <div className="min-w-[204px] rounded-2xl border border-line bg-white/95 px-3.5 py-3 shadow-overlay backdrop-blur-md">
      <p className="text-xs font-semibold text-ink">{formatDate(point.date)}</p>
      <dl className="mt-2 space-y-1.5 text-xs">
        <div className="flex items-center justify-between gap-5">
          <dt className="flex items-center gap-1.5 text-muted">
            <span className="size-2 rounded-[3px] bg-accent" aria-hidden="true" />
            Biaya
          </dt>
          <dd className="num font-semibold text-ink">{formatCurrency(point.cost)}</dd>
        </div>
        <div className="flex items-center justify-between gap-5">
          <dt className="flex items-center gap-1.5 text-muted">
            <span className="h-[2px] w-2.5 rounded-full bg-navy" aria-hidden="true" />
            Konversi
          </dt>
          <dd className="num font-semibold text-ink">{formatNumber(point.conversions)}</dd>
        </div>
        {point.clicks !== undefined && (
          <div className="flex items-center justify-between gap-5">
            <dt className="text-muted">Klik</dt>
            <dd className="num font-medium text-ink-soft">{formatNumber(point.clicks)}</dd>
          </div>
        )}
        {point.impressions !== undefined && (
          <div className="flex items-center justify-between gap-5">
            <dt className="text-muted">Impresi</dt>
            <dd className="num font-medium text-ink-soft">{formatNumber(point.impressions)}</dd>
          </div>
        )}
      </dl>
      {anomalies > 0 && (
        <p className="mt-2 flex items-center gap-1.5 border-t border-line pt-2 text-[11px] font-semibold text-danger">
          <span className="size-1.5 rounded-full bg-danger" aria-hidden="true" />
          {anomalies > 1
            ? `${anomalies} anomali terdeteksi`
            : point.anomalySeverity
              ? `Anomali · Keparahan ${SEVERITY_LABELS[point.anomalySeverity]}`
              : 'Anomali terdeteksi'}
        </p>
      )}
    </div>
  );
}

export function PerformanceChart({
  data,
  height = 300,
  emptyMessage = 'Belum ada data untuk ditampilkan pada rentang ini.',
  showLegend = true,
}: {
  data: ChartPoint[];
  height?: number;
  emptyMessage?: string;
  showLegend?: boolean;
}) {
  const anomalies = useMemo(() => data.filter((point) => (point.anomalyCount ?? 0) > 0), [data]);

  return (
    <div className="min-w-0">
      {showLegend && (
        <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11.5px] text-muted">
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-[3px] bg-accent" aria-hidden="true" />
            Biaya (sumbu kiri)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-[2px] w-4 rounded-full bg-navy" aria-hidden="true" />
            Konversi (sumbu kanan)
          </span>
          {anomalies.length > 0 && (
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2.5 rounded-full bg-[#dc2626] ring-2 ring-white" aria-hidden="true" />
              Anomali terdeteksi
            </span>
          )}
        </div>
      )}
      {data.length === 0 ? (
        <div
          className="flex items-center justify-center rounded-2xl border border-dashed border-line-strong bg-surface-soft px-6 text-center text-sm text-muted"
          style={{ height }}
        >
          {emptyMessage}
        </div>
      ) : (
        <div className="chart-reveal" style={{ width: '100%', height }}>
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={data} margin={{ top: 14, right: 6, bottom: 0, left: 0 }} barCategoryGap="18%">
              <defs>
                <linearGradient id="costBarGradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#7257e8" />
                  <stop offset="100%" stopColor="#a695f5" />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} stroke="#eceff3" strokeDasharray="3 3" />
              <XAxis
                dataKey="date"
                tickLine={false}
                axisLine={{ stroke: '#e6e8ec' }}
                tick={{ fill: '#667085', fontSize: 11 }}
                tickFormatter={(value: string) => formatDateShort(value)}
                minTickGap={26}
                tickMargin={8}
              />
              <YAxis
                yAxisId="cost"
                tickLine={false}
                axisLine={false}
                width={64}
                tick={{ fill: '#667085', fontSize: 11, fontFamily: 'var(--font-mono)' }}
                tickFormatter={(value: number) => formatCompactCurrency(value)}
              />
              <YAxis
                yAxisId="conv"
                orientation="right"
                tickLine={false}
                axisLine={false}
                width={34}
                allowDecimals={false}
                tick={{ fill: '#374151', fontSize: 11, fontFamily: 'var(--font-mono)' }}
              />
              <Tooltip content={<ChartTooltip />} cursor={{ fill: 'rgba(114, 87, 232, 0.055)' }} />
              <Bar
                yAxisId="cost"
                dataKey="cost"
                name="Biaya"
                fill="url(#costBarGradient)"
                radius={[5, 5, 0, 0]}
                maxBarSize={26}
                isAnimationActive={false}
              />
              <Line
                yAxisId="conv"
                type="monotone"
                dataKey="conversions"
                name="Konversi"
                stroke="#111827"
                strokeWidth={2.1}
                strokeLinecap="round"
                dot={false}
                activeDot={{ r: 4.5, strokeWidth: 2, stroke: '#ffffff', fill: '#111827' }}
                isAnimationActive={false}
              />
              {anomalies.map((point) => (
                <ReferenceDot
                  key={point.date}
                  x={point.date}
                  y={Math.max(point.cost, 0)}
                  yAxisId="cost"
                  r={5}
                  fill="#dc2626"
                  stroke="#ffffff"
                  strokeWidth={2}
                  ifOverflow="extendDomain"
                />
              ))}
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
