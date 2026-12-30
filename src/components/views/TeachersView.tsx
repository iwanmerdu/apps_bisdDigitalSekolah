import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { getSupabaseClient } from '../../lib/supabase';
import { logActivity } from '../../lib/activityLogger';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import {
  formatTeacherDisplayName,
  type Gender,
  type MenuId,
  type Teacher,
} from '../../types/database';

interface TeachersViewProps {
  onSelectMenu: (menu: MenuId) => void;
}

const PTK_TYPES = [
  'Guru Kelas',
  'Guru Mata Pelajaran',
  'Guru BK / Konselor',
  'Kepala Sekolah',
  'Wakil Kepala Sekolah',
  'Staf Tata Usaha',
  'Pustakawan',
  'Laboran',
];

const EMPLOYMENT_STATUSES = ['PNS', 'PPPK', 'GTY', 'GTT', 'Honorer Sekolah', 'Kontrak'];
const EDUCATION_LEVELS = ['SMA/SMK', 'D3', 'S1 / D4', 'S2', 'S3'];

interface TeacherForm {
  full_name: string;
  front_title: string;
  back_title: string;
  nip: string;
  nuptk: string;
  gender: Gender;
  ptk_type: string;
  employment_status: string;
  education_level: string;
  phone: string;
  email: string;
  address: string;
  is_active: boolean;
}

const EMPTY_TEACHER_FORM: TeacherForm = {
  full_name: '',
  front_title: '',
  back_title: '',
  nip: '',
  nuptk: '',
  gender: 'L',
  ptk_type: 'Guru Mata Pelajaran',
  employment_status: 'PNS',
  education_level: 'S1 / D4',
  phone: '',
  email: '',
  address: '',
  is_active: true,
};

export function TeachersView({ onSelectMenu }: TeachersViewProps) {
  const { profile, school } = useAuth();
  const toast = useToast();

  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Teacher | null>(null);
  const [form, setForm] = useState<TeacherForm>(EMPTY_TEACHER_FORM);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const canWrite = profile?.role === 'administrator' || profile?.role === 'operator';

  const loadTeachers = useCallback(async () => {
    const client = getSupabaseClient();
    if (!client) {
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      let query = client
        .from('teachers')
        .select('*')
        .order('is_active', { ascending: false })
        .order('full_name', { ascending: true });

      if (school?.id) {
        query = query.eq('school_id', school.id);
      }

      const { data, error } = await query;
      if (error) throw new Error(error.message);
      setTeachers((data as Teacher[] | null) ?? []);
    } catch (err) {
      toast.error(
        'Gagal Memuat Data Guru/PTK',
        err instanceof Error ? err.message : 'Terjadi gangguan saat membaca tabel teachers.',
      );
    } finally {
      setLoading(false);
    }
  }, [school?.id, toast]);

  useEffect(() => {
    loadTeachers();
  }, [loadTeachers]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return teachers.filter((t) => {
      if (statusFilter === 'ACTIVE' && !t.is_active) return false;
      if (statusFilter === 'INACTIVE' && t.is_active) return false;
      if (!q) return true;
      return (
        t.full_name.toLowerCase().includes(q) ||
        (t.nip ?? '').toLowerCase().includes(q) ||
        (t.nuptk ?? '').toLowerCase().includes(q) ||
        (t.ptk_type ?? '').toLowerCase().includes(q) ||
        (t.phone ?? '').toLowerCase().includes(q) ||
        (t.email ?? '').toLowerCase().includes(q)
      );
    });
  }, [teachers, search, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);

  useEffect(() => {
    setPage(1);
  }, [search, statusFilter, pageSize]);

  const paginated = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filtered.slice(start, start + pageSize);
  }, [filtered, safePage, pageSize]);

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_TEACHER_FORM);
    setModalOpen(true);
  };

  const openEdit = (item: Teacher) => {
    setEditing(item);
    setForm({
      full_name: item.full_name,
      front_title: item.front_title ?? '',
      back_title: item.back_title ?? '',
      nip: item.nip ?? '',
      nuptk: item.nuptk ?? '',
      gender: item.gender,
      ptk_type: item.ptk_type ?? 'Guru Mata Pelajaran',
      employment_status: item.employment_status ?? 'PNS',
      education_level: item.education_level ?? 'S1 / D4',
      phone: item.phone ?? '',
      email: item.email ?? '',
      address: item.address ?? '',
      is_active: item.is_active,
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite || !school?.id) return;

    const cleanName = form.full_name.trim();
    if (!cleanName) {
      toast.error('Nama Wajib Diisi', 'Nama lengkap Guru/PTK tidak boleh kosong.');
      return;
    }

    const client = getSupabaseClient();
    if (!client) return;

    setSaving(true);
    try {
      const payload = {
        school_id: school.id,
        full_name: cleanName,
        front_title: form.front_title.trim() || null,
        back_title: form.back_title.trim() || null,
        nip: form.nip.trim() || null,
        nuptk: form.nuptk.trim() || null,
        gender: form.gender,
        ptk_type: form.ptk_type.trim() || null,
        employment_status: form.employment_status.trim() || null,
        education_level: form.education_level.trim() || null,
        phone: form.phone.trim() || null,
        email: form.email.trim() || null,
        address: form.address.trim() || null,
        is_active: form.is_active,
      };

      if (editing) {
        const { error } = await client.from('teachers').update(payload).eq('id', editing.id);
        if (error) throw new Error(error.message);

        await logActivity({
          action: 'UPDATE',
          entityType: 'teachers',
          entityId: editing.id,
          description: `Memperbarui data Guru/PTK ${cleanName}.`,
          profile,
        });
        toast.success('Data Guru/PTK Diperbarui', `${cleanName} berhasil disimpan.`);
      } else {
        const { data, error } = await client
          .from('teachers')
          .insert(payload)
          .select('id')
          .single();
        if (error) throw new Error(error.message);

        await logActivity({
          action: 'CREATE',
          entityType: 'teachers',
          entityId: (data?.id as string | undefined) ?? null,
          description: `Menambahkan Guru/PTK baru: ${cleanName} (${form.ptk_type}).`,
          profile,
        });
        toast.success('Guru/PTK Ditambahkan', `${cleanName} telah ditambahkan ke daftar PTK.`);
      }

      setModalOpen(false);
      await loadTeachers();
    } catch (err) {
      toast.error(
        'Gagal Menyimpan Data PTK',
        err instanceof Error ? err.message : 'Pastikan NIP/NUPTK belum terdaftar di sekolah ini.',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (target: Teacher) => {
    if (!canWrite) return;
    const client = getSupabaseClient();
    if (!client) return;

    setDeletingId(target.id);
    try {
      const { error } = await client.from('teachers').delete().eq('id', target.id);
      if (error) throw new Error(error.message);

      await logActivity({
        action: 'DELETE',
        entityType: 'teachers',
        entityId: target.id,
        description: `Menghapus data Guru/PTK ${target.full_name}.`,
        profile,
      });
      toast.success('Data PTK Dihapus', `${target.full_name} telah dihapus.`);
      await loadTeachers();
    } catch (err) {
      toast.error(
        'Gagal Menghapus PTK',
        err instanceof Error ? err.message : 'Terjadi kesalahan saat menghapus data.',
      );
    } finally {
      setDeletingId(null);
    }
  };

  const activeCount = teachers.filter((t) => t.is_active).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Akademik & Rombel · {teachers.length} Total PTK · {activeCount} Aktif
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
            Guru / PTK
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Kelola master data Pendidik dan Tenaga Kependidikan (NIP, NUPTK, jabatan, kontak) untuk penugasan wali kelas.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={loadTeachers}
            disabled={loading}
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-800 whitespace-nowrap hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Segarkan
          </button>
          {canWrite && (
            <button
              type="button"
              onClick={openCreate}
              disabled={!school}
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#1E3A8A] px-4 text-xs font-semibold text-white whitespace-nowrap hover:bg-[#172D6B] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              Tambah Guru/PTK
            </button>
          )}
        </div>
      </div>

      {!school && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-amber-200 bg-amber-50 p-5 text-xs text-amber-950">
          <div>
            <p className="font-semibold">Identitas Sekolah Belum Diatur</p>
            <p className="mt-1 text-amber-900">
              Simpan profil sekolah pada Pengaturan Sekolah terlebih dahulu agar data Guru/PTK dapat ditautkan.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onSelectMenu('pengaturan-sekolah')}
            className="inline-flex h-9 items-center rounded-lg bg-[#1E3A8A] px-4 text-xs font-semibold text-white whitespace-nowrap hover:bg-[#172D6B]"
          >
            Buka Pengaturan Sekolah
          </button>
        </div>
      )}

      {/* Search & Filter */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative w-full lg:max-w-md">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama, NIP, NUPTK, jabatan, atau kontak..."
            className="h-10 w-full rounded-lg border border-slate-300 bg-white pr-3 pl-9 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#1E3A8A] focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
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

          <select
            aria-label="Jumlah baris per halaman"
            value={pageSize}
            onChange={(e) => setPageSize(Number(e.target.value))}
            className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-800 focus:border-[#1E3A8A] focus:outline-none"
          >
            <option value={10}>10 / halaman</option>
            <option value={25}>25 / halaman</option>
            <option value={50}>50 / halaman</option>
          </select>
        </div>
      </div>

      {/* Tabel PTK + Pagination */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {loading ? (
          <div className="divide-y divide-slate-100 p-6">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="flex items-center justify-between gap-4 py-3.5">
                <div className="h-4 w-48 animate-pulse rounded bg-slate-100" />
                <div className="h-4 w-36 animate-pulse rounded bg-slate-100" />
                <div className="h-4 w-24 animate-pulse rounded bg-slate-100" />
              </div>
            ))}
          </div>
        ) : paginated.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-sm font-semibold text-slate-900">Data Guru / PTK Kosong</p>
            <p className="mt-1 text-xs text-slate-500">
              {teachers.length === 0
                ? 'Klik Tambah Guru/PTK atau jalankan Seeder Demo dari Dashboard untuk mengisi contoh data.'
                : 'Tidak ada data yang cocok dengan kata kunci pencarian Anda.'}
            </p>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                    <th className="px-5 py-3 font-semibold">Nama Lengkap</th>
                    <th className="px-4 py-3 font-semibold">NIP / NUPTK</th>
                    <th className="px-4 py-3 font-semibold">Jabatan & Status</th>
                    <th className="px-4 py-3 font-semibold">Kontak</th>
                    <th className="px-4 py-3 font-semibold">Keaktifan</th>
                    {canWrite && <th className="px-5 py-3 text-right font-semibold">Aksi</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {paginated.map((t) => (
                    <tr key={t.id} className="hover:bg-slate-50/80">
                      <td className="px-5 py-3.5">
                        <p className="font-semibold text-slate-900">
                          {formatTeacherDisplayName(t)}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          {t.gender === 'L' ? 'Laki-laki' : 'Perempuan'}
                          {t.education_level ? ` · ${t.education_level}` : ''}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 font-mono text-[11px] text-slate-700 tabular-nums">
                        <p>NIP: {t.nip || '—'}</p>
                        <p className="mt-0.5 text-slate-500">NUPTK: {t.nuptk || '—'}</p>
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-medium text-slate-800">{t.ptk_type || '—'}</p>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          {t.employment_status || '—'}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 text-[11px] text-slate-600">
                        <p className="font-mono tabular-nums">{t.phone || '—'}</p>
                        {t.email && <p className="mt-0.5 text-slate-500">{t.email}</p>}
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <span
                          className={`font-semibold ${
                            t.is_active ? 'text-emerald-700' : 'text-slate-400'
                          }`}
                        >
                          {t.is_active ? 'Aktif' : 'Nonaktif'}
                        </span>
                      </td>
                      {canWrite && (
                        <td className="px-5 py-3.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEdit(t)}
                              className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDelete(t)}
                              disabled={deletingId === t.id}
                              className="inline-flex h-8 items-center gap-1 rounded-md border border-red-200 bg-white px-2.5 text-[11px] font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              Hapus
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Footer Pagination */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/70 px-5 py-3 text-xs text-slate-600">
              <p className="tabular-nums">
                Menampilkan {(safePage - 1) * pageSize + 1}–
                {Math.min(safePage * pageSize, filtered.length)} dari {filtered.length} PTK
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={safePage <= 1}
                  className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  Sebelumnya
                </button>
                <span className="font-mono text-xs tabular-nums">
                  {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  disabled={safePage >= totalPages}
                  className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                >
                  Berikutnya
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Modal Tambah / Edit Guru/PTK */}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="teacher-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
        >
          <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 bg-[#0F172A] px-6 py-4 text-white">
              <h2 id="teacher-modal-title" className="text-base font-semibold">
                {editing ? 'Edit Data Guru / PTK' : 'Tambah Guru / PTK Baru'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Tutup modal"
                className="flex h-8 w-8 items-center justify-center rounded-md text-slate-300 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="flex-1 space-y-4 overflow-y-auto p-6">
              <div className="grid gap-4 sm:grid-cols-12">
                <div className="sm:col-span-3">
                  <label htmlFor="t-front" className="block text-xs font-semibold text-slate-700">
                    Gelar Depan
                  </label>
                  <input
                    id="t-front"
                    type="text"
                    value={form.front_title}
                    onChange={(e) => setForm((p) => ({ ...p, front_title: e.target.value }))}
                    placeholder="Drs. / Hj."
                    className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-6">
                  <label htmlFor="t-name" className="block text-xs font-semibold text-slate-700">
                    Nama Lengkap *
                  </label>
                  <input
                    id="t-name"
                    type="text"
                    required
                    value={form.full_name}
                    onChange={(e) => setForm((p) => ({ ...p, full_name: e.target.value }))}
                    placeholder="Budi Santoso"
                    className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label htmlFor="t-back" className="block text-xs font-semibold text-slate-700">
                    Gelar Belakang
                  </label>
                  <input
                    id="t-back"
                    type="text"
                    value={form.back_title}
                    onChange={(e) => setForm((p) => ({ ...p, back_title: e.target.value }))}
                    placeholder="S.Pd., M.Pd."
                    className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <div>
                  <label htmlFor="t-nip" className="block text-xs font-semibold text-slate-700">
                    NIP
                  </label>
                  <input
                    id="t-nip"
                    type="text"
                    value={form.nip}
                    onChange={(e) => setForm((p) => ({ ...p, nip: e.target.value }))}
                    placeholder="198403122009021001"
                    className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="t-nuptk" className="block text-xs font-semibold text-slate-700">
                    NUPTK
                  </label>
                  <input
                    id="t-nuptk"
                    type="text"
                    value={form.nuptk}
                    onChange={(e) => setForm((p) => ({ ...p, nuptk: e.target.value }))}
                    placeholder="4536762663200012"
                    className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="t-gender" className="block text-xs font-semibold text-slate-700">
                    Jenis Kelamin *
                  </label>
                  <select
                    id="t-gender"
                    value={form.gender}
                    onChange={(e) => setForm((p) => ({ ...p, gender: e.target.value as Gender }))}
                    className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                  >
                    <option value="L">Laki-laki</option>
                    <option value="P">Perempuan</option>
                  </select>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <div>
                  <label htmlFor="t-ptk" className="block text-xs font-semibold text-slate-700">
                    Jabatan / Jenis PTK
                  </label>
                  <select
                    id="t-ptk"
                    value={form.ptk_type}
                    onChange={(e) => setForm((p) => ({ ...p, ptk_type: e.target.value }))}
                    className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                  >
                    {PTK_TYPES.map((ptk) => (
                      <option key={ptk} value={ptk}>
                        {ptk}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="t-emp" className="block text-xs font-semibold text-slate-700">
                    Status Kepegawaian
                  </label>
                  <select
                    id="t-emp"
                    value={form.employment_status}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, employment_status: e.target.value }))
                    }
                    className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                  >
                    {EMPLOYMENT_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="t-edu" className="block text-xs font-semibold text-slate-700">
                    Pendidikan Terakhir
                  </label>
                  <select
                    id="t-edu"
                    value={form.education_level}
                    onChange={(e) => setForm((p) => ({ ...p, education_level: e.target.value }))}
                    className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                  >
                    {EDUCATION_LEVELS.map((ed) => (
                      <option key={ed} value={ed}>
                        {ed}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="t-phone" className="block text-xs font-semibold text-slate-700">
                    No. Telepon / HP
                  </label>
                  <input
                    id="t-phone"
                    type="tel"
                    value={form.phone}
                    onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))}
                    placeholder="081234567890"
                    className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="t-email" className="block text-xs font-semibold text-slate-700">
                    Email
                  </label>
                  <input
                    id="t-email"
                    type="email"
                    value={form.email}
                    onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
                    placeholder="guru@sekolah.sch.id"
                    className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="t-address" className="block text-xs font-semibold text-slate-700">
                  Alamat
                </label>
                <textarea
                  id="t-address"
                  rows={2}
                  value={form.address}
                  onChange={(e) => setForm((p) => ({ ...p, address: e.target.value }))}
                  placeholder="Alamat domisili PTK..."
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                />
              </div>

              <label className="flex items-center gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-medium text-slate-800">
                <input
                  type="checkbox"
                  checked={form.is_active}
                  onChange={(e) => setForm((p) => ({ ...p, is_active: e.target.checked }))}
                  className="h-4 w-4 rounded border-slate-300 text-[#1E3A8A] focus:ring-[#1E3A8A]"
                />
                PTK berstatus Aktif
              </label>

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
                  disabled={saving}
                  className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#1E3A8A] px-5 text-xs font-semibold text-white hover:bg-[#172D6B] disabled:opacity-60"
                >
                  {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                  {editing ? 'Simpan Perubahan' : 'Simpan Data PTK'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
