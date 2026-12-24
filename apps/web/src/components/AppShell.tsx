import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  ChevronRight,
  ClipboardList,
  FlaskConical,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  ShieldCheck,
  Sparkles,
  SquarePen,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react';
import clsx from 'clsx';
import { useAuth } from '../auth/AuthProvider';
import type { Role } from '../lib/types';
import { initials } from '../lib/format';
import { useScrollLock } from '../lib/useScrollLock';
import { useToast } from './Toast';

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
}

interface NavSection {
  label: string;
  items: NavItem[];
}

interface RoleWorkspace {
  label: string;
  shortLabel: string;
  description: string;
  icon: LucideIcon;
  nav: NavSection[];
}

const WORKSPACES: Record<Role, RoleWorkspace> = {
  admin: {
    label: 'Ruang Admin',
    shortLabel: 'Admin',
    description: 'Kelola pengguna dan data kampanye, pantau aktivitas tim, serta buka laporan keseluruhan.',
    icon: ShieldCheck,
    nav: [
      {
        label: 'Pemantauan Sistem',
        items: [
          { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
          { to: '/kampanye', label: 'Kampanye', icon: Megaphone },
          { to: '/laporan', label: 'Laporan', icon: ClipboardList },
        ],
      },
      {
        label: 'Administrasi',
        items: [{ to: '/pengguna', label: 'Kelola Pengguna', icon: Users }],
      },
    ],
  },
  marketing_staff: {
    label: 'Ruang Marketing',
    shortLabel: 'Marketing',
    description: 'Input performa, jalankan analisis AI, tindak lanjuti rekomendasi, dan lihat laporan kampanye.',
    icon: Sparkles,
    nav: [
      {
        label: 'Pemantauan',
        items: [
          { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
          { to: '/kampanye', label: 'Kampanye', icon: Megaphone },
        ],
      },
      {
        label: 'Operasional Harian',
        items: [
          { to: '/input-performa', label: 'Input Performa', icon: SquarePen },
          { to: '/analisis', label: 'Analisis AI', icon: Sparkles },
        ],
      },
      {
        label: 'Laporan',
        items: [{ to: '/laporan', label: 'Laporan', icon: ClipboardList }],
      },
    ],
  },
};

function activeNavLabel(pathname: string, role: Role): string {
  if (pathname === '/akses-ditolak') return 'Akses Ditolak';
  for (const section of WORKSPACES[role].nav) {
    for (const item of section.items) {
      const match = item.end ? pathname === item.to : pathname === item.to || pathname.startsWith(`${item.to}/`);
      if (match) return item.label;
    }
  }
  return 'Dashboard';
}

function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const { notify } = useToast();
  const [loggingOut, setLoggingOut] = useState(false);

  if (!user) return null;

  const workspace = WORKSPACES[user.role];
  const WorkspaceIcon = workspace.icon;

  const handleLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    await logout();
    notify('info', 'Anda telah keluar dari sistem.');
    navigate('/login', { replace: true });
  };

  return (
    <div className="relative z-10 flex h-full min-h-0 flex-col">
      <Link
        to="/"
        onClick={onNavigate}
        className="flex items-center gap-3 border-b border-white/[0.07] px-5 pb-5 pt-6 focus-visible:outline-white"
      >
        <span className="grid size-10 shrink-0 place-items-center rounded-[11px] bg-accent text-white shadow-[0_6px_18px_-6px_rgb(114_87_232/0.8)]">
          <Activity aria-hidden="true" className="size-5" strokeWidth={2.2} />
        </span>
        <span className="min-w-0">
          <span className="block truncate text-[15px] font-semibold leading-tight tracking-[-0.01em] text-white">
            Campaign Monitor
          </span>
          <span className="mt-0.5 block text-[11px] font-medium tracking-[0.01em] text-white/45">AI Monitoring System</span>
        </span>
      </Link>

      <nav className="min-h-0 flex-1 space-y-6 overflow-y-auto px-3 py-5" aria-label="Navigasi utama">
        <div className="rounded-xl border border-white/[0.08] bg-white/[0.04] px-3.5 py-3">
          <p className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-white/75">
            <WorkspaceIcon aria-hidden="true" className="size-3.5 text-accent" />
            {workspace.label}
          </p>
          <p className="mt-1 text-[11.5px] leading-relaxed text-white/45">{workspace.description}</p>
        </div>

        {workspace.nav.map((section) => (
          <div key={section.label}>
            <p className="px-3 pb-2 text-[10px] font-semibold uppercase tracking-[0.15em] text-white/35">
              {section.label}
            </p>
            <ul className="space-y-1">
              {section.items.map((item) => {
                const Icon = item.icon;
                return (
                  <li key={item.to}>
                    <NavLink
                      to={item.to}
                      end={item.end}
                      onClick={onNavigate}
                      className={({ isActive }) =>
                        clsx(
                          'group flex items-center gap-3 rounded-[10px] px-3 py-2.5 text-[13.5px] font-medium transition-all duration-150 focus-visible:outline-white',
                          isActive
                            ? 'bg-accent text-white shadow-[0_6px_16px_-6px_rgb(114_87_232/0.65)]'
                            : 'text-white/60 hover:bg-white/[0.06] hover:text-white',
                        )
                      }
                    >
                      <Icon
                        aria-hidden="true"
                        className="size-[18px] shrink-0 transition-transform duration-150 group-hover:scale-[1.04]"
                      />
                      {item.label}
                    </NavLink>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="space-y-3 border-t border-white/[0.07] px-4 pb-4 pt-4">
        <div className="rounded-xl border border-white/[0.08] bg-white/[0.035] px-3.5 py-3">
          <p className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-white/75">
            <FlaskConical aria-hidden="true" className="size-3.5 text-amber-300" />
            Data Dummy
          </p>
          <p className="mt-1 text-[11.5px] leading-relaxed text-white/45">
            Seluruh kampanye dan performa pada sistem ini adalah data simulasi.
          </p>
        </div>
        <div className="flex items-center gap-3 rounded-xl border border-white/[0.08] bg-white/[0.035] p-3">
          <span
            className="grid size-9 shrink-0 place-items-center rounded-full bg-accent text-[11px] font-bold text-white"
            aria-hidden="true"
          >
            {initials(user.full_name)}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-semibold text-white">{user.full_name}</p>
            <p className="truncate text-[11px] text-white/45">{user.role_label}</p>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            disabled={loggingOut}
            className="grid size-8 shrink-0 place-items-center rounded-lg text-white/55 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-white disabled:opacity-50"
            aria-label="Keluar dari akun"
            title="Keluar"
          >
            <LogOut aria-hidden="true" className="size-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

export function AppShell() {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const { user } = useAuth();
  const location = useLocation();
  useScrollLock(drawerOpen);

  // Tutup drawer setiap kali rute berubah.
  useEffect(() => {
    setDrawerOpen(false);
  }, [location.pathname, location.search]);

  useEffect(() => {
    if (!drawerOpen) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDrawerOpen(false);
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [drawerOpen]);

  const workspace = user ? WORKSPACES[user.role] : null;
  const WorkspaceIcon = workspace?.icon;
  const pageLabel = activeNavLabel(location.pathname, user?.role ?? 'marketing_staff');

  return (
    <div className="min-h-screen bg-canvas">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[264px] flex-col overflow-hidden bg-[linear-gradient(180deg,#111827_0%,#0c1424_100%)] text-white lg:flex">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -left-24 -top-28 size-72 rounded-full bg-accent/20 blur-3xl"
        />
        <SidebarContent />
      </aside>

      {drawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu navigasi">
          <div
            className="overlay-enter absolute inset-0 bg-navy-deep/65 backdrop-blur-sm"
            onClick={() => setDrawerOpen(false)}
            aria-hidden="true"
          />
          <aside className="drawer-enter absolute inset-y-0 left-0 flex w-[280px] max-w-[86vw] flex-col overflow-hidden bg-[linear-gradient(180deg,#111827_0%,#0c1424_100%)] text-white shadow-overlay">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -left-24 -top-28 size-72 rounded-full bg-accent/20 blur-3xl"
            />
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              className="absolute right-3 top-3 z-20 grid size-9 place-items-center rounded-lg text-white/65 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-white"
              aria-label="Tutup menu navigasi"
            >
              <X aria-hidden="true" className="size-5" />
            </button>
            <SidebarContent onNavigate={() => setDrawerOpen(false)} />
          </aside>
        </div>
      )}

      <div className="flex min-h-screen flex-col lg:pl-[264px]">
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-line bg-white/85 px-4 backdrop-blur-md sm:px-6 lg:px-8">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="btn btn-secondary btn-icon lg:hidden"
            aria-label="Buka menu navigasi"
          >
            <Menu aria-hidden="true" className="size-5" />
          </button>
          <span className="flex items-center gap-2 lg:hidden">
            <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-accent text-white">
              <Activity aria-hidden="true" className="size-4" strokeWidth={2.2} />
            </span>
            <span className="hidden text-sm font-semibold tracking-[-0.01em] text-ink sm:inline lg:hidden">
              Campaign Monitor
            </span>
          </span>

          <div className="hidden min-w-0 items-center gap-2 text-[13px] lg:flex">
            <span className="flex items-center gap-1.5 font-medium text-ink-soft">
              {WorkspaceIcon && <WorkspaceIcon aria-hidden="true" className="size-3.5 text-accent" />}
              {workspace?.label ?? 'Ruang Kerja'}
            </span>
            <ChevronRight aria-hidden="true" className="size-3.5 shrink-0 text-line-strong" />
            <span className="truncate font-semibold text-ink">{pageLabel}</span>
          </div>

          <div className="ml-auto flex items-center gap-2">
            {user && workspace && (
              <span
                className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-accent-line bg-accent-soft px-2.5 py-1.5 text-[11.5px] font-semibold text-accent-ink"
                title={`Masuk sebagai ${user.role_label}`}
                aria-label={`Role aktif: ${user.role_label}`}
              >
                {WorkspaceIcon && <WorkspaceIcon aria-hidden="true" className="size-3.5" />}
                {workspace.shortLabel}
              </span>
            )}
            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-line bg-surface-soft px-2.5 py-1.5 text-[11.5px] font-semibold text-ink-soft">
              <FlaskConical aria-hidden="true" className="size-3.5 text-warn" />
              Data Dummy
            </span>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <div key={location.pathname} className="page-enter">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
