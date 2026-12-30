import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2, Pencil, Plus, RefreshCw, Search, Trash2, X } from 'lucide-react';
import { getSupabaseClient } from '../../lib/supabase';
import { logActivity } from '../../lib/activityLogger';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import {
  formatTeacherDisplayName,
  type AcademicYear,
  type ClassRoom,
  type MenuId,
  type SchoolLevel,
  type Teacher,
} from '../../types/database';

interface ClassesViewProps {
  onSelectMenu: (menu: MenuId) => void;
}

function getGradeOptions(level?: SchoolLevel): number[] {
  switch (level) {
    case 'SD':
    case 'MI':
      return [1, 2, 3, 4, 5, 6];
    case 'SMP':
    case 'MTs':
      return [7, 8, 9];
    case 'SMA':
    case 'MA':
      return [10, 11, 12];
    case 'SMK':
      return [10, 11, 12, 13];
    default:
      return [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13];
  }
}

interface ClassForm {
  name: string;
  academic_year_id: string;
  homeroom_teacher_id: string;
  grade_level: number;
  major_program: string;
  room_number: string;
  capacity: number;
  is_active: boolean;
}

export function ClassesView({ onSelectMenu }: ClassesViewProps) {
  const { profile, school, activeAcademicYear } = useAuth();
  const toast = useToast();

  const [classes, setClasses] = useState<ClassRoom[]>([]);
  const [academicYears, setAcademicYears] = useState<AcademicYear[]>([]);
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [enrollmentCounts, setEnrollmentCounts] = useState<Record<string, number>>({});

  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [yearFilter, setYearFilter] = useState<string>('ALL');
  const [gradeFilter, setGradeFilter] = useState<string>('ALL');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ClassRoom | null>(null);
  const [form, setForm] = useState<ClassForm>({
    name: '',
    academic_year_id: '',
    homeroom_teacher_id: '',
    grade_level: getGradeOptions(school?.level)[0] ?? 7,
    major_program: '',
    room_number: '',
    capacity: 36,
    is_active: true,
  });
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const canWrite = profile?.role === 'administrator' || profile?.role === 'operator';
  const gradeOptions = useMemo(() => getGradeOptions(school?.level), [school?.level]);

  const loadAll = useCallback(async () => {
    const client = getSupabaseClient();
    if (!client) {
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const classesQuery = client
        .from('classes')
        .select(
          '*, academic_years(id, name, semester, is_active), teachers(id, full_name, front_title, back_title, nip)',
        )
        .order('grade_level', { ascending: true })
        .order('name', { ascending: true });

      const yearsQuery = client
        .from('academic_years')
        .select('*')
        .order('name', { ascending: false })
        .order('semester', { ascending: false });

      const teachersQuery = client
        .from('teachers')
        .select('*')
        .eq('is_active', true)
        .order('full_name', { ascending: true });

      const enrollmentsQuery = client
        .from('student_enrollments')
        .select('class_id')
        .eq('status', 'aktif');

      if (school?.id) {
        classesQuery.eq('school_id', school.id);
        yearsQuery.eq('school_id', school.id);
        teachersQuery.eq('school_id', school.id);
      }

      const [clsRes, yrRes, tchRes, enrRes] = await Promise.all([
        classesQuery,
        yearsQuery,
        teachersQuery,
        enrollmentsQuery,
      ]);

      if (clsRes.error) throw new Error(clsRes.error.message);
      if (yrRes.error) throw new Error(yrRes.error.message);
      if (tchRes.error) throw new Error(tchRes.error.message);

      setClasses((clsRes.data as ClassRoom[] | null) ?? []);
      setAcademicYears((yrRes.data as AcademicYear[] | null) ?? []);
      setTeachers((tchRes.data as Teacher[] | null) ?? []);

      const counts: Record<string, number> = {};
      for (const row of (enrRes.data as { class_id: string }[] | null) ?? []) {
        counts[row.class_id] = (counts[row.class_id] ?? 0) + 1;
      }
      setEnrollmentCounts(counts);
    } catch (err) {
      toast.error(
        'Gagal Memuat Data Kelas',
        err instanceof Error ? err.message : 'Terjadi kesalahan saat membaca tabel classes.',
      );
    } finally {
      setLoading(false);
    }
  }, [school?.id, toast]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return classes.filter((c) => {
      if (yearFilter !== 'ALL' && c.academic_year_id !== yearFilter) return false;
      if (gradeFilter !== 'ALL' && String(c.grade_level) !== gradeFilter) return false;
      if (!q) return true;
      const teacherName = c.teachers ? formatTeacherDisplayName(c.teachers).toLowerCase() : '';
      return (
        c.name.toLowerCase().includes(q) ||
        (c.major_program ?? '').toLowerCase().includes(q) ||
        (c.room_number ?? '').toLowerCase().includes(q) ||
        teacherName.includes(q)
      );
    });
  }, [classes, search, yearFilter, gradeFilter]);

  const openCreate = () => {
    setEditing(null);
    const defaultYearId = activeAcademicYear?.id ?? academicYears[0]?.id ?? '';
    setForm({
      name: '',
      academic_year_id: defaultYearId,
      homeroom_teacher_id: '',
      grade_level: gradeOptions[0] ?? 7,
      major_program: '',
      room_number: '',
      capacity: 36,
      is_active: true,
    });
    setModalOpen(true);
  };

  const openEdit = (item: ClassRoom) => {
    setEditing(item);
    setForm({
      name: item.name,
      academic_year_id: item.academic_year_id,
      homeroom_teacher_id: item.homeroom_teacher_id ?? '',
      grade_level: item.grade_level,
      major_program: item.major_program ?? '',
      room_number: item.room_number ?? '',
      capacity: item.capacity,
      is_active: item.is_active,
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite || !school?.id) return;

    const cleanName = form.name.trim();
    if (!cleanName || !form.academic_year_id) {
      toast.error('Data Wajib Belum Lengkap', 'Nama Kelas dan Tahun Pelajaran wajib diisi.');
      return;
    }

    const client = getSupabaseClient();
    if (!client) return;

    setSaving(true);
    try {
      const payload = {
        school_id: school.id,
        academic_year_id: form.academic_year_id,
        homeroom_teacher_id: form.homeroom_teacher_id || null,
        name: cleanName,
        grade_level: Number(form.grade_level),
        major_program: form.major_program.trim() || null,
        room_number: form.room_number.trim() || null,
        capacity: Math.max(1, Number(form.capacity) || 36),
        is_active: form.is_active,
      };

      if (editing) {
        const { error } = await client.from('classes').update(payload).eq('id', editing.id);
        if (error) throw new Error(error.message);

        await logActivity({
          action: 'UPDATE',
          entityType: 'classes',
          entityId: editing.id,
          description: `Memperbarui Kelas/Rombel ${cleanName} (Tingkat ${payload.grade_level}).`,
          profile,
        });
        toast.success('Kelas Diperbarui', `Rombel ${cleanName} berhasil disimpan.`);
      } else {
        const { data, error } = await client
          .from('classes')
          .insert(payload)
          .select('id')
          .single();
        if (error) throw new Error(error.message);

        await logActivity({
          action: 'CREATE',
          entityType: 'classes',
          entityId: (data?.id as string | undefined) ?? null,
          description: `Menambahkan Kelas/Rombel baru: ${cleanName} (Tingkat ${payload.grade_level}).`,
          profile,
        });
        toast.success('Kelas Ditambahkan', `Rombel ${cleanName} berhasil dibuat.`);
      }

      setModalOpen(false);
      await loadAll();
    } catch (err) {
      toast.error(
        'Gagal Menyimpan Kelas',
        err instanceof Error
          ? err.message
          : 'Pastikan nama kelas belum digunakan pada tahun pelajaran yang sama.',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (target: ClassRoom) => {
    if (!canWrite) return;
    const client = getSupabaseClient();
    if (!client) return;

    setDeletingId(target.id);
    try {
      const { error } = await client.from('classes').delete().eq('id', target.id);
      if (error) {
        if (error.code === '23503') {
          throw new Error(
            'Kelas ini masih memiliki riwayat siswa pada student_enrollments sehingga tidak dapat dihapus.',
          );
        }
        throw new Error(error.message);
      }

      await logActivity({
        action: 'DELETE',
        entityType: 'classes',
        entityId: target.id,
        description: `Menghapus Kelas/Rombel ${target.name}.`,
        profile,
      });
      toast.success('Kelas Dihapus', `Rombel ${target.name} telah dihapus.`);
      await loadAll();
    } catch (err) {
      toast.error(
        'Tidak Dapat Menghapus Kelas',
        err instanceof Error ? err.message : 'Gagal menghapus kelas.',
      );
    } finally {
      setDeletingId(null);
    }
  };

  const canCreateClass = Boolean(school && academicYears.length > 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Akademik & Rombel · {classes.length} Rombongan Belajar
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
            Kelas / Rombongan Belajar
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Atur rombel terhubung dengan Tahun Pelajaran dan penugasan Wali Kelas dari data Guru/PTK.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={loadAll}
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
              disabled={!canCreateClass}
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#1E3A8A] px-4 text-xs font-semibold text-white whitespace-nowrap hover:bg-[#172D6B] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              Tambah Kelas
            </button>
          )}
        </div>
      </div>

      {!canCreateClass && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-amber-200 bg-amber-50 p-5 text-xs text-amber-950">
          <div>
            <p className="font-semibold">Prasyarat Master Data Diperlukan</p>
            <p className="mt-1 text-amber-900">
              {!school
                ? 'Lengkapi Pengaturan Sekolah terlebih dahulu.'
                : 'Buat minimal satu Tahun Pelajaran terlebih dahulu sebelum menambahkan Kelas/Rombel.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onSelectMenu(!school ? 'pengaturan-sekolah' : 'tahun-pelajaran')}
            className="inline-flex h-9 items-center rounded-lg bg-[#1E3A8A] px-4 text-xs font-semibold text-white whitespace-nowrap hover:bg-[#172D6B]"
          >
            {!school ? 'Buka Pengaturan Sekolah' : 'Buka Tahun Pelajaran'}
          </button>
        </div>
      )}

      {/* Filter Bar */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative w-full lg:max-w-sm">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama kelas, jurusan, ruang, atau wali kelas..."
            className="h-10 w-full rounded-lg border border-slate-300 bg-white pr-3 pl-9 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#1E3A8A] focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="Filter tahun pelajaran"
            value={yearFilter}
            onChange={(e) => setYearFilter(e.target.value)}
            className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-800 focus:border-[#1E3A8A] focus:outline-none"
          >
            <option value="ALL">Semua Tahun Pelajaran</option>
            {academicYears.map((y) => (
              <option key={y.id} value={y.id}>
                {y.name} Smt {y.semester}
                {y.is_active ? ' (Aktif)' : ''}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter tingkat kelas"
            value={gradeFilter}
            onChange={(e) => setGradeFilter(e.target.value)}
            className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-800 focus:border-[#1E3A8A] focus:outline-none"
          >
            <option value="ALL">Semua Tingkat</option>
            {gradeOptions.map((g) => (
              <option key={g} value={String(g)}>
                Tingkat {g}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Tabel Kelas */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {loading ? (
          <div className="divide-y divide-slate-100 p-6">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="flex items-center justify-between gap-4 py-3.5">
                <div className="h-4 w-36 animate-pulse rounded bg-slate-100" />
                <div className="h-4 w-48 animate-pulse rounded bg-slate-100" />
                <div className="h-4 w-24 animate-pulse rounded bg-slate-100" />
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-sm font-semibold text-slate-900">Belum Ada Kelas / Rombel</p>
            <p className="mt-1 text-xs text-slate-500">
              Tambahkan kelas baru dan hubungkan dengan Tahun Pelajaran serta Wali Kelas.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <th className="px-5 py-3 font-semibold">Nama Kelas</th>
                  <th className="px-4 py-3 font-semibold">Tingkat / Jurusan</th>
                  <th className="px-4 py-3 font-semibold">Tahun Pelajaran</th>
                  <th className="px-4 py-3 font-semibold">Wali Kelas</th>
                  <th className="px-4 py-3 text-right font-semibold">Terisi / Kapasitas</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  {canWrite && <th className="px-5 py-3 text-right font-semibold">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((cls) => {
                  const occupied = enrollmentCounts[cls.id] ?? 0;
                  return (
                    <tr key={cls.id} className="hover:bg-slate-50/80">
                      <td className="px-5 py-3.5">
                        <p className="font-semibold text-slate-900">{cls.name}</p>
                        {cls.room_number && (
                          <p className="mt-0.5 text-[11px] text-slate-500">Ruang {cls.room_number}</p>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-slate-700">
                        <p className="font-mono tabular-nums">Tingkat {cls.grade_level}</p>
                        {cls.major_program && (
                          <p className="mt-0.5 text-[11px] text-slate-500">{cls.major_program}</p>
                        )}
                      </td>
                      <td className="px-4 py-3.5 font-mono text-[11px] whitespace-nowrap text-slate-700 tabular-nums">
                        {cls.academic_years
                          ? `${cls.academic_years.name} · Smt ${cls.academic_years.semester}`
                          : '—'}
                      </td>
                      <td className="px-4 py-3.5 text-slate-700">
                        {cls.teachers ? formatTeacherDisplayName(cls.teachers) : 'Belum ditugaskan'}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono text-xs whitespace-nowrap text-slate-800 tabular-nums">
                        {occupied} / {cls.capacity}
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <span
                          className={`font-semibold ${
                            cls.is_active ? 'text-emerald-700' : 'text-slate-400'
                          }`}
                        >
                          {cls.is_active ? 'Aktif' : 'Nonaktif'}
                        </span>
                      </td>
                      {canWrite && (
                        <td className="px-5 py-3.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEdit(cls)}
                              className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDelete(cls)}
                              disabled={deletingId === cls.id}
                              className="inline-flex h-8 items-center gap-1 rounded-md border border-red-200 bg-white px-2.5 text-[11px] font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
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

      {/* Modal Tambah / Edit Kelas */}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="class-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-lg overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 bg-[#0F172A] px-6 py-4 text-white">
              <h2 id="class-modal-title" className="text-base font-semibold">
                {editing ? 'Edit Kelas / Rombel' : 'Tambah Kelas / Rombel Baru'}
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
                  <label htmlFor="c-name" className="block text-xs font-semibold text-slate-700">
                    Nama Kelas *
                  </label>
                  <input
                    id="c-name"
                    type="text"
                    required
                    value={form.name}
                    onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                    placeholder="Contoh: VII-A / X-TKJ-1"
                    className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="c-grade" className="block text-xs font-semibold text-slate-700">
                    Tingkat Kelas *
                  </label>
                  <select
                    id="c-grade"
                    value={form.grade_level}
                    onChange={(e) => setForm((p) => ({ ...p, grade_level: Number(e.target.value) }))}
                    className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                  >
                    {gradeOptions.map((g) => (
                      <option key={g} value={g}>
                        Tingkat {g}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="c-year" className="block text-xs font-semibold text-slate-700">
                  Tahun Pelajaran *
                </label>
                <select
                  id="c-year"
                  required
                  value={form.academic_year_id}
                  onChange={(e) => setForm((p) => ({ ...p, academic_year_id: e.target.value }))}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                >
                  <option value="">-- Pilih Tahun Pelajaran --</option>
                  {academicYears.map((y) => (
                    <option key={y.id} value={y.id}>
                      {y.name} — Semester {y.semester === 1 ? '1 (Ganjil)' : '2 (Genap)'}
                      {y.is_active ? ' [Aktif]' : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="c-teacher" className="block text-xs font-semibold text-slate-700">
                  Wali Kelas (dari Guru/PTK Aktif)
                </label>
                <select
                  id="c-teacher"
                  value={form.homeroom_teacher_id}
                  onChange={(e) => setForm((p) => ({ ...p, homeroom_teacher_id: e.target.value }))}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                >
                  <option value="">-- Belum Ditugaskan --</option>
                  {teachers.map((t) => (
                    <option key={t.id} value={t.id}>
                      {formatTeacherDisplayName(t)}
                      {t.nip ? ` (${t.nip})` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <div className="sm:col-span-1">
                  <label htmlFor="c-room" className="block text-xs font-semibold text-slate-700">
                    Ruang Kelas
                  </label>
                  <input
                    id="c-room"
                    type="text"
                    value={form.room_number}
                    onChange={(e) => setForm((p) => ({ ...p, room_number: e.target.value }))}
                    placeholder="R-101"
                    className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-1">
                  <label htmlFor="c-cap" className="block text-xs font-semibold text-slate-700">
                    Kapasitas *
                  </label>
                  <input
                    id="c-cap"
                    type="number"
                    min={1}
                    max={100}
                    required
                    value={form.capacity}
                    onChange={(e) => setForm((p) => ({ ...p, capacity: Number(e.target.value) }))}
                    className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-1">
                  <label htmlFor="c-major" className="block text-xs font-semibold text-slate-700">
                    Jurusan / Program
                  </label>
                  <input
                    id="c-major"
                    type="text"
                    value={form.major_program}
                    onChange={(e) => setForm((p) => ({ ...p, major_program: e.target.value }))}
                    placeholder="IPA / TKJ / Umum"
                    className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-medium text-slate-800">
                <input
                  type="checkbox"
                  checked={form.is_active}
                  onChange={(e) => setForm((p) => ({ ...p, is_active: e.target.checked }))}
                  className="h-4 w-4 rounded border-slate-300 text-[#1E3A8A] focus:ring-[#1E3A8A]"
                />
                Kelas berstatus Aktif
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
                  {editing ? 'Simpan Perubahan' : 'Simpan Kelas'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
