import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FileDown,
  FileSpreadsheet,
  FileText,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { getSupabaseClient } from '../../lib/supabase';
import { logActivity } from '../../lib/activityLogger';
import {
  exportReportTableToPdf,
  exportRowsToCsv,
  exportRowsToXlsx,
} from '../../lib/exportHelper';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import {
  ALUMNI_NEXT_STATUS_LABELS,
  STUDENT_STATUS_LABELS,
  type AlumniNextStatus,
  type Gender,
  type PrintFormat,
  type RegistrationType,
  type StudentStatus,
} from '../../types/database';

type ReportTab =
  | 'semua'
  | 'aktif'
  | 'per_kelas'
  | 'jenis_kelamin'
  | 'tahun_masuk'
  | 'pindahan'
  | 'lulus'
  | 'keluar'
  | 'kelengkapan'
  | 'alumni';

const REPORT_TABS: { key: ReportTab; label: string }[] = [
  { key: 'semua', label: 'Seluruh Siswa' },
  { key: 'aktif', label: 'Siswa Aktif' },
  { key: 'per_kelas', label: 'Per Kelas' },
  { key: 'jenis_kelamin', label: 'Jenis Kelamin' },
  { key: 'tahun_masuk', label: 'Tahun Masuk' },
  { key: 'pindahan', label: 'Pindahan' },
  { key: 'lulus', label: 'Lulus' },
  { key: 'keluar', label: 'Keluar / Pindah' },
  { key: 'kelengkapan', label: 'Kelengkapan Data' },
  { key: 'alumni', label: 'Alumni' },
];

interface StudentReportRow {
  id: string;
  nis: string;
  nisn: string | null;
  nik: string | null;
  full_name: string;
  gender: Gender;
  birth_place: string | null;
  birth_date: string | null;
  religion: string | null;
  address: string | null;
  phone: string | null;
  entry_date: string | null;
  registration_type: RegistrationType;
  status: StudentStatus;
}

interface ClassInfo {
  id: string;
  name: string;
  grade_level: number;
}

interface GradInfo {
  student_id: string;
  graduation_date: string;
  graduation_year?: number | null;
  diploma_number: string | null;
  skhu_number: string | null;
  skl_number?: string | null;
  next_status?: AlumniNextStatus | null;
  continuing_to_school: string | null;
  current_activity: string | null;
  alumni_phone: string | null;
}

export function ReportsView() {
  const { profile, school } = useAuth();
  const toast = useToast();

  const [activeTab, setActiveTab] = useState<ReportTab>('semua');
  const [paperFormat, setPaperFormat] = useState<PrintFormat>(
    school?.default_print_format ?? 'F4',
  );

  // Sub-filters
  const [selectedClassId, setSelectedClassId] = useState('ALL');
  const [selectedGender, setSelectedGender] = useState<'ALL' | Gender>('ALL');
  const [selectedEntryYear, setSelectedEntryYear] = useState('ALL');

  // Data
  const [students, setStudents] = useState<StudentReportRow[]>([]);
  const [classes, setClasses] = useState<ClassInfo[]>([]);
  const [activeClassByStudent, setActiveClassByStudent] = useState<
    Record<string, { classId: string; className: string }>
  >({});
  const [familySet, setFamilySet] = useState<Set<string>>(new Set());
  const [healthSet, setHealthSet] = useState<Set<string>>(new Set());
  const [eduSet, setEduSet] = useState<Set<string>>(new Set());
  const [gradByStudent, setGradByStudent] = useState<Record<string, GradInfo>>({});
  const [loading, setLoading] = useState(true);
  const [exportingPdf, setExportingPdf] = useState(false);

  const loadReportData = useCallback(async () => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      let stQ = supabase
        .from('students')
        .select(
          'id, nis, nisn, nik, full_name, gender, birth_place, birth_date, religion, address, phone, entry_date, registration_type, status',
        )
        .order('nis', { ascending: true });
      if (school?.id) stQ = stQ.eq('school_id', school.id);

      const [stRes, clsRes, enrRes, famRes, healthRes, eduRes, gradRes] = await Promise.all([
        stQ,
        supabase
          .from('classes')
          .select('id, name, grade_level')
          .eq('is_active', true)
          .order('grade_level', { ascending: true })
          .order('name', { ascending: true }),
        supabase
          .from('student_enrollments')
          .select('student_id, class_id, classes(name)')
          .eq('status', 'aktif'),
        supabase.from('student_families').select('student_id'),
        supabase.from('student_health').select('student_id'),
        supabase.from('student_education').select('student_id'),
        supabase.from('student_graduations').select('*'),
      ]);

      if (stRes.error) {
        toast.error('Gagal memuat data laporan', stRes.error.message);
        setLoading(false);
        return;
      }

      const secondaryErrors = [
        clsRes.error && `Kelas: ${clsRes.error.message}`,
        enrRes.error && `Penempatan: ${enrRes.error.message}`,
        famRes.error && `Keluarga: ${famRes.error.message}`,
        healthRes.error && `Kesehatan: ${healthRes.error.message}`,
        eduRes.error && `Pendidikan: ${eduRes.error.message}`,
        gradRes.error && `Kelulusan: ${gradRes.error.message}`,
      ].filter(Boolean) as string[];
      if (secondaryErrors.length > 0) {
        toast.warning('Sebagian data relasi laporan gagal dimuat', secondaryErrors[0]);
      }

      setStudents((stRes.data ?? []) as StudentReportRow[]);
      setClasses((clsRes.data ?? []) as ClassInfo[]);

      const classMap: Record<string, { classId: string; className: string }> = {};
      for (const row of (enrRes.data ?? []) as unknown as Array<{
        student_id: string;
        class_id: string;
        classes: { name: string } | null;
      }>) {
        if (row.classes?.name) {
          classMap[row.student_id] = { classId: row.class_id, className: row.classes.name };
        }
      }
      setActiveClassByStudent(classMap);

      setFamilySet(new Set(((famRes.data ?? []) as Array<{ student_id: string }>).map((r) => r.student_id)));
      setHealthSet(new Set(((healthRes.data ?? []) as Array<{ student_id: string }>).map((r) => r.student_id)));
      setEduSet(new Set(((eduRes.data ?? []) as Array<{ student_id: string }>).map((r) => r.student_id)));

      const gMap: Record<string, GradInfo> = {};
      for (const g of (gradRes.data ?? []) as GradInfo[]) {
        gMap[g.student_id] = g;
      }
      setGradByStudent(gMap);
    } finally {
      setLoading(false);
    }
  }, [school?.id, toast]);

  useEffect(() => {
    void loadReportData();
  }, [loadReportData]);

  const entryYearOptions = useMemo(() => {
    const years = new Set<string>();
    for (const s of students) {
      if (s.entry_date && s.entry_date.length >= 4) {
        years.add(s.entry_date.slice(0, 4));
      }
    }
    return Array.from(years).sort((a, b) => b.localeCompare(a));
  }, [students]);

  const calcCompleteness = useCallback(
    (s: StudentReportRow): { pct: number; missing: string[] } => {
      const checks: [string, boolean][] = [
        ['NISN', Boolean(s.nisn?.trim())],
        ['NIK', Boolean(s.nik?.trim())],
        ['TTL', Boolean(s.birth_place && s.birth_date)],
        ['Alamat', Boolean(s.address?.trim())],
        ['Telepon', Boolean(s.phone?.trim())],
        ['Orang Tua', familySet.has(s.id)],
        ['Kesehatan', healthSet.has(s.id)],
        ['Pend. Awal', eduSet.has(s.id)],
      ];
      const filled = checks.filter(([, ok]) => ok).length;
      const missing = checks.filter(([, ok]) => !ok).map(([name]) => name);
      return { pct: Math.round((filled / checks.length) * 100), missing };
    },
    [eduSet, familySet, healthSet],
  );

  // Build tabular dataset dynamically according to activeTab
  const tableData = useMemo(() => {
    let list = students;

    if (activeTab === 'aktif') {
      list = students.filter((s) => s.status === 'aktif');
    } else if (activeTab === 'per_kelas') {
      list = students.filter((s) => {
        const cls = activeClassByStudent[s.id];
        if (selectedClassId === 'ALL') return Boolean(cls);
        return cls?.classId === selectedClassId;
      });
    } else if (activeTab === 'jenis_kelamin') {
      list = selectedGender === 'ALL' ? students : students.filter((s) => s.gender === selectedGender);
    } else if (activeTab === 'tahun_masuk') {
      list =
        selectedEntryYear === 'ALL'
          ? students
          : students.filter((s) => (s.entry_date ?? '').startsWith(selectedEntryYear));
    } else if (activeTab === 'pindahan') {
      list = students.filter((s) => s.registration_type === 'pindahan');
    } else if (activeTab === 'lulus' || activeTab === 'alumni') {
      list = students.filter((s) => s.status === 'lulus');
    } else if (activeTab === 'keluar') {
      list = students.filter(
        (s) => s.status === 'pindah' || s.status === 'mutasi_keluar' || s.status === 'keluar',
      );
    }

    if (activeTab === 'kelengkapan') {
      const headers = ['No', 'NIS', 'Nama Siswa', 'Kelas', 'Kelengkapan (%)', 'Data Belum Terisi'];
      const rows = list.map((s, idx) => {
        const comp = calcCompleteness(s);
        return [
          idx + 1,
          s.nis,
          s.full_name,
          activeClassByStudent[s.id]?.className ?? '—',
          `${comp.pct}%`,
          comp.missing.length > 0 ? comp.missing.join(', ') : 'Lengkap',
        ];
      });
      return { headers, rows };
    }

    if (activeTab === 'alumni') {
      const headers = [
        'No',
        'Tahun Lulus',
        'NIS',
        'Nama Alumni',
        'No. Ijazah',
        'Status Lanjutan',
        'Sekolah / Kampus / Instansi',
        'Kontak',
      ];
      const rows = list.map((s, idx) => {
        const g = gradByStudent[s.id];
        const nextSt = g?.next_status
          ? ALUMNI_NEXT_STATUS_LABELS[g.next_status]
          : g?.current_activity || 'Belum diisi';
        return [
          idx + 1,
          g?.graduation_year ?? (g?.graduation_date ? g.graduation_date.slice(0, 4) : '—'),
          s.nis,
          s.full_name,
          g?.diploma_number || '—',
          nextSt,
          g?.continuing_to_school || '—',
          g?.alumni_phone || s.phone || '—',
        ];
      });
      return { headers, rows };
    }

    const headers = [
      'No',
      'NIS',
      'NISN',
      'Nama Lengkap',
      'L/P',
      'Kelas Aktif',
      'Tgl Masuk',
      'Jenis',
      'Status',
    ];
    const rows = list.map((s, idx) => [
      idx + 1,
      s.nis,
      s.nisn || '—',
      s.full_name,
      s.gender,
      activeClassByStudent[s.id]?.className ?? '—',
      s.entry_date || '—',
      s.registration_type,
      STUDENT_STATUS_LABELS[s.status],
    ]);
    return { headers, rows };
  }, [
    activeClassByStudent,
    activeTab,
    calcCompleteness,
    gradByStudent,
    selectedClassId,
    selectedEntryYear,
    selectedGender,
    students,
  ]);

  const activeTabLabel = REPORT_TABS.find((t) => t.key === activeTab)?.label ?? 'Laporan';

  const toObjects = () =>
    tableData.rows.map((r) => {
      const obj: Record<string, string | number> = {};
      tableData.headers.forEach((h, i) => {
        obj[h] = r[i] ?? '';
      });
      return obj;
    });

  const handleExportPdf = async () => {
    setExportingPdf(true);
    try {
      const fileName = `laporan-${activeTab}-${new Date().toISOString().slice(0, 10)}.pdf`;
      await exportReportTableToPdf({
        fileName,
        title: `Laporan ${activeTabLabel}`,
        subtitle: `Total ${tableData.rows.length} baris data`,
        school,
        paperFormat,
        orientation: 'landscape',
        headers: tableData.headers,
        rows: tableData.rows,
      });

      await logActivity({
        action: 'EXPORT',
        entityType: 'reports',
        description: `Mengekspor PDF Laporan ${activeTabLabel} (${tableData.rows.length} baris)`,
        metadata: { format: 'PDF', tab: activeTab, rows: tableData.rows.length },
        profile,
      });

      toast.success('Laporan PDF diunduh', `${fileName} berhasil dibuat.`);
    } catch (err) {
      toast.error(
        'Gagal mengekspor PDF',
        err instanceof Error ? err.message : 'Terjadi kesalahan saat membuat PDF.',
      );
    } finally {
      setExportingPdf(false);
    }
  };

  const handleExportXlsx = async () => {
    const fileName = `laporan-${activeTab}-${new Date().toISOString().slice(0, 10)}.xlsx`;
    exportRowsToXlsx(fileName, activeTabLabel, toObjects());

    await logActivity({
      action: 'EXPORT',
      entityType: 'reports',
      description: `Mengekspor XLSX Laporan ${activeTabLabel} (${tableData.rows.length} baris)`,
      metadata: { format: 'XLSX', tab: activeTab, rows: tableData.rows.length },
      profile,
    });

    toast.success('Laporan Excel (XLSX) diunduh', `${fileName} berhasil dibuat.`);
  };

  const handleExportCsv = async () => {
    const fileName = `laporan-${activeTab}-${new Date().toISOString().slice(0, 10)}.csv`;
    exportRowsToCsv(fileName, toObjects());

    await logActivity({
      action: 'EXPORT',
      entityType: 'reports',
      description: `Mengekspor CSV Laporan ${activeTabLabel} (${tableData.rows.length} baris)`,
      metadata: { format: 'CSV', tab: activeTab, rows: tableData.rows.length },
      profile,
    });

    toast.success('Laporan CSV diunduh', `${fileName} berhasil dibuat.`);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Integrasi & Laporan · Rekapitulasi Resmi Kesiswaan
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
            Laporan & Export
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            10 kategori rekapitulasi siswa dan alumni siap unduh ke format PDF formal, Excel (XLSX), dan CSV.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={paperFormat}
            onChange={(e) => setPaperFormat(e.target.value as PrintFormat)}
            className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 focus:border-[#1E3A8A] focus:outline-none"
            title="Ukuran kertas PDF"
          >
            <option value="F4">PDF F4</option>
            <option value="A4">PDF A4</option>
          </select>

          <button
            type="button"
            onClick={() => void handleExportPdf()}
            disabled={loading || exportingPdf}
            className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#1E3A8A] px-3.5 text-xs font-semibold text-white whitespace-nowrap hover:bg-[#172D6B] disabled:opacity-50"
          >
            {exportingPdf ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <FileDown className="h-4 w-4" />
            )}
            Export PDF
          </button>

          <button
            type="button"
            onClick={() => void handleExportXlsx()}
            disabled={loading}
            className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-800 whitespace-nowrap hover:bg-slate-50 disabled:opacity-50"
          >
            <FileSpreadsheet className="h-4 w-4 text-emerald-700" />
            Export XLSX
          </button>

          <button
            type="button"
            onClick={() => void handleExportCsv()}
            disabled={loading}
            className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-800 whitespace-nowrap hover:bg-slate-50 disabled:opacity-50"
          >
            <FileText className="h-4 w-4 text-slate-600" />
            Export CSV
          </button>
        </div>
      </div>

      {/* 10 Report Category Tabs */}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap gap-1.5">
          {REPORT_TABS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`h-9 rounded-lg px-3 text-xs font-semibold transition-colors ${
                activeTab === tab.key
                  ? 'bg-[#0F172A] text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200/80'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Dynamic Sub-filters */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            {activeTab === 'per_kelas' && (
              <label className="flex items-center gap-2">
                <span className="font-medium text-slate-600">Pilih Kelas:</span>
                <select
                  value={selectedClassId}
                  onChange={(e) => setSelectedClassId(e.target.value)}
                  className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                >
                  <option value="ALL">Semua Kelas Aktif</option>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} (Tingkat {c.grade_level})
                    </option>
                  ))}
                </select>
              </label>
            )}

            {activeTab === 'jenis_kelamin' && (
              <label className="flex items-center gap-2">
                <span className="font-medium text-slate-600">Jenis Kelamin:</span>
                <select
                  value={selectedGender}
                  onChange={(e) => setSelectedGender(e.target.value as 'ALL' | Gender)}
                  className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                >
                  <option value="ALL">Semua (L & P)</option>
                  <option value="L">Laki-laki (L)</option>
                  <option value="P">Perempuan (P)</option>
                </select>
              </label>
            )}

            {activeTab === 'tahun_masuk' && (
              <label className="flex items-center gap-2">
                <span className="font-medium text-slate-600">Tahun Masuk:</span>
                <select
                  value={selectedEntryYear}
                  onChange={(e) => setSelectedEntryYear(e.target.value)}
                  className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                >
                  <option value="ALL">Semua Tahun Masuk</option>
                  {entryYearOptions.map((y) => (
                    <option key={y} value={y}>
                      Tahun {y}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <span className="text-slate-600">
              Laporan <strong>{activeTabLabel}</strong> ·{' '}
              <strong className="font-mono text-slate-900 tabular-nums">
                {tableData.rows.length.toLocaleString('id-ID')}
              </strong>{' '}
              baris data
            </span>
          </div>

          <button
            type="button"
            onClick={() => void loadReportData()}
            disabled={loading}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Segarkan
          </button>
        </div>
      </div>

      {/* Report Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 font-semibold uppercase tracking-wider text-slate-500">
                {tableData.headers.map((h) => (
                  <th key={h} className="px-4 py-3">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={tableData.headers.length} className="px-4 py-14 text-center text-slate-500">
                    <div className="inline-flex items-center gap-2 text-sm">
                      <Loader2 className="h-4 w-4 animate-spin text-[#1E3A8A]" />
                      Menyusun data laporan...
                    </div>
                  </td>
                </tr>
              ) : tableData.rows.length === 0 ? (
                <tr>
                  <td colSpan={tableData.headers.length} className="px-4 py-14 text-center text-slate-500">
                    Tidak ada data pada kategori laporan ini.
                  </td>
                </tr>
              ) : (
                tableData.rows.map((row, rIdx) => (
                  <tr key={rIdx} className="hover:bg-slate-50/70">
                    {row.map((cell, cIdx) => (
                      <td
                        key={cIdx}
                        className={`px-4 py-3 ${
                          cIdx === 0 || cIdx === 1
                            ? 'font-mono text-slate-700 tabular-nums'
                            : cIdx === 3
                              ? 'font-semibold text-slate-900'
                              : 'text-slate-700'
                        }`}
                      >
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
