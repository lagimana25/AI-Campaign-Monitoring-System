import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, ClipboardList, LayoutDashboard, ShieldOff, Sparkles } from 'lucide-react';
import { useAuth } from '../auth/AuthProvider';
import type { Role } from '../lib/types';

const ROLE_LABELS: Record<Role, string> = {
  admin: 'Admin',
  marketing_staff: 'Marketing Staff',
};

export function AccessDenied({
  requiredRoles,
  actionLabel,
  actionDescription,
}: {
  requiredRoles?: Role[];
  actionLabel?: string;
  actionDescription?: string;
}) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const isAdmin = user?.role === 'admin';
  const roles = requiredRoles && requiredRoles.length > 0 ? requiredRoles.map((role) => ROLE_LABELS[role]).join(' atau ') : null;
  const staffOnly = requiredRoles?.length === 1 && requiredRoles[0] === 'marketing_staff';
  const adminOnly = requiredRoles?.length === 1 && requiredRoles[0] === 'admin';

  const description =
    actionDescription ??
    (isAdmin && staffOnly
      ? 'Input performa, impor CSV, analisis AI, dan tindak lanjut anomali adalah kewenangan Marketing Staff. Sebagai Admin, Anda memantau hasil analisis dan status tindak lanjut tanpa mengubah data operasional.'
      : !isAdmin && adminOnly
        ? 'Pengelolaan pengguna, data master kampanye, dan laporan keseluruhan adalah kewenangan Admin. Sebagai Marketing Staff, Anda menjalankan input performa, analisis AI, tindak lanjut, dan laporan per kampanye.'
        : `Role Anda${user ? ` (${user.role_label})` : ''} tidak memiliki izin untuk membuka halaman atau melakukan tindakan ini.`);

  const contextualLink =
    isAdmin && staffOnly ? (
      <Link to="/laporan?tab=overview" className="btn btn-secondary">
        <ClipboardList aria-hidden="true" className="size-4" />
        Laporan Keseluruhan
      </Link>
    ) : !isAdmin && adminOnly ? (
      <Link to="/analisis" className="btn btn-secondary">
        <Sparkles aria-hidden="true" className="size-4" />
        Buka Analisis AI
      </Link>
    ) : null;

  return (
    <div className="mx-auto flex max-w-2xl justify-center py-8 sm:py-14">
      <section className="card relative w-full overflow-hidden px-6 py-10 text-center sm:px-10 sm:py-12">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-44 bg-[radial-gradient(ellipse_at_top,rgba(180,35,24,0.1),transparent_70%)]"
        />
        <div className="relative flex flex-col items-center">
          <span className="grid size-16 place-items-center rounded-2xl border border-danger-line bg-danger-soft text-danger shadow-xs ring-8 ring-danger-soft/40">
            <ShieldOff aria-hidden="true" className="size-7" />
          </span>
          <p className="mt-6 text-[11px] font-semibold uppercase tracking-[0.14em] text-danger">Kesalahan 403</p>
          <h1 className="mt-2 text-[1.65rem] font-semibold tracking-[-0.035em] text-ink sm:text-3xl">Akses Ditolak</h1>
          <p className="mt-3 max-w-lg text-sm leading-relaxed text-muted">{description}</p>
          {!actionDescription && roles && (
            <p className="mt-3 rounded-lg border border-line bg-surface-soft px-3 py-1.5 text-xs text-ink-soft">
              Akses ini dibatasi untuk role: <span className="font-semibold text-ink">{roles}</span>
            </p>
          )}
          {actionLabel && (
            <p className="mt-3 rounded-lg border border-line bg-surface-soft px-3 py-1.5 text-xs text-ink-soft">
              Tindakan diminta: <span className="font-semibold text-ink">{actionLabel}</span>
            </p>
          )}
          <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
            <Link to="/" className="btn btn-primary">
              <LayoutDashboard aria-hidden="true" className="size-4" />
              Kembali ke Dashboard
            </Link>
            {contextualLink}
            <button type="button" className="btn btn-ghost" onClick={() => navigate(-1)}>
              <ArrowLeft aria-hidden="true" className="size-4" />
              Halaman Sebelumnya
            </button>
          </div>
          <p className="mt-5 text-xs leading-relaxed text-muted">
            Pembatasan ini diterapkan pada tampilan dan lapisan layanan lokal aplikasi.{' '}
            {isAdmin
              ? 'Gunakan akun Marketing Staff untuk menjalankan operasional harian.'
              : 'Bila Anda memerlukan akses administrasi, hubungi Admin untuk menyesuaikan role akun Anda.'}
          </p>
        </div>
      </section>
    </div>
  );
}

export default function AccessDeniedPage() {
  return <AccessDenied />;
}
