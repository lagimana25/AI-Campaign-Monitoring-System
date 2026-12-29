import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Megaphone, Pencil, Plus, RotateCcw, Search, Trash2 } from 'lucide-react';
import { api, errorMessage } from '../lib/api';
import type { Campaign } from '../lib/types';
import { formatCurrency, formatDate, formatNumber } from '../lib/format';
import { useAuth } from '../auth/AuthProvider';
import { useMetaOptions } from '../lib/useMetaOptions';
import { PageHeader } from '../components/PageHeader';
import { CampaignStatusBadge, ChannelLabel, MonitoringBadge } from '../components/Badge';
import { EmptyState, ErrorState, InlineAlert, Spinner } from '../components/States';
import { CampaignFormModal } from '../components/CampaignFormModal';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { useToast } from '../components/Toast';
import { FALLBACK_CHANNELS } from '../lib/labels';

export default function CampaignsPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const queryClient = useQueryClient();
  const { notify } = useToast();

  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [channel, setChannel] = useState('all');
  const [status, setStatus] = useState('all');

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Campaign | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Campaign | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(searchInput.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const meta = useMetaOptions();
  const channels = meta.data?.channels ?? FALLBACK_CHANNELS;

  const params = {
    search: search || undefined,
    channel: channel === 'all' ? undefined : channel,
    status: status === 'all' ? undefined : status,
  };

  const query = useQuery({
    queryKey: ['campaigns', params],
    queryFn: () => api.campaigns(params),
    placeholderData: keepPreviousData,
  });

  const hasFilter = Boolean(search || channel !== 'all' || status !== 'all');

  const resetFilters = () => {
    setSearchInput('');
    setSearch('');
    setChannel('all');
    setStatus('all');
  };

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.deleteCampaign(id),
    onSuccess: (response) => {
      notify('success', response.message);
      queryClient.invalidateQueries();
      setDeleteTarget(null);
      setDeleteError(null);
    },
    onError: (error) => setDeleteError(errorMessage(error, 'Kampanye gagal dihapus.')),
  });

  const openCreate = () => {
    setEditing(null);
    setFormOpen(true);
  };

  const openEdit = (campaign: Campaign) => {
    setEditing(campaign);
    setFormOpen(true);
  };

  const openDelete = (campaign: Campaign) => {
    setDeleteError(null);
    setDeleteTarget(campaign);
  };

  const campaigns = query.data?.campaigns ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Kampanye"
        description={
          isAdmin
            ? 'Kelola data master kampanye: tambah, ubah, atau hapus kampanye beserta data terkait.'
            : 'Lihat daftar kampanye, status monitoring, dan hasil analisisnya. Perubahan data kampanye dilakukan oleh Admin.'
        }
        actions={
          isAdmin ? (
            <button type="button" className="btn btn-primary" onClick={openCreate}>
              <Plus aria-hidden="true" className="size-4" />
              Tambah Kampanye
            </button>
          ) : undefined
        }
      />

      <section className="card p-4 sm:p-5" aria-label="Filter kampanye">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
          <div className="flex-1">
            <label htmlFor="campaign-search" className="label">
              Cari kampanye atau klien
            </label>
            <div className="relative">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
              />
              <input
                id="campaign-search"
                type="search"
                className="input pl-9"
                placeholder="Contoh: Always-On atau Nusantara"
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:w-[380px]">
            <div>
              <label htmlFor="campaign-filter-channel" className="label">
                Kanal
              </label>
              <select
                id="campaign-filter-channel"
                className="select"
                value={channel}
                onChange={(event) => setChannel(event.target.value)}
              >
                <option value="all">Semua kanal</option>
                {channels.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="campaign-filter-status" className="label">
                Status kampanye
              </label>
              <select
                id="campaign-filter-status"
                className="select"
                value={status}
                onChange={(event) => setStatus(event.target.value)}
              >
                <option value="all">Semua status</option>
                <option value="active">Aktif</option>
                <option value="finished">Selesai</option>
              </select>
            </div>
          </div>
          <button type="button" className="btn btn-secondary lg:w-auto" onClick={resetFilters} disabled={!hasFilter}>
            <RotateCcw aria-hidden="true" className="size-4" />
            Atur Ulang
          </button>
        </div>
      </section>

      {query.isLoading && !query.data && (
        <div className="card space-y-3 p-5" aria-hidden="true">
          {[0, 1, 2, 3, 4].map((index) => (
            <div key={index} className="skeleton h-11 w-full" />
          ))}
        </div>
      )}

      {query.isError && !query.data && (
        <ErrorState
          title="Daftar kampanye gagal dimuat"
          message={errorMessage(query.error)}
          onRetry={() => query.refetch()}
        />
      )}

      {query.data && (
        <section className="card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-[linear-gradient(180deg,#ffffff_0%,#fbfaff_100%)] px-4 py-4 sm:px-5">
            <div className="flex items-start gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
                <Megaphone aria-hidden="true" className="size-[18px]" />
              </span>
              <div>
                <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-ink">Daftar Kampanye</h2>
                <p className="mt-0.5 text-xs text-muted">
                  {query.isFetching ? 'Memperbarui data…' : `${query.data.total} kampanye ditemukan`}
                </p>
              </div>
            </div>
          </div>

          {campaigns.length === 0 ? (
            <div className="p-5">
              {hasFilter ? (
                <EmptyState
                  icon={Search}
                  compact
                  title="Tidak ada kampanye yang cocok"
                  description="Coba kata kunci lain atau atur ulang filter kanal dan status."
                  action={
                    <button type="button" className="btn btn-secondary btn-sm" onClick={resetFilters}>
                      Atur Ulang Filter
                    </button>
                  }
                />
              ) : (
                <EmptyState
                  icon={Megaphone}
                  compact
                  title="Belum ada kampanye"
                  description={
                    isAdmin
                      ? 'Tambahkan kampanye pertama agar Marketing Staff dapat menginput data performa harian.'
                      : 'Admin belum menambahkan kampanye. Hubungi Admin untuk mendaftarkan kampanye baru.'
                  }
                  action={
                    isAdmin ? (
                      <button type="button" className="btn btn-primary btn-sm" onClick={openCreate}>
                        <Plus aria-hidden="true" className="size-4" />
                        Tambah Kampanye
                      </button>
                    ) : undefined
                  }
                />
              )}
            </div>
          ) : (
            <div className="table-scroll">
              <table className="data min-w-[1040px]">
                <thead>
                  <tr>
                    <th>Kampanye</th>
                    <th>Kanal</th>
                    <th>Periode</th>
                    <th className="right">Anggaran</th>
                    <th>Status Monitoring</th>
                    <th>Status</th>
                    <th className="right">Aksi</th>
                  </tr>
                </thead>
                <tbody className={query.isFetching ? 'opacity-70 transition-opacity' : 'transition-opacity'}>
                  {campaigns.map((campaign) => (
                    <tr key={campaign.id}>
                      <td>
                        <Link
                          to={`/kampanye/${campaign.id}`}
                          className="font-semibold text-ink decoration-accent/40 underline-offset-2 transition-colors hover:text-accent hover:underline"
                        >
                          {campaign.name}
                        </Link>
                        <p className="mt-0.5 text-xs text-muted">{campaign.client_name}</p>
                      </td>
                      <td>
                        <ChannelLabel channel={campaign.channel} />
                      </td>
                      <td className="whitespace-nowrap">
                        <span className="num text-xs text-ink-soft">{formatDate(campaign.start_date)}</span>
                        <span className="block text-[11px] text-muted">s.d. {formatDate(campaign.end_date)}</span>
                      </td>
                      <td className="right num-cell font-medium text-ink">{formatCurrency(campaign.total_budget)}</td>
                      <td>
                        <MonitoringBadge
                          status={campaign.monitoring_status}
                          label={campaign.monitoring_status_label}
                        />
                        <p className="mt-1 text-[11px] text-muted">
                          {formatNumber(campaign.data_days)} hari data · {formatNumber(campaign.anomaly_count)} anomali
                        </p>
                      </td>
                      <td>
                        <CampaignStatusBadge status={campaign.status} label={campaign.status_label} />
                      </td>
                      <td className="right">
                        <div className="flex items-center justify-end gap-1">
                          <Link to={`/kampanye/${campaign.id}`} className="btn btn-ghost btn-sm">
                            Detail
                            <ArrowRight aria-hidden="true" className="size-3.5" />
                          </Link>
                          {isAdmin && (
                            <>
                              <button
                                type="button"
                                className="btn btn-ghost btn-icon"
                                onClick={() => openEdit(campaign)}
                                aria-label={`Edit kampanye ${campaign.name}`}
                                title="Edit kampanye"
                              >
                                <Pencil aria-hidden="true" className="size-4" />
                              </button>
                              <button
                                type="button"
                                className="btn btn-danger-ghost btn-icon"
                                onClick={() => openDelete(campaign)}
                                aria-label={`Hapus kampanye ${campaign.name}`}
                                title="Hapus kampanye"
                              >
                                <Trash2 aria-hidden="true" className="size-4" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      <CampaignFormModal
        open={formOpen}
        campaign={editing}
        channels={channels}
        clients={meta.data?.clients ?? []}
        onClose={() => setFormOpen(false)}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Hapus kampanye?"
        tone="danger"
        confirmLabel={deleteMutation.isPending ? 'Menghapus…' : 'Hapus Kampanye'}
        loading={deleteMutation.isPending}
        error={deleteError}
        onClose={() => {
          setDeleteTarget(null);
          setDeleteError(null);
        }}
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget.id);
        }}
      >
        {deleteTarget && (
          <>
            <p>
              Kampanye <span className="font-semibold text-ink">“{deleteTarget.name}”</span> milik klien{' '}
              <span className="font-semibold text-ink">{deleteTarget.client_name}</span> akan dihapus permanen.
            </p>
            <InlineAlert tone="warn">
              <p>
                Seluruh <span className="font-semibold">{formatNumber(deleteTarget.data_days)} data performa</span> dan{' '}
                <span className="font-semibold">{formatNumber(deleteTarget.detection_count)} hasil deteksi</span> untuk
                kampanye ini ikut terhapus. Tindakan ini tidak dapat dibatalkan.
              </p>
            </InlineAlert>
          </>
        )}
      </ConfirmDialog>

      {deleteMutation.isPending && (
        <span className="sr-only" role="status">
          <Spinner className="size-3" /> Menghapus kampanye…
        </span>
      )}
    </div>
  );
}
