import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Eye, Lightbulb, Save, ShieldCheck, UserRound } from 'lucide-react';
import clsx from 'clsx';
import { api, errorMessage } from '../lib/api';
import type { Detection, FollowUpStatus } from '../lib/types';
import { formatDateTime, formatNumber } from '../lib/format';
import { FOLLOW_UP_LABELS, FOLLOW_UP_OPTIONS } from '../lib/labels';
import { FollowUpBadge, SeverityBadge } from './Badge';
import { InlineAlert } from './States';
import { useToast } from './Toast';

export function AnomalyCard({
  anomaly,
  canEdit,
  highlight = false,
}: {
  anomaly: Detection;
  canEdit: boolean;
  highlight?: boolean;
}) {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const initialStatus = anomaly.follow_up_status;
  const initialNote = anomaly.follow_up_note ?? '';

  const [status, setStatus] = useState<FollowUpStatus>(initialStatus);
  const [note, setNote] = useState(initialNote);
  const [error, setError] = useState<string | null>(null);

  // Sinkronkan form saat data dari server berubah (mis. setelah analisis ulang).
  useEffect(() => {
    setStatus(anomaly.follow_up_status);
    setNote(anomaly.follow_up_note ?? '');
    setError(null);
  }, [anomaly.id, anomaly.follow_up_status, anomaly.follow_up_note]);

  const mutation = useMutation({
    mutationFn: (payload: { follow_up_status: FollowUpStatus; follow_up_note: string | null }) =>
      api.updateFollowUp(anomaly.id, payload),
    onMutate: () => setError(null),
    onSuccess: (response) => {
      notify('success', response.message);
      queryClient.invalidateQueries();
    },
    onError: (err) => {
      const message = errorMessage(err, 'Gagal menyimpan tindak lanjut.');
      setError(message);
      notify('error', message);
    },
  });

  const dirty = status !== initialStatus || note.trim() !== initialNote.trim();
  const showEditor = canEdit;

  const handleSave = () => {
    if (!dirty || mutation.isPending) return;
    mutation.mutate({ follow_up_status: status, follow_up_note: note.trim() ? note.trim() : null });
  };

  return (
    <article
      id={`anomali-${anomaly.id}`}
      className={clsx(
        'card scroll-mt-24 p-4 transition-shadow sm:p-5',
        highlight && 'ring-2 ring-accent ring-offset-2 ring-offset-canvas',
      )}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <SeverityBadge severity={anomaly.severity} label={anomaly.severity_label} />
        <FollowUpBadge status={anomaly.follow_up_status} label={anomaly.follow_up_label} />
        <span className="num text-[13px] font-semibold text-ink">{formatDateOnly(anomaly.date)}</span>
        <span className="text-xs text-muted">
          Skor anomali <span className="num font-semibold text-ink-soft">{formatNumber(anomaly.anomaly_score, 4)}</span>
        </span>
        {!showEditor && (
          <span className="ml-auto inline-flex items-center gap-1 rounded-full border border-line bg-surface-soft px-2 py-0.5 text-[10.5px] font-semibold text-muted">
            <Eye aria-hidden="true" className="size-3" />
            Hanya lihat
          </span>
        )}
      </div>

      <div className="mt-3.5 grid gap-3 lg:grid-cols-2">
        <div className="min-w-0 rounded-xl border border-line bg-surface-soft px-3.5 py-3">
          <p className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-muted">Alasan anomali</p>
          <p className="mt-1.5 text-[13px] leading-relaxed text-ink">
            {anomaly.reason || 'Tidak ada penjelasan dari model.'}
          </p>
        </div>
        <div className="min-w-0 rounded-xl border border-accent-line bg-[linear-gradient(135deg,#f4f1ff_0%,#fbfaff_100%)] px-3.5 py-3">
          <p className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-accent-ink">
            <span className="grid size-5 place-items-center rounded-md bg-accent text-white">
              <Lightbulb aria-hidden="true" className="size-3" />
            </span>
            Saran tindak lanjut
          </p>
          <p className="mt-1.5 text-[13px] leading-relaxed text-ink">
            {anomaly.recommendation || 'Belum ada saran.'}
          </p>
        </div>
      </div>

      {showEditor ? (
        <div className="mt-4 border-t border-line pt-4">
          <div className="grid gap-3 lg:grid-cols-[200px_minmax(0,1fr)_auto] lg:items-end">
            <div>
              <label htmlFor={`status-${anomaly.id}`} className="label">
                Status tindak lanjut
              </label>
              <select
                id={`status-${anomaly.id}`}
                className="select"
                value={status}
                onChange={(event) => setStatus(event.target.value as FollowUpStatus)}
                disabled={mutation.isPending}
              >
                {FOLLOW_UP_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="min-w-0">
              <div className="flex items-baseline justify-between gap-2">
                <label htmlFor={`note-${anomaly.id}`} className="label">
                  Catatan tindak lanjut <span className="font-normal text-muted">(opsional)</span>
                </label>
                <span className="mb-1.5 text-[11px] text-muted">{note.length}/1000</span>
              </div>
              <textarea
                id={`note-${anomaly.id}`}
                className="textarea"
                style={{ minHeight: 42 }}
                rows={1}
                maxLength={1000}
                placeholder="Tuliskan tindakan yang sudah atau akan dilakukan…"
                value={note}
                onChange={(event) => setNote(event.target.value)}
                disabled={mutation.isPending}
              />
            </div>
            <button
              type="button"
              className="btn btn-primary lg:mb-[1px]"
              onClick={handleSave}
              disabled={!dirty || mutation.isPending}
            >
              <Save aria-hidden="true" className="size-4" />
              {mutation.isPending ? 'Menyimpan…' : 'Simpan Tindak Lanjut'}
            </button>
          </div>
          {error && (
            <InlineAlert tone="danger" className="mt-3">
              {error}
            </InlineAlert>
          )}
        </div>
      ) : (
        <div className="mt-4 border-t border-line pt-3.5">
          <div className="flex flex-col gap-1.5 text-sm sm:flex-row sm:items-start sm:justify-between sm:gap-6">
            <div className="min-w-0">
              <p className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-muted">Catatan tindak lanjut</p>
              <p className="mt-1 leading-relaxed text-ink-soft">
                {anomaly.follow_up_note || <span className="text-muted">Belum ada catatan dari Marketing Staff.</span>}
              </p>
            </div>
            <p className="shrink-0 text-xs text-muted sm:text-right">
              Status: <span className="font-semibold text-ink-soft">{FOLLOW_UP_LABELS[anomaly.follow_up_status]}</span>
            </p>
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-muted">
            Tindak lanjut dikelola Marketing Staff; Admin hanya memantau status dan catatan.
          </p>
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] text-muted">
        <span className="inline-flex items-center gap-1.5">
          <UserRound aria-hidden="true" className="size-3.5" />
          Dianalisis {formatDateTime(anomaly.analyzed_at)}
          {anomaly.analyzed_by_name ? ` oleh ${anomaly.analyzed_by_name}` : ''}
        </span>
        {!showEditor && anomaly.follow_up_status === 'done' && (
          <span className="inline-flex items-center gap-1.5 text-success">
            <ShieldCheck aria-hidden="true" className="size-3.5" />
            Tindak lanjut selesai
          </span>
        )}
      </div>
    </article>
  );
}

function formatDateOnly(iso: string): string {
  const [year, month, day] = iso.slice(0, 10).split('-');
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const monthLabel = months[Number(month) - 1] ?? month;
  return `${Number(day)} ${monthLabel} ${year}`;
}
