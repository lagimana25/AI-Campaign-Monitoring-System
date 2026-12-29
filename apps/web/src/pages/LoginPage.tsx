import { useEffect, useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Eye,
  EyeOff,
  FlaskConical,
  Gauge,
  Lightbulb,
  LockKeyhole,
  Mail,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  UserPlus,
  UserRound,
  type LucideIcon,
} from 'lucide-react';
import clsx from 'clsx';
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

const HIGHLIGHTS: Array<{ icon: LucideIcon; title: string; text: string }> = [
  { icon: Gauge, title: 'Real-Time Monitoring', text: 'Pantau biaya, klik, dan konversi kampanye dalam satu dashboard.' },
  { icon: Sparkles, title: 'AI-Powered Insights', text: 'Isolation Forest menemukan anomali beserta alasan dan saran.' },
  { icon: TrendingUp, title: 'Data-Driven Decisions', text: 'Rekomendasi optimasi yang jelas dan siap ditindaklanjuti.' },
];

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 8;

type AuthMode = 'login' | 'register';
type FieldKey = 'fullName' | 'email' | 'password' | 'confirmPassword';

interface LocationState {
  from?: { pathname?: string; search?: string };
}

function HeroIllustration() {
  return (
    <div className="relative w-full max-w-[600px]">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -inset-6 rounded-[36px] bg-[radial-gradient(closest-side,rgb(124_108_255/0.4),transparent)] blur-2xl"
      />

      {/* Kartu dashboard utama */}
      <div
        role="img"
        aria-label="Ilustrasi dashboard AI monitoring: grafik performa kampanye dengan garis tren biaya dan konversi, indikator status normal, serta kartu AI insight dan peringatan anomali."
        className="glass-card anim-float-slow relative rounded-[22px] p-3.5 sm:p-4 xl:w-[calc(100%-200px)]"
      >
        <div aria-hidden="true">
          <div className="flex items-center gap-2">
            <span className="flex shrink-0 gap-1.5">
              <span className="size-1.5 rounded-full bg-white/25" />
              <span className="size-1.5 rounded-full bg-white/25" />
              <span className="size-1.5 rounded-full bg-white/25" />
            </span>
            <span className="min-w-0 truncate text-[11px] font-semibold tracking-[0.01em] text-white/80">
              Campaign Performance Overview
            </span>
            <span className="ml-auto inline-flex shrink-0 items-center gap-1.5 rounded-full border border-emerald-300/25 bg-emerald-400/10 px-2 py-0.5 text-[9.5px] font-semibold text-emerald-200">
              <span className="status-ping size-1.5 rounded-full bg-emerald-300" />
              Live
            </span>
          </div>

          <div className="mt-3 grid grid-cols-3 gap-2">
            <div className="min-w-0 rounded-xl border border-white/10 bg-white/[0.06] px-2.5 py-2">
              <p className="truncate text-[8.5px] font-semibold uppercase tracking-[0.1em] text-white/45">Biaya Iklan</p>
              <p className="num mt-1 truncate text-[13.5px] font-bold text-white">Rp 128,4 jt</p>
              <p className="mt-0.5 truncate text-[9px] font-medium text-emerald-300">+8,2% vs lalu</p>
            </div>
            <div className="min-w-0 rounded-xl border border-white/10 bg-white/[0.06] px-2.5 py-2">
              <p className="truncate text-[8.5px] font-semibold uppercase tracking-[0.1em] text-white/45">Konversi</p>
              <p className="num mt-1 truncate text-[13.5px] font-bold text-white">1.284</p>
              <p className="mt-0.5 truncate text-[9px] font-medium text-emerald-300">+14,6% vs lalu</p>
            </div>
            <div className="min-w-0 rounded-xl border border-white/10 bg-white/[0.06] px-2.5 py-2">
              <p className="truncate text-[8.5px] font-semibold uppercase tracking-[0.1em] text-white/45">Status AI</p>
              <p className="mt-1 flex items-center gap-1.5 text-[12px] font-bold text-white">
                <span className="size-1.5 shrink-0 rounded-full bg-emerald-300" />
                Normal
              </p>
              <p className="mt-0.5 truncate text-[9px] font-medium text-white/45">10 kampanye</p>
            </div>
          </div>

          <div className="relative mt-3 overflow-hidden rounded-xl border border-white/10 bg-[#0c0a2e]/55 px-1.5 pb-5 pt-2.5">
            <svg viewBox="0 0 480 140" className="h-auto w-full" preserveAspectRatio="none" aria-hidden="true">
              <defs>
                <linearGradient id="heroCostFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#8b7dff" stopOpacity="0.45" />
                  <stop offset="100%" stopColor="#8b7dff" stopOpacity="0" />
                </linearGradient>
                <linearGradient id="heroCostLine" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor="#a99fff" />
                  <stop offset="55%" stopColor="#c4bcff" />
                  <stop offset="100%" stopColor="#7dd3fc" />
                </linearGradient>
              </defs>

              {[24, 56, 88, 120].map((y) => (
                <line key={y} x1="0" y1={y} x2="480" y2={y} stroke="rgba(255,255,255,0.07)" strokeWidth="1" />
              ))}

              {/* Batang volume biaya */}
              {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((index) => {
                const heights = [30, 43, 36, 54, 48, 69, 59, 85, 74, 97, 89, 110];
                const h = heights[index];
                return (
                  <rect
                    key={index}
                    x={10 + index * 39}
                    y={126 - h}
                    width="18"
                    height={h}
                    rx="4"
                    fill="rgba(139,125,255,0.22)"
                    className="bar-rise"
                    style={{ animationDelay: `${0.25 + index * 0.06}s` }}
                  />
                );
              })}

              {/* Area di bawah garis utama */}
              <path
                className="chart-area-reveal"
                d="M0,103 C36,97 58,82 90,85 C122,88 142,55 176,61 C210,68 232,37 266,43 C300,50 326,28 356,33 C390,38 422,18 480,23 L480,133 L0,133 Z"
                fill="url(#heroCostFill)"
              />

              {/* Garis tren biaya (utama) */}
              <path
                d="M0,103 C36,97 58,82 90,85 C122,88 142,55 176,61 C210,68 232,37 266,43 C300,50 326,28 356,33 C390,38 422,18 480,23"
                fill="none"
                stroke="url(#heroCostLine)"
                strokeWidth="2.6"
                strokeLinecap="round"
                pathLength={1}
                className="svg-draw"
              />

              {/* Garis konversi */}
              <path
                d="M0,118 C50,113 72,104 104,108 C144,113 168,86 204,91 C244,97 268,76 304,79 C344,83 374,63 414,68 C444,71 462,58 480,61"
                fill="none"
                stroke="#7dd3fc"
                strokeWidth="2"
                strokeDasharray="5 6"
                strokeLinecap="round"
                opacity="0.8"
                pathLength={1}
                className="svg-draw-late"
              />

              {/* Titik anomali */}
              <g className="chart-area-reveal">
                <circle cx="266" cy="43" r="11" fill="rgba(251,113,133,0.22)" />
                <circle cx="266" cy="43" r="4.5" fill="#fb7185" stroke="#ffffff" strokeWidth="1.8" />
              </g>
            </svg>

            <div className="pointer-events-none absolute inset-x-2.5 bottom-1.5 flex items-center justify-between text-[8.5px] font-medium text-white/40">
              <span>Nov 01</span>
              <span>Nov 08</span>
              <span>Nov 15</span>
              <span>Nov 22</span>
              <span>Nov 30</span>
            </div>
          </div>
        </div>
      </div>

      {/* Kartu mini mengapung: AI Insight */}
      <div
        aria-hidden="true"
        className="anim-float glass-card absolute right-0 top-0 hidden w-[212px] rounded-2xl p-3 xl:block"
      >
        <div className="flex items-start gap-2.5">
          <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-indigo-400/80 to-violet-500/80 text-white shadow-[0_6px_16px_-6px_rgb(124_108_255/0.9)]">
            <Sparkles className="size-4" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[11.5px] font-semibold text-white">AI Insight</p>
            <p className="mt-0.5 text-[10.5px] leading-relaxed text-white/60">
              CPA turun 12% setelah optimasi audiens.
            </p>
            <span className="mt-1.5 flex items-center gap-1 whitespace-nowrap">
              <span className="typing-dot size-1 rounded-full bg-indigo-200" />
              <span className="typing-dot size-1 rounded-full bg-indigo-200 [animation-delay:0.15s]" />
              <span className="typing-dot size-1 rounded-full bg-indigo-200 [animation-delay:0.3s]" />
              <span className="ml-1 text-[9.5px] font-medium text-indigo-200/70">menganalisis 455 baris data</span>
            </span>
          </div>
        </div>
      </div>

      {/* Kartu mini mengapung: Anomali */}
      <div
        aria-hidden="true"
        className="anim-float-reverse glass-card absolute bottom-0 right-0 hidden w-[212px] rounded-2xl p-3 xl:block"
      >
        <div className="flex items-start gap-2.5">
          <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-rose-400/20 text-rose-200 ring-1 ring-rose-300/30">
            <AlertTriangle className="size-4" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[11.5px] font-semibold text-white">Anomali terdeteksi</p>
            <p className="mt-0.5 text-[10.5px] leading-relaxed text-white/60">
              Biaya melonjak 38% dari pola normal.
            </p>
            <p className="mt-1.5 text-[9.5px] font-semibold uppercase tracking-[0.08em] text-rose-200/80">
              Perlu tindak lanjut
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  const { status, login, register, sessionExpired, justLoggedOut, clearJustLoggedOut } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const state = location.state as LocationState | null;

  useEffect(() => {
    if (justLoggedOut) clearJustLoggedOut();
  }, [justLoggedOut, clearJustLoggedOut]);

  const [mode, setMode] = useState<AuthMode>('login');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<FieldKey, string>>>({});
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const redirectTo = state?.from?.pathname && state.from.pathname !== '/login'
    ? `${state.from.pathname}${state.from.search ?? ''}`
    : '/';

  if (status === 'authenticated' && !submitting) {
    return <Navigate to={redirectTo} replace />;
  }

  const isRegister = mode === 'register';

  const clearFieldError = (key: FieldKey) => {
    setFieldErrors((current) => {
      if (!current[key]) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
    setError(null);
  };

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setError(null);
    setFieldErrors({});
    setPassword('');
    setConfirmPassword('');
    setShowPassword(false);
  };

  const fillDemo = (demo: (typeof DEMO_ACCOUNTS)[number]) => {
    setEmail(demo.email);
    setPassword(demo.password);
    setError(null);
    setFieldErrors({});
  };

  const validateFields = (cleanEmail: string, cleanName: string): Partial<Record<FieldKey, string>> => {
    const next: Partial<Record<FieldKey, string>> = {};
    if (isRegister && cleanName.length < 2) {
      next.fullName = 'Nama lengkap minimal 2 karakter.';
    }
    if (!cleanEmail) {
      next.email = 'Email wajib diisi.';
    } else if (!EMAIL_PATTERN.test(cleanEmail)) {
      next.email = 'Format email tidak valid.';
    }
    if (!password) {
      next.password = 'Kata sandi wajib diisi.';
    } else if (isRegister && password.length < MIN_PASSWORD_LENGTH) {
      next.password = `Kata sandi minimal ${MIN_PASSWORD_LENGTH} karakter.`;
    }
    if (isRegister && confirmPassword !== password) {
      next.confirmPassword = 'Konfirmasi kata sandi tidak cocok.';
    }
    return next;
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting) return;
    setError(null);
    const cleanEmail = email.trim().toLowerCase();
    const cleanName = fullName.trim();

    const validation = validateFields(cleanEmail, cleanName);
    setFieldErrors(validation);
    const firstInvalid = (['fullName', 'email', 'password', 'confirmPassword'] as FieldKey[]).find((key) => validation[key]);
    if (firstInvalid) {
      const idMap: Record<FieldKey, string> = isRegister
        ? {
            fullName: 'register-name',
            email: 'register-email',
            password: 'register-password',
            confirmPassword: 'register-confirm',
          }
        : {
            fullName: 'login-email',
            email: 'login-email',
            password: 'login-password',
            confirmPassword: 'login-password',
          };
      window.requestAnimationFrame(() => document.getElementById(idMap[firstInvalid])?.focus());
      return;
    }

    setSubmitting(true);
    try {
      if (isRegister) {
        await register(cleanName, cleanEmail, password);
      } else {
        await login(cleanEmail, password);
      }
      navigate(redirectTo, { replace: true });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : isRegister
            ? 'Gagal membuat akun. Silakan coba lagi.'
            : 'Gagal masuk. Silakan coba lagi.',
      );
      setSubmitting(false);
    }
  };

  const inputClass = (key: FieldKey, extra = '') =>
    clsx('input h-11 pl-10 text-sm', key === 'password' || (isRegister && key === 'confirmPassword') ? 'pr-11' : '', extra);

  return (
    <div className="grid min-h-screen grid-cols-1 bg-white lg:grid-cols-[minmax(0,1.06fr)_minmax(0,0.94fr)]">
      {/* ============ Panel merek kiri ============ */}
      <section
        aria-label="Tentang AI Campaign Monitoring System"
        className="login-aurora relative isolate hidden overflow-hidden text-white lg:flex lg:min-h-screen lg:flex-col lg:justify-between lg:gap-4 lg:px-10 lg:py-7 xl:px-14"
      >
        <div aria-hidden="true" className="login-grid pointer-events-none absolute inset-0" />
        <div
          aria-hidden="true"
          className="login-orb -left-24 top-1/4 size-[340px] bg-[#6d5dff]/45"
        />
        <div
          aria-hidden="true"
          className="login-orb -right-20 top-10 size-[300px] bg-[#3b82f6]/30 [animation-delay:-6s]"
        />
        <div
          aria-hidden="true"
          className="login-orb bottom-[-120px] left-1/3 size-[360px] bg-[#a855f7]/30 [animation-delay:-11s]"
        />

        {/* Logo + chip data dummy */}
        <div className="anim-fade-up relative z-10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="grid size-11 place-items-center rounded-2xl bg-[linear-gradient(135deg,#7264ff_0%,#4b3bf0_100%)] text-white shadow-[0_10px_28px_-10px_rgb(110_92_255/0.95)] ring-1 ring-white/20">
              <Activity aria-hidden="true" className="size-[22px]" strokeWidth={2.2} />
            </span>
            <div>
              <p className="text-[15px] font-semibold leading-tight tracking-[-0.01em] text-white">
                Campaign Monitor
              </p>
              <p className="mt-0.5 text-[11px] font-medium tracking-[0.02em] text-white/50">
                AI Campaign Monitoring System
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-3 py-1.5 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-white/70 backdrop-blur-sm">
            <FlaskConical aria-hidden="true" className="size-3.5 text-amber-300" />
            Data Dummy
          </span>
        </div>

        {/* Hero */}
        <div className="relative z-10 my-auto max-w-[600px]">
          <p className="anim-fade-up anim-delay-1 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] px-3 py-1.5 text-[11px] font-semibold tracking-[0.02em] text-white/80 backdrop-blur-sm">
            <Sparkles aria-hidden="true" className="size-3.5 text-[#b7adff]" />
            AI Marketing Intelligence Platform
          </p>

          <h1 className="anim-fade-up anim-delay-2 mt-4 text-[1.9rem] font-semibold leading-[1.08] tracking-[-0.04em] text-white xl:mt-5 xl:text-[2.3rem] 2xl:text-[2.5rem]">
            Smarter Campaign,
            <span className="block bg-gradient-to-r from-[#c9c2ff] via-[#ffffff] to-[#9fb4ff] bg-clip-text text-transparent">
              Stronger Performance.
            </span>
          </h1>

          <p className="anim-fade-up anim-delay-3 mt-3 max-w-[500px] text-[13px] leading-relaxed text-white/60 xl:text-[14px]">
            Pantau performa kampanye secara real-time, deteksi anomali lebih awal dengan AI, dan ambil keputusan media
            lebih cepat dan terukur.
          </p>

          <div className="anim-fade-up anim-delay-4 mt-5 xl:mt-6">
            <HeroIllustration />
          </div>

          <ul className="anim-fade-up anim-delay-6 mt-6 grid grid-cols-3 gap-3 xl:mt-8">
            {HIGHLIGHTS.map((item) => {
              const Icon = item.icon;
              return (
                <li
                  key={item.title}
                  className="rounded-2xl border border-white/10 bg-white/[0.05] p-3 backdrop-blur-sm transition-colors duration-200 hover:border-white/20 hover:bg-white/[0.08]"
                >
                  <span className="grid size-8 place-items-center rounded-xl border border-white/10 bg-white/[0.07] text-[#c3bbff]">
                    <Icon aria-hidden="true" className="size-4" />
                  </span>
                  <p className="mt-2.5 text-[12px] font-semibold leading-snug text-white xl:text-[12.5px]">{item.title}</p>
                  <p className="mt-1 hidden text-[11px] leading-relaxed text-white/50 xl:block">{item.text}</p>
                </li>
              );
            })}
          </ul>
        </div>

        <p className="login-hero-footer anim-fade-up anim-delay-7 relative z-10 hidden text-[11px] text-white/40 xl:block">
          Seluruh data pada sistem ini adalah data dummy hasil simulasi.
        </p>
      </section>

      {/* ============ Panel formulir kanan ============ */}
      <section className="login-form-panel relative flex min-h-screen flex-col justify-center overflow-hidden bg-white px-5 py-8 sm:px-10 lg:px-12 xl:px-20">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_70%_50%_at_80%_0%,rgb(240_238_255/0.9),transparent_65%),radial-gradient(ellipse_60%_50%_at_0%_100%,rgb(245_244_252/0.9),transparent_70%)]"
        />

        {/* Header merek untuk mobile & tablet */}
        <div className="anim-fade-up relative mx-auto mb-7 flex w-full max-w-[430px] items-center justify-between gap-3 lg:hidden">
          <div className="flex items-center gap-3">
            <span className="grid size-10 place-items-center rounded-xl bg-[linear-gradient(135deg,#7264ff_0%,#4b3bf0_100%)] text-white shadow-[0_8px_22px_-8px_rgb(91_75_255/0.85)]">
              <Activity aria-hidden="true" className="size-5" strokeWidth={2.2} />
            </span>
            <div>
              <p className="text-[15px] font-semibold leading-tight tracking-[-0.01em] text-ink">Campaign Monitor</p>
              <p className="mt-0.5 text-[11px] font-medium text-muted">Smarter Campaign, Stronger Performance</p>
            </div>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-warn-line bg-warn-soft px-2.5 py-1 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-warn-ink">
            <FlaskConical aria-hidden="true" className="size-3.5" />
            Dummy
          </span>
        </div>

        <div className="anim-fade-up anim-delay-1 relative mx-auto w-full max-w-[430px]">
          <div className="login-card rounded-[24px] border border-line bg-white/95 p-5 shadow-[0_28px_70px_-32px_rgb(24_22_80/0.28),0_4px_14px_-8px_rgb(24_22_80/0.08)] backdrop-blur-sm sm:p-7">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-accent-line bg-accent-soft px-2.5 py-1 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-accent-ink">
              <Sparkles aria-hidden="true" className="size-3.5" />
              {isRegister ? 'Mulai bersama kami' : 'AI Campaign Monitoring'}
            </span>
            <h2 className="mt-3.5 text-[1.65rem] font-semibold leading-tight tracking-[-0.035em] text-ink sm:text-[1.85rem]">
              {isRegister ? 'Buat akun baru' : 'Welcome Back'}
            </h2>
            <p className="mt-1.5 text-[13.5px] leading-relaxed text-muted">
              {isRegister
                ? 'Daftar sebagai Marketing Staff untuk menginput performa, menjalankan analisis AI, dan menindaklanjuti rekomendasi.'
                : 'Masuk untuk melanjutkan pemantauan kampanye, analisis AI, dan laporan performa Anda.'}
            </p>

            {sessionExpired && (
              <InlineAlert tone="warn" className="mt-5">
                Sesi Anda telah berakhir. Silakan masuk kembali untuk melanjutkan.
              </InlineAlert>
            )}

            <form onSubmit={handleSubmit} noValidate className="login-form mt-6 space-y-4">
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
                      className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted"
                    />
                    <input
                      id="register-name"
                      type="text"
                      className={inputClass('fullName')}
                      placeholder="Nama lengkap Anda"
                      value={fullName}
                      onChange={(event) => {
                        setFullName(event.target.value);
                        clearFieldError('fullName');
                      }}
                      autoComplete="name"
                      minLength={2}
                      maxLength={100}
                      autoFocus
                      disabled={submitting}
                      aria-invalid={fieldErrors.fullName ? true : undefined}
                      aria-describedby={fieldErrors.fullName ? 'register-name-error' : undefined}
                    />
                  </div>
                  {fieldErrors.fullName && (
                    <p id="register-name-error" className="field-error" role="alert">
                      {fieldErrors.fullName}
                    </p>
                  )}
                </div>
              )}

              <div>
                <label htmlFor={isRegister ? 'register-email' : 'login-email'} className="label">
                  Email
                </label>
                <div className="relative">
                  <Mail
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted"
                  />
                  <input
                    id={isRegister ? 'register-email' : 'login-email'}
                    type="email"
                    className={inputClass('email')}
                    placeholder="nama@monitor.local"
                    value={email}
                    onChange={(event) => {
                      setEmail(event.target.value);
                      clearFieldError('email');
                    }}
                    autoComplete="username"
                    autoFocus={!isRegister}
                    disabled={submitting}
                    aria-invalid={fieldErrors.email ? true : undefined}
                    aria-describedby={fieldErrors.email ? `${isRegister ? 'register' : 'login'}-email-error` : undefined}
                  />
                </div>
                {fieldErrors.email && (
                  <p id={`${isRegister ? 'register' : 'login'}-email-error`} className="field-error" role="alert">
                    {fieldErrors.email}
                  </p>
                )}
              </div>

              <div>
                <label htmlFor={isRegister ? 'register-password' : 'login-password'} className="label">
                  Kata sandi
                </label>
                <div className="relative">
                  <LockKeyhole
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted"
                  />
                  <input
                    id={isRegister ? 'register-password' : 'login-password'}
                    type={showPassword ? 'text' : 'password'}
                    className={inputClass('password')}
                    placeholder={isRegister ? 'Minimal 8 karakter' : 'Masukkan kata sandi'}
                    value={password}
                    onChange={(event) => {
                      setPassword(event.target.value);
                      clearFieldError('password');
                    }}
                    autoComplete={isRegister ? 'new-password' : 'current-password'}
                    minLength={isRegister ? MIN_PASSWORD_LENGTH : undefined}
                    maxLength={128}
                    disabled={submitting}
                    aria-invalid={fieldErrors.password ? true : undefined}
                    aria-describedby={
                      fieldErrors.password ? `${isRegister ? 'register' : 'login'}-password-error` : undefined
                    }
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((current) => !current)}
                    className="absolute inset-y-0 right-1.5 my-auto grid size-8 place-items-center rounded-lg text-muted transition-colors hover:bg-accent-soft hover:text-accent-ink"
                    aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                    aria-pressed={showPassword}
                    title={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                  >
                    {showPassword ? (
                      <EyeOff aria-hidden="true" className="size-[17px]" />
                    ) : (
                      <Eye aria-hidden="true" className="size-[17px]" />
                    )}
                  </button>
                </div>
                {fieldErrors.password && (
                  <p id={`${isRegister ? 'register' : 'login'}-password-error`} className="field-error" role="alert">
                    {fieldErrors.password}
                  </p>
                )}
              </div>

              {isRegister && (
                <div>
                  <label htmlFor="register-confirm" className="label">
                    Konfirmasi kata sandi
                  </label>
                  <div className="relative">
                    <LockKeyhole
                      aria-hidden="true"
                      className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted"
                    />
                    <input
                      id="register-confirm"
                      type={showPassword ? 'text' : 'password'}
                      className={inputClass('confirmPassword')}
                      placeholder="Ulangi kata sandi"
                      value={confirmPassword}
                      onChange={(event) => {
                        setConfirmPassword(event.target.value);
                        clearFieldError('confirmPassword');
                      }}
                      autoComplete="new-password"
                      maxLength={128}
                      disabled={submitting}
                      aria-invalid={fieldErrors.confirmPassword ? true : undefined}
                      aria-describedby={fieldErrors.confirmPassword ? 'register-confirm-error' : undefined}
                    />
                  </div>
                  {fieldErrors.confirmPassword && (
                    <p id="register-confirm-error" className="field-error" role="alert">
                      {fieldErrors.confirmPassword}
                    </p>
                  )}
                </div>
              )}

              <button type="submit" className="btn btn-primary btn-lg mt-2 w-full" disabled={submitting}>
                {submitting ? (
                  <>
                    <Spinner />
                    {isRegister ? 'Membuat akun…' : 'Memverifikasi akun…'}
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

            <p className="mt-5 text-center text-[13px] text-muted">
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
              <div className="mt-5 flex items-start gap-3 rounded-2xl border border-accent-line/70 bg-accent-soft/60 px-4 py-3.5">
                <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-white text-accent shadow-xs">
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
                <div className="login-demo mt-6 flex items-center gap-3">
                  <span className="h-px flex-1 bg-line" aria-hidden="true" />
                  <span className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-muted">
                    Akun demo · Data Dummy
                  </span>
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
                        className="login-demo-card group flex items-start gap-3 rounded-2xl border border-line bg-surface-soft px-3.5 py-3 text-left transition-all duration-200 hover:-translate-y-0.5 hover:border-accent-line hover:bg-white hover:shadow-pop disabled:pointer-events-none disabled:opacity-60"
                      >
                        <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent-ink transition-colors group-hover:bg-accent group-hover:text-white">
                          <Icon aria-hidden="true" className="size-4" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span className="text-sm font-semibold text-ink">{demo.role}</span>
                            <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-muted ring-1 ring-line">
                              isi otomatis
                            </span>
                          </span>
                          <span className="login-demo-desc mt-0.5 block text-xs text-muted">{demo.description}</span>
                          <span className="mt-1 block break-all font-mono text-[11px] text-ink-soft">
                            {demo.email} / {demo.password}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
                <p className="mt-3 flex items-center justify-center gap-1.5 text-[11.5px] leading-relaxed text-muted">
                  <Lightbulb aria-hidden="true" className="size-3.5 shrink-0 text-warn" />
                  Klik salah satu akun demo untuk mengisi formulir otomatis, lalu tekan Masuk.
                </p>
              </>
            )}
          </div>

          <p className="login-footer mt-5 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-center text-[11px] text-muted">
            <span className="inline-flex items-center gap-1.5">
              <LockKeyhole aria-hidden="true" className="size-3.5" />
              Data tersimpan lokal di browser Anda
            </span>
            <span aria-hidden="true" className="text-line-strong">
              ·
            </span>
            <span>Data Dummy · Simulasi</span>
          </p>
        </div>
      </section>
    </div>
  );
}
