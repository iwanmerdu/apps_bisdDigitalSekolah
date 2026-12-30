import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Briefcase,
  Eye,
  FilterX,
  GraduationCap,
  Loader2,
  Pencil,
  Phone,
  Printer,
  RefreshCw,
  Save,
  Search,
  X,
} from 'lucide-react';
import { getSupabaseClient } from '../../lib/supabase';
import { logActivity } from '../../lib/activityLogger';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { StudentFormModal } from '../students/StudentFormModal';
import {
  ALUMNI_NEXT_STATUS_LABELS,
  type AlumniNextStatus,
  type Gender,
} from '../../types/database';

interface AlumniViewProps {
  onShortcutPrint: (studentId: string) => void;
}

interface GraduationRecord {
  id: string;
  student_id: string;
  academic_year_id: string;
  graduation_date: string;
  graduation_year?: number | null;
  diploma_number: string | null;
  skhu_number: string | null;
  skl_number?: string | null;
  final_score: number | null;
  next_status?: AlumniNextStatus | null;
  continuing_to_school: string | null;
  continuing_major: string | null;
  alumni_phone: string | null;
  alumni_email: string | null;
  alumni_address: string | null;
  current_activity: string | null;
  notes: string | null;
}

interface AlumniMergedRow {
  student_id: string;
  nis: string;
  nisn: string | null;
  full_name: string;
  gender: Gender;
  phone: string | null;
  email: string | null;
  address: string | null;
  graduation: GraduationRecord | null;
  resolved_year: string;
  resolved_next_status: AlumniNextStatus | null;
}

const NEXT_STATUS_OPTIONS: AlumniNextStatus[] = [
  'melanjutkan_sekolah',
  'kuliah',
  'bekerja',
  'wirausaha',
  'mencari_kerja',
  'lainnya',
];

function inferNextStatus(grad: GraduationRecord | null): AlumniNextStatus | null {
  if (!grad) return null;
  if (grad.next_status && NEXT_STATUS_OPTIONS.includes(grad.next_status)) {
    return grad.next_status;
  }
  const act = (grad.current_activity ?? '').toLowerCase();
  if (!act) return null;
  if (act.includes('kuliah') || act.includes('universitas') || act.includes('perguruan')) {
    return 'kuliah';
  }
  if (act.includes('melanjutkan') || act.includes('sekolah') || act.includes('sma') || act.includes('smk') || act.includes('smp')) {
    return 'melanjutkan_sekolah';
  }
  if (act.includes('wirausaha') || act.includes('usaha')) return 'wirausaha';
  if (act.includes('kerja') && act.includes('mencari')) return 'mencari_kerja';
  if (act.includes('bekerja') || act.includes('kerja')) return 'bekerja';
  return 'lainnya';
}

export function AlumniView({ onShortcutPrint }: AlumniViewProps) {
  const { profile, school, activeAcademicYear } = useAuth();
  const toast = useToast();

  const canManage = profile?.role === 'administrator' || profile?.role === 'operator';

  const [alumniRows, setAlumniRows] = useState<AlumniMergedRow[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [yearFilter, setYearFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'UNFILLED' | AlumniNextStatus>('ALL');

  // Edit Tracer Modal
  const [editTarget, setEditTarget] = useState<AlumniMergedRow | null>(null);
  const [nextStatus, setNextStatus] = useState<AlumniNextStatus>('melanjutkan_sekolah');
  const [continuingInstitution, setContinuingInstitution] = useState('');
  const [continuingMajor, setContinuingMajor] = useState('');
  const [currentActivity, setCurrentActivity] = useState('');
  const [alumniPhone, setAlumniPhone] = useState('');
  const [alumniEmail, setAlumniEmail] = useState('');
  const [alumniAddress, setAlumniAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  // 7-tab student modal
  const [profileModal, setProfileModal] = useState<{
    open: boolean;
    studentId: string | null;
  }>({ open: false, studentId: null });

  const loadAlumni = useCallback(async () => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      let studentsQuery = supabase
        .from('students')
        .select('id, nis, nisn, full_name, gender, phone, email, address')
        .eq('status', 'lulus')
        .order('full_name', { ascending: true });

      if (school?.id) {
        studentsQuery = studentsQuery.eq('school_id', school.id);
      }

      const { data: studentsData, error: studentsErr } = await studentsQuery;
      if (studentsErr) {
        toast.error('Gagal memuat daftar alumni', studentsErr.message);
        setLoading(false);
        return;
      }

      const gradStudents = (studentsData ?? []) as Array<{
        id: string;
        nis: string;
        nisn: string | null;
        full_name: string;
        gender: Gender;
        phone: string | null;
        email: string | null;
        address: string | null;
      }>;

      if (gradStudents.length === 0) {
        setAlumniRows([]);
        setLoading(false);
        return;
      }

      const studentIds = gradStudents.map((s) => s.id);
      let gradRows: GraduationRecord[] = [];
      const gradPrimary = await supabase
        .from('student_graduations')
        .select(
          'id, student_id, academic_year_id, graduation_date, graduation_year, diploma_number, skhu_number, skl_number, final_score, next_status, continuing_to_school, continuing_major, alumni_phone, alumni_email, alumni_address, current_activity, notes',
        )
        .in('student_id', studentIds);

      if (
        gradPrimary.error &&
        (gradPrimary.error.code === '42703' || gradPrimary.error.code === 'PGRST204')
      ) {
        const gradFallback = await supabase
          .from('student_graduations')
          .select(
            'id, student_id, academic_year_id, graduation_date, diploma_number, skhu_number, final_score, continuing_to_school, continuing_major, alumni_phone, alumni_email, alumni_address, current_activity, notes',
          )
          .in('student_id', studentIds);
        gradRows = (gradFallback.data ?? []) as unknown as GraduationRecord[];
      } else {
        gradRows = (gradPrimary.data ?? []) as unknown as GraduationRecord[];
      }

      const gradByStudent: Record<string, GraduationRecord> = {};
      for (const row of gradRows) {
        gradByStudent[row.student_id] = row;
      }

      const merged: AlumniMergedRow[] = gradStudents.map((st) => {
        const g = gradByStudent[st.id] ?? null;
        const yearStr = g?.graduation_year
          ? String(g.graduation_year)
          : g?.graduation_date
            ? g.graduation_date.slice(0, 4)
            : 'Belum Tercatat';

        return {
          student_id: st.id,
          nis: st.nis,
          nisn: st.nisn,
          full_name: st.full_name,
          gender: st.gender,
          phone: st.phone,
          email: st.email,
          address: st.address,
          graduation: g,
          resolved_year: yearStr,
          resolved_next_status: inferNextStatus(g),
        };
      });

      merged.sort((a, b) => {
        if (b.resolved_year !== a.resolved_year) {
          return b.resolved_year.localeCompare(a.resolved_year);
        }
        return a.full_name.localeCompare(b.full_name);
      });

      setAlumniRows(merged);
    } finally {
      setLoading(false);
    }
  }, [school?.id, toast]);

  useEffect(() => {
    void loadAlumni();
  }, [loadAlumni]);

  const yearOptions = useMemo(() => {
    const years = new Set<string>();
    for (const row of alumniRows) {
      if (/^\d{4}$/.test(row.resolved_year)) {
        years.add(row.resolved_year);
      }
    }
    return Array.from(years).sort((a, b) => b.localeCompare(a));
  }, [alumniRows]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return alumniRows.filter((row) => {
      if (yearFilter !== 'ALL' && row.resolved_year !== yearFilter) return false;
      if (statusFilter === 'UNFILLED' && row.resolved_next_status !== null) return false;
      if (
        statusFilter !== 'ALL' &&
        statusFilter !== 'UNFILLED' &&
        row.resolved_next_status !== statusFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        row.full_name.toLowerCase().includes(q) ||
        row.nis.toLowerCase().includes(q) ||
        (row.nisn ?? '').toLowerCase().includes(q) ||
        (row.graduation?.diploma_number ?? '').toLowerCase().includes(q) ||
        (row.graduation?.continuing_to_school ?? '').toLowerCase().includes(q) ||
        (row.graduation?.continuing_major ?? '').toLowerCase().includes(q) ||
        (row.graduation?.current_activity ?? '').toLowerCase().includes(q)
      );
    });
  }, [alumniRows, searchQuery, statusFilter, yearFilter]);

  const summary = useMemo(() => {
    const total = alumniRows.length;
    const study = alumniRows.filter(
      (r) =>
        r.resolved_next_status === 'melanjutkan_sekolah' ||
        r.resolved_next_status === 'kuliah',
    ).length;
    const work = alumniRows.filter(
      (r) =>
        r.resolved_next_status === 'bekerja' ||
        r.resolved_next_status === 'wirausaha',
    ).length;
    const unfilled = alumniRows.filter((r) => r.resolved_next_status === null).length;
    return { total, study, work, unfilled };
  }, [alumniRows]);

  const openEditModal = (row: AlumniMergedRow) => {
    setEditTarget(row);
    setModalError(null);
    setNextStatus(row.resolved_next_status ?? 'melanjutkan_sekolah');
    setContinuingInstitution(row.graduation?.continuing_to_school ?? '');
    setContinuingMajor(row.graduation?.continuing_major ?? '');
    setCurrentActivity(row.graduation?.current_activity ?? '');
    setAlumniPhone(row.graduation?.alumni_phone ?? row.phone ?? '');
    setAlumniEmail(row.graduation?.alumni_email ?? row.email ?? '');
    setAlumniAddress(row.graduation?.alumni_address ?? row.address ?? '');
    setNotes(row.graduation?.notes ?? '');
  };

  const handleSaveAlumniStatus = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage || !editTarget) return;

    const supabase = getSupabaseClient();
    if (!supabase) return;

    setSaving(true);
    setModalError(null);
    try {
      const activityText =
        currentActivity.trim() || ALUMNI_NEXT_STATUS_LABELS[nextStatus];

      if (editTarget.graduation?.id) {
        const baseUpdate = {
          continuing_to_school: continuingInstitution.trim() || null,
          continuing_major: continuingMajor.trim() || null,
          current_activity: activityText,
          alumni_phone: alumniPhone.trim() || null,
          alumni_email: alumniEmail.trim() || null,
          alumni_address: alumniAddress.trim() || null,
          notes: notes.trim() || null,
        };

        let { error } = await supabase
          .from('student_graduations')
          .update({ ...baseUpdate, next_status: nextStatus })
          .eq('id', editTarget.graduation.id);

        if (error && (error.code === '42703' || error.code === 'PGRST204')) {
          error = (
            await supabase
              .from('student_graduations')
              .update(baseUpdate)
              .eq('id', editTarget.graduation.id)
          ).error;
        }

        if (error) {
          setModalError(error.message);
          setSaving(false);
          return;
        }
      } else {
        // Student was marked 'lulus' without a graduation row yet: create graduation record now
        if (!activeAcademicYear?.id) {
          setModalError(
            'Tidak ditemukan Tahun Pelajaran aktif untuk membuat catatan kelulusan awal alumni ini.',
          );
          setSaving(false);
          return;
        }

        const today = new Date().toISOString().slice(0, 10);
        const baseInsert = {
          student_id: editTarget.student_id,
          academic_year_id: activeAcademicYear.id,
          graduation_date: today,
          graduation_status: 'lulus' as const,
          continuing_to_school: continuingInstitution.trim() || null,
          continuing_major: continuingMajor.trim() || null,
          current_activity: activityText,
          alumni_phone: alumniPhone.trim() || null,
          alumni_email: alumniEmail.trim() || null,
          alumni_address: alumniAddress.trim() || null,
          notes: notes.trim() || null,
          created_by: profile?.id ?? null,
        };

        let { error } = await supabase.from('student_graduations').insert({
          ...baseInsert,
          graduation_year: new Date().getFullYear(),
          next_status: nextStatus,
        });

        if (error && (error.code === '42703' || error.code === 'PGRST204')) {
          error = (await supabase.from('student_graduations').insert(baseInsert)).error;
        }

        if (error) {
          setModalError(error.message);
          setSaving(false);
          return;
        }
      }

      await logActivity({
        action: 'UPDATE',
        entityType: 'student_graduations',
        entityId: editTarget.student_id,
        description: `Memperbarui status lanjutan alumni ${editTarget.full_name} (NIS ${editTarget.nis}): ${ALUMNI_NEXT_STATUS_LABELS[nextStatus]}`,
        metadata: {
          nis: editTarget.nis,
          next_status: nextStatus,
          continuing_to_school: continuingInstitution.trim() || null,
          continuing_major: continuingMajor.trim() || null,
        },
        profile,
      });

      toast.success(
        'Status lanjutan alumni diperbarui',
        `${editTarget.full_name} kini tercatat: ${ALUMNI_NEXT_STATUS_LABELS[nextStatus]}.`,
      );
      setEditTarget(null);
      await loadAlumni();
    } finally {
      setSaving(false);
    }
  };

  const hasFilters = searchQuery.trim() !== '' || yearFilter !== 'ALL' || statusFilter !== 'ALL';

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Akademik & Rombel · Penelusuran Lulusan (Tracer Study)
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
            Direktori Alumni
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Daftar seluruh peserta didik berstatus Lulus lengkap dengan filter angkatan tahun lulus dan pemutakhiran status lanjutan sekolah, kuliah, atau kerja.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadAlumni()}
          disabled={loading}
          className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 whitespace-nowrap hover:bg-slate-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Segarkan Data
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Total Alumni (Lulus)</p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {summary.total.toLocaleString('id-ID')}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Melanjutkan Sekolah / Kuliah</p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-[#1E3A8A] tabular-nums">
            {summary.study.toLocaleString('id-ID')}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Bekerja / Wirausaha</p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-emerald-700 tabular-nums">
            {summary.work.toLocaleString('id-ID')}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Status Lanjutan Belum Diisi</p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-slate-600 tabular-nums">
            {summary.unfilled.toLocaleString('id-ID')}
          </p>
        </div>
      </div>

      {/* Filters */}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="grid gap-3 md:grid-cols-12">
          <div className="md:col-span-6">
            <label htmlFor="alumni-search" className="mb-1 block text-xs font-medium text-slate-600">
              Pencarian Alumni (NIS, Nama, No. Ijazah, Sekolah/Kampus/Perusahaan)
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                id="alumni-search"
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Ketik nama alumni, NIS, nomor ijazah, atau instansi lanjutan..."
                className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-8 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1E3A8A] focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="md:col-span-3">
            <label htmlFor="alumni-year" className="mb-1 block text-xs font-medium text-slate-600">
              Tahun Lulus
            </label>
            <select
              id="alumni-year"
              value={yearFilter}
              onChange={(e) => setYearFilter(e.target.value)}
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
            >
              <option value="ALL">Semua Tahun Lulus</option>
              {yearOptions.map((y) => (
                <option key={y} value={y}>
                  Angkatan {y}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3">
            <label htmlFor="alumni-next-status" className="mb-1 block text-xs font-medium text-slate-600">
              Status Lanjutan
            </label>
            <select
              id="alumni-next-status"
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as 'ALL' | 'UNFILLED' | AlumniNextStatus)
              }
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
            >
              <option value="ALL">Semua Status Lanjutan</option>
              {NEXT_STATUS_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {ALUMNI_NEXT_STATUS_LABELS[opt]}
                </option>
              ))}
              <option value="UNFILLED">Belum Diisi</option>
            </select>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-500">
          <div className="flex items-center gap-2">
            <GraduationCap className="h-3.5 w-3.5 text-slate-400" />
            <span>
              Menampilkan{' '}
              <strong className="font-mono text-slate-900 tabular-nums">
                {filteredRows.length}
              </strong>{' '}
              dari{' '}
              <strong className="font-mono text-slate-900 tabular-nums">
                {alumniRows.length}
              </strong>{' '}
              alumni
            </span>
          </div>

          {hasFilters && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setYearFilter('ALL');
                setStatusFilter('ALL');
              }}
              className="inline-flex items-center gap-1.5 font-semibold text-[#1E3A8A] hover:underline"
            >
              <FilterX className="h-3.5 w-3.5" />
              Reset Filter
            </button>
          )}
        </div>
      </div>

      {/* Alumni Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 font-semibold uppercase tracking-wider text-slate-500">
                <th className="px-4 py-3.5">Tahun Lulus</th>
                <th className="px-4 py-3.5">NIS / Nama Alumni</th>
                <th className="px-4 py-3.5">Ijazah / SKL</th>
                <th className="px-4 py-3.5">Status Lanjutan & Instansi</th>
                <th className="px-4 py-3.5">Kontak Alumni</th>
                <th className="px-4 py-3.5 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-14 text-center text-slate-500">
                    <div className="inline-flex items-center gap-2 text-sm">
                      <Loader2 className="h-4 w-4 animate-spin text-[#1E3A8A]" />
                      Memuat direktori alumni...
                    </div>
                  </td>
                </tr>
              ) : filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-14 text-center">
                    <p className="text-sm font-semibold text-slate-800">
                      {hasFilters
                        ? 'Tidak ada alumni sesuai kriteria pencarian.'
                        : 'Belum ada peserta didik berstatus Lulus.'}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      Tetapkan kelulusan peserta didik melalui menu <strong>Kelulusan</strong> agar otomatis muncul di direktori ini.
                    </p>
                  </td>
                </tr>
              ) : (
                filteredRows.map((row) => (
                  <tr key={row.student_id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3.5 align-middle">
                      <div className="font-mono text-sm font-bold text-[#1E3A8A] tabular-nums">
                        {row.resolved_year}
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
                        {row.graduation?.graduation_date ?? '—'}
                      </div>
                    </td>

                    <td className="px-4 py-3.5 align-middle">
                      <button
                        type="button"
                        onClick={() =>
                          setProfileModal({ open: true, studentId: row.student_id })
                        }
                        className="text-left text-sm font-semibold text-slate-900 hover:text-[#1E3A8A] hover:underline"
                      >
                        {row.full_name}
                      </button>
                      <div className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
                        NIS {row.nis} · {row.gender}
                        {row.nisn ? ` · NISN ${row.nisn}` : ''}
                      </div>
                    </td>

                    <td className="px-4 py-3.5 align-middle font-mono text-[11px] text-slate-700">
                      <div>Ijazah: {row.graduation?.diploma_number || '—'}</div>
                      <div className="mt-0.5 text-slate-500">
                        SKL: {row.graduation?.skl_number || row.graduation?.skhu_number || '—'}
                      </div>
                    </td>

                    <td className="px-4 py-3.5 align-middle">
                      {row.resolved_next_status ? (
                        <div>
                          <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                            <Briefcase className="h-3.5 w-3.5 text-[#1E3A8A]" />
                            {ALUMNI_NEXT_STATUS_LABELS[row.resolved_next_status]}
                          </div>
                          <div className="mt-0.5 text-slate-600">
                            {row.graduation?.continuing_to_school || row.graduation?.current_activity || '—'}
                            {row.graduation?.continuing_major
                              ? ` · ${row.graduation.continuing_major}`
                              : ''}
                          </div>
                        </div>
                      ) : (
                        <span className="text-slate-400">Belum diperbarui</span>
                      )}
                    </td>

                    <td className="px-4 py-3.5 align-middle text-slate-700">
                      <div className="flex items-center gap-1.5 font-mono text-xs">
                        <Phone className="h-3 w-3 text-slate-400" />
                        <span>{row.graduation?.alumni_phone || row.phone || '—'}</span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        {row.graduation?.alumni_email || row.email || '—'}
                      </div>
                    </td>

                    <td className="px-4 py-3.5 align-middle text-right">
                      <div className="inline-flex items-center gap-1">
                        {canManage && (
                          <button
                            type="button"
                            onClick={() => openEditModal(row)}
                            className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 font-medium text-[#1E3A8A] hover:bg-slate-50"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            Update Status
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setProfileModal({ open: true, studentId: row.student_id })
                          }
                          className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          Profil
                        </button>
                        <button
                          type="button"
                          onClick={() => onShortcutPrint(row.student_id)}
                          className="inline-flex h-8 items-center justify-center rounded-md bg-[#0F172A] px-2.5 text-white hover:bg-[#1E3A8A]"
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

      {/* Update Status Lanjutan Alumni Modal */}
      {editTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="alumni-edit-title"
        >
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <div>
                <h2 id="alumni-edit-title" className="text-base font-bold text-slate-900">
                  Update Status Lanjutan Alumni
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  {editTarget.full_name} (NIS {editTarget.nis} · Lulus {editTarget.resolved_year})
                </p>
              </div>
              <button
                type="button"
                disabled={saving}
                onClick={() => setEditTarget(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveAlumniStatus} className="space-y-4 p-6">
              {modalError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                  <span>{modalError}</span>
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Status Lanjutan Alumni <span className="text-rose-600">*</span>
                </label>
                <select
                  required
                  value={nextStatus}
                  onChange={(e) => setNextStatus(e.target.value as AlumniNextStatus)}
                  className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                >
                  {NEXT_STATUS_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {ALUMNI_NEXT_STATUS_LABELS[opt]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Nama Sekolah / Kampus / Perusahaan
                  </label>
                  <input
                    type="text"
                    value={continuingInstitution}
                    onChange={(e) => setContinuingInstitution(e.target.value)}
                    placeholder="Contoh: SMAN 1 / UGM / PT Maju Jaya"
                    className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Jurusan / Program Studi / Posisi
                  </label>
                  <input
                    type="text"
                    value={continuingMajor}
                    onChange={(e) => setContinuingMajor(e.target.value)}
                    placeholder="Contoh: Teknik Informatika / Teknisi"
                    className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Ringkasan Aktivitas Saat Ini
                </label>
                <input
                  type="text"
                  value={currentActivity}
                  onChange={(e) => setCurrentActivity(e.target.value)}
                  placeholder="Contoh: Mahasiswa Semester 2 / Bekerja penuh waktu"
                  className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    No. HP / WhatsApp Alumni
                  </label>
                  <input
                    type="text"
                    value={alumniPhone}
                    onChange={(e) => setAlumniPhone(e.target.value)}
                    placeholder="08xxxxxxxxxx"
                    className="h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Email Alumni
                  </label>
                  <input
                    type="email"
                    value={alumniEmail}
                    onChange={(e) => setAlumniEmail(e.target.value)}
                    placeholder="alumni@email.com"
                    className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Alamat Domisili Terkini
                </label>
                <input
                  type="text"
                  value={alumniAddress}
                  onChange={(e) => setAlumniAddress(e.target.value)}
                  placeholder="Alamat tempat tinggal saat ini"
                  className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Catatan Tracer Study
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Catatan tambahan (opsional)"
                  className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setEditTarget(null)}
                  className="h-9 rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex h-9 items-center gap-2 rounded-lg bg-[#1E3A8A] px-4 text-xs font-semibold text-white hover:bg-[#172D6B] disabled:opacity-60"
                >
                  {saving ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  Simpan Status Alumni
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 7-Tab Student Profile Modal */}
      <StudentFormModal
        isOpen={profileModal.open}
        mode="view"
        studentId={profileModal.studentId}
        onClose={() => setProfileModal({ open: false, studentId: null })}
        onSaved={() => {
          void loadAlumni();
        }}
        onShortcutPrint={(id) => {
          setProfileModal({ open: false, studentId: null });
          onShortcutPrint(id);
        }}
      />
    </div>
  );
}
