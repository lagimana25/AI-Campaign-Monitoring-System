import type { ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Inbox, Info, Loader2, RotateCw, TriangleAlert, WifiOff, type LucideIcon } from 'lucide-react';

export function Spinner({ className = 'size-4' }: { className?: string }) {
  return <Loader2 aria-hidden="true" className={`animate-spin ${className}`} />;
}

export function FullPageLoader({ label = 'Memuat…' }: { label?: string }) {
  return (
    <div className="grid min-h-screen place-items-center bg-canvas px-6" role="status" aria-live="polite">
      <div className="flex flex-col items-center gap-3 text-center">
        <span className="grid size-11 place-items-center rounded-xl bg-accent text-white shadow-[0_8px_24px_-8px_rgb(114_87_232/0.8)]">
          <Loader2 aria-hidden="true" className="size-5 animate-spin" />
        </span>
        <p className="text-sm font-medium text-ink-soft">{label}</p>
      </div>
    </div>
  );
}

export function LoadingBlock({ label = 'Memuat data…' }: { label?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-20 text-center" role="status" aria-live="polite">
      <Loader2 aria-hidden="true" className="size-6 animate-spin text-accent" />
      <p className="text-sm text-muted">{label}</p>
    </div>
  );
}

export function InlineAlert({
  tone = 'danger',
  title,
  children,
  action,
  className = '',
}: {
  tone?: 'danger' | 'warn' | 'info' | 'success';
  title?: string;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  const styles: Record<string, string> = {
    danger: 'border-danger-line bg-danger-soft text-danger-ink',
    warn: 'border-warn-line bg-warn-soft text-warn-ink',
    info: 'border-info-line bg-info-soft text-info-ink',
    success: 'border-success-line bg-success-soft text-success-ink',
  };
  const icons: Record<string, ReactNode> = {
    danger: <AlertTriangle aria-hidden="true" className="size-[18px] shrink-0 text-danger" />,
    warn: <TriangleAlert aria-hidden="true" className="size-[18px] shrink-0 text-warn" />,
    info: <Info aria-hidden="true" className="size-[18px] shrink-0 text-info" />,
    success: <CheckCircle2 aria-hidden="true" className="size-[18px] shrink-0 text-success" />,
  };
  return (
    <div role={tone === 'danger' ? 'alert' : 'status'} className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm ${styles[tone]} ${className}`}>
      <span className="mt-0.5">{icons[tone]}</span>
      <div className="min-w-0 flex-1 leading-relaxed">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={title ? 'mt-0.5 opacity-95' : ''}>{children}</div>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function ErrorState({
  title = 'Gagal memuat data',
  message,
  onRetry,
  retryLabel = 'Coba lagi',
  secondaryAction,
  offline = false,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
  secondaryAction?: ReactNode;
  offline?: boolean;
}) {
  const Icon = offline ? WifiOff : AlertTriangle;
  return (
    <div className="card flex flex-col items-center px-6 py-12 text-center" role="alert">
      <span className="grid size-12 place-items-center rounded-2xl border border-danger-line bg-danger-soft text-danger">
        <Icon aria-hidden="true" className="size-6" />
      </span>
      <h2 className="mt-4 text-base font-semibold text-ink">{title}</h2>
      <p className="mt-1.5 max-w-md text-sm leading-relaxed text-muted">{message}</p>
      {(onRetry || secondaryAction) && (
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
          {onRetry && (
            <button type="button" onClick={onRetry} className="btn btn-primary">
              <RotateCw aria-hidden="true" className="size-4" />
              {retryLabel}
            </button>
          )}
          {secondaryAction}
        </div>
      )}
    </div>
  );
}

export function EmptyState({
  icon: Icon = Inbox,
  title,
  description,
  action,
  compact = false,
}: {
  icon?: LucideIcon;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  compact?: boolean;
}) {
  return (
    <div
      className={`flex flex-col items-center rounded-2xl border border-dashed border-line-strong bg-surface-soft text-center ${compact ? 'px-5 py-8' : 'px-6 py-12'}`}
    >
      <span className="grid size-11 place-items-center rounded-xl border border-line bg-white text-ink-soft shadow-xs">
        <Icon aria-hidden="true" className="size-5" />
      </span>
      <h3 className="mt-3 text-sm font-semibold text-ink">{title}</h3>
      {description && <p className="mt-1.5 max-w-md text-sm leading-relaxed text-muted">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
