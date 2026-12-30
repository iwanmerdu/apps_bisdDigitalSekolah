import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  GraduationCap,
  Loader2,
  Lock,
  RefreshCw,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { getSupabaseClient } from '../../lib/supabase';
import { logActivity } from '../../lib/activityLogger';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import type { AcademicYear, MenuId } from '../../types/database';

interface GraduationsViewProps {
  onSelectMenu: (menu: MenuId) => void;
}

interface ClassRow {
  id: string;
  name: string;
  grade_level: number;
  academic_year_id: string;
}

interface BatchGradRow {
  enrollment_id: string;
  student_id: string;
  nis: string;
  nisn: string | null;
  full_name: string;
  selected: boolean;
  diploma_number: string;
  skl_number: string;
  final_score: string;
  notes: string;
}

interface ActiveStudentOption {
  id: string;
  nis: string;
  full_name: string;
  last_class_id: string | null;
  last_class_name: string | null;
}

interface GraduatedListRow {
  id: string;
  student_id: string;
  graduation_date: string;
  graduation_year?: number | null;
  diploma_number: string | null;
  skhu_number: string | null;
  skl_number?: string | null;
  final_score: number | null;
  students: { nis: string; nisn: string | null; full_name: string } | null;
  classes: { name: string } | null;
  academic_years: { name: string } | null;
}

function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

export function GraduationsView({ onSelectMenu }: GraduationsViewProps) {
  const { profile, school, activeAcademicYear } = useAuth();
  const toast = useToast();

  const canManage = profile?.role === 'administrator' || profile?.role === 'operator';
  const canView =
    profile?.role === 'administrator' ||
    profile?.role === 'operator' ||
    profile?.role === 'kepala_sekolah';

  const [mode, setMode] = useState<'batch' | 'individual'>('batch');
  const [academicYears, setAcademicYears] = useState<AcademicYear[]>([]);
  const [allClasses, setAllClasses] = useState<ClassRow[]>([]);
  const [selectedYearId, setSelectedYearId] = useState('');
  const [selectedClassId, setSelectedClassId] = useState('');

  // Shared graduation metadata
  const [graduationYear, setGraduationYear] = useState(String(new Date().getFullYear()));
  const [graduationDate, setGraduationDate] = useState(todayISO());

  // Batch rows
  const [batchRows, setBatchRows] = useState<BatchGradRow[]>([]);
  const [loadingBatch, setLoadingBatch] = useState(false);

  // Individual mode fields
  const [activeStudents, setActiveStudents] = useState<ActiveStudentOption[]>([]);
  const [indStudentId, setIndStudentId] = useState('');
  const [indDiplomaNo, setIndDiplomaNo] = useState('');
  const [indSklNo, setIndSklNo] = useState('');
  const [indFinalScore, setIndFinalScore] = useState('');
  const [indNotes, setIndNotes] = useState('');

  // Recent graduations list
  const [graduatedList, setGraduatedList] = useState<GraduatedListRow[]>([]);
  const [loadingInit, setLoadingInit] = useState(true);

  // Confirmation modal
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const loadMasterAndList = useCallback(async () => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      setLoadingInit(false);
      return;
    }

    setLoadingInit(true);
    try {
      let activeStudentsQuery = supabase
        .from('students')
        .select('id, nis, full_name')
        .eq('status', 'aktif')
        .order('full_name', { ascending: true })
        .limit(500);

      if (school?.id) {
        activeStudentsQuery = activeStudentsQuery.eq('school_id', school.id);
      }

      const [yearsRes, classesRes, studentsRes, activeEnrollRes] = await Promise.all([
        supabase
          .from('academic_years')
          .select('*')
          .order('start_date', { ascending: false })
          .order('semester', { ascending: false }),
        supabase
          .from('classes')
          .select('id, name, grade_level, academic_year_id')
          .eq('is_active', true)
          .order('grade_level', { ascending: false })
          .order('name', { ascending: true }),
        activeStudentsQuery,
        supabase
          .from('student_enrollments')
          .select('student_id, class_id, classes(name)')
          .eq('status', 'aktif'),
      ]);

      const years = (yearsRes.data ?? []) as AcademicYear[];
      const classes = (classesRes.data ?? []) as ClassRow[];
      setAcademicYears(years);
      setAllClasses(classes);

      if (years.length > 0) {
        setSelectedYearId((prev) => prev || activeAcademicYear?.id || years[0].id);
      }

      const classByStudent: Record<string, { id: string; name: string }> = {};
      for (const row of (activeEnrollRes.data ?? []) as unknown as Array<{
        student_id: string;
        class_id: string;
        classes: { name: string } | null;
      }>) {
        if (row.classes?.name) {
          classByStudent[row.student_id] = { id: row.class_id, name: row.classes.name };
        }
      }

      setActiveStudents(
        ((studentsRes.data ?? []) as Array<{ id: string; nis: string; full_name: string }>).map(
          (s) => ({
            ...s,
            last_class_id: classByStudent[s.id]?.id ?? null,
            last_class_name: classByStudent[s.id]?.name ?? null,
          }),
        ),
      );

      // Load recent graduations (with fallback if Phase 4 optional columns aren't migrated)
      const gradPrimary = await supabase
        .from('student_graduations')
        .select(
          'id, student_id, graduation_date, graduation_year, diploma_number, skhu_number, skl_number, final_score, students(nis, nisn, full_name), classes:classes!student_graduations_last_class_id_fkey(name), academic_years(name)',
        )
        .eq('graduation_status', 'lulus')
        .order('graduation_date', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(20);

      if (
        gradPrimary.error &&
        (gradPrimary.error.code === '42703' || gradPrimary.error.code === 'PGRST204')
      ) {
        const gradFallback = await supabase
          .from('student_graduations')
          .select(
            'id, student_id, graduation_date, diploma_number, skhu_number, final_score, students(nis, nisn, full_name), classes:classes!student_graduations_last_class_id_fkey(name), academic_years(name)',
          )
          .eq('graduation_status', 'lulus')
          .order('graduation_date', { ascending: false })
          .order('created_at', { ascending: false })
          .limit(20);
        setGraduatedList((gradFallback.data ?? []) as unknown as GraduatedListRow[]);
      } else {
        setGraduatedList((gradPrimary.data ?? []) as unknown as GraduatedListRow[]);
      }
    } finally {
      setLoadingInit(false);
    }
  }, [activeAcademicYear?.id, school?.id]);

  useEffect(() => {
    void loadMasterAndList();
  }, [loadMasterAndList]);

  // Classes for selectedYearId ordered by highest grade_level first (tingkat akhir first!)
  const classesInYear = useMemo(() => {
    return allClasses
      .filter((c) => c.academic_year_id === selectedYearId)
      .sort((a, b) => {
        if (b.grade_level !== a.grade_level) return b.grade_level - a.grade_level;
        return a.name.localeCompare(b.name);
      });
  }, [allClasses, selectedYearId]);

  useEffect(() => {
    if (classesInYear.length === 0) {
      setSelectedClassId('');
    } else if (!classesInYear.some((c) => c.id === selectedClassId)) {
      setSelectedClassId(classesInYear[0].id);
    }
  }, [classesInYear, selectedClassId]);

  // Load active students in selected final-grade class
  const loadBatchStudents = useCallback(async () => {
    const supabase = getSupabaseClient();
    if (!supabase || !selectedYearId || !selectedClassId) {
      setBatchRows([]);
      return;
    }

    setLoadingBatch(true);
    try {
      const { data, error } = await supabase
        .from('student_enrollments')
        .select('id, student_id, students!inner(id, nis, nisn, full_name, status)')
        .eq('academic_year_id', selectedYearId)
        .eq('class_id', selectedClassId)
        .eq('status', 'aktif');

      if (error) {
        toast.error('Gagal memuat siswa kelas tingkat akhir', error.message);
        return;
      }

      const raw = (data ?? []) as unknown as Array<{
        id: string;
        student_id: string;
        students: { id: string; nis: string; nisn: string | null; full_name: string; status: string };
      }>;

      const mapped: BatchGradRow[] = raw
        .filter((r) => r.students.status === 'aktif')
        .sort((a, b) => a.students.full_name.localeCompare(b.students.full_name))
        .map((r) => ({
          enrollment_id: r.id,
          student_id: r.student_id,
          nis: r.students.nis,
          nisn: r.students.nisn,
          full_name: r.students.full_name,
          selected: true,
          diploma_number: '',
          skl_number: '',
          final_score: '',
          notes: '',
        }));

      setBatchRows(mapped);
    } finally {
      setLoadingBatch(false);
    }
  }, [selectedClassId, selectedYearId, toast]);

  useEffect(() => {
    if (mode === 'batch') {
      void loadBatchStudents();
    }
  }, [loadBatchStudents, mode]);

  const selectedBatchRows = useMemo(() => batchRows.filter((r) => r.selected), [batchRows]);

  const persistSingleGraduation = async (params: {
    studentId: string;
    academicYearId: string;
    lastClassId: string | null;
    gradYearNum: number;
    gradDate: string;
    diplomaNo: string;
    sklNo: string;
    finalScoreStr: string;
    notesStr: string;
  }) => {
    const supabase = getSupabaseClient();
    if (!supabase) throw new Error('Klien Supabase belum dikonfigurasi.');

    const parsedScore = params.finalScoreStr.trim()
      ? Number.parseFloat(params.finalScoreStr.trim())
      : null;

    const basePayload = {
      student_id: params.studentId,
      academic_year_id: params.academicYearId,
      last_class_id: params.lastClassId,
      graduation_date: params.gradDate,
      graduation_status: 'lulus' as const,
      diploma_number: params.diplomaNo.trim() || null,
      skhu_number: params.sklNo.trim() || null,
      final_score: parsedScore !== null && !Number.isNaN(parsedScore) ? parsedScore : null,
      notes: params.notesStr.trim() || null,
      created_by: profile?.id ?? null,
    };

    const extendedPayload = {
      ...basePayload,
      graduation_year: params.gradYearNum,
      skl_number: params.sklNo.trim() || null,
    };

    let { error: gradErr } = await supabase
      .from('student_graduations')
      .upsert(extendedPayload, { onConflict: 'student_id' });

    if (gradErr && (gradErr.code === '42703' || gradErr.code === 'PGRST204')) {
      gradErr = (
        await supabase
          .from('student_graduations')
          .upsert(basePayload, { onConflict: 'student_id' })
      ).error;
    }

    if (gradErr) throw new Error(gradErr.message);

    // Automatically update student status to 'lulus'
    const { error: stErr } = await supabase
      .from('students')
      .update({ status: 'lulus', updated_by: profile?.id ?? null })
      .eq('id', params.studentId);

    if (stErr) throw new Error(stErr.message);

    // Mark active enrollment as 'lulus' without deleting history
    await supabase
      .from('student_enrollments')
      .update({ status: 'lulus' })
      .eq('student_id', params.studentId)
      .eq('status', 'aktif');
  };

  const handleOpenConfirm = () => {
    setFormError(null);
    const yearNum = Number.parseInt(graduationYear.trim(), 10);
    if (Number.isNaN(yearNum) || yearNum < 1990 || yearNum > 2100) {
      setFormError('Tahun lulus tidak valid (contoh: 2026).');
      return;
    }
    if (!graduationDate) {
      setFormError('Tanggal kelulusan wajib diisi.');
      return;
    }
    if (!selectedYearId) {
      setFormError('Pilih Tahun Pelajaran kelulusan terlebih dahulu.');
      return;
    }
    if (mode === 'batch' && selectedBatchRows.length === 0) {
      setFormError('Pilih minimal 1 siswa pada daftar kelas untuk diluluskan.');
      return;
    }
    if (mode === 'individual' && !indStudentId) {
      setFormError('Pilih siswa yang akan diluluskan.');
      return;
    }
    setConfirmOpen(true);
  };

  const handleExecuteGraduation = async () => {
    if (!canManage) return;
    setProcessing(true);
    setFormError(null);

    const yearNum = Number.parseInt(graduationYear.trim(), 10) || new Date().getFullYear();

    try {
      if (mode === 'batch') {
        let succeeded = 0;
        let failed = 0;
        for (const row of selectedBatchRows) {
          try {
            await persistSingleGraduation({
              studentId: row.student_id,
              academicYearId: selectedYearId,
              lastClassId: selectedClassId || null,
              gradYearNum: yearNum,
              gradDate: graduationDate,
              diplomaNo: row.diploma_number,
              sklNo: row.skl_number,
              finalScoreStr: row.final_score,
              notesStr: row.notes,
            });
            succeeded += 1;
          } catch {
            failed += 1;
          }
        }

        const clsObj = allClasses.find((c) => c.id === selectedClassId);
        await logActivity({
          action: 'UPDATE',
          entityType: 'student_graduations',
          entityId: selectedClassId || selectedYearId,
          description: `Memproses kelulusan massal kelas ${clsObj?.name ?? '—'} tahun lulus ${yearNum}: ${succeeded} siswa dinyatakan Lulus`,
          metadata: {
            mode: 'batch',
            graduation_year: yearNum,
            graduation_date: graduationDate,
            class_name: clsObj?.name ?? null,
            succeeded,
            failed,
          },
          profile,
        });

        toast.success(
          'Proses kelulusan massal selesai',
          `${succeeded} siswa berhasil diubah statusnya menjadi Lulus${failed > 0 ? ` (${failed} gagal)` : ''}.`,
        );
      } else {
        const chosen = activeStudents.find((s) => s.id === indStudentId);
        await persistSingleGraduation({
          studentId: indStudentId,
          academicYearId: selectedYearId,
          lastClassId: chosen?.last_class_id ?? null,
          gradYearNum: yearNum,
          gradDate: graduationDate,
          diplomaNo: indDiplomaNo,
          sklNo: indSklNo,
          finalScoreStr: indFinalScore,
          notesStr: indNotes,
        });

        await logActivity({
          action: 'UPDATE',
          entityType: 'student_graduations',
          entityId: indStudentId,
          description: `Meluluskan siswa ${chosen?.full_name ?? '—'} (NIS ${chosen?.nis ?? '—'}) tahun lulus ${yearNum}`,
          metadata: {
            mode: 'individual',
            nis: chosen?.nis ?? null,
            graduation_year: yearNum,
            graduation_date: graduationDate,
            diploma_number: indDiplomaNo.trim() || null,
            skl_number: indSklNo.trim() || null,
          },
          profile,
        });

        toast.success(
          'Kelulusan individu tercatat',
          `${chosen?.full_name ?? 'Siswa'} kini berstatus Lulus dan masuk ke direktori Alumni.`,
        );

        setIndStudentId('');
        setIndDiplomaNo('');
        setIndSklNo('');
        setIndFinalScore('');
        setIndNotes('');
      }

      setConfirmOpen(false);
      await loadMasterAndList();
      if (mode === 'batch') {
        await loadBatchStudents();
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal memproses kelulusan.');
    } finally {
      setProcessing(false);
    }
  };

  if (!canView) {
    return (
      <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-950">
        <Lock className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
        <div>
          <p className="font-semibold">Akses Modul Dibatasi</p>
          <p className="mt-1 text-xs text-amber-900">
            Modul Kelulusan hanya tersedia untuk Administrator, Operator Sekolah, dan Kepala Sekolah.
          </p>
        </div>
      </div>
    );
  }

  const chosenClassObj = allClasses.find((c) => c.id === selectedClassId);
  const chosenIndStudent = activeStudents.find((s) => s.id === indStudentId);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Akademik & Rombel · Penetapan Kelulusan Peserta Didik
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
            Kelulusan Siswa
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Tetapkan kelulusan secara massal per kelas tingkat akhir atau per individu lengkap dengan nomor ijazah dan SKL. Status siswa otomatis berubah menjadi Lulus.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => onSelectMenu('alumni')}
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-800 whitespace-nowrap hover:bg-slate-50"
          >
            Buka Direktori Alumni
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              void loadMasterAndList();
              if (mode === 'batch') void loadBatchStudents();
            }}
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 whitespace-nowrap hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingInit || loadingBatch ? 'animate-spin' : ''}`} />
            Segarkan
          </button>
        </div>
      </div>

      {/* Mode Switch + Parameters */}
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <h2 className="text-base font-semibold text-slate-900">
            Pengaturan Proses Kelulusan
          </h2>

          <div className="inline-flex rounded-lg border border-slate-300 bg-slate-100 p-0.5 text-xs font-semibold">
            <button
              type="button"
              onClick={() => {
                setMode('batch');
                setFormError(null);
              }}
              className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 transition-colors ${
                mode === 'batch' ? 'bg-[#0F172A] text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              Massal per Kelas
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('individual');
                setFormError(null);
              }}
              className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 transition-colors ${
                mode === 'individual'
                  ? 'bg-[#1E3A8A] text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <UserCheck className="h-3.5 w-3.5" />
              Individu
            </button>
          </div>
        </div>

        {formError && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
            <span>{formError}</span>
          </div>
        )}

        <div className="mt-4 grid gap-4 md:grid-cols-12">
          <div className="md:col-span-4">
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Tahun Pelajaran <span className="text-rose-600">*</span>
            </label>
            <select
              value={selectedYearId}
              onChange={(e) => setSelectedYearId(e.target.value)}
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
            >
              {academicYears.map((y) => (
                <option key={y.id} value={y.id}>
                  {y.name} — Sem. {y.semester}
                  {y.is_active ? ' (Aktif)' : ''}
                </option>
              ))}
            </select>
          </div>

          {mode === 'batch' && (
            <div className="md:col-span-4">
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Kelas Tingkat Akhir <span className="text-rose-600">*</span>
              </label>
              <select
                value={selectedClassId}
                onChange={(e) => setSelectedClassId(e.target.value)}
                disabled={classesInYear.length === 0}
                className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
              >
                {classesInYear.length === 0 ? (
                  <option value="">Belum ada kelas pada tahun pelajaran ini</option>
                ) : (
                  classesInYear.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} (Tingkat {c.grade_level})
                    </option>
                  ))
                )}
              </select>
            </div>
          )}

          <div className={mode === 'batch' ? 'md:col-span-2' : 'md:col-span-4'}>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Tahun Lulus <span className="text-rose-600">*</span>
            </label>
            <input
              type="number"
              min={1990}
              max={2100}
              value={graduationYear}
              onChange={(e) => setGraduationYear(e.target.value)}
              className="h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
            />
          </div>

          <div className={mode === 'batch' ? 'md:col-span-2' : 'md:col-span-4'}>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Tanggal Lulus <span className="text-rose-600">*</span>
            </label>
            <input
              type="date"
              value={graduationDate}
              onChange={(e) => {
                setGraduationDate(e.target.value);
                if (e.target.value.length >= 4) {
                  setGraduationYear(e.target.value.slice(0, 4));
                }
              }}
              className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
            />
          </div>
        </div>

        {/* Individual Form Fields */}
        {mode === 'individual' && (
          <div className="mt-5 grid gap-4 border-t border-slate-100 pt-5 md:grid-cols-12">
            <div className="md:col-span-6">
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Pilih Siswa Aktif <span className="text-rose-600">*</span>
              </label>
              <select
                value={indStudentId}
                onChange={(e) => setIndStudentId(e.target.value)}
                disabled={!canManage}
                className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
              >
                <option value="">— Pilih dari {activeStudents.length} siswa aktif —</option>
                {activeStudents.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nis} — {s.full_name}
                    {s.last_class_name ? ` (Kelas ${s.last_class_name})` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-3">
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Nomor Ijazah
              </label>
              <input
                type="text"
                disabled={!canManage}
                value={indDiplomaNo}
                onChange={(e) => setIndDiplomaNo(e.target.value)}
                placeholder="DN-01/M-SMA/..."
                className="h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
              />
            </div>

            <div className="md:col-span-3">
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Nomor SKL
              </label>
              <input
                type="text"
                disabled={!canManage}
                value={indSklNo}
                onChange={(e) => setIndSklNo(e.target.value)}
                placeholder="421/SKL/2026"
                className="h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
              />
            </div>

            <div className="md:col-span-3">
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Nilai Akhir (Opsional)
              </label>
              <input
                type="number"
                step="0.01"
                min={0}
                max={100}
                disabled={!canManage}
                value={indFinalScore}
                onChange={(e) => setIndFinalScore(e.target.value)}
                placeholder="0 - 100"
                className="h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
              />
            </div>

            <div className="md:col-span-6">
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Catatan Kelulusan (Opsional)
              </label>
              <input
                type="text"
                disabled={!canManage}
                value={indNotes}
                onChange={(e) => setIndNotes(e.target.value)}
                placeholder="Contoh: Lulus dengan predikat sangat baik"
                className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
              />
            </div>

            <div className="flex items-end md:col-span-3">
              {canManage && (
                <button
                  type="button"
                  onClick={handleOpenConfirm}
                  disabled={!indStudentId}
                  className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-[#1E3A8A] px-4 text-xs font-semibold text-white hover:bg-[#172D6B] disabled:opacity-50"
                >
                  <GraduationCap className="h-4 w-4" />
                  Luluskan Siswa
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Batch Table (only when mode === 'batch') */}
      {mode === 'batch' && (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Daftar Calon Lulusan Kelas {chosenClassObj?.name ?? '—'}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                {selectedBatchRows.length} dari {batchRows.length} siswa aktif dipilih untuk diluluskan.
              </p>
            </div>

            {canManage && (
              <button
                type="button"
                onClick={handleOpenConfirm}
                disabled={selectedBatchRows.length === 0}
                className="inline-flex h-9 items-center gap-2 rounded-lg bg-[#1E3A8A] px-4 text-xs font-semibold text-white hover:bg-[#172D6B] disabled:opacity-50"
              >
                <GraduationCap className="h-4 w-4" />
                Proses Kelulusan Massal ({selectedBatchRows.length})
              </button>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 font-semibold uppercase tracking-wider text-slate-500">
                  <th className="w-10 px-4 py-3">
                    <input
                      type="checkbox"
                      disabled={!canManage || batchRows.length === 0}
                      checked={batchRows.length > 0 && batchRows.every((r) => r.selected)}
                      onChange={(e) =>
                        setBatchRows((prev) =>
                          prev.map((r) => ({ ...r, selected: e.target.checked })),
                        )
                      }
                      className="h-4 w-4 rounded border-slate-300 text-[#1E3A8A]"
                    />
                  </th>
                  <th className="px-4 py-3">NIS / Nama Siswa</th>
                  <th className="px-4 py-3">Nomor Ijazah</th>
                  <th className="px-4 py-3">Nomor SKL</th>
                  <th className="w-28 px-4 py-3">Nilai Akhir</th>
                  <th className="px-4 py-3">Catatan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loadingBatch ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-12 text-center text-slate-500">
                      <div className="inline-flex items-center gap-2">
                        <Loader2 className="h-4 w-4 animate-spin text-[#1E3A8A]" />
                        Memuat siswa kelas terpilih...
                      </div>
                    </td>
                  </tr>
                ) : batchRows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-12 text-center text-slate-500">
                      Tidak ada siswa aktif di kelas ini.
                    </td>
                  </tr>
                ) : (
                  batchRows.map((row) => (
                    <tr
                      key={row.enrollment_id}
                      className={row.selected ? 'hover:bg-slate-50/70' : 'bg-slate-50/40 opacity-65'}
                    >
                      <td className="px-4 py-3 align-middle">
                        <input
                          type="checkbox"
                          disabled={!canManage}
                          checked={row.selected}
                          onChange={(e) =>
                            setBatchRows((prev) =>
                              prev.map((item) =>
                                item.enrollment_id === row.enrollment_id
                                  ? { ...item, selected: e.target.checked }
                                  : item,
                              ),
                            )
                          }
                          className="h-4 w-4 rounded border-slate-300 text-[#1E3A8A]"
                        />
                      </td>
                      <td className="px-4 py-3 align-middle">
                        <div className="font-semibold text-slate-900">{row.full_name}</div>
                        <div className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
                          NIS {row.nis}
                          {row.nisn ? ` · NISN ${row.nisn}` : ''}
                        </div>
                      </td>
                      <td className="px-4 py-3 align-middle">
                        <input
                          type="text"
                          disabled={!canManage || !row.selected}
                          value={row.diploma_number}
                          onChange={(e) =>
                            setBatchRows((prev) =>
                              prev.map((item) =>
                                item.enrollment_id === row.enrollment_id
                                  ? { ...item, diploma_number: e.target.value }
                                  : item,
                              ),
                            )
                          }
                          placeholder="Nomor seri ijazah"
                          className="h-9 w-full rounded-lg border border-slate-300 px-2.5 font-mono text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                        />
                      </td>
                      <td className="px-4 py-3 align-middle">
                        <input
                          type="text"
                          disabled={!canManage || !row.selected}
                          value={row.skl_number}
                          onChange={(e) =>
                            setBatchRows((prev) =>
                              prev.map((item) =>
                                item.enrollment_id === row.enrollment_id
                                  ? { ...item, skl_number: e.target.value }
                                  : item,
                              ),
                            )
                          }
                          placeholder="Nomor SKL"
                          className="h-9 w-full rounded-lg border border-slate-300 px-2.5 font-mono text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                        />
                      </td>
                      <td className="px-4 py-3 align-middle">
                        <input
                          type="number"
                          step="0.01"
                          min={0}
                          max={100}
                          disabled={!canManage || !row.selected}
                          value={row.final_score}
                          onChange={(e) =>
                            setBatchRows((prev) =>
                              prev.map((item) =>
                                item.enrollment_id === row.enrollment_id
                                  ? { ...item, final_score: e.target.value }
                                  : item,
                              ),
                            )
                          }
                          placeholder="0-100"
                          className="h-9 w-full rounded-lg border border-slate-300 px-2.5 font-mono text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                        />
                      </td>
                      <td className="px-4 py-3 align-middle">
                        <input
                          type="text"
                          disabled={!canManage || !row.selected}
                          value={row.notes}
                          onChange={(e) =>
                            setBatchRows((prev) =>
                              prev.map((item) =>
                                item.enrollment_id === row.enrollment_id
                                  ? { ...item, notes: e.target.value }
                                  : item,
                              ),
                            )
                          }
                          placeholder="Opsional"
                          className="h-9 w-full rounded-lg border border-slate-300 px-2.5 text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                        />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Recent Graduated Students Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="text-sm font-bold text-slate-900">
            Data Kelulusan Terbaru
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            20 peserta didik terakhir yang ditetapkan lulus. Gunakan menu <strong>Alumni</strong> untuk pemutakhiran data lanjutan alumni.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 font-semibold uppercase tracking-wider text-slate-500">
                <th className="px-4 py-3">Tahun / Tgl Lulus</th>
                <th className="px-4 py-3">NIS / Nama Siswa</th>
                <th className="px-4 py-3">Kelas Akhir</th>
                <th className="px-4 py-3">Nomor Ijazah</th>
                <th className="px-4 py-3">Nomor SKL</th>
                <th className="px-4 py-3">Nilai Akhir</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {graduatedList.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                    Belum ada data kelulusan tercatat.
                  </td>
                </tr>
              ) : (
                graduatedList.map((g) => (
                  <tr key={g.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-mono text-slate-800 tabular-nums">
                      <span className="font-bold">
                        {g.graduation_year ?? g.graduation_date.slice(0, 4)}
                      </span>
                      <span className="ml-1.5 text-slate-500">({g.graduation_date})</span>
                    </td>
                    <td className="px-4 py-3">
                      <span className="font-semibold text-slate-900">
                        {g.students?.full_name ?? '—'}
                      </span>
                      <span className="ml-1.5 font-mono text-slate-500">
                        ({g.students?.nis ?? '—'})
                      </span>
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-700">
                      {g.classes?.name ?? '—'}
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-700">
                      {g.diploma_number || '—'}
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-700">
                      {g.skl_number || g.skhu_number || '—'}
                    </td>
                    <td className="px-4 py-3 font-mono font-semibold text-slate-900 tabular-nums">
                      {g.final_score !== null ? g.final_score : '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Confirmation Modal */}
      {confirmOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#1E3A8A]" />
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Konfirmasi Penetapan Kelulusan
                  </h2>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                    {mode === 'batch' ? (
                      <>
                        Sebanyak <strong>{selectedBatchRows.length} siswa</strong> dari kelas{' '}
                        <strong>{chosenClassObj?.name ?? '—'}</strong> akan ditetapkan{' '}
                        <strong>LULUS</strong> pada tahun <strong>{graduationYear}</strong> ({graduationDate}).
                      </>
                    ) : (
                      <>
                        Siswa <strong>{chosenIndStudent?.full_name ?? '—'}</strong> (NIS{' '}
                        <span className="font-mono">{chosenIndStudent?.nis ?? '—'}</span>) akan
                        ditetapkan <strong>LULUS</strong> pada tahun <strong>{graduationYear}</strong> ({graduationDate}).
                      </>
                    )}{' '}
                    Status siswa otomatis diubah menjadi <strong>Lulus</strong> dan muncul di menu Alumni.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={processing}
                onClick={() => setConfirmOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-6 flex items-center justify-end gap-2.5 border-t border-slate-100 pt-4">
              <button
                type="button"
                disabled={processing}
                onClick={() => setConfirmOpen(false)}
                className="h-9 rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={processing}
                onClick={() => void handleExecuteGraduation()}
                className="inline-flex h-9 items-center gap-2 rounded-lg bg-[#1E3A8A] px-4 text-xs font-semibold text-white hover:bg-[#172D6B] disabled:opacity-60"
              >
                {processing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Ya, Tetapkan Lulus
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
