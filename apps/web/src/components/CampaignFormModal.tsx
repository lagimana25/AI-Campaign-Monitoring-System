import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Save } from 'lucide-react';
import { api, errorMessage, isApiError } from '../lib/api';
import type { Campaign, CampaignPayload, CampaignStatus } from '../lib/types';
import { campaignToForm, emptyCampaignForm, validateCampaignForm, type CampaignFormValues } from '../lib/campaignForm';
import { Modal } from './Modal';
import { InlineAlert } from './States';
import { useToast } from './Toast';

export function CampaignFormModal({
  open,
  campaign,
  channels,
  clients,
  onClose,
}: {
  open: boolean;
  campaign: Campaign | null;
  channels: string[];
  clients: string[];
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const [values, setValues] = useState<CampaignFormValues>(() => emptyCampaignForm(channels));
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setValues(campaign ? campaignToForm(campaign) : emptyCampaignForm(channels));
    setFieldErrors({});
    setFormError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, campaign]);

  const isEdit = Boolean(campaign);

  const mutation = useMutation({
    mutationFn: async (payload: CampaignPayload) => {
      if (campaign) {
        const original = campaignToForm(campaign);
        const changes: Partial<CampaignPayload> = {};
        (Object.keys(payload) as Array<keyof CampaignPayload>).forEach((key) => {
          if (String(payload[key]) !== String(original[key])) {
            (changes as Record<string, unknown>)[key] = payload[key];
          }
        });
        if (Object.keys(changes).length === 0) {
          throw new ApiErrorLocal('Tidak ada perubahan yang perlu disimpan.');
        }
        return api.updateCampaign(campaign.id, changes);
      }
      return api.createCampaign(payload);
    },
    onSuccess: (response) => {
      notify('success', response.message);
      queryClient.invalidateQueries();
      onClose();
    },
    onError: (error) => {
      if (isApiError(error)) {
        setFieldErrors(error.fields);
        if (!error.fields || Object.keys(error.fields).length === 0 || error.code === 'campaign_exists') {
          setFormError(error.message);
        } else {
          setFormError(null);
        }
      } else {
        setFormError(errorMessage(error));
      }
    },
  });

  const handleChange = (key: keyof CampaignFormValues, value: string) => {
    setValues((current) => ({ ...current, [key]: value }));
    setFieldErrors((current) => {
      if (!current[key] && !current.form) return current;
      const next = { ...current };
      delete next[key];
      delete next.form;
      return next;
    });
    setFormError(null);
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const { payload, errors } = validateCampaignForm(values);
    if (!payload) {
      setFieldErrors(errors);
      setFormError(Object.keys(errors).length > 0 ? null : 'Periksa kembali isian kampanye.');
      return;
    }
    setFieldErrors({});
    setFormError(null);
    mutation.mutate(payload);
  };

  const errorFor = (key: string) => fieldErrors[key];

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!mutation.isPending) onClose();
      }}
      title={isEdit ? 'Edit Kampanye' : 'Tambah Kampanye'}
      description={
        isEdit
          ? 'Perbarui informasi kampanye. Perubahan berlaku untuk seluruh data terkait.'
          : 'Lengkapi data kampanye baru. Data performa harian diinput terpisah oleh Marketing Staff.'
      }
      size="lg"
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={mutation.isPending}>
            Batal
          </button>
          <button type="submit" form="campaign-form" className="btn btn-primary" disabled={mutation.isPending}>
            <Save aria-hidden="true" className="size-4" />
            {mutation.isPending ? 'Menyimpan…' : isEdit ? 'Simpan Perubahan' : 'Simpan Kampanye'}
          </button>
        </>
      }
    >
      <form id="campaign-form" onSubmit={handleSubmit} noValidate className="space-y-4">
        {formError && <InlineAlert tone="danger">{formError}</InlineAlert>}

        <div>
          <label htmlFor="campaign-name" className="label">
            Nama kampanye
          </label>
          <input
            id="campaign-name"
            className="input"
            value={values.name}
            onChange={(event) => handleChange('name', event.target.value)}
            placeholder="Contoh: Always-On Performance Q4"
            maxLength={120}
            aria-invalid={Boolean(errorFor('name'))}
            autoFocus
          />
          {errorFor('name') && <p className="field-error">{errorFor('name')}</p>}
        </div>

        <div>
          <label htmlFor="campaign-client" className="label">
            Klien
          </label>
          <input
            id="campaign-client"
            className="input"
            list="campaign-client-options"
            value={values.client_name}
            onChange={(event) => handleChange('client_name', event.target.value)}
            placeholder="Nama klien atau merek"
            maxLength={100}
            aria-invalid={Boolean(errorFor('client_name'))}
          />
          <datalist id="campaign-client-options">
            {clients.map((client) => (
              <option key={client} value={client} />
            ))}
          </datalist>
          {errorFor('client_name') ? (
            <p className="field-error">{errorFor('client_name')}</p>
          ) : (
            <p className="mt-1.5 text-xs text-muted">Nama kampanye harus unik untuk setiap klien.</p>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="campaign-channel" className="label">
              Kanal iklan
            </label>
            <select
              id="campaign-channel"
              className="select"
              value={values.channel}
              onChange={(event) => handleChange('channel', event.target.value)}
              aria-invalid={Boolean(errorFor('channel'))}
            >
              {channels.map((channel) => (
                <option key={channel} value={channel}>
                  {channel}
                </option>
              ))}
            </select>
            {errorFor('channel') && <p className="field-error">{errorFor('channel')}</p>}
          </div>
          <div>
            <label htmlFor="campaign-status" className="label">
              Status kampanye
            </label>
            <select
              id="campaign-status"
              className="select"
              value={values.status}
              onChange={(event) => handleChange('status', event.target.value as CampaignStatus)}
            >
              <option value="active">Aktif</option>
              <option value="finished">Selesai</option>
            </select>
            {errorFor('status') && <p className="field-error">{errorFor('status')}</p>}
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="campaign-start" className="label">
              Tanggal mulai
            </label>
            <input
              id="campaign-start"
              type="date"
              className="input"
              value={values.start_date}
              onChange={(event) => handleChange('start_date', event.target.value)}
              aria-invalid={Boolean(errorFor('start_date') || errorFor('end_date') || errorFor('form'))}
            />
            {errorFor('start_date') && <p className="field-error">{errorFor('start_date')}</p>}
          </div>
          <div>
            <label htmlFor="campaign-end" className="label">
              Tanggal selesai
            </label>
            <input
              id="campaign-end"
              type="date"
              className="input"
              value={values.end_date}
              min={values.start_date || undefined}
              onChange={(event) => handleChange('end_date', event.target.value)}
              aria-invalid={Boolean(errorFor('end_date') || errorFor('form'))}
            />
            {errorFor('end_date') && <p className="field-error">{errorFor('end_date')}</p>}
          </div>
        </div>
        {errorFor('form') && <p className="field-error -mt-2">{errorFor('form')}</p>}

        <div>
          <label htmlFor="campaign-budget" className="label">
            Total anggaran (Rp)
          </label>
          <input
            id="campaign-budget"
            type="number"
            inputMode="decimal"
            min={1}
            step="1000"
            className="input num"
            value={values.total_budget}
            onChange={(event) => handleChange('total_budget', event.target.value)}
            placeholder="Contoh: 450000000"
            aria-invalid={Boolean(errorFor('total_budget'))}
          />
          {errorFor('total_budget') ? (
            <p className="field-error">{errorFor('total_budget')}</p>
          ) : (
            <p className="mt-1.5 text-xs text-muted">Masukkan dalam Rupiah tanpa titik atau koma. Anggaran dipakai untuk menghitung pemakaian anggaran.</p>
          )}
        </div>
      </form>
    </Modal>
  );
}

class ApiErrorLocal extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ApiErrorLocal';
  }
}
