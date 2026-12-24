import { useCallback, useRef, type KeyboardEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { LayoutDashboard, Megaphone, type LucideIcon } from 'lucide-react';
import clsx from 'clsx';
import { useAuth } from '../auth/AuthProvider';
import { PageHeader } from '../components/PageHeader';
import { OverviewReportTab } from '../components/reports/OverviewReportTab';
import { CampaignReportTab } from '../components/reports/CampaignReportTab';

type ReportTab = 'overview' | 'kampanye';

interface TabDef {
  id: ReportTab;
  label: string;
  shortLabel?: string;
  icon: LucideIcon;
}

const ADMIN_TABS: TabDef[] = [
  { id: 'overview', label: 'Ringkasan Keseluruhan', shortLabel: 'Keseluruhan', icon: LayoutDashboard },
  { id: 'kampanye', label: 'Laporan per Kampanye', shortLabel: 'Per Kampanye', icon: Megaphone },
];

const STAFF_TABS: TabDef[] = [{ id: 'kampanye', label: 'Laporan per Kampanye', icon: Megaphone }];

export default function ReportsPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [searchParams, setSearchParams] = useSearchParams();
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const tabs = isAdmin ? ADMIN_TABS : STAFF_TABS;
  const rawTab = searchParams.get('tab');
  const activeTab: ReportTab = isAdmin && rawTab !== 'kampanye' ? 'overview' : 'kampanye';
  const campaignId = searchParams.get('kampanye');

  const handleTabChange = (next: ReportTab) => {
    if (next === activeTab) return;
    setSearchParams((current) => {
      const params = new URLSearchParams(current);
      params.set('tab', next);
      if (next === 'overview') params.delete('kampanye');
      return params;
    });
  };

  const handleOpenCampaign = useCallback(
    (id: string) => {
      setSearchParams((current) => {
        const params = new URLSearchParams(current);
        params.set('tab', 'kampanye');
        params.set('kampanye', id);
        return params;
      });
    },
    [setSearchParams],
  );

  const handleSelectCampaign = useCallback(
    (id: string) => {
      setSearchParams(
        (current) => {
          const params = new URLSearchParams(current);
          params.set('tab', 'kampanye');
          params.set('kampanye', id);
          return params;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const handleTabKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (tabs.length < 2) return;
    const keys = ['ArrowRight', 'ArrowLeft', 'Home', 'End'];
    if (!keys.includes(event.key)) return;
    event.preventDefault();
    const currentIndex = Math.max(
      0,
      tabs.findIndex((tab) => tab.id === activeTab),
    );
    let nextIndex = currentIndex;
    if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % tabs.length;
    if (event.key === 'ArrowLeft') nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
    if (event.key === 'Home') nextIndex = 0;
    if (event.key === 'End') nextIndex = tabs.length - 1;
    const nextTab = tabs[nextIndex];
    handleTabChange(nextTab.id);
    tabRefs.current[nextTab.id]?.focus();
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={isAdmin ? 'Laporan' : 'Laporan per Kampanye'}
        description={
          isAdmin
            ? 'Pantau ringkasan performa seluruh kampanye, lalu buka laporan per kampanye untuk melihat alasan anomali, saran, dan tindak lanjut. Setiap laporan dapat diekspor dalam format CSV.'
            : 'Lihat performa kampanye beserta hasil analisis AI, alasan anomali, saran, dan status tindak lanjut. Unduh laporan dalam format CSV untuk kebutuhan evaluasi.'
        }
      />

      <div
        role="tablist"
        aria-label="Jenis laporan"
        onKeyDown={handleTabKeyDown}
        className="inline-flex w-full gap-1 rounded-xl border border-line bg-white p-1.5 shadow-xs sm:w-auto"
      >
        {tabs.map((tab) => {
          const selected = tab.id === activeTab;
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              ref={(element) => {
                tabRefs.current[tab.id] = element;
              }}
              type="button"
              role="tab"
              id={`laporan-tab-${tab.id}`}
              aria-label={tab.label}
              aria-selected={selected}
              tabIndex={selected ? 0 : -1}
              onClick={() => handleTabChange(tab.id)}
              className={clsx(
                'inline-flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-2.5 py-2 text-[13px] font-semibold transition-colors sm:flex-none sm:gap-2 sm:px-3.5 sm:text-sm',
                selected
                  ? 'bg-accent text-white shadow-[0_4px_12px_-4px_rgb(114_87_232/0.55)]'
                  : 'text-ink-soft hover:bg-neutral-soft hover:text-ink',
              )}
            >
              <Icon aria-hidden="true" className="size-4 shrink-0" />
              <span className="sm:hidden">{tab.shortLabel ?? tab.label}</span>
              <span className="hidden sm:inline">{tab.label}</span>
            </button>
          );
        })}
      </div>

      <div role="tabpanel" id={`laporan-panel-${activeTab}`} aria-labelledby={`laporan-tab-${activeTab}`}>
        {activeTab === 'overview' && isAdmin ? (
          <OverviewReportTab onOpenCampaign={handleOpenCampaign} />
        ) : (
          <CampaignReportTab campaignId={campaignId} onSelectCampaign={handleSelectCampaign} />
        )}
      </div>
    </div>
  );
}
