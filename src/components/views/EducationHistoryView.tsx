import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRightLeft,
  BookOpen,
  Calendar,
  Eye,
  GraduationCap,
  History,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  TrendingUp,
  User,
  X,
} from 'lucide-react';
import { getSupabaseClient } from '../../lib/supabase';
import { logActivity } from '../../lib/activityLogger';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { StudentFormModal } from '../students/StudentFormModal';
import {
  ENROLLMENT_STATUS_LABELS,
  PROMOTION_DECISION_LABELS,
  STUDENT_STATUS_LABELS,
  formatTeacherDisplayName,
  type AcademicYear,
  type EnrollmentStatus,
  type PromotionDecision,
  type Student,
  type StudentEducation,
  type StudentStatus,
  type Teacher,
} from '../../types/database';

interface EducationHistoryViewProps {
  onShortcutPrint: (studentId: string) => void;
}

type StudentPickRow = Pick<
  Student,
  'id' | 'nis' | 'nisn' | 'full_name' | 'gender' | 'status' | 'entry_date' | 'registration_type'
>;

interface ClassOptionRow {
  id: string;
  name: string;
  grade_level: number;
  academic_year_id: string;
  major_program: string | null;
  capacity: number;
}

interface EnrollmentHistoryRow {
  id: string;
  student_id: string;
  class_id: string;
  academic_year_id: string;
  enrollment_date: string;
  status: EnrollmentStatus;
  attendance_number: number | null;
  notes: string | null;
  created_at: string;
  academic_years: Pick<AcademicYear, 'id' | 'name' | 'semester' | 'start_date' | 'end_date' | 'is_active'> | null;
  classes: {
    id: string;
    name: string;
    grade_level: number;
    major_program: string | null;
    teachers: Pick<Teacher, 'full_name' | 'front_title' | 'back_title'> | null;
  } | null;
}

interface PromotionMiniRow {
  id: string;
  decision: PromotionDecision;
  decision_date: string;
  decree_number: string | null;
  from_class: { name: string } | null;
  to_class: { name: string } | null;
}

interface TransferMiniRow {
  id: string;
  transfer_type: 'masuk' | 'keluar';
  transfer_date: string;
  letter_number: string | null;
  origin_school_name: string | null;
  destination_school_name: string | null;
  reason: string | null;
}

interface GraduationMiniRow {
  id: string;
  graduation_date: string;
  graduation_status: 'lulus' | 'tidak_lulus';
  diploma_number: string | null;
  skhu_number: string | null;
  skl_number?: string | null;
}

function sanitizeSearch(raw: string): string {
  return raw.replace(/[,()%*\\]/g, ' ').trim();
}

function formatDateID(iso: string | null | undefined): string {
  if (!iso) return '—';
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function enrollmentStatusTone(status: EnrollmentStatus): string {
  switch (status) {
    case 'aktif':
      return 'text-emerald-700';
    case 'naik_kelas':
      return 'text-[#1E3A8A]';
    case 'lulus':
      return 'text-indigo-700';
    case 'tinggal_kelas':
    case 'mutasi':
      return 'text-amber-700';
    case 'keluar':
    default:
      return 'text-rose-700';
  }
}

export function EducationHistoryView({ onShortcutPrint }: EducationHistoryViewProps) {
  const { profile, school, activeAcademicYear } = useAuth();
  const toast = useToast();

  const canManage = profile?.role === 'administrator' || profile?.role === 'operator';

  // Student directory picker
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | StudentStatus>('ALL');
  const [students, setStudents] = useState<StudentPickRow[]>([]);
  const [loadingStudents, setLoadingStudents] = useState(true);
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);

  // Master data for Add Enrollment Modal
  const [academicYears, setAcademicYears] = useState<AcademicYear[]>([]);
  const [allClasses, setAllClasses] = useState<ClassOptionRow[]>([]);

  // Selected student's chronological timeline data
  const [loadingTimeline, setLoadingTimeline] = useState(false);
  const [enrollments, setEnrollments] = useState<EnrollmentHistoryRow[]>([]);
  const [educations, setEducations] = useState<StudentEducation[]>([]);
  const [promotions, setPromotions] = useState<PromotionMiniRow[]>([]);
  const [transfers, setTransfers] = useState<TransferMiniRow[]>([]);
  const [graduation, setGraduation] = useState<GraduationMiniRow | null>(null);

  // Add Enrollment Modal state
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [formYearId, setFormYearId] = useState('');
  const [formClassId, setFormClassId] = useState('');
  const [formDate, setFormDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [formStatus, setFormStatus] = useState<EnrollmentStatus>('aktif');
  const [formAttendanceNo, setFormAttendanceNo] = useState('');
  const [formNotes, setFormNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [savingEnrollment, setSavingEnrollment] = useState(false);

  // 7-Tab Profile Modal
  const [profileModalOpen, setProfileModalOpen] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput);
    }, 280);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  // Load master academic years & classes
  const loadMasterOptions = useCallback(async () => {
    const supabase = getSupabaseClient();
    if (!supabase) return;

    const [{ data: yearsData }, { data: classesData }] = await Promise.all([
      supabase
        .from('academic_years')
        .select('*')
        .order('start_date', { ascending: false })
        .order('semester', { ascending: false }),
      supabase
        .from('classes')
        .select('id, name, grade_level, academic_year_id, major_program, capacity')
        .eq('is_active', true)
        .order('grade_level', { ascending: true })
        .order('name', { ascending: true }),
    ]);

    const years = (yearsData ?? []) as AcademicYear[];
    setAcademicYears(years);
    setAllClasses((classesData ?? []) as ClassOptionRow[]);

    if (activeAcademicYear?.id) {
      setFormYearId((prev) => prev || activeAcademicYear.id);
    } else if (years[0]?.id) {
      setFormYearId((prev) => prev || years[0].id);
    }
  }, [activeAcademicYear?.id]);

  useEffect(() => {
    void loadMasterOptions();
  }, [loadMasterOptions]);

  // Load searchable student list
  const loadStudents = useCallback(async () => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      setLoadingStudents(false);
      return;
    }

    setLoadingStudents(true);
    try {
      let query = supabase
        .from('students')
        .select('id, nis, nisn, full_name, gender, status, entry_date, registration_type')
        .order('full_name', { ascending: true })
        .limit(80);

      if (school?.id) {
        query = query.eq('school_id', school.id);
      }

      if (statusFilter !== 'ALL') {
        query = query.eq('status', statusFilter);
      }

      const clean = sanitizeSearch(debouncedSearch);
      if (clean) {
        query = query.or(`nis.ilike.%${clean}%,nisn.ilike.%${clean}%,full_name.ilike.%${clean}%`);
      }

      const { data, error } = await query;
      if (error) {
        toast.error('Gagal memuat daftar siswa', error.message);
        return;
      }

      const list = (data ?? []) as StudentPickRow[];
      setStudents(list);
      setSelectedStudentId((prev) => {
        if (prev && list.some((s) => s.id === prev)) return prev;
        return list[0]?.id ?? null;
      });
    } finally {
      setLoadingStudents(false);
    }
  }, [debouncedSearch, school?.id, statusFilter, toast]);

  useEffect(() => {
    void loadStudents();
  }, [loadStudents]);

  const selectedStudent = useMemo(
    () => students.find((s) => s.id === selectedStudentId) ?? null,
    [students, selectedStudentId],
  );

  // Load full chronological history for selected student
  const loadTimeline = useCallback(async (studentId: string) => {
    const supabase = getSupabaseClient();
    if (!supabase) return;

    setLoadingTimeline(true);
    try {
      const [enrollRes, eduRes, promoRes, transferRes, gradRes] = await Promise.all([
        supabase
          .from('student_enrollments')
          .select(
            'id, student_id, class_id, academic_year_id, enrollment_date, status, attendance_number, notes, created_at, academic_years(id, name, semester, start_date, end_date, is_active), classes(id, name, grade_level, major_program, teachers(full_name, front_title, back_title))',
          )
          .eq('student_id', studentId)
          .order('enrollment_date', { ascending: true })
          .order('created_at', { ascending: true }),
        supabase
          .from('student_education')
          .select('*')
          .eq('student_id', studentId)
          .order('created_at', { ascending: true }),
        supabase
          .from('student_promotions')
          .select(
            'id, decision, decision_date, decree_number, from_class:classes!student_promotions_from_class_id_fkey(name), to_class:classes!student_promotions_to_class_id_fkey(name)',
          )
          .eq('student_id', studentId)
          .order('decision_date', { ascending: true }),
        supabase
          .from('student_transfers')
          .select(
            'id, transfer_type, transfer_date, letter_number, origin_school_name, destination_school_name, reason',
          )
          .eq('student_id', studentId)
          .order('transfer_date', { ascending: true }),
        supabase
          .from('student_graduations')
          .select('id, graduation_date, graduation_status, diploma_number, skhu_number')
          .eq('student_id', studentId)
          .maybeSingle(),
      ]);

      const rawEnrollments = (enrollRes.data ?? []) as unknown as EnrollmentHistoryRow[];
      // Sort chronologically by academic year start_date, semester, then enrollment_date
      rawEnrollments.sort((a, b) => {
        const aStart = a.academic_years?.start_date ?? a.enrollment_date;
        const bStart = b.academic_years?.start_date ?? b.enrollment_date;
        if (aStart !== bStart) return aStart.localeCompare(bStart);
        const aSem = a.academic_years?.semester ?? 0;
        const bSem = b.academic_years?.semester ?? 0;
        if (aSem !== bSem) return aSem - bSem;
        return a.enrollment_date.localeCompare(b.enrollment_date);
      });

      setEnrollments(rawEnrollments);
      setEducations((eduRes.data ?? []) as StudentEducation[]);
      setPromotions((promoRes.data ?? []) as unknown as PromotionMiniRow[]);
      setTransfers((transferRes.data ?? []) as TransferMiniRow[]);
      setGraduation((gradRes.data as GraduationMiniRow | null) ?? null);
    } finally {
      setLoadingTimeline(false);
    }
  }, []);

  useEffect(() => {
    if (selectedStudentId) {
      void loadTimeline(selectedStudentId);
    } else {
      setEnrollments([]);
      setEducations([]);
      setPromotions([]);
      setTransfers([]);
      setGraduation(null);
    }
  }, [loadTimeline, selectedStudentId]);

  const classesForSelectedYear = useMemo(
    () => allClasses.filter((c) => c.academic_year_id === formYearId),
    [allClasses, formYearId],
  );

  // Conflict detection in UI before submitting new enrollment
  const activeConflictInFormYear = useMemo(() => {
    if (!formYearId || formStatus !== 'aktif') return null;
    return (
      enrollments.find(
        (e) => e.academic_year_id === formYearId && e.status === 'aktif',
      ) ?? null
    );
  }, [enrollments, formStatus, formYearId]);

  const exactDuplicateInForm = useMemo(() => {
    if (!formYearId || !formClassId) return null;
    return (
      enrollments.find(
        (e) => e.academic_year_id === formYearId && e.class_id === formClassId,
      ) ?? null
    );
  }, [enrollments, formClassId, formYearId]);

  const openAddModal = () => {
    setFormError(null);
    const defaultYearId = activeAcademicYear?.id ?? academicYears[0]?.id ?? '';
    setFormYearId(defaultYearId);
    const matchingClasses = allClasses.filter((c) => c.academic_year_id === defaultYearId);
    setFormClassId(matchingClasses[0]?.id ?? '');
    setFormDate(new Date().toISOString().slice(0, 10));
    setFormStatus('aktif');
    setFormAttendanceNo('');
    setFormNotes('');
    setAddModalOpen(true);
  };

  const handleSaveEnrollment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage || !selectedStudent) return;

    const supabase = getSupabaseClient();
    if (!supabase) return;

    if (!formYearId || !formClassId) {
      setFormError('Pilih Tahun Pelajaran dan Kelas/Rombel tujuan terlebih dahulu.');
      return;
    }

    // 1. UI Guard: Cegah 1 siswa aktif di 2 kelas pada tahun pelajaran/semester sama
    if (formStatus === 'aktif' && activeConflictInFormYear) {
      const existingClass = activeConflictInFormYear.classes?.name ?? 'kelas lain';
      const existingYear = activeConflictInFormYear.academic_years
        ? `${activeConflictInFormYear.academic_years.name} Sem. ${activeConflictInFormYear.academic_years.semester}`
        : 'periode ini';
      setFormError(
        `Tidak dapat menambahkan penempatan aktif: ${selectedStudent.full_name} sudah terdaftar AKTIF di kelas ${existingClass} pada ${existingYear}. Gunakan modul Kenaikan Kelas atau pilih periode berbeda agar riwayat lama tidak tertimpa.`,
      );
      return;
    }

    if (exactDuplicateInForm) {
      setFormError(
        `Siswa ini sudah memiliki catatan riwayat pada kelas dan tahun pelajaran yang sama (${exactDuplicateInForm.classes?.name ?? 'Kelas'}). Data historis tidak boleh diduplikasi.`,
      );
      return;
    }

    setFormError(null);
    setSavingEnrollment(true);

    try {
      // 2. Server-side double check for active conflict in DB
      if (formStatus === 'aktif') {
        const { data: existingActive } = await supabase
          .from('student_enrollments')
          .select('id, classes(name)')
          .eq('student_id', selectedStudent.id)
          .eq('academic_year_id', formYearId)
          .eq('status', 'aktif')
          .limit(1);

        if (existingActive && existingActive.length > 0) {
          const conflictClass =
            (existingActive[0] as unknown as { classes: { name: string } | null }).classes?.name ??
            'kelas lain';
          setFormError(
            `Validasi database: siswa sudah terdaftar AKTIF di ${conflictClass} pada Tahun Pelajaran/Semester yang sama.`,
          );
          setSavingEnrollment(false);
          return;
        }
      }

      const attendanceNum = formAttendanceNo.trim()
        ? Number.parseInt(formAttendanceNo.trim(), 10)
        : null;

      const { data: inserted, error } = await supabase
        .from('student_enrollments')
        .insert({
          student_id: selectedStudent.id,
          class_id: formClassId,
          academic_year_id: formYearId,
          enrollment_date: formDate || new Date().toISOString().slice(0, 10),
          status: formStatus,
          attendance_number: Number.isNaN(attendanceNum) ? null : attendanceNum,
          notes: formNotes.trim() || null,
          created_by: profile?.id ?? null,
        })
        .select('id')
        .single();

      if (error) {
        // 3. Tangkap error PostgreSQL unique constraint (23505) secara eksplisit
        if (error.code === '23505') {
          if (error.message.includes('idx_student_enrollments_one_active_per_period')) {
            setFormError(
              'Ditolak oleh constraint database (23505): Satu siswa tidak boleh terdaftar AKTIF di dua kelas berbeda pada Tahun Pelajaran/Semester yang sama.',
            );
          } else if (error.message.includes('uq_student_enrollment_exact')) {
            setFormError(
              'Ditolak oleh constraint database (23505): Siswa sudah pernah tercatat pada kombinasi kelas dan tahun pelajaran tersebut.',
            );
          } else {
            setFormError(
              'Ditolak oleh database (23505): Penempatan kelas bentrok dengan riwayat yang sudah ada.',
            );
          }
        } else {
          setFormError(`Gagal menyimpan penempatan kelas: ${error.message}`);
        }
        return;
      }

      const chosenClass = allClasses.find((c) => c.id === formClassId);
      const chosenYear = academicYears.find((y) => y.id === formYearId);

      await logActivity({
        action: 'CREATE',
        entityType: 'student_enrollments',
        entityId: inserted?.id ?? selectedStudent.id,
        description: `Menambahkan riwayat kelas ${chosenClass?.name ?? '—'} (${chosenYear ? `${chosenYear.name} Sem. ${chosenYear.semester}` : '—'}) untuk ${selectedStudent.full_name} (NIS ${selectedStudent.nis})`,
        metadata: {
          student_id: selectedStudent.id,
          nis: selectedStudent.nis,
          class_id: formClassId,
          academic_year_id: formYearId,
          status: formStatus,
        },
        profile,
      });

      toast.success(
        'Riwayat penempatan kelas ditambahkan',
        `${selectedStudent.full_name} tercatat di kelas ${chosenClass?.name ?? '—'} tanpa menimpa riwayat lama.`,
      );
      setAddModalOpen(false);
      await loadTimeline(selectedStudent.id);
    } finally {
      setSavingEnrollment(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Kesiswaan · Pelacakan Kronologis Rombel
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
            Riwayat Pendidikan Siswa
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Linimasa kronologis perjalanan kelas siswa dari awal masuk hingga periode berjalan. Data historis tersimpan permanen dan tidak tertimpa.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            void loadStudents();
            if (selectedStudentId) void loadTimeline(selectedStudentId);
          }}
          className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 whitespace-nowrap hover:bg-slate-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loadingStudents || loadingTimeline ? 'animate-spin' : ''}`} />
          Segarkan Data
        </button>
      </div>

      {/* Main Two-Column Layout */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: Searchable Student List */}
        <div className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white lg:col-span-4">
          <div className="border-b border-slate-200 p-4">
            <h2 className="text-sm font-semibold text-slate-900">Pilih Peserta Didik</h2>
            <div className="mt-2.5 space-y-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Cari NIS, NISN, atau nama..."
                  className="h-9 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#1E3A8A] focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/15"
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

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'ALL' | StudentStatus)}
                className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-800 focus:border-[#1E3A8A] focus:outline-none"
              >
                <option value="ALL">Semua Status Siswa</option>
                <option value="aktif">Aktif</option>
                <option value="lulus">Lulus</option>
                <option value="pindah">Pindah</option>
                <option value="mutasi_keluar">Mutasi Keluar</option>
                <option value="keluar">Keluar</option>
                <option value="nonaktif">Diarsipkan</option>
              </select>
            </div>
          </div>

          <div className="max-h-[600px] divide-y divide-slate-100 overflow-y-auto">
            {loadingStudents ? (
              <div className="flex items-center justify-center gap-2 py-12 text-xs text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin text-[#1E3A8A]" />
                Memuat daftar siswa...
              </div>
            ) : students.length === 0 ? (
              <div className="px-4 py-12 text-center text-xs text-slate-500">
                Tidak ada siswa yang ditemukan.
              </div>
            ) : (
              students.map((st) => {
                const isSelected = st.id === selectedStudentId;
                return (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setSelectedStudentId(st.id)}
                    className={`flex w-full items-start justify-between gap-2 px-4 py-3 text-left transition-colors ${
                      isSelected
                        ? 'bg-[#1E3A8A]/8 text-slate-900'
                        : 'hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    <div className="min-w-0">
                      <p
                        className={`truncate text-xs font-semibold ${
                          isSelected ? 'text-[#1E3A8A]' : 'text-slate-900'
                        }`}
                      >
                        {st.full_name}
                      </p>
                      <p className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
                        NIS {st.nis} · {st.gender} · {STUDENT_STATUS_LABELS[st.status]}
                      </p>
                    </div>
                    {isSelected && (
                      <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-[#1E3A8A]" />
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right: Chronological Timeline */}
        <div className="space-y-5 lg:col-span-8">
          {!selectedStudent ? (
            <div className="rounded-xl border border-slate-200 bg-white p-12 text-center">
              <History className="mx-auto h-8 w-8 text-slate-300" />
              <p className="mt-3 text-sm font-semibold text-slate-800">
                Pilih siswa di panel kiri
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Linimasa riwayat kelas, kenaikan kelas, mutasi, dan kelulusan akan ditampilkan di sini.
              </p>
            </div>
          ) : (
            <>
              {/* Selected Student Summary Card */}
              <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center">
                <div className="flex items-start gap-3.5">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#0F172A] text-white">
                    <User className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-slate-900">
                      {selectedStudent.full_name}
                    </h2>
                    <p className="mt-0.5 font-mono text-xs text-slate-600 tabular-nums">
                      NIS {selectedStudent.nis} · NISN {selectedStudent.nisn || '—'} ·{' '}
                      <span className="font-sans font-semibold text-slate-800">
                        {STUDENT_STATUS_LABELS[selectedStudent.status]}
                      </span>
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Tanggal Masuk: {formatDateID(selectedStudent.entry_date)} · Total{' '}
                      <strong className="font-mono text-slate-800">{enrollments.length}</strong>{' '}
                      catatan kelas
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setProfileModalOpen(true)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    Profil 7 Tab
                  </button>
                  {canManage && (
                    <button
                      type="button"
                      onClick={openAddModal}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#1E3A8A] px-3.5 text-xs font-semibold text-white hover:bg-[#172D6B]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Tambah Penempatan Kelas
                    </button>
                  )}
                </div>
              </div>

              {/* Chronological Vertical Timeline */}
              <div className="rounded-xl border border-slate-200 bg-white p-6">
                <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      Linimasa Kronologis Perjalanan Kelas
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Diurutkan dari pendidikan awal hingga rombongan belajar terkini. Proteksi aktif mencegah duplikasi kelas aktif dalam satu periode.
                    </p>
                  </div>
                </div>

                {loadingTimeline ? (
                  <div className="flex items-center justify-center gap-2 py-12 text-xs text-slate-500">
                    <Loader2 className="h-4 w-4 animate-spin text-[#1E3A8A]" />
                    Memuat linimasa pendidikan...
                  </div>
                ) : (
                  <div className="relative mt-6 space-y-6 before:absolute before:bottom-2 before:left-[15px] before:top-2 before:w-px before:bg-slate-200">
                    {/* Node 0: Pendidikan Awal / Sekolah Asal */}
                    <div className="relative pl-10">
                      <span className="absolute left-0 top-0.5 flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 bg-slate-50 text-[#1E3A8A]">
                        <BookOpen className="h-4 w-4" />
                      </span>
                      <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-xs font-bold text-slate-900">
                            Masuk Satuan Pendidikan ({selectedStudent.registration_type})
                          </p>
                          <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                            {formatDateID(selectedStudent.entry_date)}
                          </span>
                        </div>
                        {educations.length > 0 ? (
                          <div className="mt-1.5 space-y-1 text-xs text-slate-600">
                            {educations.map((edu) => (
                              <p key={edu.id}>
                                Asal Sekolah: <strong>{edu.previous_school_name}</strong>
                                {edu.previous_school_npsn ? ` (NPSN ${edu.previous_school_npsn})` : ''}
                                {edu.certificate_number ? ` · No. Ijazah: ${edu.certificate_number}` : ''}
                              </p>
                            ))}
                          </div>
                        ) : (
                          <p className="mt-1 text-xs text-slate-500">
                            Belum ada detail sekolah asal pada Tab 4 Pendidikan Awal.
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Class Enrollment Nodes */}
                    {enrollments.length === 0 ? (
                      <div className="relative pl-10">
                        <span className="absolute left-0 top-0.5 flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-400">
                          <Calendar className="h-4 w-4" />
                        </span>
                        <div className="rounded-lg border border-dashed border-slate-300 p-4 text-xs text-slate-500">
                          Belum ada riwayat penempatan kelas di tabel{' '}
                          <span className="font-mono">student_enrollments</span>.
                        </div>
                      </div>
                    ) : (
                      enrollments.map((enr, idx) => {
                        const teacherName = enr.classes?.teachers
                          ? formatTeacherDisplayName(enr.classes.teachers)
                          : 'Belum ditentukan';
                        return (
                          <div key={enr.id} className="relative pl-10">
                            <span
                              className={`absolute left-0 top-0.5 flex h-8 w-8 items-center justify-center rounded-full border font-mono text-xs font-bold ${
                                enr.status === 'aktif'
                                  ? 'border-[#1E3A8A] bg-[#1E3A8A] text-white'
                                  : 'border-slate-300 bg-white text-slate-700'
                              }`}
                            >
                              {idx + 1}
                            </span>
                            <div className="rounded-lg border border-slate-200 bg-white p-4">
                              <div className="flex flex-wrap items-start justify-between gap-2">
                                <div>
                                  <p className="text-sm font-bold text-slate-900">
                                    Kelas {enr.classes?.name ?? '—'}
                                    {enr.classes?.major_program ? ` · ${enr.classes.major_program}` : ''}
                                  </p>
                                  <p className="mt-0.5 text-xs text-slate-600">
                                    Tahun Pelajaran{' '}
                                    <strong>
                                      {enr.academic_years
                                        ? `${enr.academic_years.name} (Semester ${enr.academic_years.semester})`
                                        : '—'}
                                    </strong>{' '}
                                    · Tingkat {enr.classes?.grade_level ?? '—'}
                                  </p>
                                </div>
                                <div className="text-right">
                                  <span
                                    className={`text-xs font-semibold ${enrollmentStatusTone(enr.status)}`}
                                  >
                                    {ENROLLMENT_STATUS_LABELS[enr.status]}
                                  </span>
                                  <p className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
                                    Tgl Masuk Kelas: {formatDateID(enr.enrollment_date)}
                                  </p>
                                </div>
                              </div>

                              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-slate-100 pt-2.5 text-xs text-slate-500">
                                <span>Wali Kelas: {teacherName}</span>
                                {enr.attendance_number !== null && (
                                  <span>
                                    · No. Absen:{' '}
                                    <strong className="font-mono text-slate-700">
                                      {enr.attendance_number}
                                    </strong>
                                  </span>
                                )}
                                {enr.notes && <span>· Catatan: {enr.notes}</span>}
                              </div>
                            </div>
                          </div>
                        );
                      })
                    )}

                    {/* Promotion Records Summary Nodes */}
                    {promotions.map((promo) => (
                      <div key={promo.id} className="relative pl-10">
                        <span className="absolute left-0 top-0.5 flex h-8 w-8 items-center justify-center rounded-full border border-blue-200 bg-blue-50 text-[#1E3A8A]">
                          <TrendingUp className="h-4 w-4" />
                        </span>
                        <div className="rounded-lg border border-slate-200 bg-slate-50/50 p-3.5 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-slate-900">
                              Keputusan {PROMOTION_DECISION_LABELS[promo.decision]}:{' '}
                              {promo.from_class?.name ?? '—'} → {promo.to_class?.name ?? '—'}
                            </span>
                            <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                              {formatDateID(promo.decision_date)}
                            </span>
                          </div>
                          {promo.decree_number && (
                            <p className="mt-1 font-mono text-[11px] text-slate-600">
                              No. SK: {promo.decree_number}
                            </p>
                          )}
                        </div>
                      </div>
                    ))}

                    {/* Transfer Records Nodes */}
                    {transfers.map((tr) => (
                      <div key={tr.id} className="relative pl-10">
                        <span className="absolute left-0 top-0.5 flex h-8 w-8 items-center justify-center rounded-full border border-amber-200 bg-amber-50 text-amber-800">
                          <ArrowRightLeft className="h-4 w-4" />
                        </span>
                        <div className="rounded-lg border border-amber-200/80 bg-amber-50/40 p-3.5 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-amber-950">
                              Mutasi {tr.transfer_type === 'masuk' ? 'Masuk' : 'Keluar'}
                              {tr.transfer_type === 'masuk' && tr.origin_school_name
                                ? ` dari ${tr.origin_school_name}`
                                : ''}
                              {tr.transfer_type === 'keluar' && tr.destination_school_name
                                ? ` ke ${tr.destination_school_name}`
                                : ''}
                            </span>
                            <span className="font-mono text-[11px] text-amber-900 tabular-nums">
                              {formatDateID(tr.transfer_date)}
                            </span>
                          </div>
                          <p className="mt-1 text-amber-900/90">
                            {tr.letter_number ? `No. Surat: ${tr.letter_number}` : 'No. Surat —'}
                            {tr.reason ? ` · Alasan: ${tr.reason}` : ''}
                          </p>
                        </div>
                      </div>
                    ))}

                    {/* Graduation Node */}
                    {graduation && (
                      <div className="relative pl-10">
                        <span className="absolute left-0 top-0.5 flex h-8 w-8 items-center justify-center rounded-full border border-emerald-300 bg-emerald-50 text-emerald-700">
                          <GraduationCap className="h-4 w-4" />
                        </span>
                        <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-4 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-bold text-emerald-950">
                              Dinyatakan {graduation.graduation_status === 'lulus' ? 'LULUS' : 'TIDAK LULUS'}
                            </span>
                            <span className="font-mono text-[11px] text-emerald-800 tabular-nums">
                              {formatDateID(graduation.graduation_date)}
                            </span>
                          </div>
                          <p className="mt-1 font-mono text-[11px] text-emerald-900">
                            No. Ijazah: {graduation.diploma_number || '—'} · No. SKL/SKHU:{' '}
                            {graduation.skl_number || graduation.skhu_number || '—'}
                          </p>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Add Enrollment Modal */}
      {addModalOpen && selectedStudent && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-enrollment-title"
        >
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <div>
                <h2 id="add-enrollment-title" className="text-base font-bold text-slate-900">
                  Tambah Penempatan Kelas
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  {selectedStudent.full_name} (NIS {selectedStudent.nis})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEnrollment} className="space-y-4 p-6">
              {formError && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                  <span>{formError}</span>
                </div>
              )}

              {activeConflictInFormYear && !formError && (
                <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                  <span>
                    <strong>Peringatan Proteksi Periode:</strong> Siswa ini sudah terdaftar{' '}
                    <strong>AKTIF</strong> di kelas{' '}
                    <strong>{activeConflictInFormYear.classes?.name ?? '—'}</strong> pada Tahun
                    Pelajaran tersebut. Satu siswa tidak dapat aktif di dua kelas dalam periode
                    sama.
                  </span>
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Tahun Pelajaran & Semester <span className="text-rose-600">*</span>
                </label>
                <select
                  required
                  value={formYearId}
                  onChange={(e) => {
                    const nextYear = e.target.value;
                    setFormYearId(nextYear);
                    const matching = allClasses.filter((c) => c.academic_year_id === nextYear);
                    setFormClassId(matching[0]?.id ?? '');
                    setFormError(null);
                  }}
                  className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                >
                  <option value="">Pilih Tahun Pelajaran</option>
                  {academicYears.map((y) => (
                    <option key={y.id} value={y.id}>
                      {y.name} — Semester {y.semester}
                      {y.is_active ? ' (Aktif)' : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Kelas / Rombongan Belajar <span className="text-rose-600">*</span>
                </label>
                <select
                  required
                  value={formClassId}
                  onChange={(e) => {
                    setFormClassId(e.target.value);
                    setFormError(null);
                  }}
                  disabled={classesForSelectedYear.length === 0}
                  className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                >
                  {classesForSelectedYear.length === 0 ? (
                    <option value="">Belum ada kelas di tahun pelajaran ini</option>
                  ) : (
                    classesForSelectedYear.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} (Tingkat {c.grade_level})
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Tanggal Masuk Kelas
                  </label>
                  <input
                    type="date"
                    required
                    value={formDate}
                    onChange={(e) => setFormDate(e.target.value)}
                    className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Status Penempatan
                  </label>
                  <select
                    value={formStatus}
                    onChange={(e) => {
                      setFormStatus(e.target.value as EnrollmentStatus);
                      setFormError(null);
                    }}
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                  >
                    <option value="aktif">Aktif di Kelas</option>
                    <option value="naik_kelas">Riwayat — Naik Kelas</option>
                    <option value="tinggal_kelas">Riwayat — Tinggal Kelas</option>
                    <option value="lulus">Riwayat — Lulus</option>
                    <option value="mutasi">Riwayat — Mutasi</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    No. Absen
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={99}
                    value={formAttendanceNo}
                    onChange={(e) => setFormAttendanceNo(e.target.value)}
                    placeholder="Opsional"
                    className="h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Catatan Riwayat (Opsional)
                </label>
                <input
                  type="text"
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  placeholder="Contoh: Penempatan awal semester genap / pindah rombel"
                  className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => setAddModalOpen(false)}
                  disabled={savingEnrollment}
                  className="h-9 rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={
                    savingEnrollment ||
                    !formClassId ||
                    Boolean(activeConflictInFormYear) ||
                    Boolean(exactDuplicateInForm)
                  }
                  className="inline-flex h-9 items-center gap-2 rounded-lg bg-[#1E3A8A] px-4 text-xs font-semibold text-white hover:bg-[#172D6B] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {savingEnrollment && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Simpan Penempatan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 7-Tab Student Profile Modal */}
      {selectedStudent && (
        <StudentFormModal
          isOpen={profileModalOpen}
          mode={canManage ? 'edit' : 'view'}
          studentId={selectedStudent.id}
          onClose={() => setProfileModalOpen(false)}
          onSaved={() => {
            void loadStudents();
            void loadTimeline(selectedStudent.id);
          }}
          onShortcutPrint={(id) => {
            setProfileModalOpen(false);
            onShortcutPrint(id);
          }}
        />
      )}
    </div>
  );
}
