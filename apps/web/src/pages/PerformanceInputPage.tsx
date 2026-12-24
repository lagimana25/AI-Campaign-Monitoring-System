import type { ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { FileSpreadsheet, Keyboard, Upload } from 'lucide-react';
import clsx from 'clsx';
import { useMetaOptions } from '../lib/useMetaOptions';
import { PageHeader } from '../components/PageHeader';
import { ErrorState, LoadingBlock } from '../components/States';
import { errorMessage } from '../lib/api';
import { ManualEntryTab } from '../components/performance/ManualEntryTab';
import { CsvImportTab } from '../components/performance/CsvImportTab';

type TabKey = 'manual' | 'csv';

export default function PerformanceInputPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const tab: TabKey = searchParams.get('tab') === 'csv' ? 'csv' : 'manual';
  const campaignParam = searchParams.get('kampanye') ?? '';

  const meta = useMetaOptions();
  const campaigns = meta.data?.campaigns ?? [];

  const setTab = (next: TabKey) => {
    const params = new URLSearchParams(searchParams);
    if (next === 'manual') params.delete('tab');
    else params.set('tab', 'csv');
    setSearchParams(params, { replace: true });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Input Performa"
        description="Masukkan data performa harian kampanye secara manual atau impor sekaligus melalui file CSV. Data yang masuk akan dianalisis oleh model Isolation Forest."
        actions={
          campaignParam ? (
            <Link to={`/kampanye/${campaignParam}`} className="btn btn-secondary">
              Kembali ke Kampanye
            </Link>
          ) : undefined
        }
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          role="tablist"
          aria-label="Metode input performa"
          className="inline-flex w-full rounded-xl border border-line bg-white p-1 shadow-xs sm:w-auto"
        >
          <TabButton active={tab === 'manual'} onClick={() => setTab('manual')} icon={<Keyboard aria-hidden="true" className="size-4" />}>
            Input Manual
          </TabButton>
          <TabButton active={tab === 'csv'} onClick={() => setTab('csv')} icon={<FileSpreadsheet aria-hidden="true" className="size-4" />}>
            Impor CSV
          </TabButton>
        </div>
        <p className="text-xs text-muted">
          Ingin melihat data tersimpan?{' '}
          <Link to="/kampanye" className="font-semibold text-accent underline-offset-2 hover:underline">
            Buka detail kampanye
          </Link>
          .
        </p>
      </div>

      {meta.isLoading && !meta.data && (
        <div className="card">
          <LoadingBlock label="Memuat daftar kampanye…" />
        </div>
      )}

      {meta.isError && !meta.data && (
        <ErrorState
          title="Daftar kampanye gagal dimuat"
          message={errorMessage(meta.error)}
          onRetry={() => meta.refetch()}
        />
      )}

      {meta.data && campaigns.length === 0 && (
        <ErrorState
          title="Belum ada kampanye"
          message="Input performa membutuhkan kampanye. Minta Admin menambahkan kampanye terlebih dahulu melalui menu Kampanye."
          offline={false}
        />
      )}

      {meta.data && campaigns.length > 0 && (
        <>
          {campaignParam && tab === 'manual' && (
            <p className="flex items-start gap-2 rounded-xl border border-info-line bg-info-soft px-4 py-3 text-xs leading-relaxed text-info-ink">
              <Upload aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              Kampanye yang Anda buka dari halaman detail sudah dipilih otomatis. Anda tetap dapat menggantinya di formulir.
            </p>
          )}
          {tab === 'manual' ? (
            <ManualEntryTab campaigns={campaigns} initialCampaignId={campaignParam || undefined} />
          ) : (
            <CsvImportTab campaigns={campaigns} />
          )}
          <p className="text-xs leading-relaxed text-muted">
            Data yang diinput atau ditimpa belum memiliki hasil analisis. Jalankan{' '}
            <Link to="/analisis" className="font-semibold text-accent underline-offset-2 hover:underline">
              Analisis AI
            </Link>{' '}
            pada kampanye terkait (minimal {meta.data.limits.min_analysis_days} hari data) untuk memperbarui status monitoring.
          </p>
        </>
      )}
    </div>
  );
}

function TabButton({
  active,
  onClick,
  icon,
  children,
}: {
  active: boolean;
  onClick: () => void;
  icon: ReactNode;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={clsx(
        'inline-flex flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-lg px-4 py-2 text-sm font-semibold transition-all duration-150 sm:flex-none',
        active
          ? 'bg-accent text-white shadow-[0_4px_12px_-4px_rgb(114_87_232/0.55)]'
          : 'text-ink-soft hover:bg-neutral-soft hover:text-ink',
      )}
    >
      {icon}
      {children}
    </button>
  );
}
