import { useMemo } from 'react';
import type { SeriesPoint } from '../lib/types';
import { formatCurrency, formatDate, formatNumber, formatPercent } from '../lib/format';
import { Badge, SeverityBadge } from './Badge';

export function SeriesTable({
  series,
  emptyMessage = 'Belum ada data performa harian untuk kampanye ini.',
  newestFirst = true,
}: {
  series: SeriesPoint[];
  emptyMessage?: string;
  newestFirst?: boolean;
}) {
  const rows = useMemo(() => (newestFirst ? [...series].reverse() : series), [series, newestFirst]);

  if (rows.length === 0) {
    return <p className="px-5 py-12 text-center text-sm text-muted">{emptyMessage}</p>;
  }

  return (
    <div className="table-scroll max-h-[560px]">
      <table className="data min-w-[1000px]">
        <thead>
          <tr>
            <th>Tanggal</th>
            <th className="right">Biaya</th>
            <th className="right">Impresi</th>
            <th className="right">Klik</th>
            <th className="right">Konversi</th>
            <th className="right">CTR</th>
            <th className="right">CPC</th>
            <th className="right">CPA</th>
            <th className="right">Conv. Rate</th>
            <th>Status AI</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const detection = row.detection;
            return (
              <tr key={row.record_id}>
                <td className="whitespace-nowrap">
                  <span className="num text-[13px] font-medium text-ink">{formatDate(row.date)}</span>
                </td>
                <td className="right num-cell">{formatCurrency(row.cost)}</td>
                <td className="right num-cell">{formatNumber(row.impressions)}</td>
                <td className="right num-cell">{formatNumber(row.clicks)}</td>
                <td className="right num-cell font-semibold text-ink">{formatNumber(row.conversions)}</td>
                <td className="right num-cell">{formatPercent(row.ctr, 2)}</td>
                <td className="right num-cell">{formatCurrency(row.cpc)}</td>
                <td className="right num-cell">{formatCurrency(row.cpa)}</td>
                <td className="right num-cell">{formatPercent(row.cvr, 2)}</td>
                <td>
                  {!detection ? (
                    <Badge tone="neutral" dot={false}>
                      Belum dianalisis
                    </Badge>
                  ) : detection.is_anomaly ? (
                    <span title={detection.reason}>
                      <SeverityBadge severity={detection.severity} label={`Anomali · ${detection.severity_label}`} />
                    </span>
                  ) : (
                    <Badge tone="success" dot={false}>
                      Normal
                    </Badge>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
