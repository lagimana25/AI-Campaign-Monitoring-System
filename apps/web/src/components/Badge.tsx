import type { ReactNode } from 'react';
import { ShieldCheck, UserRound } from 'lucide-react';
import type { CampaignStatus, FollowUpStatus, MonitoringStatus, Severity } from '../lib/types';
import { CHANNEL_COLORS, FALLBACK_CHANNELS } from '../lib/labels';

type Tone = 'accent' | 'success' | 'danger' | 'warn' | 'info' | 'neutral';

export function Badge({
  tone = 'neutral',
  dot = true,
  children,
  className = '',
}: {
  tone?: Tone;
  dot?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span className={`badge badge-${tone} ${className}`}>
      {dot && <span className="badge-dot" aria-hidden="true" />}
      {children}
    </span>
  );
}

const MONITORING_TONE: Record<MonitoringStatus, Tone> = {
  normal: 'success',
  anomaly: 'danger',
  insufficient_data: 'warn',
  not_analyzed: 'neutral',
};

export function MonitoringBadge({ status, label }: { status: MonitoringStatus; label: string }) {
  return <Badge tone={MONITORING_TONE[status] ?? 'neutral'}>{label}</Badge>;
}

const SEVERITY_TONE: Record<Severity, Tone> = {
  low: 'info',
  medium: 'warn',
  high: 'danger',
};

export function SeverityBadge({ severity, label }: { severity: Severity; label: string }) {
  return <Badge tone={SEVERITY_TONE[severity] ?? 'neutral'}>{label}</Badge>;
}

const FOLLOW_UP_TONE: Record<FollowUpStatus, Tone> = {
  new: 'info',
  reviewing: 'warn',
  done: 'success',
};

export function FollowUpBadge({ status, label }: { status: FollowUpStatus; label?: string }) {
  const fallback: Record<FollowUpStatus, string> = { new: 'Baru', reviewing: 'Sedang Ditinjau', done: 'Selesai' };
  return (
    <Badge tone={FOLLOW_UP_TONE[status] ?? 'neutral'} dot={status !== 'done'}>
      {label ?? fallback[status]}
    </Badge>
  );
}

export function CampaignStatusBadge({ status, label }: { status: CampaignStatus; label?: string }) {
  const text = label ?? (status === 'active' ? 'Aktif' : 'Selesai');
  return (
    <Badge tone={status === 'active' ? 'success' : 'neutral'} dot={false}>
      {text}
    </Badge>
  );
}

export function RoleBadge({ role, label }: { role: string; label: string }) {
  if (role === 'admin') {
    return (
      <Badge tone="accent" dot={false}>
        <ShieldCheck aria-hidden="true" className="size-3.5" />
        {label}
      </Badge>
    );
  }
  return (
    <Badge tone="info" dot={false}>
      <UserRound aria-hidden="true" className="size-3.5" />
      {label}
    </Badge>
  );
}

export function ChannelLabel({ channel }: { channel: string }) {
  const color = CHANNEL_COLORS[channel] ?? '#64748b';
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap text-[13px] text-ink">
      <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: color }} aria-hidden="true" />
      {channel}
    </span>
  );
}

export const CHANNEL_FALLBACK = FALLBACK_CHANNELS;
