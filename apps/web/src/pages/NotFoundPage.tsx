import { Link } from 'react-router-dom';
import { ArrowLeft, Compass } from 'lucide-react';

export default function NotFoundPage() {
  return (
    <div className="mx-auto flex max-w-2xl justify-center py-8 sm:py-14">
      <section className="card relative w-full overflow-hidden px-6 py-10 text-center sm:px-10 sm:py-12">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-44 bg-[radial-gradient(ellipse_at_top,rgba(114,87,232,0.14),transparent_70%)]"
        />
        <div className="relative flex flex-col items-center">
          <span className="grid size-16 place-items-center rounded-2xl border border-accent-line bg-accent-soft text-accent shadow-xs ring-8 ring-accent-soft/60">
            <Compass aria-hidden="true" className="size-7" />
          </span>
          <p className="mt-6 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">Kesalahan 404</p>
          <h1 className="mt-2 text-[1.65rem] font-semibold tracking-[-0.035em] text-ink sm:text-3xl">
            Halaman Tidak Ditemukan
          </h1>
          <p className="mt-3 max-w-md text-sm leading-relaxed text-muted">
            Alamat yang Anda buka tidak tersedia atau sudah dipindahkan. Periksa kembali tautan atau kembali ke dashboard.
          </p>
          <Link to="/" className="btn btn-primary mt-6">
            <ArrowLeft aria-hidden="true" className="size-4" />
            Kembali ke Dashboard
          </Link>
        </div>
      </section>
    </div>
  );
}
