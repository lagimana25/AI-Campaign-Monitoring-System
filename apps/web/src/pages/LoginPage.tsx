import { useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  Eye,
  EyeOff,
  FlaskConical,
  Gauge,
  Lightbulb,
  LockKeyhole,
  Mail,
  ShieldCheck,
  UserPlus,
  UserRound,
} from 'lucide-react';
import { useAuth } from '../auth/AuthProvider';
import { InlineAlert, Spinner } from '../components/States';

const DEMO_ACCOUNTS = [
  {
    role: 'Admin',
    email: 'admin@monitor.local',
    password: 'Admin123!',
    description: 'Kelola kampanye, pengguna, dan laporan keseluruhan',
    icon: ShieldCheck,
  },
  {
    role: 'Marketing Staff',
    email: 'staff@monitor.local',
    password: 'Staff123!',
    description: 'Input performa, analisis AI, dan tindak lanjut',
    icon: UserRound,
  },
];

const HIGHLIGHTS = [
  { icon: Gauge, title: 'Pantau semua kampanye', text: 'Biaya, konversi, dan status monitoring dalam satu dashboard.' },
  { icon: Activity, title: 'Deteksi anomali lebih awal', text: 'Isolation Forest menemukan penyimpangan performa beserta alasannya.' },
  { icon: Lightbulb, title: 'Tindak lanjut terarah', text: 'Setiap anomali dilengkapi saran dan status tindak lanjut yang jelas.' },
];

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 8;

type AuthMode = 'login' | 'register';

interface LocationState {
  from?: { pathname?: string; search?: string };
}

export default function LoginPage() {
  const { status, login, register, sessionExpired } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const state = location.state as LocationState | null;

  const [mode, setMode] = useState<AuthMode>('login');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const redirectTo = state?.from?.pathname && state.from.pathname !== '/login'
    ? `${state.from.pathname}${state.from.search ?? ''}`
    : '/';

  if (status === 'authenticated' && !submitting) {
    return <Navigate to={redirectTo} replace />;
  }

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setError(null);
    setPassword('');
    setConfirmPassword('');
    setShowPassword(false);
  };

  const fillDemo = (demo: (typeof DEMO_ACCOUNTS)[number]) => {
    setEmail(demo.email);
    setPassword(demo.password);
    setError(null);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    const cleanEmail = email.trim().toLowerCase();
    const cleanName = fullName.trim();

    if (mode === 'register' && cleanName.length < 2) {
      setError('Nama lengkap minimal 2 karakter.');
      return;
    }
    if (!cleanEmail) {
      setError('Email wajib diisi.');
      return;
    }
    if (!EMAIL_PATTERN.test(cleanEmail)) {
      setError('Format email tidak valid.');
      return;
    }
    if (!password) {
      setError('Kata sandi wajib diisi.');
      return;
    }
    if (mode === 'register') {
      if (password.length < MIN_PASSWORD_LENGTH) {
        setError(`Kata sandi minimal ${MIN_PASSWORD_LENGTH} karakter.`);
        return;
      }
      if (confirmPassword !== password) {
        setError('Konfirmasi kata sandi tidak cocok.');
        return;
      }
    }

    setSubmitting(true);
    try {
      if (mode === 'register') {
        await register(cleanName, cleanEmail, password);
      } else {
        await login(cleanEmail, password);
      }
      navigate(redirectTo, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : mode === 'register' ? 'Gagal membuat akun. Silakan coba lagi.' : 'Gagal masuk. Silakan coba lagi.');
      setSubmitting(false);
    }
  };

  const isRegister = mode === 'register';

  return (
    <div className="grid min-h-screen grid-cols-1 bg-white lg:grid-cols-[minmax(0,1.04fr)_minmax(0,0.96fr)]">
      {/* Panel merek */}
      <section className="relative hidden flex-col justify-between overflow-hidden bg-[linear-gradient(155deg,#111827_0%,#0b1322_55%,#111827_100%)] px-10 py-10 text-white lg:flex xl:px-16">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-28 -top-32 size-[420px] rounded-full bg-accent/25 blur-[110px]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-[0.16]"
          style={{
            backgroundImage:
              'linear-gradient(rgba(255,255,255,0.12) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.12) 1px, transparent 1px)',
            backgroundSize: '56px 56px',
            maskImage: 'radial-gradient(ellipse 80% 60% at 30% 35%, black 10%, transparent 75%)',
            WebkitMaskImage: 'radial-gradient(ellipse 80% 60% at 30% 35%, black 10%, transparent 75%)',
          }}
        />

        <div className="relative flex items-center gap-3">
          <span className="grid size-11 place-items-center rounded-xl bg-accent text-white shadow-[0_8px_24px_-8px_rgb(114_87_232/0.9)]">
            <Activity aria-hidden="true" className="size-[22px]" strokeWidth={2.2} />
          </span>
          <div>
            <p className="text-[15px] font-semibold leading-tight tracking-[-0.01em]">Campaign Monitor</p>
            <p className="text-[11px] font-medium tracking-[0.01em] text-white/45">AI Monitoring System</p>
          </div>
        </div>

        <div className="relative max-w-[470px] py-10">
          <p className="inline-flex items-center gap-2 rounded-full border border-white/[0.12] bg-white/[0.05] px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-white/70">
            <FlaskConical aria-hidden="true" className="size-3.5 text-amber-300" />
            Data Dummy · Simulasi
          </p>
          <h1 className="mt-6 text-[2.35rem] font-semibold leading-[1.1] tracking-[-0.035em] xl:text-[2.9rem]">
            <span className="block">Pantau performa kampanye,</span>
            <span className="block text-[#bfb1ff]">tangkap anomali lebih awal.</span>
          </h1>
          <p className="mt-5 max-w-[420px] text-[15px] leading-relaxed text-white/55">
            Sistem monitoring kampanye iklan berbasis AI yang membantu tim melihat penyimpangan biaya dan konversi,
            memahami penyebabnya, lalu menindaklanjutinya.
          </p>

          <ul className="mt-10 space-y-5">
            {HIGHLIGHTS.map((item) => {
              const Icon = item.icon;
              return (
                <li key={item.title} className="flex gap-3.5">
                  <span className="mt-0.5 grid size-10 shrink-0 place-items-center rounded-xl border border-white/[0.1] bg-white/[0.05] text-[#bfb1ff]">
                    <Icon aria-hidden="true" className="size-[18px]" />
                  </span>
                  <div>
                    <p className="text-[13.5px] font-semibold text-white/90">{item.title}</p>
                    <p className="mt-0.5 text-[13px] leading-relaxed text-white/45">{item.text}</p>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>

        <p className="relative text-xs text-white/35">Seluruh data pada sistem ini adalah data dummy hasil simulasi.</p>
      </section>

      {/* Panel formulir */}
      <section className="relative flex flex-col bg-white px-5 py-8 sm:px-10 lg:justify-center lg:px-14 xl:px-20">
        <div className="mb-8 flex items-center gap-3 lg:hidden">
          <span className="grid size-10 place-items-center rounded-xl bg-accent text-white shadow-[0_6px_18px_-6px_rgb(114_87_232/0.8)]">
            <Activity aria-hidden="true" className="size-5" strokeWidth={2.2} />
          </span>
          <div>
            <p className="text-[15px] font-semibold leading-tight tracking-[-0.01em] text-ink">Campaign Monitor</p>
            <p className="text-[11px] font-medium tracking-[0.01em] text-muted">AI Monitoring System · Data Dummy</p>
          </div>
        </div>

        <div className="mx-auto w-full max-w-[420px]">
          <h2 className="text-2xl font-semibold tracking-[-0.03em] text-ink sm:text-[1.75rem]">
            {isRegister ? 'Buat akun baru' : 'Masuk ke akun Anda'}
          </h2>
          <p className="mt-1.5 text-sm leading-relaxed text-muted">
            {isRegister
              ? 'Daftar sebagai Marketing Staff untuk menginput performa, menjalankan analisis AI, dan menindaklanjuti rekomendasi.'
              : 'Gunakan email dan kata sandi akun Anda, atau daftar sebagai Marketing Staff untuk mulai memakai sistem monitoring.'}
          </p>

          {sessionExpired && (
            <InlineAlert tone="warn" className="mt-5">
              Sesi Anda telah berakhir. Silakan masuk kembali untuk melanjutkan.
            </InlineAlert>
          )}

          <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-4">
            {error && (
              <InlineAlert tone="danger" title={isRegister ? 'Pendaftaran gagal' : 'Tidak dapat masuk'}>
                {error}
              </InlineAlert>
            )}

            {isRegister && (
              <div>
                <label htmlFor="register-name" className="label">
                  Nama lengkap
                </label>
                <div className="relative">
                  <UserRound
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
                  />
                  <input
                    id="register-name"
                    type="text"
                    className="input pl-9"
                    placeholder="Nama lengkap Anda"
                    value={fullName}
                    onChange={(event) => setFullName(event.target.value)}
                    autoComplete="name"
                    minLength={2}
                    maxLength={100}
                    autoFocus
                    disabled={submitting}
                  />
                </div>
              </div>
            )}

            <div>
              <label htmlFor={isRegister ? 'register-email' : 'login-email'} className="label">
                Email
              </label>
              <div className="relative">
                <Mail
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
                />
                <input
                  id={isRegister ? 'register-email' : 'login-email'}
                  type="email"
                  className="input pl-9"
                  placeholder="nama@monitor.local"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  autoComplete="username"
                  autoFocus={!isRegister}
                  disabled={submitting}
                />
              </div>
            </div>

            <div>
              <label htmlFor={isRegister ? 'register-password' : 'login-password'} className="label">
                Kata sandi
              </label>
              <div className="relative">
                <LockKeyhole
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
                />
                <input
                  id={isRegister ? 'register-password' : 'login-password'}
                  type={showPassword ? 'text' : 'password'}
                  className="input pl-9 pr-11"
                  placeholder={isRegister ? 'Minimal 8 karakter' : 'Masukkan kata sandi'}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete={isRegister ? 'new-password' : 'current-password'}
                  minLength={isRegister ? MIN_PASSWORD_LENGTH : undefined}
                  maxLength={128}
                  disabled={submitting}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((current) => !current)}
                  className="absolute inset-y-0 right-1 my-auto grid size-9 place-items-center rounded-lg text-muted transition-colors hover:bg-neutral-soft hover:text-ink"
                  aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                >
                  {showPassword ? <EyeOff aria-hidden="true" className="size-[18px]" /> : <Eye aria-hidden="true" className="size-[18px]" />}
                </button>
              </div>
            </div>

            {isRegister && (
              <div>
                <label htmlFor="register-confirm" className="label">
                  Konfirmasi kata sandi
                </label>
                <div className="relative">
                  <LockKeyhole
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
                  />
                  <input
                    id="register-confirm"
                    type={showPassword ? 'text' : 'password'}
                    className="input pl-9"
                    placeholder="Ulangi kata sandi"
                    value={confirmPassword}
                    onChange={(event) => setConfirmPassword(event.target.value)}
                    autoComplete="new-password"
                    maxLength={128}
                    disabled={submitting}
                  />
                </div>
              </div>
            )}

            <button type="submit" className="btn btn-primary btn-lg mt-1 w-full" disabled={submitting}>
              {submitting ? (
                <>
                  <Spinner />
                  Memproses…
                </>
              ) : isRegister ? (
                <>
                  <UserPlus aria-hidden="true" className="size-4" />
                  Buat akun &amp; masuk
                </>
              ) : (
                <>
                  Masuk
                  <ArrowRight aria-hidden="true" className="size-4" />
                </>
              )}
            </button>
          </form>

          <p className="mt-5 text-center text-sm text-muted">
            {isRegister ? (
              <>
                Sudah punya akun?{' '}
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  disabled={submitting}
                  className="font-semibold text-accent underline-offset-4 transition-colors hover:text-accent-hover hover:underline disabled:opacity-60"
                >
                  Masuk di sini
                </button>
              </>
            ) : (
              <>
                Belum punya akun?{' '}
                <button
                  type="button"
                  onClick={() => switchMode('register')}
                  disabled={submitting}
                  className="font-semibold text-accent underline-offset-4 transition-colors hover:text-accent-hover hover:underline disabled:opacity-60"
                >
                  Daftar sebagai Marketing Staff
                </button>
              </>
            )}
          </p>

          {isRegister && (
            <div className="mt-6 flex items-start gap-3 rounded-xl border border-line bg-surface-soft px-4 py-3.5">
              <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent">
                <ShieldCheck aria-hidden="true" className="size-4" />
              </span>
              <div className="text-xs leading-relaxed text-muted">
                <p className="font-semibold text-ink">Role akun baru: Marketing Staff</p>
                <p className="mt-1">
                  Pendaftaran mandiri selalu menghasilkan akun Marketing Staff. Akses Admin tetap dikelola oleh Admin
                  yang sudah ada melalui menu Kelola Pengguna.
                </p>
              </div>
            </div>
          )}

          {!isRegister && (
            <>
              <div className="mt-7 flex items-center gap-3">
                <span className="h-px flex-1 bg-line" aria-hidden="true" />
                <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">Akun demo · Data Dummy</span>
                <span className="h-px flex-1 bg-line" aria-hidden="true" />
              </div>

              <div className="mt-4 grid grid-cols-1 gap-2.5">
                {DEMO_ACCOUNTS.map((demo) => {
                  const Icon = demo.icon;
                  return (
                    <button
                      key={demo.email}
                      type="button"
                      onClick={() => fillDemo(demo)}
                      disabled={submitting}
                      className="group flex items-start gap-3 rounded-xl border border-line bg-surface-soft px-3.5 py-3 text-left transition-all duration-150 hover:border-accent-line hover:bg-white hover:shadow-pop disabled:opacity-60"
                    >
                      <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent">
                        <Icon aria-hidden="true" className="size-4" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold text-ink">
                          {demo.role}
                          <span className="ml-2 font-normal text-muted">· isi otomatis</span>
                        </span>
                        <span className="mt-0.5 block truncate text-xs text-muted">{demo.description}</span>
                        <span className="mt-1 block break-all font-mono text-[11px] text-ink-soft">
                          {demo.email} / {demo.password}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
              <p className="mt-3 text-[11.5px] leading-relaxed text-muted">
                Klik salah satu akun demo untuk mengisi formulir secara otomatis, lalu tekan Masuk.
              </p>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
