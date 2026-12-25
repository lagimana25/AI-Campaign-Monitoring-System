import { useMemo, useRef, useState, type DragEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileUp,
  RefreshCw,
  Trash2,
  TriangleAlert,
  Upload,
} from 'lucide-react';
import clsx from 'clsx';
import { api, errorMessage, isApiError } from '../../lib/api';
import type { CsvCommitResponse, CsvPreviewResponse, MetaCampaign } from '../../lib/types';
import { formatCurrency, formatFileSize, formatNumber } from '../../lib/format';
import { Badge } from '../Badge';
import { ConfirmDialog } from '../ConfirmDialog';
import { EmptyState, InlineAlert } from '../States';
import { useToast } from '../Toast';

const MAX_BYTES = 2 * 1024 * 1024;

export function CsvImportTab({ campaigns }: { campaigns: MetaCampaign[] }) {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [sampleCampaignId, setSampleCampaignId] = useState(campaigns[0]?.id ?? '');
  const [file, setFile] = useState<File | null>(null);
  const [overwrite, setOverwrite] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [preview, setPreview] = useState<CsvPreviewResponse | null>(null);
  const [commitResult, setCommitResult] = useState<CsvCommitResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errorFields, setErrorFields] = useState<string[]>([]);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [onlyInvalid, setOnlyInvalid] = useState(false);

  const rows = useMemo(() => {
    if (!preview) return [];
    return onlyInvalid ? preview.rows.filter((row) => !row.valid) : preview.rows;
  }, [preview, onlyInvalid]);

  const clearMessages = () => {
    setError(null);
    setErrorFields([]);
  };

  const acceptFile = (candidate: File | null | undefined) => {
    clearMessages();
    setPreview(null);
    setCommitResult(null);
    if (!candidate) return;
    if (candidate.size > MAX_BYTES) {
      setFile(null);
      setError(`Ukuran file "${candidate.name}" (${formatFileSize(candidate.size)}) melebihi batas 2 MB. Pecah file menjadi beberapa bagian.`);
      return;
    }
    if (candidate.size === 0) {
      setFile(null);
      setError('File yang dipilih kosong. Pilih file CSV yang berisi data performa.');
      return;
    }
    setFile(candidate);
  };

  const handleError = (err: unknown, fallback: string) => {
    setError(errorMessage(err, fallback));
    if (isApiError(err)) {
      setErrorFields(Object.values(err.fields));
    } else {
      setErrorFields([]);
    }
  };

  const previewMutation = useMutation({
    mutationFn: () => {
      if (!file) throw new Error('Pilih file CSV terlebih dahulu.');
      return api.previewCsv(file, overwrite);
    },
    onMutate: () => {
      clearMessages();
      setCommitResult(null);
    },
    onSuccess: (response) => {
      setPreview(response);
      setOnlyInvalid(false);
    },
    onError: (err) => {
      setPreview(null);
      handleError(err, 'Pratinjau CSV gagal diproses.');
    },
  });

  const commitMutation = useMutation({
    mutationFn: () => {
      if (!file) throw new Error('Pilih file CSV terlebih dahulu.');
      return api.commitCsv(file, overwrite);
    },
    onMutate: () => {
      clearMessages();
    },
    onSuccess: (response) => {
      setConfirmOpen(false);
      setPreview(null);
      setCommitResult(response);
      setFile(null);
      setOverwrite(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
      notify('success', response.message);
      queryClient.invalidateQueries();
    },
    onError: (err) => {
      setConfirmOpen(false);
      handleError(err, 'Impor CSV gagal disimpan.');
      notify('error', errorMessage(err, 'Impor CSV gagal disimpan.'));
    },
  });

  const sampleMutation = useMutation({
    mutationFn: () => {
      if (!sampleCampaignId) throw new Error('Pilih kampanye untuk contoh CSV.');
      return api.downloadSampleCsv(sampleCampaignId);
    },
    onSuccess: (filename) => notify('success', `Contoh CSV diunduh: ${filename}`),
    onError: (err) => notify('error', errorMessage(err, 'Gagal mengunduh contoh CSV.')),
  });

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragActive(false);
    acceptFile(event.dataTransfer.files?.[0]);
  };

  const summary = preview?.summary;

  return (
    <div className="space-y-5">
      {/* Panduan & contoh */}
      <section className="card p-4 sm:p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-2xl">
            <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-ink">Impor Data Performa dari CSV</h2>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              File CSV wajib memiliki header <code className="rounded bg-neutral-soft px-1 py-0.5 font-mono text-[11px] text-ink-soft">campaign_id</code>,{' '}
              <code className="rounded bg-neutral-soft px-1 py-0.5 font-mono text-[11px] text-ink-soft">date</code> (YYYY-MM-DD),{' '}
              <code className="rounded bg-neutral-soft px-1 py-0.5 font-mono text-[11px] text-ink-soft">cost</code>,{' '}
              <code className="rounded bg-neutral-soft px-1 py-0.5 font-mono text-[11px] text-ink-soft">impressions</code>,{' '}
              <code className="rounded bg-neutral-soft px-1 py-0.5 font-mono text-[11px] text-ink-soft">clicks</code>, dan{' '}
              <code className="rounded bg-neutral-soft px-1 py-0.5 font-mono text-[11px] text-ink-soft">conversions</code>. Encoding UTF-8,
              maksimal 2 MB atau 5.000 baris data.
            </p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
            <div>
              <label htmlFor="csv-sample-campaign" className="label">
                Kampanye untuk file contoh
              </label>
              <select
                id="csv-sample-campaign"
                className="select sm:w-[260px]"
                value={sampleCampaignId}
                onChange={(event) => setSampleCampaignId(event.target.value)}
                disabled={campaigns.length === 0}
              >
                {campaigns.length === 0 && <option value="">Belum ada kampanye</option>}
                {campaigns.map((campaign) => (
                  <option key={campaign.id} value={campaign.id}>
                    {campaign.name} — {campaign.client_name}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              className="btn btn-secondary shrink-0"
              onClick={() => sampleMutation.mutate()}
              disabled={!sampleCampaignId || sampleMutation.isPending}
            >
              <Download aria-hidden="true" className="size-4" />
              {sampleMutation.isPending ? 'Mengunduh…' : 'Unduh Contoh CSV'}
            </button>
          </div>
        </div>
        <p className="mt-3 text-[11.5px] leading-relaxed text-muted">
          File contoh berisi 4 baris valid dan 2 baris tidak valid (klik melebihi impresi dan biaya negatif) untuk mencoba
          alur pratinjau. File contoh memakai tanggal setelah data terakhir kampanye agar tidak menimpa data yang ada.
        </p>
      </section>

      {/* Unggah & pratinjau */}
      <section className="card p-4 sm:p-5">
        <div className="flex items-start gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-accent-soft text-accent">
            <FileUp aria-hidden="true" className="size-[18px]" />
          </span>
          <div>
            <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-ink">Pilih Berkas</h2>
            <p className="mt-0.5 text-xs text-muted">Unggah file CSV yang berisi data performa harian kampanye.</p>
          </div>
        </div>

        <div
          className={clsx('dropzone mt-3 flex flex-col items-center px-5 py-8 text-center', dragActive && 'is-active')}
          onDragOver={(event) => {
            event.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={handleDrop}
        >
          <span className="grid size-12 place-items-center rounded-2xl bg-accent-soft text-accent">
            <FileUp aria-hidden="true" className="size-6" />
          </span>
          <p className="mt-3 text-sm font-semibold text-ink">
            {file ? 'File siap dipratinjau' : 'Tarik dan lepas file CSV di sini'}
          </p>
          <p className="mt-1 text-xs text-muted">atau pilih file dari komputer Anda (maks. 2 MB)</p>
          <input
            ref={fileInputRef}
            id="csv-file"
            type="file"
            accept=".csv,text/csv"
            className="sr-only"
            onChange={(event) => acceptFile(event.target.files?.[0])}
          />
          <label htmlFor="csv-file" className="btn btn-secondary btn-sm mt-4 cursor-pointer">
            <Upload aria-hidden="true" className="size-4" />
            {file ? 'Ganti File' : 'Pilih File CSV'}
          </label>
        </div>

        {file && (
          <div className="mt-3 flex flex-wrap items-center gap-3 rounded-xl border border-line bg-surface-soft px-3.5 py-3">
            <FileSpreadsheet aria-hidden="true" className="size-5 shrink-0 text-accent" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-ink">{file.name}</p>
              <p className="text-[11.5px] text-muted">
                {formatFileSize(file.size)} · {file.type || 'text/csv'}
              </p>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-icon"
              onClick={() => {
                setFile(null);
                setPreview(null);
                setCommitResult(null);
                clearMessages();
                if (fileInputRef.current) fileInputRef.current.value = '';
              }}
              aria-label="Hapus file yang dipilih"
              title="Hapus file"
              disabled={previewMutation.isPending || commitMutation.isPending}
            >
              <Trash2 aria-hidden="true" className="size-4" />
            </button>
          </div>
        )}

        <div className="mt-4 flex flex-col gap-3 border-t border-line pt-4 sm:flex-row sm:items-center sm:justify-between">
          <label className="flex cursor-pointer items-start gap-2.5 text-sm text-ink-soft">
            <input
              type="checkbox"
              className="checkbox mt-0.5"
              checked={overwrite}
              onChange={(event) => {
                setOverwrite(event.target.checked);
                setPreview(null);
                setCommitResult(null);
                clearMessages();
              }}
              disabled={previewMutation.isPending || commitMutation.isPending}
            />
            <span>
              <span className="font-semibold text-ink">Timpa data yang sudah ada</span>
              <span className="block text-xs text-muted">
                Untuk kampanye dan tanggal yang sama, data lama diganti dan hasil deteksinya dihapus. Tanpa opsi ini, baris
                duplikat dianggap tidak valid.
              </span>
            </span>
          </label>
          <button
            type="button"
            className="btn btn-primary shrink-0"
            onClick={() => previewMutation.mutate()}
            disabled={!file || previewMutation.isPending || commitMutation.isPending}
          >
            {previewMutation.isPending ? (
              <>
                <RefreshCw aria-hidden="true" className="size-4 animate-spin" />
                Memvalidasi…
              </>
            ) : (
              <>
                <CheckCircle2 aria-hidden="true" className="size-4" />
                Pratinjau Validasi
              </>
            )}
          </button>
        </div>

        {error && (
          <InlineAlert tone="danger" title="Impor CSV tidak dapat diproses" className="mt-4">
            <p>{error}</p>
            {errorFields.length > 0 && (
              <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-xs">
                {errorFields.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            )}
          </InlineAlert>
        )}
      </section>

      {/* Hasil commit */}
      {commitResult && (
        <section className="card border-success-line p-4 sm:p-5" aria-live="polite">
          <div className="flex items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-success-soft text-success">
              <CheckCircle2 aria-hidden="true" className="size-5" />
            </span>
            <div className="min-w-0">
              <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-ink">Impor selesai</h2>
              <p className="mt-0.5 text-sm leading-relaxed text-ink-soft">{commitResult.message}</p>
            </div>
          </div>
          <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <ResultTile label="Baris baru" value={formatNumber(commitResult.summary.inserted)} />
            <ResultTile label="Baris ditimpa" value={formatNumber(commitResult.summary.overwritten)} />
            <ResultTile label="Total tersimpan" value={formatNumber(commitResult.summary.saved)} tone="success" />
            <ResultTile label="Baris dilewati" value={formatNumber(commitResult.summary.skipped_invalid)} tone={commitResult.summary.skipped_invalid > 0 ? 'warn' : 'default'} />
          </dl>
          {commitResult.invalid_rows.length > 0 && (
            <div className="mt-4 rounded-xl border border-warn-line bg-warn-soft px-3.5 py-3">
              <p className="text-xs font-semibold uppercase tracking-[0.06em] text-warn-ink">Baris tidak valid yang dilewati</p>
              <ul className="mt-2 space-y-1 text-xs leading-relaxed text-warn-ink">
                {commitResult.invalid_rows.slice(0, 8).map((row) => (
                  <li key={`${row.row_number}-${row.date ?? 'x'}`}>
                    Baris {row.row_number}
                    {row.campaign_name ? ` (${row.campaign_name}${row.date ? `, ${row.date}` : ''})` : ''}: {row.errors.join(' ')}
                  </li>
                ))}
                {commitResult.invalid_rows.length > 8 && <li>… dan {commitResult.invalid_rows.length - 8} baris lainnya.</li>}
              </ul>
            </div>
          )}
          <p className="mt-3 text-xs text-muted">
            Data yang tersimpan belum dianalisis. Jalankan Analisis AI agar anomali pada data baru dapat terdeteksi.
          </p>
        </section>
      )}

      {/* Pratinjau */}
      {preview && summary && (
        <section className="card overflow-hidden">
          <div className="flex flex-col gap-3 border-b border-line px-4 py-4 sm:px-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-ink">Pratinjau Validasi</h2>
                <p className="mt-0.5 text-xs text-muted">{preview.message} Belum ada data yang disimpan.</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={summary.valid_rows === 0 || commitMutation.isPending}
                  onClick={() => {
                    if (summary.will_overwrite > 0 || overwrite) setConfirmOpen(true);
                    else commitMutation.mutate();
                  }}
                >
                  <Upload aria-hidden="true" className="size-4" />
                  {commitMutation.isPending ? 'Menyimpan…' : `Simpan ${formatNumber(summary.valid_rows)} Baris Valid`}
                </button>
              </div>
            </div>

            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <ResultTile label="Total baris" value={formatNumber(summary.total_rows)} />
              <ResultTile label="Baris valid" value={formatNumber(summary.valid_rows)} tone="success" />
              <ResultTile label="Baris tidak valid" value={formatNumber(summary.invalid_rows)} tone={summary.invalid_rows > 0 ? 'danger' : 'default'} />
              <ResultTile
                label="Akan ditimpa"
                value={formatNumber(summary.will_overwrite)}
                tone={summary.will_overwrite > 0 ? 'warn' : 'default'}
              />
            </dl>

            {summary.invalid_rows > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warn-line bg-warn-soft px-3.5 py-2.5 text-xs text-warn-ink">
                <span>
                  {formatNumber(summary.invalid_rows)} baris tidak valid akan dilewati saat impor. Perbaiki baris tersebut
                  bila ingin menyimpan seluruh data.
                </span>
                <label className="inline-flex cursor-pointer items-center gap-2 font-semibold">
                  <input
                    type="checkbox"
                    className="checkbox"
                    checked={onlyInvalid}
                    onChange={(event) => setOnlyInvalid(event.target.checked)}
                  />
                  Hanya tampilkan baris tidak valid
                </label>
              </div>
            )}
          </div>

          <div className="table-scroll max-h-[520px]">
            <table className="data min-w-[1060px]">
              <thead>
                <tr>
                  <th className="right">Baris</th>
                  <th>Kampanye</th>
                  <th>Tanggal</th>
                  <th className="right">Biaya</th>
                  <th className="right">Impresi</th>
                  <th className="right">Klik</th>
                  <th className="right">Konversi</th>
                  <th>Status</th>
                  <th>Keterangan</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={9}>
                      <EmptyState compact icon={TriangleAlert} title="Tidak ada baris untuk ditampilkan" />
                    </td>
                  </tr>
                ) : (
                  rows.map((row) => (
                    <tr key={row.row_number} className={row.valid ? undefined : 'bg-danger-soft/40'}>
                      <td className="right num-cell text-muted">{row.row_number}</td>
                      <td>
                        {row.campaign_name ? (
                          <>
                            <p className="font-semibold text-ink">{row.campaign_name}</p>
                            <p className="max-w-[180px] truncate font-mono text-[10.5px] text-muted" title={row.campaign_id ?? ''}>
                              {row.campaign_id}
                            </p>
                          </>
                        ) : (
                          <span className="font-mono text-[11px] break-all text-danger">{row.campaign_id || '(kosong)'}</span>
                        )}
                      </td>
                      <td className="num text-xs whitespace-nowrap">{row.date ?? '—'}</td>
                      <td className="right num-cell">{row.cost === null ? '—' : formatCurrency(row.cost)}</td>
                      <td className="right num-cell">{row.impressions === null ? '—' : formatNumber(row.impressions)}</td>
                      <td className="right num-cell">{row.clicks === null ? '—' : formatNumber(row.clicks)}</td>
                      <td className="right num-cell">{row.conversions === null ? '—' : formatNumber(row.conversions)}</td>
                      <td>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {row.valid ? (
                            <Badge tone="success">Valid</Badge>
                          ) : (
                            <Badge tone="danger">Tidak valid</Badge>
                          )}
                          {row.valid && row.will_overwrite && <Badge tone="warn" dot={false}>Timpa</Badge>}
                        </div>
                      </td>
                      <td className="max-w-[320px]">
                        {row.valid ? (
                          <span className="text-xs text-muted">
                            {row.will_overwrite ? 'Akan menimpa data lama pada tanggal ini.' : 'Siap disimpan.'}
                          </span>
                        ) : (
                          <ul className="list-disc space-y-0.5 pl-4 text-xs leading-relaxed text-danger marker:text-danger">
                            {row.errors.map((message, index) => (
                              <li key={index}>{message}</li>
                            ))}
                          </ul>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <ConfirmDialog
        open={confirmOpen}
        title="Simpan hasil impor CSV?"
        confirmLabel={commitMutation.isPending ? 'Menyimpan…' : `Simpan ${formatNumber(summary?.valid_rows ?? 0)} Baris`}
        loading={commitMutation.isPending}
        tone={(summary?.will_overwrite ?? 0) > 0 ? 'danger' : 'primary'}
        onClose={() => setConfirmOpen(false)}
        onConfirm={() => commitMutation.mutate()}
      >
        {summary && (
          <>
            <p>
              Sebanyak <span className="font-semibold text-ink">{formatNumber(summary.valid_rows)} baris valid</span> akan
              disimpan ke penyimpanan lokal aplikasi
              {summary.will_overwrite > 0 && (
                <>
                  , termasuk <span className="font-semibold text-ink">{formatNumber(summary.will_overwrite)} baris yang menimpa data lama</span>
                </>
              )}
              . {summary.invalid_rows > 0 && `${formatNumber(summary.invalid_rows)} baris tidak valid akan dilewati.`}
            </p>
            {summary.will_overwrite > 0 && (
              <InlineAlert tone="warn">
                Data lama pada kampanye dan tanggal yang sama akan diganti. Hasil deteksi AI untuk baris yang ditimpa ikut
                dihapus sehingga perlu analisis ulang.
              </InlineAlert>
            )}
            <p className="text-xs text-muted">Tindakan ini tidak dapat dibatalkan dari aplikasi.</p>
          </>
        )}
      </ConfirmDialog>
    </div>
  );
}

function ResultTile({ label, value, tone = 'default' }: { label: string; value: string; tone?: 'default' | 'success' | 'danger' | 'warn' }) {
  const tones: Record<string, string> = {
    default: 'border-line bg-surface-soft text-ink',
    success: 'border-success-line bg-success-soft/70 text-success-ink',
    danger: 'border-danger-line bg-danger-soft/60 text-danger',
    warn: 'border-warn-line bg-warn-soft/70 text-warn-ink',
  };
  return (
    <div className={`rounded-xl border px-3.5 py-2.5 ${tones[tone]}`}>
      <dt className="text-[10.5px] font-semibold uppercase tracking-[0.06em] opacity-75">{label}</dt>
      <dd className="num mt-0.5 text-lg font-bold">{value}</dd>
    </div>
  );
}
