import { useRef, useState, type ChangeEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  DatabaseBackup,
  Download,
  FileJson,
  HardDrive,
  RotateCcw,
  ShieldCheck,
  TriangleAlert,
  Upload,
} from 'lucide-react';
import { api, errorMessage } from '../lib/api';
import { formatFileSize } from '../lib/format';
import { useAuth } from '../auth/AuthProvider';
import { Badge } from './Badge';
import { ConfirmDialog } from './ConfirmDialog';
import { InlineAlert, Spinner } from './States';
import { useToast } from './Toast';

const MAX_BACKUP_BYTES = 10 * 1024 * 1024;

interface RestoreFile {
  name: string;
  size: number;
  content: string;
}

/**
 * Kartu khusus Admin di Dashboard: unduh cadangan JSON, pulihkan cadangan,
 * dan reset data demo. Seluruh data aplikasi berada di LocalStorage browser.
 */
export function BackupRestoreCard() {
  const queryClient = useQueryClient();
  const { logout } = useAuth();
  const { notify } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [restoreFile, setRestoreFile] = useState<RestoreFile | null>(null);
  const [confirmRestoreOpen, setConfirmRestoreOpen] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [resetError, setResetError] = useState<string | null>(null);

  const clearRestoreState = () => {
    setConfirmRestoreOpen(false);
    setRestoreFile(null);
    setRestoreError(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const closeRestore = () => {
    if (restoreMutation.isPending) return;
    clearRestoreState();
  };

  const finishRequiresRelogin = async (message: string) => {
    notify('info', message);
    await logout();
    queryClient.clear();
  };

  const downloadMutation = useMutation({
    mutationFn: () => api.downloadBackup(),
    onSuccess: (filename) => {
      setFileError(null);
      notify('success', `Cadangan berhasil diunduh: ${filename}`);
    },
    onError: (error) => {
      notify('error', errorMessage(error, 'Gagal mengunduh cadangan. Silakan coba lagi.'));
    },
  });

  const restoreMutation = useMutation({
    mutationFn: (content: string) => api.importBackup(content),
    onMutate: () => {
      setRestoreError(null);
    },
    onSuccess: async (result) => {
      clearRestoreState();
      setFileError(null);
      if (result.requires_relogin) {
        await finishRequiresRelogin(result.message);
        return;
      }
      notify('success', result.message);
      await queryClient.invalidateQueries();
    },
    onError: (error) => {
      setRestoreError(errorMessage(error, 'Cadangan gagal dipulihkan. Periksa kembali berkas cadangan.'));
    },
  });

  const resetMutation = useMutation({
    mutationFn: () => api.resetDemoData(),
    onMutate: () => {
      setResetError(null);
    },
    onSuccess: async (result) => {
      setConfirmResetOpen(false);
      setResetError(null);
      setFileError(null);
      if (result.requires_relogin) {
        await finishRequiresRelogin(result.message);
        return;
      }
      notify('success', result.message);
      await queryClient.invalidateQueries();
    },
    onError: (error) => {
      setResetError(errorMessage(error, 'Data demo gagal dikembalikan. Silakan coba lagi.'));
    },
  });

  const busy = downloadMutation.isPending || restoreMutation.isPending || resetMutation.isPending;

  const openFilePicker = () => {
    if (busy) return;
    setFileError(null);
    fileInputRef.current?.click();
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    setFileError(null);
    if (!file) return;

    if (file.size === 0) {
      input.value = '';
      setFileError('Berkas cadangan kosong. Pilih berkas JSON hasil unduhan cadangan.');
      return;
    }
    if (file.size > MAX_BACKUP_BYTES) {
      input.value = '';
      setFileError(
        `Ukuran berkas "${file.name}" (${formatFileSize(file.size)}) melebihi batas 10 MB.`,
      );
      return;
    }

    try {
      const content = await file.text();
      setRestoreError(null);
      setRestoreFile({ name: file.name, size: file.size, content });
      setConfirmRestoreOpen(true);
    } catch {
      setFileError('Berkas cadangan tidak dapat dibaca. Pastikan berkas tidak rusak lalu coba lagi.');
    } finally {
      input.value = '';
    }
  };

  const closeReset = () => {
    if (resetMutation.isPending) return;
    setConfirmResetOpen(false);
    setResetError(null);
  };

  return (
    <>
      <section className="card overflow-hidden" aria-label="Cadangan dan reset data">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line bg-[linear-gradient(180deg,#ffffff_0%,#f9fafb_100%)] px-4 py-4 sm:px-5">
          <div className="flex min-w-0 items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
              <DatabaseBackup aria-hidden="true" className="size-[18px]" />
            </span>
            <div className="min-w-0">
              <p className="eyebrow text-[10px]">Data Management</p>
              <h2 className="mt-0.5 text-[15px] font-semibold tracking-[-0.01em] text-ink">Cadangan &amp; Reset Data</h2>
              <p className="mt-0.5 max-w-3xl text-xs leading-relaxed text-muted">
                Seluruh data aplikasi tersimpan di penyimpanan lokal browser ini (LocalStorage). Unduh cadangan
                rutin sebelum mengubah data penting, pulihkan cadangan yang pernah diekspor, atau kembalikan data
                ke kondisi demo awal.
              </p>
            </div>
          </div>
          <Badge tone="accent" dot={false} className="shrink-0">
            <ShieldCheck aria-hidden="true" className="size-3.5" />
            Khusus Admin
          </Badge>
        </div>

        <div className="grid gap-3 p-4 sm:p-5 lg:grid-cols-3">
          <div className="flex min-w-0 flex-col rounded-2xl border border-line bg-surface-soft p-4 transition-colors hover:border-accent-line">
            <div className="flex items-start gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-line bg-white text-ink-soft">
                <Download aria-hidden="true" className="size-[18px]" />
              </span>
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-ink">Unduh Cadangan</h3>
                <p className="mt-0.5 text-xs leading-relaxed text-muted">
                  Simpan seluruh data pengguna, kampanye, performa, hasil deteksi, dan tindak lanjut ke berkas
                  JSON.
                </p>
              </div>
            </div>
            <div className="mt-auto pt-4">
              <button
                type="button"
                className="btn btn-secondary btn-sm w-full"
                onClick={() => downloadMutation.mutate()}
                disabled={busy}
              >
                {downloadMutation.isPending ? <Spinner /> : <Download aria-hidden="true" className="size-3.5" />}
                {downloadMutation.isPending ? 'Mengunduh…' : 'Unduh Cadangan'}
              </button>
            </div>
          </div>

          <div className="flex min-w-0 flex-col rounded-2xl border border-line bg-surface-soft p-4 transition-colors hover:border-accent-line">
            <div className="flex items-start gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-line bg-white text-ink-soft">
                <Upload aria-hidden="true" className="size-[18px]" />
              </span>
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-ink">Pulihkan Cadangan</h3>
                <p className="mt-0.5 text-xs leading-relaxed text-muted">
                  Ganti seluruh data aktif dengan isi berkas cadangan JSON yang pernah diunduh dari aplikasi ini.
                </p>
              </div>
            </div>
            <div className="mt-auto pt-4">
              <input
                ref={fileInputRef}
                id="backup-restore-file"
                type="file"
                accept=".json,application/json"
                className="sr-only"
                aria-label="Pilih berkas cadangan JSON"
                onChange={(event) => void handleFileChange(event)}
              />
              <button
                type="button"
                className="btn btn-secondary btn-sm w-full"
                onClick={openFilePicker}
                disabled={busy}
              >
                {restoreMutation.isPending ? <Spinner /> : <FileJson aria-hidden="true" className="size-3.5" />}
                {restoreMutation.isPending ? 'Memulihkan…' : 'Pilih Berkas Cadangan'}
              </button>
            </div>
          </div>

          <div className="flex min-w-0 flex-col rounded-2xl border border-line bg-surface-soft p-4 transition-colors hover:border-danger-line">
            <div className="flex items-start gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-line bg-white text-danger">
                <RotateCcw aria-hidden="true" className="size-[18px]" />
              </span>
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-ink">Reset ke Data Demo</h3>
                <p className="mt-0.5 text-xs leading-relaxed text-muted">
                  Hapus semua perubahan dan kembalikan aplikasi ke data contoh awal (10 kampanye, 455 baris
                  performa, 4 akun demo).
                </p>
              </div>
            </div>
            <div className="mt-auto pt-4">
              <button
                type="button"
                className="btn btn-secondary btn-sm w-full !text-danger"
                onClick={() => {
                  setResetError(null);
                  setConfirmResetOpen(true);
                }}
                disabled={busy}
              >
                {resetMutation.isPending ? <Spinner /> : <RotateCcw aria-hidden="true" className="size-3.5" />}
                {resetMutation.isPending ? 'Mereset…' : 'Reset Data Demo'}
              </button>
            </div>
          </div>
        </div>

        <div className="flex items-start gap-2 border-t border-line px-4 py-3 text-[11.5px] leading-relaxed text-muted sm:px-5">
          <HardDrive aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          <p>
            Berkas cadangan memuat data akun beserta kata sandi yang sudah di-hash. Simpan berkas di tempat aman
            dan jangan bagikan kepada orang lain.
          </p>
        </div>

        {fileError && (
          <div className="px-4 pb-4 sm:px-5">
            <InlineAlert tone="danger">{fileError}</InlineAlert>
          </div>
        )}
      </section>

      <ConfirmDialog
        open={confirmRestoreOpen}
        title="Pulihkan Data dari Cadangan?"
        description="Tindakan ini akan mengganti seluruh data yang sedang aktif."
        confirmLabel={restoreMutation.isPending ? 'Memulihkan…' : 'Pulihkan Data'}
        cancelLabel="Batal"
        tone="danger"
        loading={restoreMutation.isPending}
        error={restoreError}
        onConfirm={() => {
          if (!restoreFile || restoreMutation.isPending) return;
          restoreMutation.mutate(restoreFile.content);
        }}
        onClose={closeRestore}
      >
        {restoreFile && (
          <div className="flex items-start gap-2.5 rounded-xl border border-line bg-surface-soft px-3.5 py-3 text-xs">
            <FileJson aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-accent" />
            <div className="min-w-0">
              <p className="break-all font-semibold text-ink">{restoreFile.name}</p>
              <p className="mt-0.5 text-muted">Ukuran {formatFileSize(restoreFile.size)} · berkas JSON</p>
            </div>
          </div>
        )}
        <p>
          Seluruh data saat ini—akun pengguna, kampanye, data performa, hasil analisis AI, tindak lanjut, dan
          catatan—akan diganti dengan isi cadangan. Perubahan yang belum dicadangkan akan hilang dan tindakan ini
          tidak dapat dibatalkan.
        </p>
        <div className="flex items-start gap-2 rounded-xl border border-warn-line bg-warn-soft px-3.5 py-3 text-xs leading-relaxed text-warn-ink">
          <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warn" />
          <p>
            Jika akun Admin yang sedang Anda gunakan tidak ada atau bukan Admin di data cadangan, Anda akan keluar
            dan diminta masuk kembali.
          </p>
        </div>
      </ConfirmDialog>

      <ConfirmDialog
        open={confirmResetOpen}
        title="Reset ke Data Demo?"
        description="Seluruh perubahan pada data lokal akan dihapus."
        confirmLabel={resetMutation.isPending ? 'Mereset…' : 'Reset Data Demo'}
        cancelLabel="Batal"
        tone="danger"
        loading={resetMutation.isPending}
        error={resetError}
        onConfirm={() => {
          if (resetMutation.isPending) return;
          resetMutation.mutate();
        }}
        onClose={closeReset}
      >
        <p>
          Data pengguna, kampanye, data performa, hasil analisis AI, status tindak lanjut, dan catatan yang ada di
          browser ini akan diganti dengan data contoh awal. Tindakan ini tidak dapat dibatalkan.
        </p>
        <div className="flex items-start gap-2 rounded-xl border border-warn-line bg-warn-soft px-3.5 py-3 text-xs leading-relaxed text-warn-ink">
          <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warn" />
          <p>
            Data demo awal berisi 4 akun demo (termasuk Admin dan Marketing Staff), 10 kampanye, 455 baris
            performa, dan 455 hasil deteksi. Unduh cadangan terlebih dahulu bila ingin menyimpan data saat ini.
          </p>
        </div>
      </ConfirmDialog>
    </>
  );
}
