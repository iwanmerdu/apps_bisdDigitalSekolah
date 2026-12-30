import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Loader2,
  Lock,
  RefreshCw,
  ShieldAlert,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import { getSupabaseClient } from '../../lib/supabase';
import { logActivity } from '../../lib/activityLogger';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import {
  PROMOTION_DECISION_LABELS,
  type AcademicYear,
  type MenuId,
  type PromotionDecision,
} from '../../types/database';

interface PromotionsViewProps {
  onSelectMenu: (menu: MenuId) => void;
}

interface ClassRow {
  id: string;
  name: string;
  grade_level: number;
  academic_year_id: string;
  major_program: string | null;
  capacity: number;
}

interface ActiveClassStudent {
  enrollment_id: string;
  student_id: string;
  nis: string;
  nisn: string | null;
  full_name: string;
  gender: 'L' | 'P';
  selected: boolean;
  decision: 'naik_kelas' | 'tinggal_kelas';
  to_class_id: string;
  average_score: string;
  notes: string;
  already_active_in_target_year: boolean;
}

interface RecentPromotionRow {
  id: string;
  decision: PromotionDecision;
  decision_date: string;
  decree_number: string | null;
  average_score: number | null;
  students: { nis: string; full_name: string } | null;
  from_year: { name: string; semester: number } | null;
  to_year: { name: string; semester: number } | null;
  from_class: { name: string } | null;
  to_class: { name: string } | null;
}

function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

export function PromotionsView({ onSelectMenu }: PromotionsViewProps) {
  const { profile, activeAcademicYear } = useAuth();
  const toast = useToast();

  const canManage = profile?.role === 'administrator' || profile?.role === 'operator';
  const canView =
    profile?.role === 'administrator' ||
    profile?.role === 'operator' ||
    profile?.role === 'kepala_sekolah';

  const [academicYears, setAcademicYears] = useState<AcademicYear[]>([]);
  const [allClasses, setAllClasses] = useState<ClassRow[]>([]);
  const [fromYearId, setFromYearId] = useState('');
  const [fromClassId, setFromClassId] = useState('');
  const [toYearId, setToYearId] = useState('');
  const [bulkTargetClassId, setBulkTargetClassId] = useState('');
  const [decreeNumber, setDecreeNumber] = useState('');
  const [decisionDate, setDecisionDate] = useState(todayISO());

  const [rows, setRows] = useState<ActiveClassStudent[]>([]);
  const [recentPromotions, setRecentPromotions] = useState<RecentPromotionRow[]>([]);
  const [loadingInit, setLoadingInit] = useState(true);
  const [loadingStudents, setLoadingStudents] = useState(false);

  // Preview & Confirmation Modal
  const [previewOpen, setPreviewOpen] = useState(false);
  const [executing, setExecuting] = useState(false);
  const [executionSummary, setExecutionSummary] = useState<{
    succeeded: number;
    skipped: number;
    errors: string[];
  } | null>(null);

  const loadMasterData = useCallback(async () => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      setLoadingInit(false);
      return;
    }

    setLoadingInit(true);
    try {
      const [{ data: yearsData }, { data: classesData }, { data: recentData }] = await Promise.all([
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
        supabase
          .from('student_promotions')
          .select(
            'id, decision, decision_date, decree_number, average_score, students(nis, full_name), from_year:academic_years!student_promotions_from_academic_year_id_fkey(name, semester), to_year:academic_years!student_promotions_to_academic_year_id_fkey(name, semester), from_class:classes!student_promotions_from_class_id_fkey(name), to_class:classes!student_promotions_to_class_id_fkey(name)',
          )
          .order('created_at', { ascending: false })
          .limit(15),
      ]);

      const years = (yearsData ?? []) as AcademicYear[];
      const classes = (classesData ?? []) as ClassRow[];
      setAcademicYears(years);
      setAllClasses(classes);
      setRecentPromotions((recentData ?? []) as unknown as RecentPromotionRow[]);

      if (years.length > 0) {
        const defaultFrom = activeAcademicYear?.id ?? years[0].id;
        setFromYearId((prev) => prev || defaultFrom);

        const anotherYear = years.find((y) => y.id !== defaultFrom);
        setToYearId((prev) => prev || anotherYear?.id || defaultFrom);
      }
    } finally {
      setLoadingInit(false);
    }
  }, [activeAcademicYear?.id]);

  useEffect(() => {
    void loadMasterData();
  }, [loadMasterData]);

  const fromClasses = useMemo(
    () => allClasses.filter((c) => c.academic_year_id === fromYearId),
    [allClasses, fromYearId],
  );

  const toClasses = useMemo(
    () => allClasses.filter((c) => c.academic_year_id === toYearId),
    [allClasses, toYearId],
  );

  // Sync default fromClassId when fromYearId changes
  useEffect(() => {
    if (fromClasses.length === 0) {
      setFromClassId('');
    } else if (!fromClasses.some((c) => c.id === fromClassId)) {
      setFromClassId(fromClasses[0].id);
    }
  }, [fromClasses, fromClassId]);

  // Suggest next grade target class automatically
  const sourceClass = useMemo(
    () => allClasses.find((c) => c.id === fromClassId) ?? null,
    [allClasses, fromClassId],
  );

  const suggestedNextClassId = useMemo(() => {
    if (!sourceClass || toClasses.length === 0) return '';
    const nextGrade = toClasses.find((c) => c.grade_level === sourceClass.grade_level + 1);
    return nextGrade?.id ?? toClasses[0]?.id ?? '';
  }, [sourceClass, toClasses]);

  const suggestedSameClassId = useMemo(() => {
    if (!sourceClass || toClasses.length === 0) return '';
    const sameGrade = toClasses.find((c) => c.grade_level === sourceClass.grade_level);
    return sameGrade?.id ?? toClasses[0]?.id ?? '';
  }, [sourceClass, toClasses]);

  useEffect(() => {
    setBulkTargetClassId(suggestedNextClassId);
  }, [suggestedNextClassId]);

  // Load active students in selected fromClassId & fromYearId
  const loadClassStudents = useCallback(async () => {
    const supabase = getSupabaseClient();
    if (!supabase || !fromYearId || !fromClassId) {
      setRows([]);
      return;
    }

    setLoadingStudents(true);
    try {
      const { data: enrollData, error } = await supabase
        .from('student_enrollments')
        .select('id, student_id, students!inner(id, nis, nisn, full_name, gender, status)')
        .eq('academic_year_id', fromYearId)
        .eq('class_id', fromClassId)
        .eq('status', 'aktif')
        .order('enrollment_date', { ascending: true });

      if (error) {
        toast.error('Gagal memuat daftar siswa kelas asal', error.message);
        return;
      }

      const raw = (enrollData ?? []) as unknown as Array<{
        id: string;
        student_id: string;
        students: {
          id: string;
          nis: string;
          nisn: string | null;
          full_name: string;
          gender: 'L' | 'P';
          status: string;
        };
      }>;

      // Check if any of these students already have an active enrollment in toYearId
      const conflictStudentIds = new Set<string>();
      if (raw.length > 0 && toYearId && toYearId !== fromYearId) {
        const studentIds = raw.map((r) => r.student_id);
        const { data: targetActive } = await supabase
          .from('student_enrollments')
          .select('student_id')
          .eq('academic_year_id', toYearId)
          .eq('status', 'aktif')
          .in('student_id', studentIds);

        for (const item of (targetActive ?? []) as Array<{ student_id: string }>) {
          conflictStudentIds.add(item.student_id);
        }
      }

      const mapped: ActiveClassStudent[] = raw
        .sort((a, b) => a.students.full_name.localeCompare(b.students.full_name))
        .map((r) => {
          const hasConflict = conflictStudentIds.has(r.student_id);
          return {
            enrollment_id: r.id,
            student_id: r.student_id,
            nis: r.students.nis,
            nisn: r.students.nisn,
            full_name: r.students.full_name,
            gender: r.students.gender,
            selected: !hasConflict,
            decision: 'naik_kelas',
            to_class_id: suggestedNextClassId,
            average_score: '',
            notes: '',
            already_active_in_target_year: hasConflict,
          };
        });

      setRows(mapped);
    } finally {
      setLoadingStudents(false);
    }
  }, [fromClassId, fromYearId, suggestedNextClassId, toYearId, toast]);

  useEffect(() => {
    void loadClassStudents();
  }, [loadClassStudents]);

  const selectedRows = useMemo(() => rows.filter((r) => r.selected), [rows]);
  const naikCount = useMemo(
    () => selectedRows.filter((r) => r.decision === 'naik_kelas').length,
    [selectedRows],
  );
  const tinggalCount = useMemo(
    () => selectedRows.filter((r) => r.decision === 'tinggal_kelas').length,
    [selectedRows],
  );

  const sameYearError = Boolean(fromYearId && toYearId && fromYearId === toYearId);

  const handleToggleAll = (checked: boolean) => {
    setRows((prev) =>
      prev.map((r) => ({
        ...r,
        selected: r.already_active_in_target_year ? false : checked,
      })),
    );
  };

  const handleSetAllDecision = (decision: 'naik_kelas' | 'tinggal_kelas') => {
    const defaultTarget =
      decision === 'naik_kelas' ? bulkTargetClassId || suggestedNextClassId : suggestedSameClassId;
    setRows((prev) =>
      prev.map((r) =>
        r.selected
          ? {
              ...r,
              decision,
              to_class_id: defaultTarget || r.to_class_id,
            }
          : r,
      ),
    );
  };

  const handleApplyBulkTargetClass = () => {
    if (!bulkTargetClassId) return;
    setRows((prev) =>
      prev.map((r) =>
        r.selected && r.decision === 'naik_kelas'
          ? { ...r, to_class_id: bulkTargetClassId }
          : r,
      ),
    );
    toast.info('Kelas tujuan diterapkan', 'Seluruh siswa berstatus Naik Kelas diarahkan ke kelas tujuan terpilih.');
  };

  const handleOpenPreview = () => {
    if (sameYearError) {
      toast.error(
        'Tahun Pelajaran tujuan harus berbeda',
        'Buat atau pilih Tahun Pelajaran/Semester tujuan yang berbeda dari periode asal agar riwayat tidak bentrok.',
      );
      return;
    }
    if (selectedRows.length === 0) {
      toast.warning('Belum ada siswa dipilih', 'Centang minimal 1 siswa untuk diproses.');
      return;
    }
    const missingClass = selectedRows.find((r) => !r.to_class_id);
    if (missingClass) {
      toast.error(
        'Kelas tujuan belum lengkap',
        `Tentukan Kelas Tujuan untuk siswa ${missingClass.full_name} sebelum melanjutkan.`,
      );
      return;
    }
    setExecutionSummary(null);
    setPreviewOpen(true);
  };

  const handleExecutePromotion = async () => {
    if (!canManage || selectedRows.length === 0) return;
    const supabase = getSupabaseClient();
    if (!supabase) return;

    setExecuting(true);
    let succeeded = 0;
    let skipped = 0;
    const errors: string[] = [];

    try {
      for (const row of selectedRows) {
        // Step A: Update old enrollment status to 'naik_kelas' or 'tinggal_kelas' (keeps history intact)
        const { error: updateOldErr } = await supabase
          .from('student_enrollments')
          .update({ status: row.decision })
          .eq('id', row.enrollment_id)
          .eq('status', 'aktif');

        if (updateOldErr) {
          skipped += 1;
          errors.push(`${row.full_name}: gagal memperbarui kelas asal (${updateOldErr.message})`);
          continue;
        }

        // Step B: Create new active enrollment in target academic year & class
        const { error: insertNewErr } = await supabase.from('student_enrollments').insert({
          student_id: row.student_id,
          class_id: row.to_class_id,
          academic_year_id: toYearId,
          enrollment_date: decisionDate || todayISO(),
          status: 'aktif',
          notes: row.notes.trim() || `Hasil ${PROMOTION_DECISION_LABELS[row.decision]}`,
          created_by: profile?.id ?? null,
        });

        if (insertNewErr) {
          // Rollback old enrollment status back to 'aktif' so no student is stranded!
          await supabase
            .from('student_enrollments')
            .update({ status: 'aktif' })
            .eq('id', row.enrollment_id);

          skipped += 1;
          if (insertNewErr.code === '23505') {
            errors.push(
              `${row.full_name}: sudah terdaftar di tahun pelajaran/kelas tujuan (dilewati, data asal dipulihkan).`,
            );
          } else {
            errors.push(`${row.full_name}: ${insertNewErr.message}`);
          }
          continue;
        }

        // Step C: Record transactional audit row in student_promotions
        const parsedScore = row.average_score.trim()
          ? Number.parseFloat(row.average_score.trim())
          : null;

        await supabase.from('student_promotions').insert({
          student_id: row.student_id,
          from_academic_year_id: fromYearId,
          to_academic_year_id: toYearId,
          from_class_id: fromClassId,
          to_class_id: row.to_class_id,
          decision: row.decision,
          decision_date: decisionDate || todayISO(),
          decree_number: decreeNumber.trim() || null,
          average_score: parsedScore !== null && !Number.isNaN(parsedScore) ? parsedScore : null,
          notes: row.notes.trim() || null,
          processed_by: profile?.id ?? null,
        });

        succeeded += 1;
      }

      const fromYearObj = academicYears.find((y) => y.id === fromYearId);
      const toYearObj = academicYears.find((y) => y.id === toYearId);

      // Step D: Log concise summary to activity_logs
      if (succeeded > 0) {
        await logActivity({
          action: 'UPDATE',
          entityType: 'student_promotions',
          entityId: fromClassId,
          description: `Memproses kenaikan kelas massal kelas ${sourceClass?.name ?? '—'}: ${succeeded} siswa berhasil (${naikCount} naik kelas, ${tinggalCount} tinggal kelas)${skipped > 0 ? `, ${skipped} dilewati` : ''}`,
          metadata: {
            from_academic_year: fromYearObj ? `${fromYearObj.name} Sem. ${fromYearObj.semester}` : fromYearId,
            to_academic_year: toYearObj ? `${toYearObj.name} Sem. ${toYearObj.semester}` : toYearId,
            from_class_name: sourceClass?.name ?? null,
            decree_number: decreeNumber.trim() || null,
            succeeded,
            skipped,
            naik_kelas: naikCount,
            tinggal_kelas: tinggalCount,
          },
          profile,
        });
      }

      setExecutionSummary({ succeeded, skipped, errors });

      if (succeeded > 0 && skipped === 0) {
        toast.success(
          'Kenaikan kelas massal berhasil',
          `${succeeded} siswa berhasil dipindahkan ke tahun pelajaran tujuan.`,
        );
      } else if (succeeded > 0 && skipped > 0) {
        toast.warning(
          'Kenaikan kelas selesai sebagian',
          `${succeeded} berhasil diproses, ${skipped} siswa dilewati karena bentrok jadwal.`,
        );
      } else {
        toast.error('Kenaikan kelas gagal diproses', 'Periksa rincian konflik pada ringkasan.');
      }

      await loadMasterData();
      await loadClassStudents();
    } finally {
      setExecuting(false);
    }
  };

  if (!canView) {
    return (
      <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-950">
        <Lock className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
        <div>
          <p className="font-semibold">Akses Modul Dibatasi</p>
          <p className="mt-1 text-xs text-amber-900">
            Modul Kenaikan Kelas Massal hanya tersedia untuk Administrator, Operator Sekolah, dan Kepala Sekolah.
          </p>
        </div>
      </div>
    );
  }

  const fromYearLabel = academicYears.find((y) => y.id === fromYearId);
  const toYearLabel = academicYears.find((y) => y.id === toYearId);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Akademik & Rombel · Proses Transaksional Kolektif
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
            Kenaikan Kelas Massal
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Proses kenaikan kelas atau tinggal kelas per rombongan belajar dengan pratinjau konfirmasi, pembaruan riwayat aman, dan pencatatan SK.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => onSelectMenu('kelas-rombel')}
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-800 whitespace-nowrap hover:bg-slate-50"
          >
            Kelola Kelas/Rombel
          </button>
          <button
            type="button"
            onClick={() => {
              void loadMasterData();
              void loadClassStudents();
            }}
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 whitespace-nowrap hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingInit || loadingStudents ? 'animate-spin' : ''}`} />
            Segarkan
          </button>
        </div>
      </div>

      {/* Step 1: Configuration Panel */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-sm font-bold text-slate-900">
          1. Pilih Periode & Kelas Asal → Periode Tujuan
        </h2>

        <div className="mt-4 grid gap-4 md:grid-cols-12">
          <div className="md:col-span-3">
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Tahun Pelajaran Asal <span className="text-rose-600">*</span>
            </label>
            <select
              value={fromYearId}
              onChange={(e) => setFromYearId(e.target.value)}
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

          <div className="md:col-span-3">
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Kelas Asal <span className="text-rose-600">*</span>
            </label>
            <select
              value={fromClassId}
              onChange={(e) => setFromClassId(e.target.value)}
              disabled={fromClasses.length === 0}
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
            >
              {fromClasses.length === 0 ? (
                <option value="">Tidak ada kelas di periode asal</option>
              ) : (
                fromClasses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} (Tingkat {c.grade_level})
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="md:col-span-3">
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Tahun Pelajaran Tujuan <span className="text-rose-600">*</span>
            </label>
            <select
              value={toYearId}
              onChange={(e) => setToYearId(e.target.value)}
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

          <div className="md:col-span-3">
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Tanggal Keputusan
            </label>
            <input
              type="date"
              value={decisionDate}
              onChange={(e) => setDecisionDate(e.target.value)}
              className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
            />
          </div>

          <div className="md:col-span-4">
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Nomor SK Kenaikan Kelas (Opsional)
            </label>
            <input
              type="text"
              value={decreeNumber}
              onChange={(e) => setDecreeNumber(e.target.value)}
              placeholder="Contoh: 421/SK-KK/2026"
              className="h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
            />
          </div>

          <div className="md:col-span-5">
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Terapkan Kelas Tujuan Massal (Untuk Siswa Naik Kelas)
            </label>
            <div className="flex gap-2">
              <select
                value={bulkTargetClassId}
                onChange={(e) => setBulkTargetClassId(e.target.value)}
                disabled={toClasses.length === 0}
                className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
              >
                {toClasses.length === 0 ? (
                  <option value="">Belum ada kelas pada periode tujuan</option>
                ) : (
                  toClasses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} (Tingkat {c.grade_level})
                    </option>
                  ))
                )}
              </select>
              {canManage && (
                <button
                  type="button"
                  onClick={handleApplyBulkTargetClass}
                  disabled={!bulkTargetClassId || selectedRows.length === 0}
                  className="h-10 shrink-0 rounded-lg border border-slate-300 bg-slate-50 px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50"
                >
                  Terapkan
                </button>
              )}
            </div>
          </div>

          <div className="flex items-end md:col-span-3">
            {canManage && (
              <button
                type="button"
                onClick={handleOpenPreview}
                disabled={selectedRows.length === 0 || sameYearError || toClasses.length === 0}
                className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-[#1E3A8A] px-4 text-xs font-semibold text-white hover:bg-[#172D6B] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <TrendingUp className="h-4 w-4" />
                Preview & Konfirmasi ({selectedRows.length})
              </button>
            )}
          </div>
        </div>

        {/* Helpful warnings */}
        {sameYearError && (
          <div className="mt-4 flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <span>
              <strong>Tahun Pelajaran Asal dan Tujuan masih sama.</strong> Tambahkan Tahun Pelajaran
              atau Semester baru di menu <strong>Tahun Pelajaran</strong> dan siapkan kelas tujuannya di{' '}
              <strong>Kelas/Rombel</strong> sebelum mengeksekusi kenaikan kelas.
            </span>
          </div>
        )}

        {!sameYearError && toYearId && toClasses.length === 0 && !loadingInit && (
          <div className="mt-4 flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <span>
              Belum ada kelas/rombel pada Tahun Pelajaran tujuan. Buat rombel tujuan terlebih dahulu di menu <strong>Kelas/Rombel</strong>.
            </span>
          </div>
        )}
      </div>

      {/* Step 2: Active Students Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-[#1E3A8A]" />
            <h2 className="text-sm font-bold text-slate-900">
              2. Daftar Siswa Aktif di Kelas {sourceClass?.name ?? '—'}
            </h2>
            <span className="font-mono text-xs text-slate-500 tabular-nums">
              · {rows.length} siswa aktif
            </span>
          </div>

          {canManage && rows.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleSetAllDecision('naik_kelas')}
                className="h-8 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Set Semua Naik Kelas
              </button>
              <button
                type="button"
                onClick={() => handleSetAllDecision('tinggal_kelas')}
                className="h-8 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Set Semua Tinggal Kelas
              </button>
            </div>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[920px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <th className="w-10 px-4 py-3">
                  <input
                    type="checkbox"
                    disabled={!canManage || rows.length === 0}
                    checked={
                      rows.length > 0 &&
                      rows.filter((r) => !r.already_active_in_target_year).every((r) => r.selected) &&
                      rows.some((r) => !r.already_active_in_target_year)
                    }
                    onChange={(e) => handleToggleAll(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-[#1E3A8A]"
                    aria-label="Pilih semua siswa"
                  />
                </th>
                <th className="px-4 py-3">NIS / Nama Siswa</th>
                <th className="px-4 py-3">Keputusan</th>
                <th className="px-4 py-3">Kelas Tujuan</th>
                <th className="w-28 px-4 py-3">Rata-rata</th>
                <th className="px-4 py-3">Catatan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loadingStudents ? (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center text-xs text-slate-500">
                    <div className="inline-flex items-center gap-2">
                      <Loader2 className="h-4 w-4 animate-spin text-[#1E3A8A]" />
                      Memuat siswa aktif pada kelas asal...
                    </div>
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center text-xs text-slate-500">
                    Tidak ada siswa berstatus <strong>Aktif</strong> di kelas dan tahun pelajaran asal yang dipilih.
                  </td>
                </tr>
              ) : (
                rows.map((row) => (
                  <tr
                    key={row.enrollment_id}
                    className={
                      row.already_active_in_target_year
                        ? 'bg-amber-50/40'
                        : row.selected
                          ? 'hover:bg-slate-50/70'
                          : 'bg-slate-50/40 opacity-70'
                    }
                  >
                    <td className="px-4 py-3 align-middle">
                      <input
                        type="checkbox"
                        disabled={!canManage || row.already_active_in_target_year}
                        checked={row.selected}
                        onChange={(e) =>
                          setRows((prev) =>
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
                        NIS {row.nis} · {row.gender}
                      </div>
                      {row.already_active_in_target_year && (
                        <div className="mt-1 text-[11px] font-medium text-amber-800">
                          Sudah terdaftar aktif pada periode tujuan (terkunci)
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 align-middle">
                      <select
                        disabled={!canManage || !row.selected}
                        value={row.decision}
                        onChange={(e) => {
                          const nextDec = e.target.value as 'naik_kelas' | 'tinggal_kelas';
                          setRows((prev) =>
                            prev.map((item) =>
                              item.enrollment_id === row.enrollment_id
                                ? {
                                    ...item,
                                    decision: nextDec,
                                    to_class_id:
                                      nextDec === 'tinggal_kelas'
                                        ? suggestedSameClassId || item.to_class_id
                                        : bulkTargetClassId || suggestedNextClassId || item.to_class_id,
                                  }
                                : item,
                            ),
                          );
                        }}
                        className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                      >
                        <option value="naik_kelas">Naik Kelas</option>
                        <option value="tinggal_kelas">Tinggal Kelas</option>
                      </select>
                    </td>
                    <td className="px-4 py-3 align-middle">
                      <select
                        disabled={!canManage || !row.selected || toClasses.length === 0}
                        value={row.to_class_id}
                        onChange={(e) =>
                          setRows((prev) =>
                            prev.map((item) =>
                              item.enrollment_id === row.enrollment_id
                                ? { ...item, to_class_id: e.target.value }
                                : item,
                            ),
                          )
                        }
                        className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                      >
                        <option value="">Pilih Kelas Tujuan</option>
                        {toClasses.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} (Tingkat {c.grade_level})
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-4 py-3 align-middle">
                      <input
                        type="number"
                        step="0.01"
                        min={0}
                        max={100}
                        disabled={!canManage || !row.selected}
                        value={row.average_score}
                        onChange={(e) =>
                          setRows((prev) =>
                            prev.map((item) =>
                              item.enrollment_id === row.enrollment_id
                                ? { ...item, average_score: e.target.value }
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
                          setRows((prev) =>
                            prev.map((item) =>
                              item.enrollment_id === row.enrollment_id
                                ? { ...item, notes: e.target.value }
                                : item,
                            ),
                          )
                        }
                        placeholder="Catatan opsional"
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

      {/* Recent Promotions History Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="text-sm font-bold text-slate-900">
            Riwayat Kenaikan Kelas Terbaru
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            15 keputusan terakhir yang tercatat di tabel <span className="font-mono">student_promotions</span>.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 font-semibold uppercase tracking-wider text-slate-500">
                <th className="px-4 py-3">Tanggal</th>
                <th className="px-4 py-3">Siswa</th>
                <th className="px-4 py-3">Keputusan</th>
                <th className="px-4 py-3">Perpindahan Kelas</th>
                <th className="px-4 py-3">Periode</th>
                <th className="px-4 py-3">No. SK</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {recentPromotions.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                    Belum ada riwayat kenaikan kelas yang diproses.
                  </td>
                </tr>
              ) : (
                recentPromotions.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-mono text-slate-600 tabular-nums">
                      {p.decision_date}
                    </td>
                    <td className="px-4 py-3">
                      <span className="font-semibold text-slate-900">
                        {p.students?.full_name ?? '—'}
                      </span>
                      <span className="ml-1.5 font-mono text-slate-500">
                        ({p.students?.nis ?? '—'})
                      </span>
                    </td>
                    <td className="px-4 py-3 font-semibold">
                      <span
                        className={
                          p.decision === 'naik_kelas' ? 'text-emerald-700' : 'text-amber-700'
                        }
                      >
                        {PROMOTION_DECISION_LABELS[p.decision]}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-800">
                      {p.from_class?.name ?? '—'} → {p.to_class?.name ?? '—'}
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {p.from_year ? `${p.from_year.name} S${p.from_year.semester}` : '—'} →{' '}
                      {p.to_year ? `${p.to_year.name} S${p.to_year.semester}` : '—'}
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-600">
                      {p.decree_number || '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Preview & Confirmation Modal */}
      {previewOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="promotion-preview-title"
        >
          <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <div>
                <h2 id="promotion-preview-title" className="text-base font-bold text-slate-900">
                  Preview & Konfirmasi Kenaikan Kelas Massal
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Periksa rincian perpindahan sebelum memperbarui enrollment lama dan membuat enrollment baru.
                </p>
              </div>
              <button
                type="button"
                disabled={executing}
                onClick={() => setPreviewOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-6">
              {/* Summary Strip */}
              <div className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs sm:grid-cols-3">
                <div>
                  <p className="text-slate-500">Periode Asal → Tujuan</p>
                  <p className="mt-0.5 font-semibold text-slate-900">
                    {fromYearLabel ? `${fromYearLabel.name} S${fromYearLabel.semester}` : '—'}{' '}
                    <ArrowRight className="inline h-3 w-3 text-slate-400" />{' '}
                    {toYearLabel ? `${toYearLabel.name} S${toYearLabel.semester}` : '—'}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Total Diproses</p>
                  <p className="mt-0.5 font-mono font-bold text-slate-900 tabular-nums">
                    {selectedRows.length} siswa ({naikCount} Naik · {tinggalCount} Tinggal)
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Tanggal / No. SK</p>
                  <p className="mt-0.5 font-mono font-semibold text-slate-900">
                    {decisionDate} · {decreeNumber.trim() || 'Tanpa SK'}
                  </p>
                </div>
              </div>

              {executionSummary && (
                <div
                  className={`rounded-lg border p-4 text-xs ${
                    executionSummary.skipped === 0
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
                      : 'border-amber-200 bg-amber-50 text-amber-950'
                  }`}
                >
                  <div className="flex items-center gap-2 font-semibold">
                    <CheckCircle2 className="h-4 w-4" />
                    Hasil Eksekusi: {executionSummary.succeeded} berhasil, {executionSummary.skipped}{' '}
                    dilewati.
                  </div>
                  {executionSummary.errors.length > 0 && (
                    <ul className="mt-2 list-disc space-y-1 pl-5">
                      {executionSummary.errors.map((errMsg) => (
                        <li key={errMsg}>{errMsg}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {/* Student Preview List */}
              <div className="overflow-hidden rounded-lg border border-slate-200">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                      <th className="px-3.5 py-2.5">Siswa</th>
                      <th className="px-3.5 py-2.5">Keputusan</th>
                      <th className="px-3.5 py-2.5">Rombel Asal → Tujuan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {selectedRows.map((r) => {
                      const targetClass = toClasses.find((c) => c.id === r.to_class_id);
                      return (
                        <tr key={r.enrollment_id}>
                          <td className="px-3.5 py-2.5">
                            <span className="font-semibold text-slate-900">{r.full_name}</span>
                            <span className="ml-1.5 font-mono text-slate-500">({r.nis})</span>
                          </td>
                          <td className="px-3.5 py-2.5 font-semibold">
                            <span
                              className={
                                r.decision === 'naik_kelas'
                                  ? 'text-emerald-700'
                                  : 'text-amber-700'
                              }
                            >
                              {PROMOTION_DECISION_LABELS[r.decision]}
                            </span>
                          </td>
                          <td className="px-3.5 py-2.5 font-medium text-slate-800">
                            {sourceClass?.name ?? '—'} → {targetClass?.name ?? '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 bg-slate-50 px-6 py-4">
              <button
                type="button"
                disabled={executing}
                onClick={() => setPreviewOpen(false)}
                className="h-9 rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                {executionSummary ? 'Tutup' : 'Batal'}
              </button>
              {!executionSummary && (
                <button
                  type="button"
                  disabled={executing}
                  onClick={() => void handleExecutePromotion()}
                  className="inline-flex h-9 items-center gap-2 rounded-lg bg-[#1E3A8A] px-5 text-xs font-semibold text-white hover:bg-[#172D6B] disabled:opacity-60"
                >
                  {executing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Konfirmasi & Eksekusi ({selectedRows.length} Siswa)
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
