const LOCALE = 'id-ID';

const decimalCache = new Map<number, Intl.NumberFormat>();

function decimalFormatter(digits: number): Intl.NumberFormat {
  let formatter = decimalCache.get(digits);
  if (!formatter) {
    formatter = new Intl.NumberFormat(LOCALE, {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    });
    decimalCache.set(digits, formatter);
  }
  return formatter;
}

/** Mengubah 'YYYY-MM-DD' menjadi Date lokal tanpa pergeseran zona waktu. */
export function parseISODate(iso: string): Date {
  const [year, month, day] = iso.slice(0, 10).split('-').map((part) => Number(part));
  return new Date(year, (month || 1) - 1, day || 1);
}

export function toISODate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function todayISO(): string {
  return toISODate(new Date());
}

export function addDaysISO(iso: string, days: number): string {
  const date = parseISODate(iso);
  date.setDate(date.getDate() + days);
  return toISODate(date);
}

export function formatNumber(value: number, digits = 0): string {
  return decimalFormatter(digits).format(value);
}

export function formatCurrency(value: number): string {
  const rounded = Math.round(value);
  const sign = rounded < 0 ? '−' : '';
  return `${sign}Rp${decimalFormatter(0).format(Math.abs(rounded))}`;
}

export function formatCompactCurrency(value: number): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? '−' : '';
  const short = (n: number, digits: number) => {
    const rounded = Number(n.toFixed(digits));
    return new Intl.NumberFormat(LOCALE, { maximumFractionDigits: digits }).format(rounded);
  };
  if (abs >= 1e12) return `${sign}Rp${short(abs / 1e12, 2)} T`;
  if (abs >= 1e9) return `${sign}Rp${short(abs / 1e9, 1)} M`;
  if (abs >= 1e6) return `${sign}Rp${short(abs / 1e6, 1)} jt`;
  if (abs >= 1e3) return `${sign}Rp${short(abs / 1e3, 0)} rb`;
  return `${sign}Rp${short(abs, 0)}`;
}

/** Rasio (0.0526) menjadi persentase Indonesia (5,3%). */
export function formatPercent(ratio: number, digits = 1): string {
  if (!Number.isFinite(ratio)) return '—';
  return `${formatNumber(ratio * 100, digits)}%`;
}

/** Nilai persentase yang sudah dikali 100 (12.4) menjadi "+12,4%". */
export function formatDeltaPct(pct: number | null | undefined, digits = 1): string | null {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) return null;
  const sign = pct > 0 ? '+' : pct < 0 ? '−' : '';
  return `${sign}${formatNumber(Math.abs(pct), digits)}%`;
}

const dateLongFormatter = new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short', year: 'numeric' });
const dateShortFormatter = new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short' });
const dateTimeFormatter = new Intl.DateTimeFormat(LOCALE, {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  return dateLongFormatter.format(parseISODate(iso));
}

export function formatDateShort(iso: string): string {
  return dateShortFormatter.format(parseISODate(iso));
}

export function formatRange(from: string | null | undefined, to: string | null | undefined): string {
  if (!from && !to) return '—';
  return `${formatDate(from)} – ${formatDate(to)}`;
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return dateTimeFormatter.format(parsed);
}

export function formatScore(score: number): string {
  return Number(score).toFixed(3).replace('.', ',');
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${formatNumber(bytes / 1024, 1)} KB`;
  return `${formatNumber(bytes / (1024 * 1024), 1)} MB`;
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

/** Format angka untuk kolom CSV / input tanpa pemisah ribuan. */
export function parseNumericInput(raw: string): number {
  const cleaned = raw.trim().replace(',', '.');
  if (cleaned === '') return Number.NaN;
  return Number(cleaned);
}
