import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Bell, CheckCircle2, RotateCw } from 'lucide-react';
import { api, errorMessage } from '../lib/api';
import { formatDate, formatNumber } from '../lib/format';
import { SeverityBadge } from './Badge';

/**
 * Lonceng notifikasi di topbar: menampilkan anomali terbuka hasil analisis AI
 * dari endpoint dashboard yang sudah tersedia (bukan data dekoratif).
 */
export function NotificationsMenu() {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const location = useLocation();

  // Tutup popover saat berpindah halaman.
  useEffect(() => {
    setOpen(false);
  }, [location.pathname, location.search]);

  const query = useQuery({
    queryKey: ['notifications', 'open-anomalies'],
    queryFn: () => api.dashboard({}),
    staleTime: 30_000,
  });

  const alerts = query.data?.alerts;
  const total = alerts?.total ?? 0;
  const items = alerts?.items ?? [];

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node;
      if (rootRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      setOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((current) => !current)}
        className="btn btn-ghost btn-icon relative shrink-0 text-muted hover:text-accent-ink"
        aria-label={total > 0 ? `Notifikasi: ${formatNumber(total)} anomali terbuka` : 'Notifikasi: tidak ada anomali terbuka'}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls="notification-panel"
        title="Notifikasi anomali"
      >
        <Bell aria-hidden="true" className="size-[18px]" />
        {total > 0 && (
          <span
            aria-hidden="true"
            className="absolute right-0.5 top-0.5 grid h-[17px] min-w-[17px] place-items-center rounded-full bg-danger px-1 text-[9.5px] font-bold leading-none text-white ring-2 ring-white"
          >
            {total > 9 ? '9+' : total}
          </span>
        )}
        {total === 0 && query.data && (
          <span
            aria-hidden="true"
            className="absolute right-1 top-1 size-2 rounded-full bg-success ring-2 ring-white"
          />
        )}
      </button>

      {open && createPortal(
        <div
          ref={panelRef}
          id="notification-panel"
          role="dialog"
          aria-label="Daftar notifikasi anomali terbuka"
          className="dialog-enter fixed right-3 top-[74px] z-[60] w-[min(360px,calc(100vw-1.5rem))] origin-top-right overflow-hidden rounded-2xl border border-line bg-white shadow-overlay sm:right-6"
        >
          <div className="flex items-center justify-between gap-3 border-b border-line bg-surface-soft px-4 py-3">
            <div className="min-w-0">
              <p className="text-[13px] font-semibold text-ink">Notifikasi Anomali</p>
              <p className="mt-0.5 text-[11.5px] text-muted">
                {query.isLoading && !query.data
                  ? 'Memuat anomali terbuka…'
                  : total > 0
                    ? `${formatNumber(total)} anomali terbuka perlu ditindaklanjuti`
                    : 'Tidak ada anomali terbuka saat ini'}
              </p>
            </div>
            <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
              <Bell aria-hidden="true" className="size-4" />
            </span>
          </div>

          {query.isLoading && !query.data && (
            <div className="space-y-2.5 p-4" aria-hidden="true">
              {[0, 1, 2].map((index) => (
                <div key={index} className="skeleton h-14 w-full" />
              ))}
            </div>
          )}

          {query.isError && !query.data && (
            <div className="px-4 py-4 text-xs leading-relaxed text-danger-ink">
              <p>{errorMessage(query.error, 'Notifikasi anomali gagal dimuat.')}</p>
              <button
                type="button"
                onClick={() => query.refetch()}
                className="btn btn-secondary btn-sm mt-2.5"
              >
                <RotateCw aria-hidden="true" className="size-3.5" />
                Coba lagi
              </button>
            </div>
          )}

          {query.data && items.length === 0 && (
            <div className="flex flex-col items-center px-5 py-7 text-center">
              <span className="grid size-10 place-items-center rounded-2xl border border-success-line bg-success-soft text-success">
                <CheckCircle2 aria-hidden="true" className="size-[18px]" />
              </span>
              <p className="mt-2.5 text-[13px] font-semibold text-ink">Semua aman</p>
              <p className="mt-1 max-w-[240px] text-[11.5px] leading-relaxed text-muted">
                Tidak ada anomali yang belum selesai ditindaklanjuti.
              </p>
            </div>
          )}

          {query.data && items.length > 0 && (
            <ul className="max-h-[320px] divide-y divide-line overflow-y-auto">
              {items.slice(0, 5).map((item) => (
                <li key={item.id}>
                  <Link
                    to={`/kampanye/${item.campaign_id}?anomali=${item.id}`}
                    onClick={() => setOpen(false)}
                    className="block px-4 py-3 transition-colors hover:bg-accent-soft/40"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <SeverityBadge severity={item.severity} label={item.severity_label} />
                      <span className="num text-[11px] text-muted">{formatDate(item.date)}</span>
                    </div>
                    <p className="mt-1.5 truncate text-[13px] font-semibold text-ink">{item.campaign_name}</p>
                    <p className="mt-0.5 line-clamp-2 text-[11.5px] leading-relaxed text-muted">{item.reason}</p>
                  </Link>
                </li>
              ))}
            </ul>
          )}

          <div className="border-t border-line bg-surface-soft px-4 py-2.5">
            <Link
              to="/"
              onClick={() => setOpen(false)}
              className="text-[12px] font-semibold text-accent transition-colors hover:text-accent-hover"
            >
              Buka Dashboard untuk detail lengkap
            </Link>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
