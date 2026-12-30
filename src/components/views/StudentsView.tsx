import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Eye,
  FilterX,
  Loader2,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { getSupabaseClient } from '../../lib/supabase';
import { logActivity } from '../../lib/activityLogger';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { StudentFormModal } from '../students/StudentFormModal';
import {
  STUDENT_STATUS_LABELS,
  type ClassRoom,
  type Gender,
  type MenuId,
  type Student,
  type StudentStatus,
} from '../../types/database';

interface StudentsViewProps {
  onSelectMenu: (menu: MenuId) => void;
  onShortcutPrint: (studentId: string) => void;
}

type StudentListRow = Pick<
  Student,
  | 'id'
  | 'nis'
  | 'nisn'
  | 'full_name'
  | 'gender'
  | 'birth_place'
  | 'birth_date'
  | 'religion'
  | 'phone'
  | 'entry_date'
  | 'registration_type'
  | 'status'
  | 'updated_at'
>;

interface ClassOption {
  id: string;
  name: string;
  grade_level: number;
  academic_year_id: string;
  academic_years?: { name: string; semester: number; is_active: boolean } | null;
}

const STATUS_OPTIONS: StudentStatus[] = [
  'aktif',
  'lulus',
  'pindah',
  'mutasi_keluar',
  'keluar',
  'meninggal',
  'nonaktif',
];

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];

function sanitizeSearchTerm(raw: string): string {
  return raw.replace(/[,()%*\\]/g, ' ').trim();
}

function formatShortDate(dateStr: string | null): string {
  if (!dateStr) return '—';
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function statusTextColor(status: StudentStatus): string {
  switch (status) {
    case 'aktif':
      return 'text-emerald-700';
    case 'lulus':
      return 'text-[#1E3A8A]';
    case 'pindah':
    case 'mutasi_keluar':
      return 'text-amber-700';
    case 'keluar':
    case 'meninggal':
      return 'text-rose-700';
    case 'nonaktif':
    default:
      return 'text-slate-500';
  }
}

export function StudentsView({ onSelectMenu, onShortcutPrint }: StudentsViewProps) {
  const { profile, school, activeAcademicYear } = useAuth();
  const toast = useToast();

  const canManage = profile?.role === 'administrator' || profile?.role === 'operator';

  // Filter & pagination states
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [classFilter, setClassFilter] = useState<string>('ALL');
  const [entryYearFilter, setEntryYearFilter] = useState<string>('ALL');
  const [genderFilter, setGenderFilter] = useState<'ALL' | Gender>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | StudentStatus>('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  // Data states
  const [students, setStudents] = useState<StudentListRow[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [classOptions, setClassOptions] = useState<ClassOption[]>([]);
  const [activeClassByStudent, setActiveClassByStudent] = useState<Record<string, string>>({});

  // Modal states
  const [formModal, setFormModal] = useState<{
    open: boolean;
    mode: 'create' | 'edit' | 'view';
    studentId: string | null;
  }>({ open: false, mode: 'create', studentId: null });

  const [archiveTarget, setArchiveTarget] = useState<StudentListRow | null>(null);
  const [archiving, setArchiving] = useState(false);

  // Debounce search input
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput);
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  // Entry year choices (last 12 years up to next year)
  const entryYearOptions = useMemo(() => {
    const currentYear = new Date().getFullYear();
    const years: number[] = [];
    for (let y = currentYear + 1; y >= currentYear - 12; y--) {
      years.push(y);
    }
    return years;
  }, []);

  // Load class filter options
  const loadClassOptions = useCallback(async () => {
    const supabase = getSupabaseClient();
    if (!supabase) return;

    const { data, error } = await supabase
      .from('classes')
      .select('id, name, grade_level, academic_year_id, academic_years(name, semester, is_active)')
      .eq('is_active', true)
      .order('grade_level', { ascending: true })
      .order('name', { ascending: true });

    if (!error && data) {
      const normalized = (data as unknown as ClassOption[]).sort((a, b) => {
        const aActive = a.academic_years?.is_active ? 0 : 1;
        const bActive = b.academic_years?.is_active ? 0 : 1;
        if (aActive !== bActive) return aActive - bActive;
        if (a.grade_level !== b.grade_level) return a.grade_level - b.grade_level;
        return a.name.localeCompare(b.name);
      });
      setClassOptions(normalized);
    }
  }, []);

  useEffect(() => {
    void loadClassOptions();
  }, [loadClassOptions]);

  // Server-side paginated fetch with .range()
  const fetchStudents = useCallback(async () => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      // Optional class filter via student_enrollments
      let classStudentIds: string[] | null = null;
      if (classFilter !== 'ALL') {
        const { data: enrollData, error: enrollErr } = await supabase
          .from('student_enrollments')
          .select('student_id')
          .eq('class_id', classFilter)
          .eq('status', 'aktif');

        if (enrollErr) {
          toast.error('Gagal memfilter kelas', enrollErr.message);
          setLoading(false);
          return;
        }

        classStudentIds = (enrollData ?? []).map((r: { student_id: string }) => r.student_id);
        if (classStudentIds.length === 0) {
          setStudents([]);
          setTotalCount(0);
          setActiveClassByStudent({});
          setLoading(false);
          return;
        }
      }

      const from = (page - 1) * pageSize;
      const to = from + pageSize - 1;

      let query = supabase
        .from('students')
        .select(
          'id, nis, nisn, full_name, gender, birth_place, birth_date, religion, phone, entry_date, registration_type, status, updated_at',
          { count: 'exact' },
        );

      if (school?.id) {
        query = query.eq('school_id', school.id);
      }

      if (classStudentIds !== null) {
        query = query.in('id', classStudentIds);
      }

      if (genderFilter !== 'ALL') {
        query = query.eq('gender', genderFilter);
      }

      if (statusFilter !== 'ALL') {
        query = query.eq('status', statusFilter);
      }

      if (entryYearFilter !== 'ALL') {
        query = query
          .gte('entry_date', `${entryYearFilter}-01-01`)
          .lte('entry_date', `${entryYearFilter}-12-31`);
      }

      const cleanSearch = sanitizeSearchTerm(debouncedSearch);
      if (cleanSearch) {
        query = query.or(
          `nis.ilike.%${cleanSearch}%,nisn.ilike.%${cleanSearch}%,full_name.ilike.%${cleanSearch}%`,
        );
      }

      const { data, count, error } = await query
        .order('nis', { ascending: true })
        .range(from, to);

      if (error) {
        toast.error('Gagal memuat data induk siswa', error.message);
        setLoading(false);
        return;
      }

      const rows = (data ?? []) as StudentListRow[];
      setStudents(rows);
      setTotalCount(count ?? 0);

      // Load active class labels for visible rows only
      if (rows.length > 0) {
        const visibleIds = rows.map((r) => r.id);
        let enrollQuery = supabase
          .from('student_enrollments')
          .select('student_id, classes(name)')
          .in('student_id', visibleIds)
          .eq('status', 'aktif');

        if (activeAcademicYear?.id) {
          enrollQuery = enrollQuery.eq('academic_year_id', activeAcademicYear.id);
        }

        const { data: enrollRows } = await enrollQuery;
        const map: Record<string, string> = {};
        if (enrollRows) {
          for (const row of enrollRows as unknown as Array<{
            student_id: string;
            classes: Pick<ClassRoom, 'name'> | null;
          }>) {
            if (row.classes?.name) {
              map[row.student_id] = row.classes.name;
            }
          }
        }
        setActiveClassByStudent(map);
      } else {
        setActiveClassByStudent({});
      }
    } finally {
      setLoading(false);
    }
  }, [
    activeAcademicYear?.id,
    classFilter,
    debouncedSearch,
    entryYearFilter,
    genderFilter,
    page,
    pageSize,
    school?.id,
    statusFilter,
    toast,
  ]);

  useEffect(() => {
    void fetchStudents();
  }, [fetchStudents]);

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const startItem = totalCount === 0 ? 0 : (page - 1) * pageSize + 1;
  const endItem = Math.min(totalCount, page * pageSize);

  const hasActiveFilters =
    searchInput.trim() !== '' ||
    classFilter !== 'ALL' ||
    entryYearFilter !== 'ALL' ||
    genderFilter !== 'ALL' ||
    statusFilter !== 'ALL';

  const resetFilters = () => {
    setSearchInput('');
    setDebouncedSearch('');
    setClassFilter('ALL');
    setEntryYearFilter('ALL');
    setGenderFilter('ALL');
    setStatusFilter('ALL');
    setPage(1);
  };

  const handleConfirmArchiveToggle = async () => {
    if (!archiveTarget || !canManage) return;
    const supabase = getSupabaseClient();
    if (!supabase) return;

    setArchiving(true);
    try {
      const nextStatus: StudentStatus =
        archiveTarget.status === 'nonaktif' ? 'aktif' : 'nonaktif';

      const { error } = await supabase
        .from('students')
        .update({
          status: nextStatus,
          updated_by: profile?.id ?? null,
        })
        .eq('id', archiveTarget.id);

      if (error) {
        toast.error('Gagal memperbarui status siswa', error.message);
        return;
      }

      await logActivity({
        action: 'UPDATE',
        entityType: 'students',
        entityId: archiveTarget.id,
        description:
          nextStatus === 'nonaktif'
            ? `Mengarsipkan data induk siswa ${archiveTarget.full_name} (NIS ${archiveTarget.nis})`
            : `Mengaktifkan kembali data induk siswa ${archiveTarget.full_name} (NIS ${archiveTarget.nis})`,
        metadata: {
          nis: archiveTarget.nis,
          previous_status: archiveTarget.status,
          new_status: nextStatus,
        },
        profile,
      });

      toast.success(
        nextStatus === 'nonaktif' ? 'Siswa diarsipkan' : 'Siswa diaktifkan kembali',
        `${archiveTarget.full_name} (NIS ${archiveTarget.nis}) kini berstatus ${STUDENT_STATUS_LABELS[nextStatus]}.`,
      );
      setArchiveTarget(null);
      await fetchStudents();
    } finally {
      setArchiving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Kesiswaan · Buku Induk Peserta Didik
            {activeAcademicYear ? ` · TP ${activeAcademicYear.name}` : ''}
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
            Data Induk Siswa
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Kelola biodata peserta didik, keluarga, riwayat pendidikan awal, kesehatan, prestasi, dan arsip berkas digital.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {canManage && (
            <button
              type="button"
              onClick={() => onSelectMenu('penerimaan-siswa-baru')}
              className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-800 whitespace-nowrap hover:bg-slate-50"
            >
              <UserPlus className="h-4 w-4 text-[#1E3A8A]" />
              Alur PPDB/PSB
            </button>
          )}
          <button
            type="button"
            onClick={() => void fetchStudents()}
            disabled={loading}
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 whitespace-nowrap hover:bg-slate-50 disabled:opacity-60"
            title="Muat ulang daftar siswa"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Segarkan
          </button>
          {canManage && (
            <button
              type="button"
              onClick={() => setFormModal({ open: true, mode: 'create', studentId: null })}
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#1E3A8A] px-4 text-xs font-semibold text-white whitespace-nowrap hover:bg-[#172D6B]"
            >
              <Plus className="h-4 w-4" />
              Tambah Siswa
            </button>
          )}
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="grid gap-3 md:grid-cols-12">
          {/* Quick Search */}
          <div className="md:col-span-4">
            <label htmlFor="student-search" className="mb-1 block text-xs font-medium text-slate-600">
              Pencarian Cepat (NIS, NISN, Nama)
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                id="student-search"
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Ketik NIS, NISN, atau nama siswa..."
                className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-8 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1E3A8A] focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/15"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => setSearchInput('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                  aria-label="Hapus pencarian"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Filter Kelas */}
          <div className="md:col-span-2">
            <label htmlFor="filter-class" className="mb-1 block text-xs font-medium text-slate-600">
              Kelas / Rombel
            </label>
            <select
              id="filter-class"
              value={classFilter}
              onChange={(e) => {
                setClassFilter(e.target.value);
                setPage(1);
              }}
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/15"
            >
              <option value="ALL">Semua Kelas</option>
              {classOptions.map((cls) => (
                <option key={cls.id} value={cls.id}>
                  {cls.name}
                  {cls.academic_years ? ` (${cls.academic_years.name})` : ''}
                </option>
              ))}
            </select>
          </div>

          {/* Filter Tahun Masuk */}
          <div className="md:col-span-2">
            <label htmlFor="filter-entry-year" className="mb-1 block text-xs font-medium text-slate-600">
              Tahun Masuk
            </label>
            <select
              id="filter-entry-year"
              value={entryYearFilter}
              onChange={(e) => {
                setEntryYearFilter(e.target.value);
                setPage(1);
              }}
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/15"
            >
              <option value="ALL">Semua Tahun</option>
              {entryYearOptions.map((year) => (
                <option key={year} value={String(year)}>
                  {year}
                </option>
              ))}
            </select>
          </div>

          {/* Filter Gender */}
          <div className="md:col-span-2">
            <label htmlFor="filter-gender" className="mb-1 block text-xs font-medium text-slate-600">
              Jenis Kelamin
            </label>
            <select
              id="filter-gender"
              value={genderFilter}
              onChange={(e) => {
                setGenderFilter(e.target.value as 'ALL' | Gender);
                setPage(1);
              }}
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/15"
            >
              <option value="ALL">Semua (L/P)</option>
              <option value="L">Laki-laki (L)</option>
              <option value="P">Perempuan (P)</option>
            </select>
          </div>

          {/* Filter Status */}
          <div className="md:col-span-2">
            <label htmlFor="filter-status" className="mb-1 block text-xs font-medium text-slate-600">
              Status Siswa
            </label>
            <select
              id="filter-status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as 'ALL' | StudentStatus);
                setPage(1);
              }}
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/15"
            >
              <option value="ALL">Semua Status</option>
              {STATUS_OPTIONS.map((st) => (
                <option key={st} value={st}>
                  {STUDENT_STATUS_LABELS[st]}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Summary & Reset Row */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-500">
          <div className="flex items-center gap-2">
            <Users className="h-3.5 w-3.5 text-slate-400" />
            <span>
              Ditemukan{' '}
              <strong className="font-mono font-semibold text-slate-900 tabular-nums">
                {totalCount.toLocaleString('id-ID')}
              </strong>{' '}
              peserta didik
              {hasActiveFilters ? ' sesuai kriteria filter' : ''}
            </span>
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1.5 font-semibold text-[#1E3A8A] hover:underline"
            >
              <FilterX className="h-3.5 w-3.5" />
              Reset Semua Filter
            </button>
          )}
        </div>
      </div>

      {/* Responsive Table with Horizontal Scroll */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <th className="px-4 py-3.5">NIS / NISN</th>
                <th className="px-4 py-3.5">Nama Lengkap</th>
                <th className="px-4 py-3.5">L/P</th>
                <th className="px-4 py-3.5">Kelas Aktif</th>
                <th className="px-4 py-3.5">TTL</th>
                <th className="px-4 py-3.5">Tahun Masuk</th>
                <th className="px-4 py-3.5">Status</th>
                <th className="px-4 py-3.5 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={8} className="px-4 py-14 text-center text-slate-500">
                    <div className="inline-flex items-center gap-2.5 text-sm">
                      <Loader2 className="h-4 w-4 animate-spin text-[#1E3A8A]" />
                      Memuat daftar data induk siswa...
                    </div>
                  </td>
                </tr>
              ) : students.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-14 text-center">
                    <p className="text-sm font-semibold text-slate-800">
                      {hasActiveFilters
                        ? 'Tidak ada siswa yang sesuai dengan filter pencarian.'
                        : 'Belum ada data induk siswa tercatat.'}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      {hasActiveFilters
                        ? 'Coba ubah kata kunci atau reset filter untuk melihat seluruh data.'
                        : 'Gunakan tombol Tambah Siswa atau alur Penerimaan Siswa Baru untuk mulai mengisi Buku Induk.'}
                    </p>
                  </td>
                </tr>
              ) : (
                students.map((student) => {
                  const className = activeClassByStudent[student.id];
                  const entryYear = student.entry_date ? student.entry_date.slice(0, 4) : '—';
                  const isArchived = student.status === 'nonaktif';

                  return (
                    <tr
                      key={student.id}
                      className="transition-colors hover:bg-slate-50/80"
                    >
                      <td className="px-4 py-3.5 align-middle">
                        <div className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                          {student.nis}
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
                          {student.nisn ? `NISN ${student.nisn}` : 'NISN belum diisi'}
                        </div>
                      </td>

                      <td className="px-4 py-3.5 align-middle">
                        <button
                          type="button"
                          onClick={() =>
                            setFormModal({ open: true, mode: 'view', studentId: student.id })
                          }
                          className="text-left font-semibold text-slate-900 hover:text-[#1E3A8A] hover:underline"
                        >
                          {student.full_name}
                        </button>
                        <div className="mt-0.5 text-xs text-slate-500">
                          {student.religion || '—'}
                          {student.phone ? ` · ${student.phone}` : ''}
                        </div>
                      </td>

                      <td className="px-4 py-3.5 align-middle font-mono text-xs font-semibold text-slate-700">
                        {student.gender}
                      </td>

                      <td className="px-4 py-3.5 align-middle text-xs font-medium text-slate-800">
                        {className ? (
                          className
                        ) : (
                          <span className="text-slate-400">Belum ditempatkan</span>
                        )}
                      </td>

                      <td className="px-4 py-3.5 align-middle text-xs text-slate-600">
                        <div>{student.birth_place || '—'}</div>
                        <div className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
                          {formatShortDate(student.birth_date)}
                        </div>
                      </td>

                      <td className="px-4 py-3.5 align-middle">
                        <div className="font-mono text-xs font-medium text-slate-800 tabular-nums">
                          {entryYear}
                        </div>
                        <div className="mt-0.5 text-[11px] capitalize text-slate-500">
                          {student.registration_type}
                        </div>
                      </td>

                      <td className="px-4 py-3.5 align-middle">
                        <span
                          className={`text-xs font-semibold ${statusTextColor(student.status)}`}
                        >
                          {STUDENT_STATUS_LABELS[student.status]}
                        </span>
                      </td>

                      <td className="px-4 py-3.5 align-middle text-right">
                        <div className="inline-flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              setFormModal({ open: true, mode: 'view', studentId: student.id })
                            }
                            className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-[#1E3A8A]"
                            title="Lihat Detail 7 Tab"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            Detail
                          </button>

                          {canManage && (
                            <button
                              type="button"
                              onClick={() =>
                                setFormModal({ open: true, mode: 'edit', studentId: student.id })
                              }
                              className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-[#1E3A8A]"
                              title="Edit Data Induk Siswa"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                              Edit
                            </button>
                          )}

                          {canManage && (
                            <button
                              type="button"
                              onClick={() => setArchiveTarget(student)}
                              className={`inline-flex h-8 items-center gap-1 rounded-md border px-2.5 text-xs font-medium ${
                                isArchived
                                  ? 'border-emerald-200 bg-emerald-50/60 text-emerald-800 hover:bg-emerald-50'
                                  : 'border-slate-200 bg-white text-slate-700 hover:border-amber-300 hover:bg-amber-50 hover:text-amber-800'
                              }`}
                              title={isArchived ? 'Aktifkan kembali siswa' : 'Arsipkan siswa'}
                            >
                              {isArchived ? (
                                <>
                                  <RotateCcw className="h-3.5 w-3.5" />
                                  Aktifkan
                                </>
                              ) : (
                                <>
                                  <Archive className="h-3.5 w-3.5" />
                                  Arsipkan
                                </>
                              )}
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => onShortcutPrint(student.id)}
                            className="inline-flex h-8 items-center gap-1 rounded-md bg-[#0F172A] px-2.5 text-xs font-medium text-white hover:bg-[#1E3A8A]"
                            title="Pintas ke Cetak Buku Induk Siswa"
                          >
                            <Printer className="h-3.5 w-3.5" />
                            Cetak
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Server-Side Pagination Bar */}
        <div className="flex flex-col items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/70 px-4 py-3 text-xs text-slate-600 sm:flex-row">
          <div className="flex flex-wrap items-center gap-3">
            <span>
              Menampilkan{' '}
              <strong className="font-mono font-semibold text-slate-900 tabular-nums">
                {startItem}–{endItem}
              </strong>{' '}
              dari{' '}
              <strong className="font-mono font-semibold text-slate-900 tabular-nums">
                {totalCount.toLocaleString('id-ID')}
              </strong>{' '}
              siswa
            </span>

            <span className="text-slate-300">·</span>

            <label className="inline-flex items-center gap-1.5">
              <span>Baris:</span>
              <select
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setPage(1);
                }}
                className="h-8 rounded-md border border-slate-300 bg-white px-2 text-xs font-medium text-slate-800 focus:border-[#1E3A8A] focus:outline-none"
              >
                {PAGE_SIZE_OPTIONS.map((size) => (
                  <option key={size} value={size}>
                    {size}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPage(1)}
              disabled={page <= 1 || loading}
              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
              aria-label="Halaman pertama"
            >
              <ChevronsLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page <= 1 || loading}
              className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 font-medium text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Sebelumnya
            </button>

            <span className="px-2 font-mono text-xs font-semibold text-slate-900 tabular-nums">
              {page} / {totalPages}
            </span>

            <button
              type="button"
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={page >= totalPages || loading}
              className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 font-medium text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Berikutnya
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setPage(totalPages)}
              disabled={page >= totalPages || loading}
              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
              aria-label="Halaman terakhir"
            >
              <ChevronsRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {/* 7-Tab Student Form / Detail Modal */}
      <StudentFormModal
        isOpen={formModal.open}
        mode={formModal.mode}
        studentId={formModal.studentId}
        onClose={() => setFormModal((prev) => ({ ...prev, open: false }))}
        onSaved={() => {
          void fetchStudents();
        }}
        onShortcutPrint={(id) => {
          setFormModal((prev) => ({ ...prev, open: false }));
          onShortcutPrint(id);
        }}
      />

      {/* Archive / Reactivate Confirmation Modal */}
      {archiveTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="archive-modal-title"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="archive-modal-title" className="text-base font-bold text-slate-900">
                  {archiveTarget.status === 'nonaktif'
                    ? 'Aktifkan Kembali Data Siswa?'
                    : 'Arsipkan Data Induk Siswa?'}
                </h2>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                  {archiveTarget.status === 'nonaktif' ? (
                    <>
                      Status peserta didik <strong>{archiveTarget.full_name}</strong> (NIS{' '}
                      <span className="font-mono">{archiveTarget.nis}</span>) akan dikembalikan
                      menjadi <strong>Aktif</strong>.
                    </>
                  ) : (
                    <>
                      Peserta didik <strong>{archiveTarget.full_name}</strong> (NIS{' '}
                      <span className="font-mono">{archiveTarget.nis}</span>) akan diubah statusnya
                      menjadi <strong>Diarsipkan</strong>. Seluruh riwayat buku induk tetap tersimpan
                      aman dan tidak dihapus permanen.
                    </>
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setArchiveTarget(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="Tutup dialog"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-6 flex items-center justify-end gap-2.5 border-t border-slate-100 pt-4">
              <button
                type="button"
                onClick={() => setArchiveTarget(null)}
                disabled={archiving}
                className="h-9 rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmArchiveToggle()}
                disabled={archiving}
                className={`inline-flex h-9 items-center gap-2 rounded-lg px-4 text-xs font-semibold text-white disabled:opacity-60 ${
                  archiveTarget.status === 'nonaktif'
                    ? 'bg-emerald-700 hover:bg-emerald-800'
                    : 'bg-amber-700 hover:bg-amber-800'
                }`}
              >
                {archiving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {archiveTarget.status === 'nonaktif' ? 'Aktifkan Siswa' : 'Ya, Arsipkan'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
