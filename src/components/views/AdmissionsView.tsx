import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Eye,
  Loader2,
  Pencil,
  Printer,
  RefreshCw,
  Sparkles,
  UserPlus,
} from 'lucide-react';
import { getSupabaseClient } from '../../lib/supabase';
import { logActivity } from '../../lib/activityLogger';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { StudentFormModal } from '../students/StudentFormModal';
import {
  STUDENT_STATUS_LABELS,
  type Gender,
  type MenuId,
  type RegistrationType,
  type StudentStatus,
} from '../../types/database';

interface AdmissionsViewProps {
  onSelectMenu: (menu: MenuId) => void;
  onShortcutPrint: (studentId: string) => void;
}

interface ActiveClassOption {
  id: string;
  name: string;
  grade_level: number;
  capacity: number;
  major_program: string | null;
  enrolled_count: number;
}

interface RecentAdmissionRow {
  id: string;
  nis: string;
  nisn: string | null;
  full_name: string;
  gender: Gender;
  entry_date: string | null;
  registration_type: RegistrationType;
  status: StudentStatus;
  created_at: string;
  class_name: string | null;
  previous_school_name: string | null;
}

const RELIGIONS = ['Islam', 'Kristen', 'Katolik', 'Hindu', 'Buddha', 'Konghucu', 'Lainnya'];
const ADMISSION_PATHS = [
  'Zonasi / Domisili',
  'Afirmasi',
  'Prestasi',
  'Perpindahan Tugas Orang Tua',
  'Reguler / Mandiri',
];

function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

export function AdmissionsView({ onSelectMenu, onShortcutPrint }: AdmissionsViewProps) {
  const { profile, school, activeAcademicYear } = useAuth();
  const toast = useToast();

  const canManage = profile?.role === 'administrator' || profile?.role === 'operator';
  const canView =
    profile?.role === 'administrator' ||
    profile?.role === 'operator' ||
    profile?.role === 'kepala_sekolah';

  const [classes, setClasses] = useState<ActiveClassOption[]>([]);
  const [recentAdmissions, setRecentAdmissions] = useState<RecentAdmissionRow[]>([]);
  const [loadingInit, setLoadingInit] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [generatingNis, setGeneratingNis] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [lastCreatedInfo, setLastCreatedInfo] = useState<{
    studentId: string;
    fullName: string;
    nis: string;
    className: string | null;
  } | null>(null);

  // Modal state for completing 7 tabs
  const [detailModal, setDetailModal] = useState<{
    open: boolean;
    mode: 'edit' | 'view';
    studentId: string | null;
  }>({ open: false, mode: 'edit', studentId: null });

  // Form states
  const [nis, setNis] = useState('');
  const [nisn, setNisn] = useState('');
  const [fullName, setFullName] = useState('');
  const [gender, setGender] = useState<Gender>('L');
  const [birthPlace, setBirthPlace] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [religion, setReligion] = useState('Islam');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [registrationType, setRegistrationType] = useState<RegistrationType>('baru');

  // Education & PPDB
  const [previousSchoolName, setPreviousSchoolName] = useState('');
  const [previousSchoolNpsn, setPreviousSchoolNpsn] = useState('');
  const [certificateNumber, setCertificateNumber] = useState('');
  const [registrationNumber, setRegistrationNumber] = useState('');
  const [admissionPath, setAdmissionPath] = useState('Zonasi / Domisili');
  const [entryDate, setEntryDate] = useState(todayISO());

  // Initial class placement
  const [selectedClassId, setSelectedClassId] = useState('');

  // Optional primary parent contact
  const [parentRelation, setParentRelation] = useState<'ayah' | 'ibu' | 'wali'>('ayah');
  const [parentName, setParentName] = useState('');
  const [parentPhone, setParentPhone] = useState('');

  const suggestNextNis = useCallback(async () => {
    const supabase = getSupabaseClient();
    if (!supabase) return;

    setGeneratingNis(true);
    try {
      const yearPrefix = (entryDate || todayISO()).slice(0, 4);
      let query = supabase
        .from('students')
        .select('nis')
        .ilike('nis', `${yearPrefix}%`)
        .order('nis', { ascending: false })
        .limit(50);

      if (school?.id) {
        query = query.eq('school_id', school.id);
      }

      const { data } = await query;
      let maxSeq = 0;
      if (data) {
        for (const row of data as Array<{ nis: string }>) {
          const suffix = row.nis.slice(yearPrefix.length).replace(/\D/g, '');
          const parsed = Number.parseInt(suffix, 10);
          if (!Number.isNaN(parsed) && parsed > maxSeq) {
            maxSeq = parsed;
          }
        }
      }
      const nextNum = String(maxSeq + 1).padStart(4, '0');
      setNis(`${yearPrefix}${nextNum}`);
    } finally {
      setGeneratingNis(false);
    }
  }, [entryDate, school?.id]);

  const loadAdmissionsData = useCallback(async () => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      setLoadingInit(false);
      return;
    }

    setLoadingInit(true);
    try {
      // 1. Load active classes in current academic year + occupancy
      if (activeAcademicYear?.id) {
        const [{ data: classRows }, { data: enrollRows }] = await Promise.all([
          supabase
            .from('classes')
            .select('id, name, grade_level, capacity, major_program')
            .eq('academic_year_id', activeAcademicYear.id)
            .eq('is_active', true)
            .order('grade_level', { ascending: true })
            .order('name', { ascending: true }),
          supabase
            .from('student_enrollments')
            .select('class_id')
            .eq('academic_year_id', activeAcademicYear.id)
            .eq('status', 'aktif'),
        ]);

        const countMap: Record<string, number> = {};
        for (const e of (enrollRows ?? []) as Array<{ class_id: string }>) {
          countMap[e.class_id] = (countMap[e.class_id] ?? 0) + 1;
        }

        const mapped: ActiveClassOption[] = (
          (classRows ?? []) as Array<{
            id: string;
            name: string;
            grade_level: number;
            capacity: number;
            major_program: string | null;
          }>
        ).map((c) => ({
          ...c,
          enrolled_count: countMap[c.id] ?? 0,
        }));

        setClasses(mapped);
        setSelectedClassId((prev) => {
          if (prev && mapped.some((c) => c.id === prev)) return prev;
          return mapped[0]?.id ?? '';
        });
      } else {
        setClasses([]);
        setSelectedClassId('');
      }

      // 2. Load 10 recent admissions
      let recentQuery = supabase
        .from('students')
        .select(
          'id, nis, nisn, full_name, gender, entry_date, registration_type, status, created_at',
        )
        .order('created_at', { ascending: false })
        .limit(10);

      if (school?.id) {
        recentQuery = recentQuery.eq('school_id', school.id);
      }

      const { data: recentStudents } = await recentQuery;
      const rows = (recentStudents ?? []) as Array<{
        id: string;
        nis: string;
        nisn: string | null;
        full_name: string;
        gender: Gender;
        entry_date: string | null;
        registration_type: RegistrationType;
        status: StudentStatus;
        created_at: string;
      }>;

      if (rows.length > 0) {
        const ids = rows.map((r) => r.id);
        const [{ data: enrolls }, { data: edus }] = await Promise.all([
          supabase
            .from('student_enrollments')
            .select('student_id, classes(name)')
            .in('student_id', ids)
            .eq('status', 'aktif'),
          supabase
            .from('student_education')
            .select('student_id, previous_school_name')
            .in('student_id', ids),
        ]);

        const classMap: Record<string, string> = {};
        for (const row of (enrolls ?? []) as unknown as Array<{
          student_id: string;
          classes: { name: string } | null;
        }>) {
          if (row.classes?.name) classMap[row.student_id] = row.classes.name;
        }

        const eduMap: Record<string, string> = {};
        for (const row of (edus ?? []) as Array<{
          student_id: string;
          previous_school_name: string;
        }>) {
          if (row.previous_school_name && !eduMap[row.student_id]) {
            eduMap[row.student_id] = row.previous_school_name;
          }
        }

        setRecentAdmissions(
          rows.map((r) => ({
            ...r,
            class_name: classMap[r.id] ?? null,
            previous_school_name: eduMap[r.id] ?? null,
          })),
        );
      } else {
        setRecentAdmissions([]);
      }
    } finally {
      setLoadingInit(false);
    }
  }, [activeAcademicYear?.id, school?.id]);

  useEffect(() => {
    void loadAdmissionsData();
  }, [loadAdmissionsData]);

  const resetForm = () => {
    setNis('');
    setNisn('');
    setFullName('');
    setGender('L');
    setBirthPlace('');
    setBirthDate('');
    setReligion('Islam');
    setAddress('');
    setPhone('');
    setRegistrationType('baru');
    setPreviousSchoolName('');
    setPreviousSchoolNpsn('');
    setCertificateNumber('');
    setRegistrationNumber('');
    setAdmissionPath('Zonasi / Domisili');
    setEntryDate(todayISO());
    setParentName('');
    setParentPhone('');
    setFormError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage) return;

    const supabase = getSupabaseClient();
    if (!supabase || !school?.id) {
      setFormError('Data sekolah belum tersedia. Lengkapi Pengaturan Sekolah terlebih dahulu.');
      return;
    }

    const cleanNis = nis.trim();
    const cleanNisn = nisn.trim();
    const cleanName = fullName.trim();

    if (!cleanNis) {
      setFormError('NIS wajib diisi.');
      return;
    }
    if (!cleanName) {
      setFormError('Nama lengkap siswa wajib diisi.');
      return;
    }
    if (!activeAcademicYear?.id) {
      setFormError('Belum ada Tahun Pelajaran aktif. Aktifkan Tahun Pelajaran terlebih dahulu.');
      return;
    }
    if (!selectedClassId) {
      setFormError(
        'Pilih Kelas Penempatan Awal. Jika daftar kelas kosong, tambahkan rombel di menu Kelas/Rombel.',
      );
      return;
    }

    const targetClass = classes.find((c) => c.id === selectedClassId);
    if (targetClass && targetClass.enrolled_count >= targetClass.capacity) {
      setFormError(
        `Kapasitas kelas ${targetClass.name} sudah penuh (${targetClass.enrolled_count}/${targetClass.capacity}). Pilih kelas lain atau tambah kapasitas rombel.`,
      );
      return;
    }

    setFormError(null);
    setSubmitting(true);

    try {
      // 1. Pre-check duplicate NIS & NISN
      const { data: dupNis } = await supabase
        .from('students')
        .select('id, full_name')
        .eq('school_id', school.id)
        .eq('nis', cleanNis)
        .limit(1);

      if (dupNis && dupNis.length > 0) {
        setFormError(`NIS "${cleanNis}" sudah terdaftar atas nama ${dupNis[0].full_name}.`);
        setSubmitting(false);
        return;
      }

      if (cleanNisn) {
        const { data: dupNisn } = await supabase
          .from('students')
          .select('id, full_name')
          .eq('nisn', cleanNisn)
          .limit(1);

        if (dupNisn && dupNisn.length > 0) {
          setFormError(`NISN "${cleanNisn}" sudah terdaftar atas nama ${dupNisn[0].full_name}.`);
          setSubmitting(false);
          return;
        }
      }

      // 2. Insert into students
      const { data: insertedStudent, error: studentErr } = await supabase
        .from('students')
        .insert({
          school_id: school.id,
          nis: cleanNis,
          nisn: cleanNisn || null,
          full_name: cleanName,
          gender,
          birth_place: birthPlace.trim() || null,
          birth_date: birthDate || null,
          religion: religion || null,
          citizenship: 'Indonesia',
          address: address.trim() || null,
          phone: phone.trim() || null,
          entry_date: entryDate || todayISO(),
          entry_grade: targetClass?.grade_level ?? null,
          registration_type: registrationType,
          status: 'aktif',
          created_by: profile?.id ?? null,
          updated_by: profile?.id ?? null,
        })
        .select('id')
        .single();

      if (studentErr || !insertedStudent) {
        if (studentErr?.code === '23505') {
          setFormError('NIS atau NISN sudah digunakan oleh siswa lain.');
        } else {
          setFormError(studentErr?.message ?? 'Gagal menyimpan data siswa baru.');
        }
        setSubmitting(false);
        return;
      }

      const newStudentId = insertedStudent.id as string;
      const entryYearNum = entryDate ? Number.parseInt(entryDate.slice(0, 4), 10) : new Date().getFullYear();

      // 3. Insert into student_education (with graceful fallback if optional Phase 3 columns not migrated yet)
      const eduBasePayload = {
        student_id: newStudentId,
        entry_type: registrationType === 'pindahan' ? 'pindahan' : 'asal_sekolah',
        previous_school_name: previousSchoolName.trim() || 'Tidak diisi saat PPDB',
        previous_school_npsn: previousSchoolNpsn.trim() || null,
        certificate_number: certificateNumber.trim() || null,
      };

      const eduExtendedPayload = {
        ...eduBasePayload,
        registration_number: registrationNumber.trim() || null,
        admission_path: admissionPath || null,
        initial_class_name: targetClass?.name ?? null,
        entry_year: Number.isNaN(entryYearNum) ? null : entryYearNum,
      };

      const { error: eduErr } = await supabase.from('student_education').insert(eduExtendedPayload);
      if (eduErr && (eduErr.code === '42703' || eduErr.code === 'PGRST204')) {
        await supabase.from('student_education').insert(eduBasePayload);
      }

      // 4. Insert initial class placement into student_enrollments
      const { error: enrollErr } = await supabase.from('student_enrollments').insert({
        student_id: newStudentId,
        class_id: selectedClassId,
        academic_year_id: activeAcademicYear.id,
        enrollment_date: entryDate || todayISO(),
        status: 'aktif',
      });

      if (enrollErr) {
        toast.warning(
          'Siswa tercatat, namun penempatan kelas gagal',
          enrollErr.message,
        );
      }

      // 5. Optional primary parent contact into student_families
      if (parentName.trim()) {
        await supabase.from('student_families').insert({
          student_id: newStudentId,
          relation_type: parentRelation,
          full_name: parentName.trim(),
          phone: parentPhone.trim() || null,
          is_alive: true,
          is_primary_contact: true,
        });
      }

      // 6. Audit activity log
      await logActivity({
        action: 'CREATE',
        entityType: 'students',
        entityId: newStudentId,
        description: `Menerima siswa baru ${cleanName} (NIS ${cleanNis}) dan menempatkan di kelas ${targetClass?.name ?? '—'}`,
        metadata: {
          nis: cleanNis,
          nisn: cleanNisn || null,
          registration_type: registrationType,
          admission_path: admissionPath,
          class_id: selectedClassId,
          class_name: targetClass?.name ?? null,
          academic_year: activeAcademicYear.name,
        },
        profile,
      });

      setLastCreatedInfo({
        studentId: newStudentId,
        fullName: cleanName,
        nis: cleanNis,
        className: targetClass?.name ?? null,
      });

      toast.success(
        'Penerimaan siswa baru berhasil',
        `${cleanName} (NIS ${cleanNis}) otomatis terdaftar di Data Induk, Pendidikan Awal, dan kelas ${targetClass?.name ?? '—'}.`,
      );

      resetForm();
      await loadAdmissionsData();
    } finally {
      setSubmitting(false);
    }
  };

  if (!canView) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-950">
        <p className="font-semibold">Akses Modul Dibatasi</p>
        <p className="mt-1 text-xs leading-relaxed text-amber-900">
          Modul Penerimaan Siswa Baru (PPDB/PSB) hanya dapat diakses oleh Administrator, Operator Sekolah, dan Kepala Sekolah.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Kesiswaan · PPDB / SPMB
            {activeAcademicYear ? ` · TP ${activeAcademicYear.name} Semester ${activeAcademicYear.semester}` : ''}
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
            Penerimaan Siswa Baru
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Input siswa baru terintegrasi yang otomatis membentuk Data Induk, Riwayat Pendidikan Awal, dan penempatan Rombongan Belajar aktif.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => onSelectMenu('data-induk-siswa')}
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-800 whitespace-nowrap hover:bg-slate-50"
          >
            Buka Data Induk Siswa
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => void loadAdmissionsData()}
            disabled={loadingInit}
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 whitespace-nowrap hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingInit ? 'animate-spin' : ''}`} />
            Segarkan
          </button>
        </div>
      </div>

      {/* Success Banner for Last Admitted Student */}
      {lastCreatedInfo && (
        <div className="flex flex-col justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" />
            <div className="text-sm text-emerald-950">
              <p className="font-semibold">
                {lastCreatedInfo.fullName} berhasil didaftarkan (NIS{' '}
                <span className="font-mono">{lastCreatedInfo.nis}</span>)
              </p>
              <p className="mt-0.5 text-xs text-emerald-800">
                Data Induk, Pendidikan Awal, dan penempatan kelas{' '}
                <strong>{lastCreatedInfo.className ?? '—'}</strong> telah dibuat. Anda dapat langsung melengkapi 7 tab Buku Induk siswa ini.
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() =>
                setDetailModal({
                  open: true,
                  mode: canManage ? 'edit' : 'view',
                  studentId: lastCreatedInfo.studentId,
                })
              }
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#1E3A8A] px-3.5 text-xs font-semibold text-white hover:bg-[#172D6B]"
            >
              Lengkapi 7 Tab
            </button>
            <button
              type="button"
              onClick={() => setLastCreatedInfo(null)}
              className="h-9 rounded-lg border border-emerald-300 bg-white px-3 text-xs font-medium text-emerald-900 hover:bg-emerald-50"
            >
              Tutup
            </button>
          </div>
        </div>
      )}

      {/* Prerequisites Warning */}
      {(!activeAcademicYear || classes.length === 0) && !loadingInit && (
        <div className="flex flex-col justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950 sm:flex-row sm:items-center">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
            <div>
              <p className="font-semibold">Prasyarat Penempatan Kelas Belum Siap</p>
              <p className="mt-0.5 text-xs text-amber-900">
                {!activeAcademicYear
                  ? 'Aktifkan Tahun Pelajaran terlebih dahulu agar penempatan rombel awal siswa baru dapat tercatat.'
                  : `Belum ada rombongan belajar aktif pada Tahun Pelajaran ${activeAcademicYear.name}. Buat minimal 1 kelas terlebih dahulu.`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() =>
              onSelectMenu(!activeAcademicYear ? 'tahun-pelajaran' : 'kelas-rombel')
            }
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-amber-800 px-3.5 text-xs font-semibold text-white hover:bg-amber-900"
          >
            Atur {!activeAcademicYear ? 'Tahun Pelajaran' : 'Kelas/Rombel'}
          </button>
        </div>
      )}

      {/* Registration Form */}
      {canManage ? (
        <form
          onSubmit={handleSubmit}
          className="rounded-xl border border-slate-200 bg-white"
        >
          <div className="border-b border-slate-200 px-6 py-4">
            <h2 className="text-base font-semibold text-slate-900">
              Formulir Pendaftaran & Penempatan Kelas Awal
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Menyimpan formulir ini secara otomatis menulis ke tabel{' '}
              <span className="font-mono text-slate-700">students</span>,{' '}
              <span className="font-mono text-slate-700">student_education</span>, dan{' '}
              <span className="font-mono text-slate-700">student_enrollments</span>.
            </p>
          </div>

          <div className="space-y-6 p-6">
            {formError && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-900"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                <span>{formError}</span>
              </div>
            )}

            {/* Bagian 1: Identitas Siswa Baru */}
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                1. Identitas Peserta Didik Baru
              </h3>
              <div className="mt-3 grid gap-4 md:grid-cols-12">
                <div className="md:col-span-4">
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    NIS <span className="text-rose-600">*</span>
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      required
                      value={nis}
                      onChange={(e) => setNis(e.target.value)}
                      placeholder="Contoh: 20260001"
                      className="h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/15"
                    />
                    <button
                      type="button"
                      onClick={() => void suggestNextNis()}
                      disabled={generatingNis}
                      className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                      title="Buat nomor NIS urut otomatis"
                    >
                      {generatingNis ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5 text-[#1E3A8A]" />
                      )}
                      Auto
                    </button>
                  </div>
                </div>

                <div className="md:col-span-4">
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    NISN (Opsional, Unik)
                  </label>
                  <input
                    type="text"
                    value={nisn}
                    onChange={(e) => setNisn(e.target.value)}
                    placeholder="10 digit NISN"
                    className="h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/15"
                  />
                </div>

                <div className="md:col-span-4">
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Jenis Pendaftaran
                  </label>
                  <select
                    value={registrationType}
                    onChange={(e) => setRegistrationType(e.target.value as RegistrationType)}
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/15"
                  >
                    <option value="baru">Siswa Baru</option>
                    <option value="pindahan">Siswa Pindahan</option>
                    <option value="kembali">Kembali Bersekolah</option>
                  </select>
                </div>

                <div className="md:col-span-6">
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Nama Lengkap <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Nama sesuai Akta Kelahiran / Ijazah"
                    className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/15"
                  />
                </div>

                <div className="md:col-span-3">
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Jenis Kelamin <span className="text-rose-600">*</span>
                  </label>
                  <select
                    value={gender}
                    onChange={(e) => setGender(e.target.value as Gender)}
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/15"
                  >
                    <option value="L">Laki-laki (L)</option>
                    <option value="P">Perempuan (P)</option>
                  </select>
                </div>

                <div className="md:col-span-3">
                  <label className="mb-1 block text-xs font-medium text-slate-700">Agama</label>
                  <select
                    value={religion}
                    onChange={(e) => setReligion(e.target.value)}
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/15"
                  >
                    {RELIGIONS.map((rel) => (
                      <option key={rel} value={rel}>
                        {rel}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="md:col-span-4">
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Tempat Lahir
                  </label>
                  <input
                    type="text"
                    value={birthPlace}
                    onChange={(e) => setBirthPlace(e.target.value)}
                    placeholder="Kota / Kabupaten"
                    className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/15"
                  />
                </div>

                <div className="md:col-span-4">
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Tanggal Lahir
                  </label>
                  <input
                    type="date"
                    value={birthDate}
                    onChange={(e) => setBirthDate(e.target.value)}
                    className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/15"
                  />
                </div>

                <div className="md:col-span-4">
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    No. Telepon / HP Siswa
                  </label>
                  <input
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="08xxxxxxxxxx"
                    className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/15"
                  />
                </div>

                <div className="md:col-span-12">
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Alamat Tempat Tinggal
                  </label>
                  <input
                    type="text"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Jalan, RT/RW, Desa/Kelurahan, Kecamatan"
                    className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/15"
                  />
                </div>
              </div>
            </div>

            {/* Bagian 2: Pendidikan Awal & Penempatan Kelas */}
            <div className="border-t border-slate-100 pt-6">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                2. Pendidikan Awal & Penempatan Kelas Awal
              </h3>
              <div className="mt-3 grid gap-4 md:grid-cols-12">
                <div className="md:col-span-5">
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Sekolah Asal (TK/SD/SMP Sebelumnya)
                  </label>
                  <input
                    type="text"
                    value={previousSchoolName}
                    onChange={(e) => setPreviousSchoolName(e.target.value)}
                    placeholder="Contoh: SDN 01 Harapan Bangsa"
                    className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/15"
                  />
                </div>

                <div className="md:col-span-3">
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    NPSN Sekolah Asal
                  </label>
                  <input
                    type="text"
                    value={previousSchoolNpsn}
                    onChange={(e) => setPreviousSchoolNpsn(e.target.value)}
                    placeholder="8 digit NPSN"
                    className="h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/15"
                  />
                </div>

                <div className="md:col-span-4">
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    No. Ijazah / SKL Sebelumnya
                  </label>
                  <input
                    type="text"
                    value={certificateNumber}
                    onChange={(e) => setCertificateNumber(e.target.value)}
                    placeholder="Nomor seri ijazah"
                    className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/15"
                  />
                </div>

                <div className="md:col-span-3">
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    No. Pendaftaran PPDB
                  </label>
                  <input
                    type="text"
                    value={registrationNumber}
                    onChange={(e) => setRegistrationNumber(e.target.value)}
                    placeholder="PPDB-2026-001"
                    className="h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/15"
                  />
                </div>

                <div className="md:col-span-3">
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Jalur Masuk
                  </label>
                  <select
                    value={admissionPath}
                    onChange={(e) => setAdmissionPath(e.target.value)}
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/15"
                  >
                    {ADMISSION_PATHS.map((path) => (
                      <option key={path} value={path}>
                        {path}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="md:col-span-2">
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Tanggal Diterima <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="date"
                    required
                    value={entryDate}
                    onChange={(e) => setEntryDate(e.target.value)}
                    className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/15"
                  />
                </div>

                <div className="md:col-span-4">
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Penempatan Kelas Awal <span className="text-rose-600">*</span>
                  </label>
                  <select
                    required
                    value={selectedClassId}
                    onChange={(e) => setSelectedClassId(e.target.value)}
                    disabled={classes.length === 0}
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/15 disabled:bg-slate-100"
                  >
                    {classes.length === 0 ? (
                      <option value="">Tidak ada kelas aktif</option>
                    ) : (
                      classes.map((cls) => (
                        <option key={cls.id} value={cls.id}>
                          {cls.name} (Tingkat {cls.grade_level} · {cls.enrolled_count}/{cls.capacity} siswa)
                        </option>
                      ))
                    )}
                  </select>
                </div>
              </div>
            </div>

            {/* Bagian 3: Kontak Orang Tua Utama (Opsional) */}
            <div className="border-t border-slate-100 pt-6">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                3. Kontak Orang Tua / Wali Utama (Opsional — dapat dilengkapi di Tab 2 & 3)
              </h3>
              <div className="mt-3 grid gap-4 md:grid-cols-12">
                <div className="md:col-span-3">
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Hubungan
                  </label>
                  <select
                    value={parentRelation}
                    onChange={(e) =>
                      setParentRelation(e.target.value as 'ayah' | 'ibu' | 'wali')
                    }
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/15"
                  >
                    <option value="ayah">Ayah Kandung</option>
                    <option value="ibu">Ibu Kandung</option>
                    <option value="wali">Wali Murid</option>
                  </select>
                </div>

                <div className="md:col-span-5">
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Nama Orang Tua / Wali
                  </label>
                  <input
                    type="text"
                    value={parentName}
                    onChange={(e) => setParentName(e.target.value)}
                    placeholder="Nama lengkap kontak utama"
                    className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/15"
                  />
                </div>

                <div className="md:col-span-4">
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    No. Telepon / WhatsApp
                  </label>
                  <input
                    type="text"
                    value={parentPhone}
                    onChange={(e) => setParentPhone(e.target.value)}
                    placeholder="08xxxxxxxxxx"
                    className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/15"
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/70 px-6 py-4">
            <button
              type="button"
              onClick={resetForm}
              disabled={submitting}
              className="h-10 rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Bersihkan Formulir
            </button>

            <button
              type="submit"
              disabled={submitting || !activeAcademicYear || classes.length === 0}
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#1E3A8A] px-5 text-xs font-semibold text-white hover:bg-[#172D6B] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <UserPlus className="h-4 w-4" />
              )}
              Daftarkan & Tempatkan ke Kelas
            </button>
          </div>
        </form>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white p-5 text-xs text-slate-600">
          Anda masuk sebagai <strong>Kepala Sekolah</strong> (mode pantau). Penambahan pendaftaran siswa baru dilakukan oleh Operator Sekolah atau Administrator.
        </div>
      )}

      {/* Recent Admissions Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-6 py-4">
          <h2 className="text-base font-semibold text-slate-900">
            Penerimaan Siswa Terbaru
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            10 peserta didik terakhir yang dicatat ke dalam Buku Induk beserta kelas penempatan awalnya.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <th className="px-4 py-3">NIS / NISN</th>
                <th className="px-4 py-3">Nama Siswa</th>
                <th className="px-4 py-3">L/P</th>
                <th className="px-4 py-3">Kelas Awal</th>
                <th className="px-4 py-3">Sekolah Asal</th>
                <th className="px-4 py-3">Tgl Diterima</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loadingInit ? (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-slate-500">
                    <div className="inline-flex items-center gap-2 text-xs">
                      <Loader2 className="h-4 w-4 animate-spin text-[#1E3A8A]" />
                      Memuat daftar penerimaan terbaru...
                    </div>
                  </td>
                </tr>
              ) : recentAdmissions.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-xs text-slate-500">
                    Belum ada peserta didik terdaftar.
                  </td>
                </tr>
              ) : (
                recentAdmissions.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 align-middle">
                      <div className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                        {item.nis}
                      </div>
                      <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                        {item.nisn || '—'}
                      </div>
                    </td>
                    <td className="px-4 py-3 align-middle">
                      <div className="font-semibold text-slate-900">{item.full_name}</div>
                      <div className="text-[11px] capitalize text-slate-500">
                        Pendaftaran {item.registration_type}
                      </div>
                    </td>
                    <td className="px-4 py-3 align-middle font-mono text-xs font-semibold text-slate-700">
                      {item.gender}
                    </td>
                    <td className="px-4 py-3 align-middle text-xs font-medium text-slate-800">
                      {item.class_name || <span className="text-slate-400">Belum ditempatkan</span>}
                    </td>
                    <td className="px-4 py-3 align-middle text-xs text-slate-600">
                      {item.previous_school_name || '—'}
                    </td>
                    <td className="px-4 py-3 align-middle font-mono text-xs text-slate-600 tabular-nums">
                      {item.entry_date || '—'}
                    </td>
                    <td className="px-4 py-3 align-middle text-xs font-semibold text-emerald-700">
                      {STUDENT_STATUS_LABELS[item.status]}
                    </td>
                    <td className="px-4 py-3 align-middle text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            setDetailModal({
                              open: true,
                              mode: canManage ? 'edit' : 'view',
                              studentId: item.id,
                            })
                          }
                          className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-[#1E3A8A]"
                        >
                          {canManage ? (
                            <>
                              <Pencil className="h-3.5 w-3.5" />
                              Lengkapi 7 Tab
                            </>
                          ) : (
                            <>
                              <Eye className="h-3.5 w-3.5" />
                              Detail
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => onShortcutPrint(item.id)}
                          className="inline-flex h-8 items-center gap-1 rounded-md bg-[#0F172A] px-2.5 text-xs font-medium text-white hover:bg-[#1E3A8A]"
                          title="Cetak Buku Induk"
                        >
                          <Printer className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <StudentFormModal
        isOpen={detailModal.open}
        mode={detailModal.mode}
        studentId={detailModal.studentId}
        onClose={() => setDetailModal((prev) => ({ ...prev, open: false }))}
        onSaved={() => {
          void loadAdmissionsData();
        }}
        onShortcutPrint={(id) => {
          setDetailModal((prev) => ({ ...prev, open: false }));
          onShortcutPrint(id);
        }}
      />
    </div>
  );
}
