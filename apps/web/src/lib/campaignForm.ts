import type { Campaign, CampaignPayload } from './types';

export interface CampaignFormValues {
  name: string;
  client_name: string;
  channel: string;
  start_date: string;
  end_date: string;
  total_budget: string;
  status: 'active' | 'finished';
}

export function emptyCampaignForm(channels: string[]): CampaignFormValues {
  return {
    name: '',
    client_name: '',
    channel: channels[0] ?? 'Google Ads',
    start_date: '',
    end_date: '',
    total_budget: '',
    status: 'active',
  };
}

export function campaignToForm(campaign: Campaign): CampaignFormValues {
  return {
    name: campaign.name,
    client_name: campaign.client_name,
    channel: campaign.channel,
    start_date: campaign.start_date,
    end_date: campaign.end_date,
    total_budget: String(Math.round(campaign.total_budget)),
    status: campaign.status,
  };
}

/** Validasi sisi klien; mengembalikan payload bersih atau peta error per field. */
export function validateCampaignForm(values: CampaignFormValues): {
  payload: CampaignPayload | null;
  errors: Record<string, string>;
} {
  const errors: Record<string, string> = {};
  const name = values.name.trim();
  const client = values.client_name.trim();
  if (name.length < 3) errors.name = 'Nama kampanye minimal 3 karakter.';
  if (name.length > 120) errors.name = 'Nama kampanye maksimal 120 karakter.';
  if (client.length < 2) errors.client_name = 'Nama klien minimal 2 karakter.';
  if (client.length > 100) errors.client_name = 'Nama klien maksimal 100 karakter.';
  if (!values.channel) errors.channel = 'Pilih kanal iklan.';
  if (!values.start_date) errors.start_date = 'Tanggal mulai wajib diisi.';
  if (!values.end_date) errors.end_date = 'Tanggal selesai wajib diisi.';
  if (values.start_date && values.end_date && values.end_date < values.start_date) {
    errors.end_date = 'Tanggal selesai tidak boleh sebelum tanggal mulai.';
  }
  const budget = values.total_budget.trim() === '' ? Number.NaN : Number(values.total_budget);
  if (!Number.isFinite(budget)) {
    errors.total_budget = 'Anggaran wajib berupa angka.';
  } else if (budget <= 0) {
    errors.total_budget = 'Anggaran harus lebih dari 0.';
  }

  if (Object.keys(errors).length > 0) return { payload: null, errors };
  return {
    payload: {
      name,
      client_name: client,
      channel: values.channel,
      start_date: values.start_date,
      end_date: values.end_date,
      total_budget: budget,
      status: values.status,
    },
    errors,
  };
}
