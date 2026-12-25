import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  CalendarRange,
  CircleAlert,
  Layers,
  ListChecks,
  RotateCw,
  ServerCrash,
  Sparkles,
  WifiOff,
} from 'lucide-react';
import clsx from 'clsx';
import { api, errorMessage, isApiError } from '../lib/api';
import type { AnalysisPayload, AnalysisRunResponse } from '../lib/types';
import { formatNumber } from '../lib/format';
import { useMetaOptions } from '../lib/useMetaOptions';
import { PageHeader } from '../components/PageHeader';
import { ErrorState, InlineAlert, LoadingBlock } from '../components/States';
import { AnalysisResult } from '../components/AnalysisResult';
import { ModelInfoCard } from '../components/ModelInfoCard';
import { useToast } from '../components/Toast';

type Mode = 'selected' | 'all';

export default function AnalysisPage() {
  const [searchParams] = useSearchParams();
  const paramCampaign = searchParams.get('kampanye') ?? '';
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const meta = useMetaOptions();

  const [mode, setMode] = useState<Mode>('selected');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);
  const [result, setResult] = useState<AnalysisRunResponse | null>(null);
  const [runError, setRunError] = useState<unknown>(null);
  const lastPayload = useRef<AnalysisPayload | null>(null);
  const appliedParam = useRef<string>('');

  const campaigns = meta.data?.campaigns ?? [];
  const minDays = meta.data?.limits.min_analysis_days ?? 14;

  // Pra-pilih kampanye dari tautan ?kampanye=<id>
  useEffect(() => {
    if (!meta.data || !paramCampaign) return;
    if (appliedParam.current === paramCampaign) return;
    if (!meta.data.campaigns.some((campaign) => campaign.id === paramCampaign)) return;
    appliedParam.current = paramCampaign;
    setMode('selected');
    setSelectedIds([paramCampaign]);
  }, [meta.data, paramCampaign]);

  const eligibleAll = useMemo(
    () => campaigns.filter((campaign) => campaign.data_days >= minDays).length,
    [campaigns, minDays],
  );

  const selectionValid = mode !== 'selected' || selectedIds.length > 0;

  const mutation = useMutation({
    mutationFn: (payload: AnalysisPayload) => api.runAnalysis(payload),
    onSuccess: (response) => {
      setResult(response);
      setRunError(null);
      notify('success', response.message);
      queryClient.invalidateQueries();
    },
    onError: (error) => {
      setRunError(error);
      setResult(null);
      if (!(isApiError(error) && error.code === 'ai_unavailable')) {
        notify('error', errorMessage(error, 'Analisis gagal dijalankan.'));
      }
    },
  });

  const toggleCampaign = (id: string) => {
    setSelectedIds((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
    setValidationError(null);
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    setValidationError(null);
    if (mode === 'selected' && selectedIds.length === 0) {
      setValidationError('Pilih minimal satu kampanye untuk dianalisis, atau gunakan opsi "Semua kampanye".');
      return;
    }
    if (dateFrom && dateTo && dateFrom > dateTo) {
      setValidationError('Tanggal akhir rentang tidak boleh sebelum tanggal awal.');
      return;
    }
    const payload: AnalysisPayload = {
      all_campaigns: mode === 'all',
      campaign_ids: mode === 'selected' ? selectedIds : [],
      date_from: dateFrom || undefined,
      date_to: dateTo || undefined,
    };
    lastPayload.current = payload;
    mutation.mutate(payload);
  };

  const retry = () => {
    if (lastPayload.current) mutation.mutate(lastPayload.current);
  };

  const aiUnavailable = isApiError(runError) && runError.code === 'ai_unavailable';
  const errorFields = isApiError(runError) ? Object.values(runError.fields) : [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Analisis AI"
        description="Deteksi anomali performa kampanye menggunakan model Isolation Forest. Pilih kampanye dan rentang tanggal, lalu tinjau alasan serta saran untuk setiap anomali."
      />

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px] xl:items-start">
        <div className="min-w-0 space-y-5">
          <form onSubmit={handleSubmit} noValidate className="card overflow-hidden">
            <div className="border-b border-line bg-[linear-gradient(135deg,#f6f3ff_0%,#ffffff_62%)] px-4 py-4 sm:px-5">
              <div className="flex items-start gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent text-white shadow-[0_6px_16px_-6px_rgb(114_87_232/0.75)]">
                  <Sparkles aria-hidden="true" className="size-5" />
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-ink">Jalankan Analisis Baru</h2>
                    <span className="badge badge-accent">Isolation Forest</span>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-muted">
                    Minimal {minDays} hari data dalam rentang yang dipilih. Hasil analisis sebelumnya pada rentang yang sama
                    akan diganti dengan hasil terbaru.
                  </p>
                </div>
              </div>
            </div>

            <div className="p-4 sm:p-5">
              {meta.isLoading && !meta.data && <LoadingBlock label="Memuat daftar kampanye…" />}

              {meta.isError && !meta.data && (
                <div className="mt-4">
                  <ErrorState title="Daftar kampanye gagal dimuat" message={errorMessage(meta.error)} onRetry={() => meta.refetch()} />
                </div>
              )}

              {meta.data && campaigns.length === 0 && (
                <div className="mt-4">
                  <InlineAlert tone="warn">
                    Belum ada kampanye yang dapat dianalisis. Minta Admin menambahkan kampanye terlebih dahulu.
                  </InlineAlert>
                </div>
              )}

              {meta.data && campaigns.length > 0 && (
                <>
                  <fieldset className="mt-5 first:mt-0">
                    <legend className="label">Cakupan analisis</legend>
                    <div className="grid gap-2.5 sm:grid-cols-2">
                      <ModeOption
                        active={mode === 'selected'}
                        onClick={() => setMode('selected')}
                        icon={<ListChecks aria-hidden="true" className="size-[18px]" />}
                        title="Kampanye terpilih"
                        description="Pilih satu atau beberapa kampanye tertentu."
                      />
                      <ModeOption
                        active={mode === 'all'}
                        onClick={() => setMode('all')}
                        icon={<Layers aria-hidden="true" className="size-[18px]" />}
                        title="Semua kampanye"
                        description={`${formatNumber(campaigns.length)} kampanye · ${formatNumber(eligibleAll)} siap dianalisis`}
                      />
                    </div>
                  </fieldset>

                  {mode === 'selected' ? (
                    <div className="mt-4">
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs text-muted">
                          <span className="font-semibold text-ink-soft">{selectedIds.length}</span> dari {campaigns.length}{' '}
                          kampanye dipilih
                        </p>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => setSelectedIds(campaigns.map((campaign) => campaign.id))}
                          >
                            Pilih semua
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => setSelectedIds([])}
                            disabled={selectedIds.length === 0}
                          >
                            Kosongkan
                          </button>
                        </div>
                      </div>
                      <ul className="max-h-[300px] divide-y divide-line overflow-y-auto rounded-xl border border-line bg-white">
                        {campaigns.map((campaign) => {
                          const checked = selectedIds.includes(campaign.id);
                          const enough = campaign.data_days >= minDays;
                          return (
                            <li key={campaign.id}>
                              <label
                                className={clsx(
                                  'flex cursor-pointer items-start gap-3 px-3.5 py-3 transition-colors hover:bg-surface-soft',
                                  checked && 'bg-accent-soft/40',
                                )}
                              >
                                <input
                                  type="checkbox"
                                  className="checkbox mt-0.5"
                                  checked={checked}
                                  onChange={() => toggleCampaign(campaign.id)}
                                />
                                <span className="min-w-0 flex-1">
                                  <span className="block truncate text-sm font-semibold text-ink">{campaign.name}</span>
                                  <span className="mt-0.5 block truncate text-xs text-muted">
                                    {campaign.client_name} · {campaign.channel}
                                  </span>
                                </span>
                                <span
                                  className={clsx(
                                    'badge shrink-0',
                                    enough ? 'badge-success' : 'badge-warn',
                                  )}
                                >
                                  {formatNumber(campaign.data_days)} hari
                                </span>
                              </label>
                            </li>
                          );
                        })}
                      </ul>
                      {selectedIds.some((id) => (campaigns.find((c) => c.id === id)?.data_days ?? minDays) < minDays) && (
                        <p className="mt-2 text-[11.5px] leading-relaxed text-muted">
                          Kampanye dengan label kuning memiliki data kurang dari {minDays} hari. Kampanye tersebut tetap dapat
                          dipilih dan akan dilaporkan sebagai <span className="font-semibold text-ink-soft">Data Belum Cukup</span>{' '}
                          tanpa menghentikan analisis kampanye lain.
                        </p>
                      )}
                    </div>
                  ) : (
                    <div className="mt-4 rounded-xl border border-info-line bg-info-soft px-3.5 py-3 text-xs leading-relaxed text-info-ink">
                      Seluruh {formatNumber(campaigns.length)} kampanye akan diproses. {formatNumber(eligibleAll)} kampanye memiliki
                      minimal {minDays} hari data; sisanya ({formatNumber(campaigns.length - eligibleAll)}) dilaporkan sebagai Data
                      Belum Cukup.
                    </div>
                  )}

                  <div className="mt-5 border-t border-line pt-4">
                    <p className="label flex items-center gap-1.5">
                      <CalendarRange aria-hidden="true" className="size-4 text-muted" />
                      Rentang tanggal <span className="font-normal text-muted">(opsional)</span>
                    </p>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label htmlFor="analysis-from" className="mb-1 block text-[11.5px] text-muted">
                          Dari tanggal
                        </label>
                        <input
                          id="analysis-from"
                          type="date"
                          className="input"
                          value={dateFrom}
                          onChange={(event) => {
                            setDateFrom(event.target.value);
                            setValidationError(null);
                          }}
                        />
                      </div>
                      <div>
                        <label htmlFor="analysis-to" className="mb-1 block text-[11.5px] text-muted">
                          Sampai tanggal
                        </label>
                        <input
                          id="analysis-to"
                          type="date"
                          className="input"
                          value={dateTo}
                          min={dateFrom || undefined}
                          onChange={(event) => {
                            setDateTo(event.target.value);
                            setValidationError(null);
                          }}
                        />
                      </div>
                    </div>
                    <p className="mt-2 text-[11.5px] leading-relaxed text-muted">
                      Kosongkan kedua tanggal untuk menganalisis seluruh data kampanye. Bila diisi, rentang harus memuat data
                      minimal {minDays} hari agar kampanye dapat dianalisis.
                    </p>
                  </div>

                  {validationError && (
                    <InlineAlert tone="danger" className="mt-4">
                      {validationError}
                    </InlineAlert>
                  )}

                  <div className="mt-5 flex flex-col-reverse gap-3 border-t border-line pt-4 sm:flex-row sm:items-center sm:justify-between">
                    <p className="text-xs text-muted">
                      {mode === 'all'
                        ? `${formatNumber(campaigns.length)} kampanye akan diproses`
                        : `${formatNumber(selectedIds.length)} kampanye dipilih`}
                      {dateFrom || dateTo ? ' · dengan filter rentang tanggal' : ''}
                    </p>
                    <button
                      type="submit"
                      className="btn btn-primary sm:min-w-[210px]"
                      disabled={mutation.isPending || !selectionValid}
                    >
                      {mutation.isPending ? (
                        <>
                          <RotateCw aria-hidden="true" className="size-4 animate-spin" />
                          Menganalisis…
                        </>
                      ) : (
                        <>
                          <Sparkles aria-hidden="true" className="size-4" />
                          {result ? 'Jalankan Ulang Analisis' : 'Jalankan Analisis AI'}
                        </>
                      )}
                    </button>
                  </div>
                </>
              )}
            </div>
          </form>

          {mutation.isPending && (
            <div className="card">
              <LoadingBlock label="Menjalankan Isolation Forest pada data kampanye…" />
            </div>
          )}

          {!mutation.isPending && runError !== null && (
            aiUnavailable ? (
              <section className="card border-danger-line p-5" role="alert">
                <div className="flex items-start gap-3">
                  <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-danger-soft text-danger">
                    <ServerCrash aria-hidden="true" className="size-5" />
                  </span>
                  <div className="min-w-0">
                    <h2 className="text-base font-semibold text-ink">Mesin AI tidak dapat dijalankan</h2>
                    <p className="mt-1 text-sm leading-relaxed text-ink-soft">{errorMessage(runError)}</p>
                    <p className="mt-2 text-xs leading-relaxed text-muted">
                      Analisis Isolation Forest berjalan di Web Worker browser ini. Muat ulang halaman bila masalah
                      berlanjut. Tidak ada data yang diubah.
                    </p>
                  </div>
                </div>
                <div className="mt-4 flex flex-col gap-2 rounded-xl border border-line bg-surface-soft px-3.5 py-3 text-xs leading-relaxed text-ink-soft sm:flex-row sm:items-center sm:justify-between">
                  <span className="inline-flex items-start gap-2">
                    <WifiOff aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted" />
                    Fitur lain tetap dapat digunakan: Dashboard, Kampanye, Input Performa, dan Laporan.
                  </span>
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  <button type="button" className="btn btn-primary" onClick={retry} disabled={mutation.isPending}>
                    <RotateCw aria-hidden="true" className="size-4" />
                    Coba lagi
                  </button>
                  <Link to="/" className="btn btn-secondary">
                    Buka Dashboard
                  </Link>
                </div>
              </section>
            ) : (
              <div className="card p-4 sm:p-5" role="alert">
                <div className="flex items-start gap-3">
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-danger-soft text-danger">
                    <CircleAlert aria-hidden="true" className="size-5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <h2 className="text-[15px] font-semibold text-ink">Analisis gagal dijalankan</h2>
                    <p className="mt-1 text-sm leading-relaxed text-ink-soft">{errorMessage(runError)}</p>
                    {errorFields.length > 0 && (
                      <ul className="mt-2 list-disc space-y-0.5 pl-5 text-xs text-danger">
                        {errorFields.map((item) => (
                          <li key={item}>{item}</li>
                        ))}
                      </ul>
                    )}
                    <div className="mt-3.5 flex flex-wrap gap-2">
                      <button type="button" className="btn btn-primary btn-sm" onClick={retry} disabled={mutation.isPending}>
                        <RotateCw aria-hidden="true" className="size-4" />
                        Coba lagi
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )
          )}

          {!mutation.isPending && result && <AnalysisResult result={result} />}
        </div>

        <aside className="min-w-0 xl:sticky xl:top-24">
          <ModelInfoCard />
        </aside>
      </div>
    </div>
  );
}

function ModeOption({
  active,
  onClick,
  icon,
  title,
  description,
}: {
  active: boolean;
  onClick: () => void;
  icon: ReactNode;
  title: string;
  description: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={clsx(
        'flex items-start gap-3 rounded-xl border px-3.5 py-3 text-left transition-all duration-150',
        active
          ? 'border-accent bg-accent-soft/70 ring-1 ring-accent/70'
          : 'border-line bg-white hover:border-line-strong hover:bg-surface-soft',
      )}
    >
      <span className={clsx('mt-0.5 shrink-0', active ? 'text-accent' : 'text-muted')}>{icon}</span>
      <span className="min-w-0">
        <span className={clsx('block text-sm font-semibold', active ? 'text-accent-ink' : 'text-ink')}>{title}</span>
        <span className="mt-0.5 block text-xs leading-relaxed text-muted">{description}</span>
      </span>
    </button>
  );
}
