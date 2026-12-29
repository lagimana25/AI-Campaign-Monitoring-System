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
import { Spinner } from './States';
import { useToast } from './Toast';
import { NotificationsMenu } from './NotificationsMenu';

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
  const { user } = useAuth();
  if (!user) return null;

  const workspace = WORKSPACES[user.role];
  const WorkspaceIcon = workspace.icon;

  return (
    <div className="relative z-10 flex h-full min-h-0 flex-col bg-[linear-gradient(180deg,#f9fafb_0%,#ffffff_46%)]">
      <Link
        to="/"
        onClick={onNavigate}
        className="flex items-center gap-3 border-b border-line px-5 pb-5 pt-6 focus-visible:outline-accent"
      >
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[linear-gradient(135deg,#7257e8_0%,#5b42d0_100%)] text-white shadow-[0_10px_24px_-10px_rgb(114_87_232/0.85)]">
          <Activity aria-hidden="true" className="size-5" strokeWidth={2.2} />
        </span>
        <span className="min-w-0">
          <span className="block truncate text-[15px] font-semibold leading-tight tracking-[-0.01em] text-ink">
            Campaign Monitor
          </span>
          <span className="mt-0.5 block text-[11px] font-medium tracking-[0.01em] text-muted">
            AI Monitoring System
          </span>
        </span>
      </Link>

      <nav className="min-h-0 flex-1 space-y-5 overflow-y-auto px-3 py-5" aria-label="Navigasi utama">
        <div className="rounded-2xl border border-accent-line/70 bg-accent-soft/70 px-3.5 py-3">
          <p className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-accent-ink">
            <WorkspaceIcon aria-hidden="true" className="size-3.5" />
            {workspace.label}
          </p>
          <p className="mt-1 text-[11.5px] leading-relaxed text-ink-soft/75">{workspace.description}</p>
        </div>

        {workspace.nav.map((section) => (
          <div key={section.label}>
            <p className="px-3 pb-2 text-[10px] font-semibold uppercase tracking-[0.15em] text-muted">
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
                          'group flex items-center gap-3 rounded-xl px-3 py-2.5 text-[13.5px] font-medium transition-all duration-150 focus-visible:outline-accent',
                          isActive
                            ? 'bg-accent text-white shadow-[0_10px_24px_-10px_rgb(114_87_232/0.8)]'
                            : 'text-ink-soft hover:bg-accent-soft/80 hover:text-accent-ink',
                        )
                      }
                    >
                      {({ isActive }) => (
                        <>
                          <Icon
                            aria-hidden="true"
                            className={clsx(
                              'size-[18px] shrink-0 transition-transform duration-150 group-hover:scale-[1.05]',
                              isActive ? 'text-white' : 'text-muted group-hover:text-accent',
                            )}
                          />
                          <span className="min-w-0 flex-1 truncate">{item.label}</span>
                          {isActive && <span className="size-1.5 shrink-0 rounded-full bg-white/85" aria-hidden="true" />}
                        </>
                      )}
                    </NavLink>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="space-y-2.5 border-t border-line px-4 pb-4 pt-4">
        <div className="flex items-start gap-2.5 rounded-2xl border border-warn-line/70 bg-warn-soft/60 px-3.5 py-3">
          <FlaskConical aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warn" />
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-warn-ink">Data Dummy</p>
            <p className="mt-0.5 text-[11.5px] leading-relaxed text-warn-ink/80">
              Seluruh kampanye dan performa pada sistem ini adalah data simulasi.
            </p>
          </div>
        </div>
        <p className="px-1 text-[10.5px] leading-relaxed text-muted">
          Mode lokal · data tersimpan di LocalStorage browser Anda.
        </p>
      </div>
    </div>
  );
}

export function AppShell() {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const { user, logout } = useAuth();
  const { notify } = useToast();
  const location = useLocation();
  const navigate = useNavigate();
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

  const handleLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await logout();
      notify('info', 'Anda telah keluar dari sistem.');
      navigate('/login', { replace: true });
    } finally {
      setLoggingOut(false);
    }
  };

  return (
    <div className="relative min-h-screen bg-canvas">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -right-44 -top-52 size-[600px] rounded-full bg-[radial-gradient(closest-side,rgb(114_87_232/0.11),transparent)]" />
        <div className="absolute bottom-0 left-1/3 size-[520px] rounded-full bg-[radial-gradient(closest-side,rgb(74_50_196/0.06),transparent)]" />
      </div>

      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[268px] flex-col overflow-hidden border-r border-line bg-white/85 shadow-[10px_0_40px_-32px_rgb(17_24_39/0.25)] backdrop-blur-xl lg:flex">
        <SidebarContent />
      </aside>

      {drawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu navigasi">
          <div
            className="overlay-enter absolute inset-0 bg-navy-deep/45 backdrop-blur-sm"
            onClick={() => setDrawerOpen(false)}
            aria-hidden="true"
          />
          <aside className="drawer-enter absolute inset-y-0 left-0 flex w-[284px] max-w-[86vw] flex-col overflow-hidden bg-white text-ink shadow-overlay">
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              className="absolute right-3 top-3 z-20 grid size-9 place-items-center rounded-lg text-muted transition-colors hover:bg-accent-soft hover:text-accent-ink focus-visible:outline-accent"
              aria-label="Tutup menu navigasi"
            >
              <X aria-hidden="true" className="size-5" />
            </button>
            <SidebarContent onNavigate={() => setDrawerOpen(false)} />
          </aside>
        </div>
      )}

      <div className="relative flex min-h-screen flex-col lg:pl-[268px]">
        <header className="sticky top-0 z-20 flex h-[68px] items-center gap-3 border-b border-line/80 bg-white/80 px-4 backdrop-blur-xl sm:px-6 lg:px-8">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="btn btn-secondary btn-icon shrink-0 lg:hidden"
            aria-label="Buka menu navigasi"
          >
            <Menu aria-hidden="true" className="size-5" />
          </button>

          <span className="truncate text-[15px] font-semibold tracking-[-0.01em] text-ink lg:hidden">
            {pageLabel}
          </span>

          <div className="hidden min-w-0 items-center gap-2.5 lg:flex">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
              {WorkspaceIcon && <WorkspaceIcon aria-hidden="true" className="size-[18px]" />}
            </span>
            <div className="min-w-0">
              <p className="text-[10px] font-semibold uppercase tracking-[0.13em] text-muted">
                {workspace?.label ?? 'Ruang Kerja'}
              </p>
              <p className="truncate text-[15px] font-semibold leading-tight tracking-[-0.015em] text-ink">
                {pageLabel}
              </p>
            </div>
          </div>

          <div className="ml-auto flex items-center gap-2 sm:gap-2.5">
            <span className="hidden items-center gap-1.5 rounded-full border border-warn-line/80 bg-warn-soft px-2.5 py-1.5 text-[11px] font-semibold text-warn-ink md:inline-flex">
              <FlaskConical aria-hidden="true" className="size-3.5" />
              Data Dummy
            </span>
            {user && workspace && (
              <span
                className="hidden shrink-0 items-center gap-1.5 rounded-full border border-accent-line bg-accent-soft px-2.5 py-1.5 text-[11px] font-semibold text-accent-ink sm:inline-flex"
                title={`Masuk sebagai ${user.role_label}`}
                aria-label={`Role aktif: ${user.role_label}`}
              >
                {WorkspaceIcon && <WorkspaceIcon aria-hidden="true" className="size-3.5" />}
                {workspace.shortLabel}
              </span>
            )}
            <span className="hidden h-8 w-px bg-line sm:block" aria-hidden="true" />

            <NotificationsMenu />

            {user && (
              <>
                <div className="flex min-w-0 items-center gap-2.5" title={`${user.full_name} · ${user.role_label}`}>
                  <span
                    className={clsx(
                      'grid size-9 shrink-0 place-items-center rounded-full text-[11px] font-bold text-white shadow-xs ring-2 ring-white',
                      user.role === 'admin'
                        ? 'bg-[linear-gradient(135deg,#1f2937_0%,#111827_100%)]'
                        : 'bg-[linear-gradient(135deg,#7257e8_0%,#5b42d0_100%)]',
                    )}
                    aria-hidden="true"
                  >
                    {initials(user.full_name)}
                  </span>
                  <span className="hidden min-w-0 sm:block">
                    <span className="block max-w-[160px] truncate text-[13px] font-semibold leading-tight text-ink">
                      {user.full_name}
                    </span>
                    <span className="mt-0.5 block text-[11px] leading-tight text-muted">{user.role_label}</span>
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleLogout}
                  disabled={loggingOut}
                  className="btn btn-ghost btn-icon shrink-0 text-muted hover:text-danger"
                  aria-label="Keluar dari akun"
                  title="Keluar"
                >
                  {loggingOut ? <Spinner className="size-4" /> : <LogOut aria-hidden="true" className="size-4" />}
                </button>
              </>
            )}
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1420px] flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <div key={location.pathname} className="page-enter">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
