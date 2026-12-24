import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, EyeOff, Pencil, Save, UserPlus, Users } from 'lucide-react';
import clsx from 'clsx';
import { api, errorMessage, isApiError } from '../lib/api';
import type { Role, User, UserCreatePayload, UserUpdatePayload } from '../lib/types';
import { formatDate, initials } from '../lib/format';
import { useAuth } from '../auth/AuthProvider';
import { PageHeader } from '../components/PageHeader';
import { Badge, RoleBadge } from '../components/Badge';
import { Modal } from '../components/Modal';
import { EmptyState, ErrorState, InlineAlert } from '../components/States';
import { useToast } from '../components/Toast';

const ROLE_OPTIONS: Array<{ value: Role; label: string }> = [
  { value: 'marketing_staff', label: 'Marketing Staff' },
  { value: 'admin', label: 'Admin' },
];

interface UserFormValues {
  full_name: string;
  email: string;
  password: string;
  role: Role;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validateUserForm(values: UserFormValues, isEdit: boolean): Record<string, string> {
  const errors: Record<string, string> = {};
  const fullName = values.full_name.trim();
  if (fullName.length < 2) errors.full_name = 'Nama lengkap minimal 2 karakter.';
  else if (fullName.length > 100) errors.full_name = 'Nama lengkap maksimal 100 karakter.';

  if (!isEdit) {
    const email = values.email.trim().toLowerCase();
    if (!email) {
      errors.email = 'Email wajib diisi.';
    } else if (email.length < 5 || email.length > 254 || !EMAIL_PATTERN.test(email)) {
      errors.email = 'Format email tidak valid. Contoh: nama@perusahaan.com';
    }
    if (!values.password) {
      errors.password = 'Kata sandi wajib diisi.';
    } else if (values.password.length < 8) {
      errors.password = 'Kata sandi minimal 8 karakter.';
    } else if (values.password.length > 128) {
      errors.password = 'Kata sandi maksimal 128 karakter.';
    }
  } else if (values.password) {
    if (values.password.length < 8) errors.password = 'Kata sandi baru minimal 8 karakter.';
    else if (values.password.length > 128) errors.password = 'Kata sandi baru maksimal 128 karakter.';
  }

  if (!ROLE_OPTIONS.some((option) => option.value === values.role)) {
    errors.role = 'Pilih role yang tersedia.';
  }
  return errors;
}

export default function UsersPage() {
  const { user: currentUser, syncUser } = useAuth();
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<User | null>(null);

  const query = useQuery({
    queryKey: ['users'],
    queryFn: api.users,
    staleTime: 15_000,
  });

  const users = query.data?.users ?? [];
  const adminCount = users.filter((item) => item.role === 'admin').length;
  const staffCount = users.length - adminCount;

  const openCreate = () => {
    setEditing(null);
    setFormOpen(true);
  };

  const openEdit = (target: User) => {
    setEditing(target);
    setFormOpen(true);
  };

  const closeForm = () => setFormOpen(false);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Kelola Pengguna"
        description="Halaman khusus Admin. Tambah akun Admin atau Marketing Staff, perbarui nama, role, dan kata sandi. Pengguna umum juga dapat mendaftar sendiri sebagai Marketing Staff dari halaman Masuk. Role akun Anda sendiri tidak dapat diubah dari halaman ini."
        actions={
          <button type="button" className="btn btn-primary" onClick={openCreate}>
            <UserPlus aria-hidden="true" className="size-4" />
            Tambah Pengguna
          </button>
        }
      />

      {query.isLoading && !query.data && (
        <div className="card space-y-3 p-5" aria-hidden="true">
          {[0, 1, 2, 3].map((index) => (
            <div key={index} className="skeleton h-12 w-full" />
          ))}
        </div>
      )}

      {query.isError && !query.data && (
        <ErrorState
          title="Daftar pengguna gagal dimuat"
          message={errorMessage(query.error, 'Daftar pengguna tidak dapat dimuat. Silakan coba lagi.')}
          onRetry={() => query.refetch()}
        />
      )}

      {query.data && (
        <section className="card overflow-hidden" aria-label="Daftar pengguna">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-4 sm:px-5">
            <div>
              <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-ink">Daftar Pengguna</h2>
              <p className="mt-0.5 text-xs text-muted">
                {query.isFetching
                  ? 'Memperbarui data…'
                  : `${users.length} pengguna · ${adminCount} Admin · ${staffCount} Marketing Staff`}
              </p>
            </div>
            <p className="text-xs text-muted">Akun dengan email dan kata sandi aktif dapat langsung masuk ke sistem.</p>
          </div>

          {users.length === 0 ? (
            <div className="p-5">
              <EmptyState
                compact
                icon={Users}
                title="Belum ada pengguna"
                description="Tambahkan akun pertama agar sistem dapat digunakan."
                action={
                  <button type="button" className="btn btn-primary btn-sm" onClick={openCreate}>
                    <UserPlus aria-hidden="true" className="size-4" />
                    Tambah Pengguna
                  </button>
                }
              />
            </div>
          ) : (
            <div className="table-scroll">
              <table className="data min-w-[820px]">
                <thead>
                  <tr>
                    <th>Nama</th>
                    <th>Email</th>
                    <th>Role</th>
                    <th>Dibuat</th>
                    <th className="right">Aksi</th>
                  </tr>
                </thead>
                <tbody className={query.isFetching ? 'opacity-70 transition-opacity' : 'transition-opacity'}>
                  {users.map((item) => {
                    const isSelf = item.id === currentUser?.id;
                    return (
                      <tr key={item.id}>
                        <td>
                          <div className="flex items-center gap-3">
                            <span
                              className={clsx(
                                'grid size-9 shrink-0 place-items-center rounded-full text-xs font-bold',
                                item.role === 'admin' ? 'bg-navy text-white' : 'bg-accent-soft text-accent-ink',
                              )}
                              aria-hidden="true"
                            >
                              {initials(item.full_name)}
                            </span>
                            <div className="min-w-0">
                              <p className="flex flex-wrap items-center gap-1.5 font-semibold text-ink">
                                {item.full_name}
                                {isSelf && (
                                  <Badge tone="accent" dot={false}>
                                    Anda
                                  </Badge>
                                )}
                              </p>
                              <p className="mt-0.5 text-xs text-muted">
                                {item.role === 'admin'
                                  ? 'Kelola pengguna, data kampanye, dan laporan keseluruhan'
                                  : 'Input performa, analisis AI, dan tindak lanjut'}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="whitespace-nowrap text-ink-soft">{item.email}</td>
                        <td>
                          <RoleBadge role={item.role} label={item.role_label} />
                        </td>
                        <td className="whitespace-nowrap text-xs text-muted">
                          {formatDate(item.created_at.slice(0, 10))}
                        </td>
                        <td className="right">
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => openEdit(item)}
                            aria-label={`Edit pengguna ${item.full_name}`}
                          >
                            <Pencil aria-hidden="true" className="size-3.5" />
                            Edit
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {formOpen && (
        <UserFormModal
          key={editing?.id ?? 'new'}
          user={editing}
          isSelf={Boolean(editing && editing.id === currentUser?.id)}
          onClose={closeForm}
          onSaved={(saved) => {
            if (currentUser && saved.id === currentUser.id) syncUser(saved);
          }}
        />
      )}
    </div>
  );
}

function UserFormModal({
  user,
  isSelf,
  onClose,
  onSaved,
}: {
  user: User | null;
  isSelf: boolean;
  onClose: () => void;
  onSaved: (user: User) => void;
}) {
  const isEdit = Boolean(user);
  const queryClient = useQueryClient();
  const { notify } = useToast();

  const [values, setValues] = useState<UserFormValues>(() => ({
    full_name: user?.full_name ?? '',
    email: user?.email ?? '',
    password: '',
    role: user?.role ?? 'marketing_staff',
  }));
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: (input: { create?: UserCreatePayload; update?: UserUpdatePayload }) => {
      if (input.create) return api.createUser(input.create);
      if (!user || !input.update) return Promise.reject(new Error('Pengguna tidak ditemukan.'));
      return api.updateUser(user.id, input.update);
    },
    onSuccess: (response) => {
      notify('success', response.message);
      onSaved(response.user);
      queryClient.invalidateQueries();
      onClose();
    },
    onError: (error) => {
      if (isApiError(error)) {
        const fields = { ...error.fields };
        const formFieldError = fields.form;
        delete fields.form;
        setFieldErrors(fields);
        if (error.code === 'email_taken' && !fields.email) {
          setFieldErrors({ email: 'Email sudah terdaftar.' });
          setFormError(null);
        } else if (Object.keys(fields).length === 0) {
          setFormError(error.message);
        } else {
          setFormError(formFieldError ?? null);
        }
      } else {
        setFormError(errorMessage(error, 'Data pengguna gagal disimpan. Silakan coba lagi.'));
      }
    },
  });

  const updateField = (patch: Partial<UserFormValues>) => {
    setValues((current) => ({ ...current, ...patch }));
    const keys = Object.keys(patch) as Array<keyof UserFormValues>;
    setFieldErrors((current) => {
      if (!keys.some((key) => current[key])) return current;
      const next = { ...current };
      keys.forEach((key) => delete next[key]);
      return next;
    });
    setFormError(null);
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const errors = validateUserForm(values, isEdit);
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setFormError(null);
      return;
    }
    setFieldErrors({});
    setFormError(null);

    if (user) {
      const update: UserUpdatePayload = {};
      const trimmedName = values.full_name.trim();
      if (trimmedName !== user.full_name) update.full_name = trimmedName;
      if (!isSelf && values.role !== user.role) update.role = values.role;
      if (values.password) update.password = values.password;
      if (Object.keys(update).length === 0) {
        setFormError('Tidak ada perubahan yang perlu disimpan.');
        return;
      }
      mutation.mutate({ update });
    } else {
      mutation.mutate({
        create: {
          full_name: values.full_name.trim(),
          email: values.email.trim().toLowerCase(),
          password: values.password,
          role: values.role,
        },
      });
    }
  };

  const roleHint = isSelf
    ? 'Role akun sendiri tidak dapat diubah. Minta Admin lain untuk mengubahnya.'
    : values.role === 'admin'
      ? 'Admin: mengelola pengguna dan data master kampanye, memantau dashboard, aktivitas analisis, serta laporan keseluruhan. Tidak meng-input performa atau menjalankan analisis AI.'
      : 'Marketing Staff: input performa & impor CSV, menjalankan analisis AI, menindaklanjuti anomali, dan melihat laporan per kampanye. Tidak mengelola pengguna atau data master kampanye.';

  return (
    <Modal
      open
      onClose={() => {
        if (!mutation.isPending) onClose();
      }}
      title={isEdit ? 'Edit Pengguna' : 'Tambah Pengguna'}
      description={
        isEdit
          ? 'Perbarui nama, role, atau kata sandi pengguna. Email tidak dapat diubah.'
          : 'Buat akun baru. Pengguna dapat langsung masuk menggunakan email dan kata sandi yang Anda buat.'
      }
      size="md"
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={mutation.isPending}>
            Batal
          </button>
          <button type="submit" form="user-form" className="btn btn-primary" disabled={mutation.isPending}>
            <Save aria-hidden="true" className="size-4" />
            {mutation.isPending ? 'Menyimpan…' : isEdit ? 'Simpan Perubahan' : 'Simpan Pengguna'}
          </button>
        </>
      }
    >
      <form id="user-form" onSubmit={handleSubmit} noValidate className="space-y-4">
        {formError && <InlineAlert tone="danger">{formError}</InlineAlert>}

        <div>
          <label htmlFor="user-full-name" className="label">
            Nama lengkap
          </label>
          <input
            id="user-full-name"
            className="input"
            value={values.full_name}
            onChange={(event) => updateField({ full_name: event.target.value })}
            placeholder="Contoh: Siti Rahma"
            maxLength={100}
            autoComplete="off"
            autoFocus
            aria-invalid={Boolean(fieldErrors.full_name)}
          />
          {fieldErrors.full_name && <p className="field-error">{fieldErrors.full_name}</p>}
        </div>

        <div>
          <label htmlFor="user-email" className="label">
            Email
          </label>
          <input
            id="user-email"
            type="email"
            className="input"
            value={values.email}
            onChange={(event) => updateField({ email: event.target.value })}
            placeholder="nama@perusahaan.com"
            maxLength={254}
            autoComplete="off"
            disabled={isEdit}
            aria-invalid={Boolean(fieldErrors.email)}
            aria-describedby="user-email-hint"
          />
          {fieldErrors.email ? (
            <p className="field-error">{fieldErrors.email}</p>
          ) : (
            <p id="user-email-hint" className="mt-1.5 text-xs text-muted">
              {isEdit
                ? 'Email tidak dapat diubah karena dipakai sebagai identitas masuk.'
                : 'Email digunakan untuk masuk dan tidak dapat diubah setelah akun dibuat.'}
            </p>
          )}
        </div>

        <div>
          <div className="flex items-baseline justify-between gap-2">
            <label htmlFor="user-password" className="label">
              {isEdit ? 'Kata sandi baru (opsional)' : 'Kata sandi'}
            </label>
            <span className="mb-1.5 text-[11px] text-muted">Minimal 8 karakter</span>
          </div>
          <div className="relative">
            <input
              id="user-password"
              type={showPassword ? 'text' : 'password'}
              className="input pr-11"
              value={values.password}
              onChange={(event) => updateField({ password: event.target.value })}
              placeholder={isEdit ? 'Kosongkan jika tidak diubah' : 'Buat kata sandi awal'}
              maxLength={128}
              autoComplete="new-password"
              aria-invalid={Boolean(fieldErrors.password)}
              aria-describedby="user-password-hint"
            />
            <button
              type="button"
              className="absolute right-1 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-lg text-muted transition-colors hover:bg-neutral-soft hover:text-ink"
              onClick={() => setShowPassword((current) => !current)}
              aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
              aria-pressed={showPassword}
              aria-controls="user-password"
            >
              {showPassword ? <EyeOff aria-hidden="true" className="size-4" /> : <Eye aria-hidden="true" className="size-4" />}
            </button>
          </div>
          {fieldErrors.password ? (
            <p className="field-error">{fieldErrors.password}</p>
          ) : (
            <p id="user-password-hint" className="mt-1.5 text-xs text-muted">
              {isEdit
                ? 'Isi hanya jika ingin mereset kata sandi pengguna. Minimal 8 karakter.'
                : 'Gunakan minimal 8 karakter. Sampaikan kata sandi ini kepada pemilik akun.'}
            </p>
          )}
        </div>

        <div>
          <label htmlFor="user-role" className="label">
            Role
          </label>
          <select
            id="user-role"
            className="select"
            value={values.role}
            onChange={(event) => updateField({ role: event.target.value as Role })}
            disabled={isSelf}
            aria-invalid={Boolean(fieldErrors.role)}
            aria-describedby="user-role-hint"
          >
            {ROLE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          {fieldErrors.role ? (
            <p className="field-error">{fieldErrors.role}</p>
          ) : (
            <p id="user-role-hint" className="mt-1.5 text-xs text-muted">
              {roleHint}
            </p>
          )}
        </div>

        {isEdit && isSelf && (
          <InlineAlert tone="info">
            Anda sedang mengubah akun sendiri. Nama dan kata sandi dapat diperbarui; role tidak dapat diubah.
          </InlineAlert>
        )}
      </form>
    </Modal>
  );
}
