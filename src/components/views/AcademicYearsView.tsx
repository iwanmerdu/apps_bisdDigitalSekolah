import React, { useCallback, useEffect, useState } from 'react';
import {
  CalendarCheck2,
  CheckCircle2,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { getSupabaseClient } from '../../lib/supabase';
import { logActivity } from '../../lib/activityLogger';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import type { AcademicYear, MenuId } from '../../types/database';

interface AcademicYearsViewProps {
  onSelectMenu: (menu: MenuId) => void;
}

interface AcademicYearForm {
  name: string;
  semester: 1 | 2;
  start_date: string;
  end_date: string;
  curriculum: string;
  is_active: boolean;
  notes: string;
}

const CURRICULA = ['Kurikulum Merdeka', 'Kurikulum 2013', 'KTSP / Kurikulum 2006'];

function buildDefaultForm(): AcademicYearForm {
  const year = new Date().getFullYear();
  return {
    name: `${year}/${year + 1}`,
    semester: 1,
    start_date: `${year}-07-01`,
    end_date: `${year}-12-31`,
    curriculum: 'Kurikulum Merdeka',
    is_active: false,
    notes: '',
  };
}

function formatDateId(dateStr: string): string {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(new Date(dateStr));
  } catch {
    return dateStr;
  }
}

export function AcademicYearsView({ onSelectMenu }: AcademicYearsViewProps) {
  const { profile, school, refreshSchoolContext } = useAuth();
  const toast = useToast();

  const [rows, setRows] = useState<AcademicYear[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<AcademicYear | null>(null);
  const [form, setForm] = useState<AcademicYearForm>(() => buildDefaultForm());
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const canWrite = profile?.role === 'administrator' || profile?.role === 'operator';

  const loadYears = useCallback(async () => {
    const client = getSupabaseClient();
    if (!client) {
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      let query = client
        .from('academic_years')
        .select('*')
        .order('name', { ascending: false })
        .order('semester', { ascending: false });

      if (school?.id) {
        query = query.eq('school_id', school.id);
      }

      const { data, error } = await query;
      if (error) throw new Error(error.message);
      setRows((data as AcademicYear[] | null) ?? []);
    } catch (err) {
      toast.error(
        'Gagal Memuat Tahun Pelajaran',
        err instanceof Error ? err.message : 'Terjadi kesalahan saat membaca academic_years.',
      );
    } finally {
      setLoading(false);
    }
  }, [school?.id, toast]);

  useEffect(() => {
    loadYears();
  }, [loadYears]);

  const openCreate = () => {
    setEditing(null);
    setForm(buildDefaultForm());
    setModalOpen(true);
  };

  const openEdit = (item: AcademicYear) => {
    setEditing(item);
    setForm({
      name: item.name,
      semester: item.semester,
      start_date: item.start_date,
      end_date: item.end_date,
      curriculum: item.curriculum ?? 'Kurikulum Merdeka',
      is_active: item.is_active,
      notes: item.notes ?? '',
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite || !school?.id) return;

    const cleanName = form.name.trim();
    if (!cleanName) {
      toast.error('Nama Wajib Diisi', 'Masukkan format tahun pelajaran, contoh 2025/2026.');
      return;
    }
    if (form.end_date < form.start_date) {
      toast.error('Rentang Tanggal Tidak Valid', 'Tanggal selesai harus setelah atau sama dengan tanggal mulai.');
      return;
    }

    const client = getSupabaseClient();
    if (!client) return;

    setSaving(true);
    try {
      // Jika ditandai aktif, nonaktifkan periode aktif lama dulu agar lolos partial unique index
      if (form.is_active) {
        await client
          .from('academic_years')
          .update({ is_active: false })
          .eq('school_id', school.id)
          .eq('is_active', true);
      }

      const payload = {
        school_id: school.id,
        name: cleanName,
        semester: form.semester,
        start_date: form.start_date,
        end_date: form.end_date,
        curriculum: form.curriculum.trim() || null,
        is_active: form.is_active,
        notes: form.notes.trim() || null,
      };

      if (editing) {
        const { error } = await client
          .from('academic_years')
          .update(payload)
          .eq('id', editing.id);
        if (error) throw new Error(error.message);

        await logActivity({
          action: 'UPDATE',
          entityType: 'academic_years',
          entityId: editing.id,
          description: `Memperbarui Tahun Pelajaran ${cleanName} Semester ${form.semester}.`,
          profile,
        });
        toast.success('Tahun Pelajaran Diperbarui', `${cleanName} Semester ${form.semester} berhasil disimpan.`);
      } else {
        const { data, error } = await client
          .from('academic_years')
          .insert(payload)
          .select('id')
          .single();
        if (error) throw new Error(error.message);

        await logActivity({
          action: 'CREATE',
          entityType: 'academic_years',
          entityId: (data?.id as string | undefined) ?? null,
          description: `Menambahkan Tahun Pelajaran ${cleanName} Semester ${form.semester}.`,
          profile,
        });
        toast.success('Tahun Pelajaran Ditambahkan', `${cleanName} Semester ${form.semester} berhasil dibuat.`);
      }

      setModalOpen(false);
      await loadYears();
      await refreshSchoolContext();
    } catch (err) {
      toast.error(
        'Gagal Menyimpan Tahun Pelajaran',
        err instanceof Error ? err.message : 'Pastikan kombinasi Tahun & Semester belum terdaftar.',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSetActive = async (target: AcademicYear) => {
    if (!canWrite || !school?.id || target.is_active) return;
    const client = getSupabaseClient();
    if (!client) return;

    setBusyId(target.id);
    try {
      const { error: deactivateErr } = await client
        .from('academic_years')
        .update({ is_active: false })
        .eq('school_id', school.id)
        .eq('is_active', true);

      if (deactivateErr) throw new Error(deactivateErr.message);

      const { error: activateErr } = await client
        .from('academic_years')
        .update({ is_active: true })
        .eq('id', target.id);

      if (activateErr) throw new Error(activateErr.message);

      await logActivity({
        action: 'UPDATE',
        entityType: 'academic_years',
        entityId: target.id,
        description: `Menetapkan Tahun Pelajaran aktif ke ${target.name} Semester ${target.semester}.`,
        profile,
      });

      toast.success(
        'Tahun Pelajaran Aktif Diperbarui',
        `Periode berjalan kini ${target.name} Semester ${target.semester === 1 ? 'Ganjil' : 'Genap'}.`,
      );
      await loadYears();
      await refreshSchoolContext();
    } catch (err) {
      toast.error(
        'Gagal Mengaktifkan Tahun Pelajaran',
        err instanceof Error ? err.message : 'Terjadi kesalahan saat mengaktifkan periode.',
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (target: AcademicYear) => {
    if (!canWrite) return;
    const client = getSupabaseClient();
    if (!client) return;

    setBusyId(target.id);
    try {
      const { error } = await client.from('academic_years').delete().eq('id', target.id);
      if (error) {
        if (error.code === '23503') {
          throw new Error(
            'Tahun pelajaran ini masih digunakan oleh data Kelas/Rombel atau Penempatan Siswa sehingga tidak dapat dihapus.',
          );
        }
        throw new Error(error.message);
      }

      await logActivity({
        action: 'DELETE',
        entityType: 'academic_years',
        entityId: target.id,
        description: `Menghapus Tahun Pelajaran ${target.name} Semester ${target.semester}.`,
        profile,
      });
      toast.success('Tahun Pelajaran Dihapus', `${target.name} Semester ${target.semester} telah dihapus.`);
      await loadYears();
      await refreshSchoolContext();
    } catch (err) {
      toast.error(
        'Tidak Dapat Menghapus',
        err instanceof Error ? err.message : 'Gagal menghapus data.',
      );
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Akademik & Rombel · Master Periode Akademik
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
            Tahun Pelajaran
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Kelola daftar tahun ajaran, semester ganjil/genap, kurikulum, serta penetapan satu periode aktif berjalan.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={loadYears}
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
              Tambah Tahun Pelajaran
            </button>
          )}
        </div>
      </div>

      {!school && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-amber-200 bg-amber-50 p-5 text-xs text-amber-950">
          <div>
            <p className="font-semibold">Identitas Sekolah Belum Diatur</p>
            <p className="mt-1 text-amber-900">
              Lengkapi data sekolah terlebih dahulu pada menu Pengaturan Sekolah sebelum menambahkan Tahun Pelajaran.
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

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {loading ? (
          <div className="divide-y divide-slate-100 p-6">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div key={idx} className="flex items-center justify-between gap-4 py-3.5">
                <div className="h-4 w-40 animate-pulse rounded bg-slate-100" />
                <div className="h-4 w-48 animate-pulse rounded bg-slate-100" />
                <div className="h-4 w-24 animate-pulse rounded bg-slate-100" />
              </div>
            ))}
          </div>
        ) : rows.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-sm font-semibold text-slate-900">Belum Ada Tahun Pelajaran</p>
            <p className="mt-1 text-xs text-slate-500">
              Tambahkan tahun pelajaran pertama (misalnya 2025/2026 Semester 1) dan tetapkan sebagai periode aktif.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <th className="px-5 py-3 font-semibold">Tahun Pelajaran</th>
                  <th className="px-4 py-3 font-semibold">Semester</th>
                  <th className="px-4 py-3 font-semibold">Rentang Tanggal</th>
                  <th className="px-4 py-3 font-semibold">Kurikulum</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  {canWrite && <th className="px-5 py-3 text-right font-semibold">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((item) => {
                  const busy = busyId === item.id;
                  return (
                    <tr key={item.id} className="hover:bg-slate-50/80">
                      <td className="px-5 py-3.5 font-mono text-sm font-semibold text-slate-900 tabular-nums">
                        {item.name}
                      </td>
                      <td className="px-4 py-3.5 text-slate-700 whitespace-nowrap">
                        Semester {item.semester} ({item.semester === 1 ? 'Ganjil' : 'Genap'})
                      </td>
                      <td className="px-4 py-3.5 font-mono text-[11px] whitespace-nowrap text-slate-600 tabular-nums">
                        {formatDateId(item.start_date)} — {formatDateId(item.end_date)}
                      </td>
                      <td className="px-4 py-3.5 text-slate-700">{item.curriculum || '—'}</td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        {item.is_active ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Aktif Berjalan
                          </span>
                        ) : (
                          <span className="text-slate-500">Arsip / Nonaktif</span>
                        )}
                      </td>
                      {canWrite && (
                        <td className="px-5 py-3.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {!item.is_active && (
                              <button
                                type="button"
                                onClick={() => handleSetActive(item)}
                                disabled={busy}
                                className="inline-flex h-8 items-center gap-1 rounded-md border border-blue-200 bg-blue-50/70 px-2.5 text-[11px] font-semibold text-[#1E3A8A] hover:bg-blue-100 disabled:opacity-50"
                              >
                                <CalendarCheck2 className="h-3.5 w-3.5" />
                                Jadikan Aktif
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openEdit(item)}
                              disabled={busy}
                              className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDelete(item)}
                              disabled={busy || item.is_active}
                              title={
                                item.is_active
                                  ? 'Aktifkan periode lain sebelum menghapus tahun pelajaran ini'
                                  : 'Hapus tahun pelajaran'
                              }
                              className="inline-flex h-8 items-center gap-1 rounded-md border border-red-200 bg-white px-2.5 text-[11px] font-semibold text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              Hapus
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal Tambah/Edit Tahun Pelajaran */}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="ay-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-lg overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 bg-[#0F172A] px-6 py-4 text-white">
              <h2 id="ay-modal-title" className="text-base font-semibold">
                {editing ? 'Edit Tahun Pelajaran' : 'Tambah Tahun Pelajaran'}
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

            <form onSubmit={handleSave} className="space-y-4 p-6">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="ay-name" className="block text-xs font-semibold text-slate-700">
                    Tahun Pelajaran *
                  </label>
                  <input
                    id="ay-name"
                    type="text"
                    required
                    value={form.name}
                    onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                    placeholder="2025/2026"
                    className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="ay-semester" className="block text-xs font-semibold text-slate-700">
                    Semester *
                  </label>
                  <select
                    id="ay-semester"
                    value={form.semester}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, semester: Number(e.target.value) as 1 | 2 }))
                    }
                    className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                  >
                    <option value={1}>1 — Ganjil</option>
                    <option value={2}>2 — Genap</option>
                  </select>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="ay-start" className="block text-xs font-semibold text-slate-700">
                    Tanggal Mulai *
                  </label>
                  <input
                    id="ay-start"
                    type="date"
                    required
                    value={form.start_date}
                    onChange={(e) => setForm((p) => ({ ...p, start_date: e.target.value }))}
                    className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="ay-end" className="block text-xs font-semibold text-slate-700">
                    Tanggal Selesai *
                  </label>
                  <input
                    id="ay-end"
                    type="date"
                    required
                    value={form.end_date}
                    onChange={(e) => setForm((p) => ({ ...p, end_date: e.target.value }))}
                    className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="ay-curriculum" className="block text-xs font-semibold text-slate-700">
                  Kurikulum
                </label>
                <select
                  id="ay-curriculum"
                  value={form.curriculum}
                  onChange={(e) => setForm((p) => ({ ...p, curriculum: e.target.value }))}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                >
                  {CURRICULA.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="ay-notes" className="block text-xs font-semibold text-slate-700">
                  Catatan (Opsional)
                </label>
                <textarea
                  id="ay-notes"
                  rows={2}
                  value={form.notes}
                  onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))}
                  placeholder="Keterangan kalender akademik..."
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
                Tetapkan sebagai Tahun Pelajaran Aktif saat ini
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
                  {editing ? 'Simpan Perubahan' : 'Simpan Tahun Pelajaran'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
