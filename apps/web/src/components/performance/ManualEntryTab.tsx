import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, CheckCircle2, ClipboardPen, Save, TriangleAlert } from 'lucide-react';
import { api, errorMessage, isApiError } from '../../lib/api';
import type { MetaCampaign, PerformancePayload } from '../../lib/types';
import { addDaysISO, formatNumber, formatPercent, formatCurrency, parseNumericInput, todayISO } from '../../lib/format';
import { MonitoringBadge } from '../Badge';
import { InlineAlert } from '../States';
import { ConfirmDialog } from '../ConfirmDialog';
import { useToast } from '../Toast';

interface FormState {
  campaign_id: string;
  date: string;
  cost: string;
  impressions: string;
  clicks: string;
  conversions: string;
}

const FIELD_KEYS = ['campaign_id', 'date', 'cost', 'impressions', 'clicks', 'conversions'] as const;

function derivedMetrics(form: FormState) {
  const read = (value: string): number | null => {
    if (value.trim() === '') return null;
    const parsed = parseNumericInput(value);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
  };
  const cost = read(form.cost);
  const impressions = read(form.impressions);
  const clicks = read(form.clicks);
  const conversions = read(form.conversions);
  return {
    ctr: clicks !== null && impressions !== null && impressions > 0 ? clicks / impressions : null,
    cpc: cost !== null && clicks !== null && clicks > 0 ? cost / clicks : null,
    cpa: cost !== null && conversions !== null && conversions > 0 ? cost / conversions : null,
    cvr: conversions !== null && clicks !== null && clicks > 0 ? conversions / clicks : null,
  };
}

function validate(form: FormState): { errors: Record<string, string>; payload: PerformancePayload | null } {
  const errors: Record<string, string> = {};
  if (!form.campaign_id) errors.campaign_id = 'Pilih kampanye terlebih dahulu.';
  if (!form.date) errors.date = 'Tanggal wajib diisi.';

  const cost = parseNumericInput(form.cost);
  if (form.cost.trim() === '' || !Number.isFinite(cost)) errors.cost = 'Biaya wajib berupa angka.';
  else if (cost < 0) errors.cost = 'Biaya tidak boleh negatif.';

  const readCount = (key: 'impressions' | 'clicks' | 'conversions', label: string): number => {
    const raw = form[key].trim();
    const value = parseNumericInput(raw);
    if (raw === '' || !Number.isFinite(value)) {
      errors[key] = `${label} wajib berupa angka.`;
      return Number.NaN;
    }
    if (!Number.isInteger(value)) {
      errors[key] = `${label} harus berupa bilangan bulat.`;
      return Number.NaN;
    }
    if (value < 0) {
      errors[key] = `${label} tidak boleh negatif.`;
      return Number.NaN;
    }
    return value;
  };

  const impressions = readCount('impressions', 'Impresi');
  const clicks = readCount('clicks', 'Klik');
  const conversions = readCount('conversions', 'Konversi');
  if (!errors.clicks && !errors.impressions && clicks > impressions) {
    errors.clicks = 'Jumlah klik tidak boleh melebihi impresi.';
  }

  if (Object.keys(errors).length > 0) return { errors, payload: null };
  return {
    errors,
    payload: {
      campaign_id: form.campaign_id,
      date: form.date,
      cost,
      impressions,
      clicks,
      conversions,
      overwrite: false,
    },
  };
}

export function ManualEntryTab({
  campaigns,
  initialCampaignId,
}: {
  campaigns: MetaCampaign[];
  initialCampaignId?: string;
}) {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const [form, setForm] = useState<FormState>({
    campaign_id: initialCampaignId && campaigns.some((c) => c.id === initialCampaignId) ? initialCampaignId : '',
    date: todayISO(),
    cost: '',
    impressions: '',
    clicks: '',
    conversions: '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [overwriteInfo, setOverwriteInfo] = useState<{ message: string; payload: PerformancePayload } | null>(null);
  const [lastSaved, setLastSaved] = useState<{ message: string; nextDate: string; campaignName: string; overwritten: boolean } | null>(null);

  useEffect(() => {
    if (initialCampaignId && campaigns.some((c) => c.id === initialCampaignId)) {
      setForm((current) => ({ ...current, campaign_id: initialCampaignId }));
    }
  }, [initialCampaignId, campaigns]);

  const preview = useMemo(() => derivedMetrics(form), [form]);
  const selectedCampaign = campaigns.find((campaign) => campaign.id === form.campaign_id) ?? null;

  const mutation = useMutation({
    mutationFn: (payload: PerformancePayload) => api.createPerformance(payload),
    onSuccess: (response, payload) => {
      const campaignName = campaigns.find((c) => c.id === payload.campaign_id)?.name ?? 'Kampanye';
      notify('success', response.message);
      setOverwriteInfo(null);
      setFormError(null);
      setErrors({});
      const nextDate = addDaysISO(payload.date, 1);
      setLastSaved({
        message: response.message,
        nextDate,
        campaignName,
        overwritten: response.overwritten,
      });
      setForm((current) => ({
        ...current,
        date: nextDate,
        cost: '',
        impressions: '',
        clicks: '',
        conversions: '',
      }));
      queryClient.invalidateQueries();
    },
    onError: (error, payload) => {
      if (isApiError(error)) {
        if (error.code === 'duplicate_record') {
          setOverwriteInfo({ message: error.message, payload: { ...payload, overwrite: true } });
          return;
        }
        const known: Record<string, string> = {};
        let general: string | null = null;
        for (const [key, value] of Object.entries(error.fields)) {
          if ((FIELD_KEYS as readonly string[]).includes(key)) known[key] = value;
          else general = value;
        }
        setErrors(known);
        setFormError(general ?? (Object.keys(known).length === 0 ? error.message : null));
        setOverwriteInfo(null);
        return;
      }
      setFormError(errorMessage(error));
    },
  });

  const update = (key: keyof FormState, value: string) => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => {
      if (!current[key]) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
    setFormError(null);
    setLastSaved(null);
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    setLastSaved(null);
    const result = validate(form);
    if (!result.payload) {
      setErrors(result.errors);
      setFormError(null);
      return;
    }
    setErrors({});
    setFormError(null);
    mutation.mutate(result.payload);
  };

  const inputError = (key: string) => errors[key];

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] xl:items-start">
      <form onSubmit={handleSubmit} noValidate className="card p-4 sm:p-5">
        <div className="flex items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
            <ClipboardPen aria-hidden="true" className="size-5" />
          </span>
          <div>
            <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-ink">Form Input Performa Harian</h2>
            <p className="mt-0.5 text-xs leading-relaxed text-muted">
              Satu baris mewakili performa satu kampanye pada satu tanggal. Semua angka tidak boleh negatif dan jumlah
              klik tidak boleh melebihi impresi.
            </p>
          </div>
        </div>

        <div className="mt-5 space-y-4">
          {formError && <InlineAlert tone="danger">{formError}</InlineAlert>}

          {lastSaved && (
            <InlineAlert tone="success" title="Data performa tersimpan">
              {lastSaved.message} Tanggal berikutnya ({lastSaved.nextDate}) sudah disiapkan untuk input selanjutnya.
            </InlineAlert>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label htmlFor="manual-campaign" className="label">
                Kampanye
              </label>
              <select
                id="manual-campaign"
                className="select"
                value={form.campaign_id}
                onChange={(event) => update('campaign_id', event.target.value)}
                aria-invalid={Boolean(inputError('campaign_id'))}
                disabled={mutation.isPending}
              >
                <option value="">— Pilih kampanye —</option>
                {campaigns.map((campaign) => (
                  <option key={campaign.id} value={campaign.id}>
                    {campaign.name} — {campaign.client_name} ({campaign.channel})
                  </option>
                ))}
              </select>
              {inputError('campaign_id') && <p className="field-error">{inputError('campaign_id')}</p>}
            </div>

            <div>
              <label htmlFor="manual-date" className="label">
                Tanggal
              </label>
              <input
                id="manual-date"
                type="date"
                className="input"
                value={form.date}
                onChange={(event) => update('date', event.target.value)}
                aria-invalid={Boolean(inputError('date'))}
                disabled={mutation.isPending}
              />
              {inputError('date') && <p className="field-error">{inputError('date')}</p>}
            </div>

            <div>
              <label htmlFor="manual-cost" className="label">
                Biaya (Rp)
              </label>
              <input
                id="manual-cost"
                type="number"
                inputMode="decimal"
                min={0}
                step="any"
                className="input num"
                placeholder="Contoh: 5400000"
                value={form.cost}
                onChange={(event) => update('cost', event.target.value)}
                aria-invalid={Boolean(inputError('cost'))}
                disabled={mutation.isPending}
              />
              {inputError('cost') && <p className="field-error">{inputError('cost')}</p>}
            </div>

            <div>
              <label htmlFor="manual-impressions" className="label">
                Impresi
              </label>
              <input
                id="manual-impressions"
                type="number"
                inputMode="numeric"
                min={0}
                step={1}
                className="input num"
                placeholder="Contoh: 88000"
                value={form.impressions}
                onChange={(event) => update('impressions', event.target.value)}
                aria-invalid={Boolean(inputError('impressions'))}
                disabled={mutation.isPending}
              />
              {inputError('impressions') && <p className="field-error">{inputError('impressions')}</p>}
            </div>

            <div>
              <label htmlFor="manual-clicks" className="label">
                Klik
              </label>
              <input
                id="manual-clicks"
                type="number"
                inputMode="numeric"
                min={0}
                step={1}
                className="input num"
                placeholder="Contoh: 1760"
                value={form.clicks}
                onChange={(event) => update('clicks', event.target.value)}
                aria-invalid={Boolean(inputError('clicks'))}
                disabled={mutation.isPending}
              />
              {inputError('clicks') && <p className="field-error">{inputError('clicks')}</p>}
            </div>

            <div>
              <label htmlFor="manual-conversions" className="label">
                Konversi
              </label>
              <input
                id="manual-conversions"
                type="number"
                inputMode="numeric"
                min={0}
                step={1}
                className="input num"
                placeholder="Contoh: 67"
                value={form.conversions}
                onChange={(event) => update('conversions', event.target.value)}
                aria-invalid={Boolean(inputError('conversions'))}
                disabled={mutation.isPending}
              />
              {inputError('conversions') && <p className="field-error">{inputError('conversions')}</p>}
            </div>
            <div className="hidden sm:block" aria-hidden="true" />
          </div>

          <div className="rounded-2xl border border-line bg-surface-soft p-4">
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
              Pratinjau metrik turunan (otomatis)
            </p>
            <dl className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <DerivedTile label="CTR" value={preview.ctr === null ? '—' : formatPercent(preview.ctr, 2)} hint="Klik ÷ impresi" />
              <DerivedTile label="CPC" value={preview.cpc === null ? '—' : formatCurrency(preview.cpc)} hint="Biaya ÷ klik" />
              <DerivedTile label="CPA" value={preview.cpa === null ? '—' : formatCurrency(preview.cpa)} hint="Biaya ÷ konversi" />
              <DerivedTile label="Conv. Rate" value={preview.cvr === null ? '—' : formatPercent(preview.cvr, 2)} hint="Konversi ÷ klik" />
            </dl>
          </div>

          <div className="flex flex-col-reverse gap-2 border-t border-line pt-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-muted">
              {selectedCampaign ? (
                <>
                  {selectedCampaign.name} · {selectedCampaign.data_days} hari data tersimpan
                </>
              ) : (
                'Pilih kampanye untuk mulai mengisi data.'
              )}
            </p>
            <button type="submit" className="btn btn-primary sm:min-w-[190px]" disabled={mutation.isPending}>
              <Save aria-hidden="true" className="size-4" />
              {mutation.isPending ? 'Menyimpan…' : 'Simpan Data Performa'}
            </button>
          </div>
        </div>
      </form>

      <aside className="space-y-4">
        {selectedCampaign && (
          <div className="card relative overflow-hidden p-4 sm:p-5">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-[linear-gradient(135deg,#f3efff_0%,#ffffff_72%)]"
            />
            <div className="relative">
              <p className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-muted">Kampanye terpilih</p>
              <h3 className="mt-1.5 text-[15px] font-semibold leading-snug tracking-[-0.01em] text-ink">
                {selectedCampaign.name}
              </h3>
              <p className="mt-0.5 text-xs text-muted">
                {selectedCampaign.client_name} · {selectedCampaign.channel}
              </p>
              <dl className="mt-4 grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-xl border border-line bg-white px-3 py-2.5">
                  <dt className="text-muted">Hari data</dt>
                  <dd className="num mt-0.5 text-base font-bold text-ink">{formatNumber(selectedCampaign.data_days)}</dd>
                </div>
                <div className="rounded-xl border border-line bg-white px-3 py-2.5">
                  <dt className="text-muted">Status monitoring</dt>
                  <dd className="mt-1">
                    <MonitoringBadge
                      status={selectedCampaign.monitoring_status}
                      label={selectedCampaign.monitoring_status_label}
                    />
                  </dd>
                </div>
              </dl>
            </div>
          </div>
        )}

        <div className="card p-4 sm:p-5">
          <p className="flex items-center gap-2 text-[13px] font-semibold text-ink">
            <CalendarDays aria-hidden="true" className="size-4 text-accent" />
            Aturan input manual
          </p>
          <ul className="mt-2.5 space-y-2 text-xs leading-relaxed text-ink-soft">
            <li className="flex gap-2">
              <CheckCircle2 aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-success" />
              Satu tanggal hanya boleh memiliki satu baris per kampanye.
            </li>
            <li className="flex gap-2">
              <CheckCircle2 aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-success" />
              Bila data untuk tanggal tersebut sudah ada, sistem meminta konfirmasi untuk menimpa.
            </li>
            <li className="flex gap-2">
              <TriangleAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-warn" />
              Data yang ditimpa akan menghapus hasil analisis AI sebelumnya untuk tanggal tersebut, sehingga perlu analisis ulang.
            </li>
            <li className="flex gap-2">
              <CheckCircle2 aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-success" />
              Analisis AI membutuhkan minimal 14 hari data dalam rentang yang dipilih.
            </li>
          </ul>
        </div>
      </aside>

      <ConfirmDialog
        open={Boolean(overwriteInfo)}
        title="Data untuk tanggal ini sudah ada"
        description="Konfirmasi untuk menimpa data performa yang sudah tersimpan."
        confirmLabel={mutation.isPending ? 'Menimpa…' : 'Timpa Data'}
        cancelLabel="Batal"
        tone="danger"
        loading={mutation.isPending}
        error={formError}
        onClose={() => {
          if (!mutation.isPending) {
            setOverwriteInfo(null);
          }
        }}
        onConfirm={() => {
          if (overwriteInfo) mutation.mutate(overwriteInfo.payload);
        }}
      >
        {overwriteInfo && (
          <>
            <p>{overwriteInfo.message}</p>
            <div className="rounded-xl border border-line bg-surface-soft px-3.5 py-3 text-xs">
              <p className="text-muted">Data baru yang akan disimpan</p>
              <p className="mt-1 font-semibold text-ink">
                {selectedCampaign?.name ?? 'Kampanye'} · {overwriteInfo.payload.date}
              </p>
              <p className="num mt-1 text-ink-soft">
                Biaya {formatCurrency(overwriteInfo.payload.cost)} · Impresi {formatNumber(overwriteInfo.payload.impressions)} · Klik{' '}
                {formatNumber(overwriteInfo.payload.clicks)} · Konversi {formatNumber(overwriteInfo.payload.conversions)}
              </p>
            </div>
            <InlineAlert tone="warn">
              Hasil deteksi AI sebelumnya untuk baris ini akan dihapus. Jalankan analisis ulang setelah data ditimpa.
            </InlineAlert>
          </>
        )}
      </ConfirmDialog>
    </div>
  );
}

function DerivedTile({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="rounded-xl border border-line bg-white px-3.5 py-3">
      <dt className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-muted">{label}</dt>
      <dd className="num mt-1 text-[15px] font-bold text-ink">{value}</dd>
      <dd className="mt-0.5 text-[11px] text-muted">{hint}</dd>
    </div>
  );
}
