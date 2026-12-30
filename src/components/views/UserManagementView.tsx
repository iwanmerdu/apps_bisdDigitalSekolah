import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  KeyRound,
  Loader2,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';
import { createIsolatedAuthClient, getSupabaseClient } from '../../lib/supabase';
import { logActivity } from '../../lib/activityLogger';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { ROLE_LABELS, type UserProfile, type UserRole } from '../../types/database';

const ALL_ROLES: UserRole[] = ['administrator', 'operator', 'kepala_sekolah', 'viewer'];

function formatLastLogin(iso: string | null): string {
  if (!iso) return 'Belum pernah login';
  try {
    return new Intl.DateTimeFormat('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

interface UserFormValues {
  full_name: string;
  email: string;
  password: string;
  nip: string;
  phone: string;
  role: UserRole;
  is_active: boolean;
}

const EMPTY_FORM: UserFormValues = {
  full_name: '',
  email: '',
  password: '',
  nip: '',
  phone: '',
  role: 'operator',
  is_active: true,
};

export function UserManagementView() {
  const { profile, school, refreshSchoolContext } = useAuth();
  const toast = useToast();

  const [users, setUsers] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'ALL' | UserRole>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ALL');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserProfile | null>(null);
  const [form, setForm] = useState<UserFormValues>(EMPTY_FORM);
  const [submitting, setSubmitting] = useState(false);
  const [busyRowId, setBusyRowId] = useState<string | null>(null);

  const isAdmin = profile?.role === 'administrator';

  const loadUsers = useCallback(async () => {
    const client = getSupabaseClient();
    if (!client || !isAdmin) {
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const { data, error } = await client
        .from('user_profiles')
        .select('*')
        .order('created_at', { ascending: false });

      if (error) {
        throw new Error(error.message);
      }
      setUsers((data as UserProfile[] | null) ?? []);
    } catch (err) {
      toast.error(
        'Gagal Memuat Pengguna',
        err instanceof Error ? err.message : 'Terjadi kesalahan saat membaca user_profiles.',
      );
    } finally {
      setLoading(false);
    }
  }, [isAdmin, toast]);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== 'ALL' && u.role !== roleFilter) return false;
      if (statusFilter === 'ACTIVE' && !u.is_active) return false;
      if (statusFilter === 'INACTIVE' && u.is_active) return false;
      if (!q) return true;
      return (
        u.full_name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (u.nip ?? '').toLowerCase().includes(q)
      );
    });
  }, [users, search, roleFilter, statusFilter]);

  const openCreateModal = () => {
    setEditingUser(null);
    setForm(EMPTY_FORM);
    setModalOpen(true);
  };

  const openEditModal = (target: UserProfile) => {
    setEditingUser(target);
    setForm({
      full_name: target.full_name,
      email: target.email,
      password: '',
      nip: target.nip ?? '',
      phone: target.phone ?? '',
      role: target.role,
      is_active: target.is_active,
    });
    setModalOpen(true);
  };

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || !profile) return;

    const client = getSupabaseClient();
    if (!client) return;

    const cleanName = form.full_name.trim();
    const cleanEmail = form.email.trim().toLowerCase();
    if (!cleanName || !cleanEmail) {
      toast.error('Data Belum Lengkap', 'Nama lengkap dan email wajib diisi.');
      return;
    }

    setSubmitting(true);
    try {
      if (editingUser) {
        const isSelf = editingUser.id === profile.id;
        // Cegah perubahan role atau is_active milik sendiri di level payload & UI
        const updatePayload: Record<string, unknown> = {
          full_name: cleanName,
          nip: form.nip.trim() || null,
          phone: form.phone.trim() || null,
        };

        if (!isSelf) {
          updatePayload.role = form.role;
          updatePayload.is_active = form.is_active;
        }

        const { error } = await client
          .from('user_profiles')
          .update(updatePayload)
          .eq('id', editingUser.id);

        if (error) throw new Error(error.message);

        await logActivity({
          action: 'UPDATE',
          entityType: 'user_profiles',
          entityId: editingUser.id,
          description: isSelf
            ? `Memperbarui profil pribadi ${cleanName}.`
            : `Memperbarui akun ${cleanName} (role: ${form.role}, aktif: ${form.is_active ? 'ya' : 'tidak'}).`,
          metadata: { targetEmail: editingUser.email, role: isSelf ? editingUser.role : form.role },
          profile,
        });

        if (isSelf) {
          await refreshSchoolContext();
        }

        toast.success('Profil Pengguna Diperbarui', `Perubahan untuk ${cleanName} telah disimpan.`);
      } else {
        if (form.password.length < 8) {
          toast.error('Kata Sandi Terlalu Pendek', 'Kata sandi awal minimal 8 karakter.');
          setSubmitting(false);
          return;
        }

        const isolatedClient = createIsolatedAuthClient();
        if (!isolatedClient) {
          throw new Error('Klien autentikasi Supabase tidak tersedia.');
        }

        // Daftar user di Supabase Auth tanpa menimpa sesi Administrator aktif
        const { data: signUpData, error: signUpError } = await isolatedClient.auth.signUp({
          email: cleanEmail,
          password: form.password,
          options: {
            data: { full_name: cleanName },
          },
        });

        if (signUpError) {
          throw new Error(signUpError.message);
        }

        const createdUserId = signUpData.user?.id;
        if (!createdUserId) {
          throw new Error(
            'Supabase tidak mengembalikan ID pengguna baru. Pastikan email belum terdaftar atau pendaftaran Auth diaktifkan.',
          );
        }

        // Sinkronisasi profil lengkap & role melalui klien Administrator
        const profilePayload = {
          id: createdUserId,
          school_id: school?.id ?? profile.school_id ?? null,
          full_name: cleanName,
          email: cleanEmail,
          nip: form.nip.trim() || null,
          phone: form.phone.trim() || null,
          role: form.role,
          is_active: form.is_active,
        };

        const { error: upsertErr } = await client
          .from('user_profiles')
          .upsert(profilePayload, { onConflict: 'id' });

        if (upsertErr) {
          throw new Error(
            `Akun Auth dibuat, tetapi pembaruan profil gagal: ${upsertErr.message}`,
          );
        }

        await logActivity({
          action: 'CREATE',
          entityType: 'user_profiles',
          entityId: createdUserId,
          description: `Menambahkan pengguna baru ${cleanName} (${cleanEmail}) dengan role ${form.role}.`,
          metadata: { role: form.role, isActive: form.is_active },
          profile,
        });

        toast.success(
          'Pengguna Baru Ditambahkan',
          `Akun ${cleanEmail} terdaftar sebagai ${ROLE_LABELS[form.role]}.`,
        );
      }

      setModalOpen(false);
      await loadUsers();
    } catch (err) {
      toast.error(
        editingUser ? 'Gagal Memperbarui Pengguna' : 'Gagal Menambah Pengguna',
        err instanceof Error ? err.message : 'Terjadi kesalahan pada server.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleActive = async (target: UserProfile) => {
    if (!isAdmin || !profile) return;
    if (target.id === profile.id) {
      toast.warning(
        'Aksi Ditolak',
        'Anda tidak diperbolehkan menonaktifkan akun Anda sendiri.',
      );
      return;
    }

    const client = getSupabaseClient();
    if (!client) return;

    const nextActive = !target.is_active;
    setBusyRowId(target.id);
    try {
      const { error } = await client
        .from('user_profiles')
        .update({ is_active: nextActive })
        .eq('id', target.id);

      if (error) throw new Error(error.message);

      await logActivity({
        action: 'UPDATE',
        entityType: 'user_profiles',
        entityId: target.id,
        description: `${nextActive ? 'Mengaktifkan' : 'Menonaktifkan'} akun pengguna ${target.full_name} (${target.email}).`,
        metadata: { is_active: nextActive },
        profile,
      });

      toast.success(
        nextActive ? 'Akun Diaktifkan' : 'Akun Dinonaktifkan',
        `${target.full_name} kini berstatus ${nextActive ? 'Aktif' : 'Nonaktif'}.`,
      );
      await loadUsers();
    } catch (err) {
      toast.error(
        'Gagal Mengubah Status',
        err instanceof Error ? err.message : 'Terjadi kesalahan saat memperbarui status akun.',
      );
    } finally {
      setBusyRowId(null);
    }
  };

  const handleSendPasswordReset = async (target: UserProfile) => {
    if (!isAdmin || !profile) return;
    const client = getSupabaseClient();
    if (!client) return;

    setBusyRowId(target.id);
    try {
      const { error } = await client.auth.resetPasswordForEmail(target.email, {
        redirectTo: window.location.origin,
      });
      if (error) throw new Error(error.message);

      await logActivity({
        action: 'CONFIG',
        entityType: 'auth',
        entityId: target.id,
        description: `Mengirim tautan reset kata sandi ke email ${target.email}.`,
        metadata: { targetEmail: target.email },
        profile,
      });

      toast.success(
        'Email Reset Kata Sandi Terkirim',
        `Tautan pemulihan kata sandi dikirim ke ${target.email}.`,
      );
    } catch (err) {
      toast.error(
        'Gagal Mengirim Reset Password',
        err instanceof Error ? err.message : 'Periksa pengaturan SMTP/Auth pada Supabase.',
      );
    } finally {
      setBusyRowId(null);
    }
  };

  if (!isAdmin) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-amber-950">
        <div className="flex items-start gap-3">
          <Lock className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
          <div>
            <h1 className="text-base font-semibold">Khusus Administrator</h1>
            <p className="mt-1 text-xs leading-relaxed text-amber-900">
              Modul Manajemen Pengguna hanya dapat diakses oleh akun dengan role <strong>Administrator</strong>.
            </p>
          </div>
        </div>
      </div>
    );
  }

  const isEditingSelf = editingUser?.id === profile?.id;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Administrasi Sistem · Kontrol Akses 4 Role
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
            Manajemen Pengguna
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Kelola akun staf, penetapan role, status aktif akun, dan pengiriman email reset password via Supabase Auth.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={loadUsers}
            disabled={loading}
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-800 whitespace-nowrap hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Segarkan
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#1E3A8A] px-4 text-xs font-semibold text-white whitespace-nowrap hover:bg-[#172D6B]"
          >
            <Plus className="h-4 w-4" />
            Tambah Pengguna
          </button>
        </div>
      </div>

      {/* Ringkasan Jumlah per Role */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {ALL_ROLES.map((role) => {
          const count = users.filter((u) => u.role === role).length;
          return (
            <div key={role} className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-medium text-slate-500">{ROLE_LABELS[role]}</p>
              <p className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                {count}
              </p>
            </div>
          );
        })}
      </div>

      {/* Filter Bar */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative w-full lg:max-w-sm">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama, email, atau NIP..."
            className="h-10 w-full rounded-lg border border-slate-300 bg-white pr-3 pl-9 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#1E3A8A] focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="Filter role pengguna"
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value as 'ALL' | UserRole)}
            className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-800 focus:border-[#1E3A8A] focus:outline-none"
          >
            <option value="ALL">Semua Role</option>
            {ALL_ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABELS[r]}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
            {([
              { id: 'ALL', label: 'Semua' },
              { id: 'ACTIVE', label: 'Aktif' },
              { id: 'INACTIVE', label: 'Nonaktif' },
            ] as const).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  statusFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Tabel Pengguna */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {loading ? (
          <div className="divide-y divide-slate-100 p-6">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="flex items-center justify-between gap-4 py-3.5">
                <div className="h-4 w-1/3 animate-pulse rounded bg-slate-100" />
                <div className="h-4 w-1/4 animate-pulse rounded bg-slate-100" />
                <div className="h-4 w-24 animate-pulse rounded bg-slate-100" />
              </div>
            ))}
          </div>
        ) : filteredUsers.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-sm font-semibold text-slate-900">Tidak Ada Pengguna Ditemukan</p>
            <p className="mt-1 text-xs text-slate-500">
              Ubah filter pencarian atau klik Tambah Pengguna untuk mendaftarkan akun baru.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <th className="px-5 py-3 font-semibold">Nama & Email</th>
                  <th className="px-4 py-3 font-semibold">NIP / Telepon</th>
                  <th className="px-4 py-3 font-semibold">Role</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold">Login Terakhir</th>
                  <th className="px-5 py-3 text-right font-semibold">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredUsers.map((u) => {
                  const isSelf = u.id === profile?.id;
                  const rowBusy = busyRowId === u.id;
                  return (
                    <tr key={u.id} className="hover:bg-slate-50/80">
                      <td className="px-5 py-3.5">
                        <p className="font-semibold text-slate-900">
                          {u.full_name}
                          {isSelf && (
                            <span className="ml-1.5 text-[11px] font-medium text-[#1E3A8A]">
                              (Akun Anda)
                            </span>
                          )}
                        </p>
                        <p className="mt-0.5 font-mono text-[11px] text-slate-500">{u.email}</p>
                      </td>
                      <td className="px-4 py-3.5 font-mono text-[11px] text-slate-600 tabular-nums">
                        <p>{u.nip || '—'}</p>
                        {u.phone && <p className="mt-0.5 text-slate-500">{u.phone}</p>}
                      </td>
                      <td className="px-4 py-3.5 font-semibold text-slate-800 whitespace-nowrap">
                        {ROLE_LABELS[u.role]}
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <span
                          className={`font-semibold ${
                            u.is_active ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {u.is_active ? 'Aktif' : 'Nonaktif'}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 font-mono text-[11px] whitespace-nowrap text-slate-500 tabular-nums">
                        {formatLastLogin(u.last_login_at)}
                      </td>
                      <td className="px-5 py-3.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditModal(u)}
                            disabled={rowBusy}
                            title="Edit profil & role"
                            className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            Edit
                          </button>

                          <button
                            type="button"
                            onClick={() => handleSendPasswordReset(u)}
                            disabled={rowBusy}
                            title="Kirim email reset password"
                            className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <KeyRound className="h-3.5 w-3.5 text-[#1E3A8A]" />
                            Reset
                          </button>

                          <button
                            type="button"
                            onClick={() => handleToggleActive(u)}
                            disabled={isSelf || rowBusy}
                            title={
                              isSelf
                                ? 'Tidak dapat menonaktifkan akun sendiri'
                                : u.is_active
                                  ? 'Nonaktifkan akun'
                                  : 'Aktifkan akun'
                            }
                            className={`inline-flex h-8 items-center gap-1 rounded-md border px-2.5 text-[11px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                              u.is_active
                                ? 'border-red-200 bg-white text-red-700 hover:bg-red-50'
                                : 'border-emerald-200 bg-white text-emerald-700 hover:bg-emerald-50'
                            }`}
                          >
                            {u.is_active ? (
                              <>
                                <UserX className="h-3.5 w-3.5" />
                                Nonaktifkan
                              </>
                            ) : (
                              <>
                                <UserCheck className="h-3.5 w-3.5" />
                                Aktifkan
                              </>
                            )}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal Tambah / Edit Pengguna */}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="user-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-lg overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 bg-[#0F172A] px-6 py-4 text-white">
              <h2 id="user-modal-title" className="text-base font-semibold">
                {editingUser ? 'Edit Profil & Hak Akses Pengguna' : 'Tambah Pengguna Baru'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Tutup modal pengguna"
                className="flex h-8 w-8 items-center justify-center rounded-md text-slate-300 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveUser} className="space-y-4 p-6">
              {isEditingSelf && (
                <div className="flex items-start gap-2.5 rounded-lg border border-blue-200 bg-blue-50 p-3.5 text-xs text-slate-800">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#1E3A8A]" />
                  <span>
                    Anda sedang mengedit akun sendiri. Kolom <strong>Role</strong> dan <strong>Status Aktif</strong> dikunci oleh UI dan trigger database agar tidak terjadi perubahan hak akses sendiri.
                  </span>
                </div>
              )}

              <div>
                <label htmlFor="u-fullname" className="block text-xs font-semibold text-slate-700">
                  Nama Lengkap *
                </label>
                <input
                  id="u-fullname"
                  type="text"
                  required
                  value={form.full_name}
                  onChange={(e) => setForm((p) => ({ ...p, full_name: e.target.value }))}
                  placeholder="Contoh: Siti Rahmawati, S.Kom."
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="u-email" className="block text-xs font-semibold text-slate-700">
                  Email Akun *
                </label>
                <input
                  id="u-email"
                  type="email"
                  required
                  disabled={Boolean(editingUser)}
                  value={form.email}
                  onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
                  placeholder="operator@sekolah.sch.id"
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100 disabled:text-slate-500"
                />
              </div>

              {!editingUser && (
                <div>
                  <label htmlFor="u-password" className="block text-xs font-semibold text-slate-700">
                    Kata Sandi Awal * (minimal 8 karakter)
                  </label>
                  <input
                    id="u-password"
                    type="password"
                    required
                    minLength={8}
                    value={form.password}
                    onChange={(e) => setForm((p) => ({ ...p, password: e.target.value }))}
                    placeholder="Minimal 8 karakter"
                    className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                  />
                </div>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="u-nip" className="block text-xs font-semibold text-slate-700">
                    NIP (Opsional)
                  </label>
                  <input
                    id="u-nip"
                    type="text"
                    value={form.nip}
                    onChange={(e) => setForm((p) => ({ ...p, nip: e.target.value }))}
                    placeholder="198501012010012001"
                    className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="u-phone" className="block text-xs font-semibold text-slate-700">
                    No. Telepon / WA
                  </label>
                  <input
                    id="u-phone"
                    type="tel"
                    value={form.phone}
                    onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))}
                    placeholder="081234567890"
                    className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="u-role" className="block text-xs font-semibold text-slate-700">
                    Role Hak Akses *
                  </label>
                  <select
                    id="u-role"
                    disabled={isEditingSelf}
                    value={form.role}
                    onChange={(e) => setForm((p) => ({ ...p, role: e.target.value as UserRole }))}
                    className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500"
                  >
                    {ALL_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {ROLE_LABELS[r]}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col justify-end">
                  <label className="flex h-10 items-center gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-800">
                    <input
                      type="checkbox"
                      disabled={isEditingSelf}
                      checked={form.is_active}
                      onChange={(e) => setForm((p) => ({ ...p, is_active: e.target.checked }))}
                      className="h-4 w-4 rounded border-slate-300 text-[#1E3A8A] focus:ring-[#1E3A8A] disabled:opacity-50"
                    />
                    Akun berstatus Aktif
                  </label>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="inline-flex h-10 items-center rounded-lg border border-slate-300 px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#1E3A8A] px-5 text-xs font-semibold text-white hover:bg-[#172D6B] disabled:opacity-60"
                >
                  {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                  {editingUser ? 'Simpan Perubahan' : 'Daftarkan Pengguna'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
