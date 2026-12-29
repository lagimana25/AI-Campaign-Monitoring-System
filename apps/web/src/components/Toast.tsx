import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';

type ToastTone = 'success' | 'error' | 'info';

interface ToastItem {
  id: number;
  tone: ToastTone;
  message: string;
}

interface ToastContextValue {
  notify: (tone: ToastTone, message: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast harus dipakai di dalam ToastProvider');
  return ctx;
}

const TONE_STYLES: Record<ToastTone, { wrapper: string; icon: ReactNode }> = {
  success: {
    wrapper: 'border-success-line bg-white text-ink',
    icon: <CheckCircle2 aria-hidden="true" className="size-[18px] shrink-0 text-success" />,
  },
  error: {
    wrapper: 'border-danger-line bg-white text-ink',
    icon: <AlertTriangle aria-hidden="true" className="size-[18px] shrink-0 text-danger" />,
  },
  info: {
    wrapper: 'border-info-line bg-white text-ink',
    icon: <Info aria-hidden="true" className="size-[18px] shrink-0 text-info" />,
  },
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const counter = useRef(0);
  const timers = useRef<Map<number, number>>(new Map());

  const dismiss = useCallback((id: number) => {
    const timer = timers.current.get(id);
    if (timer) {
      window.clearTimeout(timer);
      timers.current.delete(id);
    }
    setToasts((current) => current.filter((item) => item.id !== id));
  }, []);

  const notify = useCallback(
    (tone: ToastTone, message: string) => {
      counter.current += 1;
      const id = counter.current;
      setToasts((current) => [...current.slice(-3), { id, tone, message }]);
      const timer = window.setTimeout(() => dismiss(id), tone === 'error' ? 7000 : 4500);
      timers.current.set(id, timer);
    },
    [dismiss],
  );

  const value = useMemo(() => ({ notify }), [notify]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        className="pointer-events-none fixed inset-x-4 bottom-4 z-[80] flex flex-col items-end gap-2 sm:inset-x-auto sm:right-5 sm:top-5 sm:bottom-auto sm:w-[360px]"
        aria-live="polite"
        aria-atomic="false"
      >
        {toasts.map((toast) => (
          <div
            key={toast.id}
            role={toast.tone === 'error' ? 'alert' : 'status'}
            className={`toast-enter pointer-events-auto flex w-full items-start gap-2.5 rounded-2xl border bg-white/95 px-4 py-3.5 text-sm shadow-overlay backdrop-blur-md ${TONE_STYLES[toast.tone].wrapper}`}
          >
            <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg bg-surface-soft">
              {TONE_STYLES[toast.tone].icon}
            </span>
            <p className="min-w-0 flex-1 leading-snug break-words">{toast.message}</p>
            <button
              type="button"
              onClick={() => dismiss(toast.id)}
              className="-mr-1 -mt-1 grid size-7 shrink-0 place-items-center rounded-lg text-muted transition-colors hover:bg-neutral-soft hover:text-ink"
              aria-label="Tutup notifikasi"
            >
              <X aria-hidden="true" className="size-4" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
