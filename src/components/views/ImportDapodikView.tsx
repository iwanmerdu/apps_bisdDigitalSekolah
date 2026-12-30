import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  Lock,
  Play,
  RotateCcw,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { getSupabaseClient } from '../../lib/supabase';
import { logActivity } from '../../lib/activityLogger';
import { exportRowsToXlsx } from '../../lib/exportHelper';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import type { AcademicYear, SchoolLevel } from '../../types/database';

type ImportCategory = 'students' | 'classes' | 'teachers' | 'schools' | 'families';
type RowAction = 'insert' | 'update' | 'skip';

interface TargetFieldDef {
  key: string;
  label: string;
  required?: boolean;
  isMatchKey?: boolean;
  synonyms: string[];
  sample: string;
}

interface AnalyzedRow {
  rowIndex: number; // 1-based Excel row (header=1, first data=2)
  mapped: Record<string, string>;
  status: 'new' | 'matched' | 'duplicate_in_file' | 'invalid';
  matchReason: string | null;
  existingId: string | null;
  resolvedStudentId?: string | null;
  errors: string[];
  action: RowAction;
}

interface ImportReport {
  totalRows: number;
  validCount: number;
  invalidCount: number;
  newCount: number;
  matchedCount: number;
  duplicateInFileCount: number;
  succeededCount: number;
  failedCount: number;
  skippedCount: number;
  errorLogs: string[];
}

const CATEGORY_META: Record<
  ImportCategory,
  {
    label: string;
    description: string;
    matchRuleNote: string;
    fields: TargetFieldDef[];
  }
> = {
  students: {
    label: 'Peserta Didik',
    description: 'Impor biodata siswa dan penempatan kelas otomatis pada tahun pelajaran terpilih.',
    matchRuleNote: 'Pencocokan otomatis WAJIB menggunakan NISN atau NIK (nama tidak pernah digunakan).',
    fields: [
      { key: 'nis', label: 'NIS / NIPD', required: true, synonyms: ['nis', 'nipd', 'no induk', 'nomor induk'], sample: '20260101' },
      { key: 'nisn', label: 'NISN (Kunci Cocok)', isMatchKey: true, synonyms: ['nisn'], sample: '0091234567' },
      { key: 'nik', label: 'NIK (Kunci Cocok)', isMatchKey: true, synonyms: ['nik', 'no ktp', 'nik siswa'], sample: '3201010101100001' },
      { key: 'full_name', label: 'Nama Lengkap', required: true, synonyms: ['nama', 'nama lengkap', 'nama peserta didik', 'nama siswa'], sample: 'Ahmad Fauzan' },
      { key: 'gender', label: 'Jenis Kelamin (L/P)', required: true, synonyms: ['jk', 'jenis kelamin', 'gender', 'l/p'], sample: 'L' },
      { key: 'birth_place', label: 'Tempat Lahir', synonyms: ['tempat lahir', 'tmp lahir'], sample: 'Bandung' },
      { key: 'birth_date', label: 'Tanggal Lahir', synonyms: ['tanggal lahir', 'tgl lahir'], sample: '2012-05-14' },
      { key: 'religion', label: 'Agama', synonyms: ['agama'], sample: 'Islam' },
      { key: 'address', label: 'Alamat', synonyms: ['alamat', 'alamat jalan', 'domisili'], sample: 'Jl. Merdeka No. 10' },
      { key: 'phone', label: 'No. HP / Telepon', synonyms: ['hp', 'no hp', 'telepon', 'telp', 'nomor telepon'], sample: '081234567890' },
      { key: 'email', label: 'Email', synonyms: ['email', 'surel'], sample: 'ahmad@contoh.sch.id' },
      { key: 'entry_date', label: 'Tanggal Masuk', synonyms: ['tanggal masuk', 'tgl masuk', 'tmt masuk'], sample: '2026-07-15' },
      { key: 'class_name', label: 'Rombel / Kelas Saat Ini', synonyms: ['rombel', 'rombel saat ini', 'kelas', 'nama kelas'], sample: 'VII-A' },
    ],
  },
  classes: {
    label: 'Rombongan Belajar',
    description: 'Impor daftar kelas/rombel terhubung ke Tahun Pelajaran dan Wali Kelas (berdasarkan NIP/NUPTK).',
    matchRuleNote: 'Pencocokan berdasarkan Nama Kelas pada Tahun Pelajaran terpilih; Wali Kelas dicocokkan via NIP/NUPTK.',
    fields: [
      { key: 'name', label: 'Nama Kelas / Rombel', required: true, isMatchKey: true, synonyms: ['nama rombel', 'nama kelas', 'rombel', 'kelas'], sample: 'VII-A' },
      { key: 'grade_level', label: 'Tingkat Kelas (1-13)', required: true, synonyms: ['tingkat', 'tingkat pendidikan', 'grade', 'level'], sample: '7' },
      { key: 'major_program', label: 'Jurusan / Program', synonyms: ['jurusan', 'program', 'kompetensi keahlian'], sample: 'Umum' },
      { key: 'room_number', label: 'Ruang Kelas', synonyms: ['ruang', 'prasarana', 'nomor ruang'], sample: 'R.101' },
      { key: 'capacity', label: 'Kapasitas', synonyms: ['kapasitas', 'daya tampung', 'maksimal'], sample: '36' },
      { key: 'homeroom_key', label: 'NIP / NUPTK Wali Kelas', synonyms: ['nip wali', 'nuptk wali', 'nip', 'nuptk', 'wali kelas'], sample: '198501012010011001' },
    ],
  },
  teachers: {
    label: 'Guru / PTK',
    description: 'Impor data Pendidik dan Tenaga Kependidikan untuk penugasan wali kelas.',
    matchRuleNote: 'Pencocokan otomatis WAJIB menggunakan NIP atau NUPTK (nama tidak pernah digunakan).',
    fields: [
      { key: 'full_name', label: 'Nama Lengkap PTK', required: true, synonyms: ['nama', 'nama ptk', 'nama guru', 'nama lengkap'], sample: 'Siti Aminah' },
      { key: 'nip', label: 'NIP (Kunci Cocok)', isMatchKey: true, synonyms: ['nip'], sample: '198501012010012002' },
      { key: 'nuptk', label: 'NUPTK (Kunci Cocok)', isMatchKey: true, synonyms: ['nuptk'], sample: '1234567890123456' },
      { key: 'gender', label: 'Jenis Kelamin (L/P)', required: true, synonyms: ['jk', 'jenis kelamin', 'l/p'], sample: 'P' },
      { key: 'birth_place', label: 'Tempat Lahir', synonyms: ['tempat lahir'], sample: 'Yogyakarta' },
      { key: 'birth_date', label: 'Tanggal Lahir', synonyms: ['tanggal lahir', 'tgl lahir'], sample: '1985-01-01' },
      { key: 'employment_status', label: 'Status Kepegawaian', synonyms: ['status kepegawaian', 'kepegawaian'], sample: 'PNS' },
      { key: 'ptk_type', label: 'Jenis PTK / Jabatan', synonyms: ['jenis ptk', 'jabatan', 'tugas'], sample: 'Guru Mapel' },
      { key: 'education_level', label: 'Pendidikan Terakhir', synonyms: ['pendidikan', 'jenjang'], sample: 'S1' },
      { key: 'phone', label: 'No. HP / Telepon', synonyms: ['hp', 'no hp', 'telepon'], sample: '081322334455' },
      { key: 'email', label: 'Email', synonyms: ['email'], sample: 'siti.aminah@contoh.sch.id' },
      { key: 'address', label: 'Alamat', synonyms: ['alamat'], sample: 'Jl. Pendidikan No. 5' },
    ],
  },
  schools: {
    label: 'Profil Sekolah',
    description: 'Impor/perbarui identitas satuan pendidikan dari berkas Profil Dapodik.',
    matchRuleNote: 'Pencocokan otomatis WAJIB menggunakan NPSN satuan pendidikan.',
    fields: [
      { key: 'npsn', label: 'NPSN (Kunci Cocok)', required: true, isMatchKey: true, synonyms: ['npsn'], sample: '20201234' },
      { key: 'name', label: 'Nama Sekolah', required: true, synonyms: ['nama sekolah', 'nama satuan pendidikan', 'nama'], sample: 'SMP Negeri 1 Nusantara' },
      { key: 'level', label: 'Jenjang (SD/SMP/SMA/SMK)', synonyms: ['jenjang', 'bentuk pendidikan'], sample: 'SMP' },
      { key: 'status', label: 'Status (Negeri/Swasta)', synonyms: ['status', 'status sekolah'], sample: 'Negeri' },
      { key: 'accreditation', label: 'Akreditasi', synonyms: ['akreditasi'], sample: 'A' },
      { key: 'address', label: 'Alamat Sekolah', synonyms: ['alamat', 'alamat jalan'], sample: 'Jl. Raya Pendidikan No. 1' },
      { key: 'regency', label: 'Kabupaten / Kota', synonyms: ['kabupaten', 'kota', 'kab/kota'], sample: 'Kota Bandung' },
      { key: 'province', label: 'Provinsi', synonyms: ['provinsi', 'propinsi'], sample: 'Jawa Barat' },
      { key: 'phone', label: 'Telepon', synonyms: ['telepon', 'telp', 'nomor telepon'], sample: '022-1234567' },
      { key: 'email', label: 'Email Sekolah', synonyms: ['email'], sample: 'info@smpn1.sch.id' },
      { key: 'website', label: 'Website', synonyms: ['website', 'situs'], sample: 'https://smpn1.sch.id' },
      { key: 'headmaster_name', label: 'Nama Kepala Sekolah', synonyms: ['kepala sekolah', 'nama kepala sekolah'], sample: 'Drs. Budi Santoso, M.Pd.' },
      { key: 'headmaster_nip', label: 'NIP Kepala Sekolah', synonyms: ['nip kepala sekolah', 'nip kepsek'], sample: '197005121998021001' },
    ],
  },
  families: {
    label: 'Data Keluarga',
    description: 'Impor data Ayah, Ibu, atau Wali murid dan tautkan ke siswa berdasarkan NISN atau NIK.',
    matchRuleNote: 'Siswa ditautkan WAJIB memakai NISN Siswa atau NIK Siswa (nama siswa dilarang untuk pencocokan otomatis).',
    fields: [
      { key: 'student_nisn', label: 'NISN Siswa (Kunci Tautan)', isMatchKey: true, synonyms: ['nisn', 'nisn siswa'], sample: '0091234567' },
      { key: 'student_nik', label: 'NIK Siswa (Kunci Tautan)', isMatchKey: true, synonyms: ['nik siswa', 'nik peserta didik'], sample: '3201010101100001' },
      { key: 'relation_type', label: 'Hubungan (ayah/ibu/wali)', required: true, synonyms: ['hubungan', 'relasi', 'jenis orang tua'], sample: 'ayah' },
      { key: 'full_name', label: 'Nama Orang Tua / Wali', required: true, synonyms: ['nama ayah', 'nama ibu', 'nama wali', 'nama orang tua', 'nama'], sample: 'Hendra Wijaya' },
      { key: 'nik', label: 'NIK Orang Tua / Wali', synonyms: ['nik', 'nik ayah', 'nik ibu', 'nik wali'], sample: '3201010101780001' },
      { key: 'education_level', label: 'Pendidikan Terakhir', synonyms: ['pendidikan', 'jenjang pendidikan'], sample: 'S1/D4' },
      { key: 'occupation', label: 'Pekerjaan', synonyms: ['pekerjaan'], sample: 'Karyawan Swasta' },
      { key: 'monthly_income', label: 'Penghasilan Bulanan', synonyms: ['penghasilan', 'gaji'], sample: 'Rp 2.500.000 - Rp 5.000.000' },
      { key: 'phone', label: 'No. Telepon / HP', synonyms: ['hp', 'no hp', 'telepon'], sample: '081298765432' },
      { key: 'address', label: 'Alamat', synonyms: ['alamat'], sample: 'Jl. Merdeka No. 10' },
    ],
  },
};

function normalizeHeader(str: string): string {
  return str.toLowerCase().replace(/[^a-z0-9/ ]/g, ' ').replace(/\s+/g, ' ').trim();
}

function normalizeGender(raw: string): 'L' | 'P' | null {
  const v = raw.trim().toUpperCase();
  if (!v) return null;
  if (v === 'L' || v.startsWith('LAKI') || v === 'M' || v === 'MALE') return 'L';
  if (v === 'P' || v.startsWith('PEREM') || v === 'W' || v === 'F' || v === 'FEMALE') return 'P';
  return null;
}

function normalizeRelation(raw: string): 'ayah' | 'ibu' | 'wali' | null {
  const v = raw.trim().toLowerCase();
  if (v.includes('ayah') || v.includes('bapak')) return 'ayah';
  if (v.includes('ibu') || v.includes('mama')) return 'ibu';
  if (v.includes('wali')) return 'wali';
  return null;
}

function normalizeDateCell(raw: unknown): string | null {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number' && raw > 1000 && raw < 80000) {
    // Excel serial date
    const parsed = XLSX.SSF.parse_date_code(raw);
    if (parsed && parsed.y && parsed.m && parsed.d) {
      return `${String(parsed.y).padStart(4, '0')}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`;
    }
  }
  const str = String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
  const dmy = str.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  }
  return null;
}

function cellToString(val: unknown): string {
  if (val === null || val === undefined) return '';
  return String(val).trim();
}

export function ImportDapodikView() {
  const { profile, school, activeAcademicYear, refreshSchoolContext } = useAuth();
  const toast = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const canManage = profile?.role === 'administrator' || profile?.role === 'operator';

  const [category, setCategory] = useState<ImportCategory>('students');
  const [academicYears, setAcademicYears] = useState<AcademicYear[]>([]);
  const [targetYearId, setTargetYearId] = useState('');

  // Workbook state
  const [fileName, setFileName] = useState<string | null>(null);
  const [workbook, setWorkbook] = useState<XLSX.WorkBook | null>(null);
  const [sheetNames, setSheetNames] = useState<string[]>([]);
  const [selectedSheet, setSelectedSheet] = useState('');
  const [headers, setHeaders] = useState<string[]>([]);
  const [rawRows, setRawRows] = useState<Record<string, unknown>[]>([]);
  const [columnMap, setColumnMap] = useState<Record<string, string>>({});

  // Validation & Analysis state
  const [analyzing, setAnalyzing] = useState(false);
  const [analyzedRows, setAnalyzedRows] = useState<AnalyzedRow[] | null>(null);
  const [confirmOverwrite, setConfirmOverwrite] = useState(false);

  // Batch Execution state
  const [running, setRunning] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [progressLabel, setProgressLabel] = useState('');
  const [report, setReport] = useState<ImportReport | null>(null);

  useEffect(() => {
    const loadYears = async () => {
      const supabase = getSupabaseClient();
      if (!supabase) return;
      const { data } = await supabase
        .from('academic_years')
        .select('*')
        .order('start_date', { ascending: false });
      const list = (data ?? []) as AcademicYear[];
      setAcademicYears(list);
      setTargetYearId((prev) => prev || activeAcademicYear?.id || list[0]?.id || '');
    };
    void loadYears();
  }, [activeAcademicYear?.id]);

  const currentFields = CATEGORY_META[category].fields;

  // Auto-map detected headers to category target fields
  const buildAutoMap = useCallback(
    (detectedHeaders: string[], cat: ImportCategory): Record<string, string> => {
      const mapping: Record<string, string> = {};
      const normalizedHeaders = detectedHeaders.map((h) => ({
        original: h,
        norm: normalizeHeader(h),
      }));

      for (const field of CATEGORY_META[cat].fields) {
        let best = '';
        for (const syn of field.synonyms) {
          const exact = normalizedHeaders.find((h) => h.norm === syn);
          if (exact) {
            best = exact.original;
            break;
          }
        }
        if (!best) {
          for (const syn of field.synonyms) {
            const partial = normalizedHeaders.find((h) => h.norm.includes(syn));
            if (partial) {
              best = partial.original;
              break;
            }
          }
        }
        mapping[field.key] = best;
      }
      return mapping;
    },
    [],
  );

  const loadSheetRows = useCallback(
    (wb: XLSX.WorkBook, sheetName: string, cat: ImportCategory) => {
      const ws = wb.Sheets[sheetName];
      if (!ws) return;
      const jsonRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, {
        defval: '',
        raw: true,
      });

      const headerSet = new Set<string>();
      for (const row of jsonRows.slice(0, 20)) {
        for (const key of Object.keys(row)) {
          if (key && !key.startsWith('__EMPTY')) {
            headerSet.add(key);
          }
        }
      }
      const detectedHeaders = Array.from(headerSet);
      setHeaders(detectedHeaders);
      setRawRows(jsonRows);
      setColumnMap(buildAutoMap(detectedHeaders, cat));
      setAnalyzedRows(null);
      setReport(null);
      setConfirmOverwrite(false);
    },
    [buildAutoMap],
  );

  const handleCategoryChange = (nextCat: ImportCategory) => {
    setCategory(nextCat);
    setAnalyzedRows(null);
    setReport(null);
    setConfirmOverwrite(false);
    if (workbook && selectedSheet) {
      setColumnMap(buildAutoMap(headers, nextCat));
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    if (!['xlsx', 'xls', 'csv'].includes(ext)) {
      toast.error('Format berkas tidak didukung', 'Unggah file berformat .xlsx, .xls, atau .csv.');
      return;
    }

    if (file.size > 15 * 1024 * 1024) {
      toast.error('Ukuran file terlalu besar', 'Maksimal ukuran berkas impor adalah 15 MB.');
      return;
    }

    try {
      const buffer = await file.arrayBuffer();
      const wb = XLSX.read(buffer, { type: 'array' });
      if (!wb.SheetNames || wb.SheetNames.length === 0) {
        toast.error('Workbook kosong', 'Tidak ditemukan sheet pada berkas tersebut.');
        return;
      }

      setWorkbook(wb);
      setFileName(file.name);
      setSheetNames(wb.SheetNames);
      const firstSheet = wb.SheetNames[0];
      setSelectedSheet(firstSheet);
      loadSheetRows(wb, firstSheet, category);
      toast.info('Berkas dibaca', `${file.name} (${wb.SheetNames.length} sheet) siap dipetakan.`);
    } catch (err) {
      toast.error(
        'Gagal membaca berkas',
        err instanceof Error ? err.message : 'Pastikan file Excel/CSV tidak rusak atau terenkripsi.',
      );
    }
  };

  const handleDownloadTemplate = () => {
    const sampleObj: Record<string, string> = {};
    for (const f of currentFields) {
      sampleObj[f.label] = f.sample;
    }
    exportRowsToXlsx(`template-dapodik-${category}.xlsx`, CATEGORY_META[category].label, [sampleObj]);
    toast.success('Template diunduh', `Template ${CATEGORY_META[category].label} siap diisi.`);
  };

  // Step 3: Validate rows & detect existing matches STRICTLY via NISN / NIK / NIP / NUPTK / NPSN
  const handleAnalyzeRows = async () => {
    const supabase = getSupabaseClient();
    if (!supabase || rawRows.length === 0) return;

    setAnalyzing(true);
    setReport(null);
    setConfirmOverwrite(false);

    try {
      const results: AnalyzedRow[] = [];
      const seenKeys = new Set<string>();

      // Preload lookup dictionaries for strict matching (NO name-only matching!)
      const existingStudentsByNisn = new Map<string, { id: string; nis: string }>();
      const existingStudentsByNik = new Map<string, { id: string; nis: string }>();
      const existingStudentsByNis = new Map<string, string>();
      const existingTeachersByNip = new Map<string, string>();
      const existingTeachersByNuptk = new Map<string, string>();
      const existingClassesByName = new Map<string, string>();
      const existingSchoolsByNpsn = new Map<string, string>();
      const existingFamilyKeys = new Map<string, string>();

      if (category === 'students' || category === 'families') {
        let stQ = supabase.from('students').select('id, nis, nisn, nik');
        if (school?.id) stQ = stQ.eq('school_id', school.id);
        const { data: stRows } = await stQ;
        for (const st of (stRows ?? []) as Array<{ id: string; nis: string; nisn: string | null; nik: string | null }>) {
          if (st.nis) existingStudentsByNis.set(st.nis.trim().toLowerCase(), st.id);
          if (st.nisn && st.nisn.trim()) existingStudentsByNisn.set(st.nisn.trim(), { id: st.id, nis: st.nis });
          if (st.nik && st.nik.trim()) existingStudentsByNik.set(st.nik.trim(), { id: st.id, nis: st.nis });
        }
      }

      if (category === 'families') {
        const { data: famRows } = await supabase
          .from('student_families')
          .select('id, student_id, relation_type');
        for (const f of (famRows ?? []) as Array<{ id: string; student_id: string; relation_type: string }>) {
          existingFamilyKeys.set(`${f.student_id}::${f.relation_type}`, f.id);
        }
      }

      if (category === 'teachers' || category === 'classes') {
        let tQ = supabase.from('teachers').select('id, nip, nuptk');
        if (school?.id) tQ = tQ.eq('school_id', school.id);
        const { data: tRows } = await tQ;
        for (const t of (tRows ?? []) as Array<{ id: string; nip: string | null; nuptk: string | null }>) {
          if (t.nip && t.nip.trim()) existingTeachersByNip.set(t.nip.trim(), t.id);
          if (t.nuptk && t.nuptk.trim()) existingTeachersByNuptk.set(t.nuptk.trim(), t.id);
        }
      }

      if (category === 'classes' || category === 'students') {
        if (targetYearId) {
          const { data: cRows } = await supabase
            .from('classes')
            .select('id, name')
            .eq('academic_year_id', targetYearId);
          for (const c of (cRows ?? []) as Array<{ id: string; name: string }>) {
            existingClassesByName.set(c.name.trim().toLowerCase(), c.id);
          }
        }
      }

      if (category === 'schools') {
        const { data: scRows } = await supabase.from('schools').select('id, npsn');
        for (const s of (scRows ?? []) as Array<{ id: string; npsn: string }>) {
          if (s.npsn) existingSchoolsByNpsn.set(s.npsn.trim(), s.id);
        }
      }

      rawRows.forEach((raw, idx) => {
        const mapped: Record<string, string> = {};
        for (const field of currentFields) {
          const sourceCol = columnMap[field.key];
          if (!sourceCol) {
            mapped[field.key] = '';
          } else if (field.key.endsWith('_date')) {
            mapped[field.key] = normalizeDateCell(raw[sourceCol]) ?? cellToString(raw[sourceCol]);
          } else {
            mapped[field.key] = cellToString(raw[sourceCol]);
          }
        }

        const errors: string[] = [];
        for (const field of currentFields) {
          if (field.required && !mapped[field.key]) {
            errors.push(`${field.label} wajib diisi`);
          }
        }

        let status: AnalyzedRow['status'] = 'new';
        let matchReason: string | null = null;
        let existingId: string | null = null;
        let resolvedStudentId: string | null = null;

        if (category === 'students') {
          if (mapped.gender && !normalizeGender(mapped.gender)) {
            errors.push('Jenis kelamin harus L atau P');
          }
          if (mapped.birth_date && !/^\d{4}-\d{2}-\d{2}$/.test(mapped.birth_date)) {
            errors.push('Format tanggal lahir tidak valid (gunakan YYYY-MM-DD)');
          }

          // Strict match ONLY by NISN or NIK (NEVER by name!)
          const byNisn = mapped.nisn ? existingStudentsByNisn.get(mapped.nisn) : undefined;
          const byNik = mapped.nik ? existingStudentsByNik.get(mapped.nik) : undefined;
          const match = byNisn ?? byNik;

          const dedupKey = mapped.nisn
            ? `nisn:${mapped.nisn}`
            : mapped.nik
              ? `nik:${mapped.nik}`
              : `nis:${mapped.nis.toLowerCase()}`;

          if (seenKeys.has(dedupKey) && (mapped.nisn || mapped.nik || mapped.nis)) {
            status = 'duplicate_in_file';
            matchReason = `Duplikat dalam berkas (${dedupKey})`;
          } else if (match) {
            status = 'matched';
            existingId = match.id;
            matchReason = byNisn
              ? `Cocok via NISN (${mapped.nisn})`
              : `Cocok via NIK (${mapped.nik})`;
          } else if (mapped.nis && existingStudentsByNis.has(mapped.nis.toLowerCase())) {
            // NIS exists on DB, but NISN/NIK didn't match -> warn explicitly (do NOT blindly overwrite by NIS/Name!)
            errors.push(
              `NIS "${mapped.nis}" sudah dipakai siswa lain tanpa kecocokan NISN/NIK. Isi NISN/NIK yang valid atau ubah NIS.`,
            );
          }

          if (mapped.nisn || mapped.nik || mapped.nis) seenKeys.add(dedupKey);
        } else if (category === 'teachers') {
          if (mapped.gender && !normalizeGender(mapped.gender)) {
            errors.push('Jenis kelamin harus L atau P');
          }
          const byNip = mapped.nip ? existingTeachersByNip.get(mapped.nip) : undefined;
          const byNuptk = mapped.nuptk ? existingTeachersByNuptk.get(mapped.nuptk) : undefined;
          const matchId = byNip ?? byNuptk;

          const dedupKey = mapped.nip
            ? `nip:${mapped.nip}`
            : mapped.nuptk
              ? `nuptk:${mapped.nuptk}`
              : `row:${idx}`;

          if ((mapped.nip || mapped.nuptk) && seenKeys.has(dedupKey)) {
            status = 'duplicate_in_file';
            matchReason = `Duplikat dalam berkas (${dedupKey})`;
          } else if (matchId) {
            status = 'matched';
            existingId = matchId;
            matchReason = byNip ? `Cocok via NIP (${mapped.nip})` : `Cocok via NUPTK (${mapped.nuptk})`;
          }
          if (mapped.nip || mapped.nuptk) seenKeys.add(dedupKey);
        } else if (category === 'classes') {
          const grade = Number.parseInt(mapped.grade_level, 10);
          if (Number.isNaN(grade) || grade < 1 || grade > 13) {
            errors.push('Tingkat kelas harus angka 1–13');
          }
          if (!targetYearId) {
            errors.push('Pilih Tahun Pelajaran target di atas');
          }
          const key = mapped.name.toLowerCase();
          if (key && seenKeys.has(key)) {
            status = 'duplicate_in_file';
            matchReason = `Nama kelas "${mapped.name}" duplikat di berkas`;
          } else if (key && existingClassesByName.has(key)) {
            status = 'matched';
            existingId = existingClassesByName.get(key) ?? null;
            matchReason = `Kelas "${mapped.name}" sudah ada pada tahun pelajaran ini`;
          }
          if (key) seenKeys.add(key);
        } else if (category === 'schools') {
          const key = mapped.npsn;
          if (key && seenKeys.has(key)) {
            status = 'duplicate_in_file';
            matchReason = `NPSN ${key} duplikat di berkas`;
          } else if (key && existingSchoolsByNpsn.has(key)) {
            status = 'matched';
            existingId = existingSchoolsByNpsn.get(key) ?? null;
            matchReason = `Cocok via NPSN (${key})`;
          }
          if (key) seenKeys.add(key);
        } else if (category === 'families') {
          const rel = normalizeRelation(mapped.relation_type);
          if (!rel) errors.push('Hubungan harus ayah, ibu, atau wali');
          if (!mapped.student_nisn && !mapped.student_nik) {
            errors.push('Wajib mengisi NISN Siswa atau NIK Siswa untuk menautkan keluarga (nama tidak diizinkan)');
          } else {
            const stMatch =
              (mapped.student_nisn ? existingStudentsByNisn.get(mapped.student_nisn) : undefined) ??
              (mapped.student_nik ? existingStudentsByNik.get(mapped.student_nik) : undefined);

            if (!stMatch) {
              errors.push('Siswa dengan NISN/NIK tersebut belum terdaftar di Data Induk');
            } else if (rel) {
              resolvedStudentId = stMatch.id;
              const famKey = `${stMatch.id}::${rel}`;
              if (seenKeys.has(famKey)) {
                status = 'duplicate_in_file';
                matchReason = `Duplikat relasi ${rel} untuk siswa sama dalam berkas`;
              } else if (existingFamilyKeys.has(famKey)) {
                status = 'matched';
                existingId = existingFamilyKeys.get(famKey) ?? null;
                matchReason = `Data ${rel} untuk siswa NIS ${stMatch.nis} sudah ada`;
              }
              seenKeys.add(famKey);
            }
          }
        }

        if (errors.length > 0) {
          status = 'invalid';
        }

        const defaultAction: RowAction =
          status === 'new' ? 'insert' : 'skip'; // Never auto-overwrite without explicit user choice!

        results.push({
          rowIndex: idx + 2,
          mapped,
          status,
          matchReason,
          existingId,
          resolvedStudentId,
          errors,
          action: defaultAction,
        });
      });

      setAnalyzedRows(results);
    } finally {
      setAnalyzing(false);
    }
  };

  const analysisStats = useMemo(() => {
    if (!analyzedRows) return null;
    const valid = analyzedRows.filter((r) => r.status !== 'invalid').length;
    const invalid = analyzedRows.filter((r) => r.status === 'invalid').length;
    const isNew = analyzedRows.filter((r) => r.status === 'new').length;
    const matched = analyzedRows.filter((r) => r.status === 'matched').length;
    const dupFile = analyzedRows.filter((r) => r.status === 'duplicate_in_file').length;
    const plannedUpdates = analyzedRows.filter((r) => r.action === 'update').length;
    const plannedInserts = analyzedRows.filter((r) => r.action === 'insert').length;
    return { valid, invalid, isNew, matched, dupFile, plannedUpdates, plannedInserts };
  }, [analyzedRows]);

  const setBulkMatchedAction = (nextAction: RowAction) => {
    setAnalyzedRows((prev) =>
      prev
        ? prev.map((r) => (r.status === 'matched' ? { ...r, action: nextAction } : r))
        : null,
    );
  };

  const handleExecuteImport = async () => {
    if (!canManage || !analyzedRows) return;
    const supabase = getSupabaseClient();
    if (!supabase) return;

    if ((analysisStats?.plannedUpdates ?? 0) > 0 && !confirmOverwrite) {
      toast.warning(
        'Konfirmasi pembaruan diperlukan',
        'Centang persetujuan pembaruan data lama sebelum menjalankan impor.',
      );
      return;
    }

    setRunning(true);
    setProgressPct(0);
    setProgressLabel('Menyiapkan eksekusi batch...');

    let succeeded = 0;
    let failed = 0;
    let skipped = 0;
    const errorLogs: string[] = [];

    try {
      // Lookup helpers needed during execution
      const classByName = new Map<string, string>();
      const teacherByKey = new Map<string, string>();

      if (targetYearId && (category === 'students' || category === 'classes')) {
        const { data: clsData } = await supabase
          .from('classes')
          .select('id, name')
          .eq('academic_year_id', targetYearId);
        for (const c of (clsData ?? []) as Array<{ id: string; name: string }>) {
          classByName.set(c.name.trim().toLowerCase(), c.id);
        }
      }

      if (category === 'classes') {
        let tQ = supabase.from('teachers').select('id, nip, nuptk');
        if (school?.id) tQ = tQ.eq('school_id', school.id);
        const { data: tData } = await tQ;
        for (const t of (tData ?? []) as Array<{ id: string; nip: string | null; nuptk: string | null }>) {
          if (t.nip) teacherByKey.set(t.nip.trim(), t.id);
          if (t.nuptk) teacherByKey.set(t.nuptk.trim(), t.id);
        }
      }

      const total = analyzedRows.length;

      for (let i = 0; i < total; i++) {
        const row = analyzedRows[i];
        setProgressPct(Math.round(((i + 1) / total) * 100));
        setProgressLabel(`Memproses baris ${i + 1} dari ${total} (Baris Excel #${row.rowIndex})...`);

        if (row.status === 'invalid' || row.action === 'skip') {
          skipped += 1;
          continue;
        }

        try {
          if (category === 'students') {
            if (!school?.id) throw new Error('Profil sekolah belum tersedia.');
            const genderVal = normalizeGender(row.mapped.gender) ?? 'L';
            const payload = {
              school_id: school.id,
              nis: row.mapped.nis,
              nisn: row.mapped.nisn || null,
              nik: row.mapped.nik || null,
              full_name: row.mapped.full_name,
              gender: genderVal,
              birth_place: row.mapped.birth_place || null,
              birth_date: row.mapped.birth_date || null,
              religion: row.mapped.religion || null,
              address: row.mapped.address || null,
              phone: row.mapped.phone || null,
              email: row.mapped.email || null,
              entry_date: row.mapped.entry_date || new Date().toISOString().slice(0, 10),
              updated_by: profile?.id ?? null,
            };

            let studentId = row.existingId;
            if (row.action === 'update' && row.existingId) {
              const { error } = await supabase
                .from('students')
                .update(payload)
                .eq('id', row.existingId);
              if (error) throw new Error(error.message);
            } else {
              const { data: inserted, error } = await supabase
                .from('students')
                .insert({
                  ...payload,
                  citizenship: 'Indonesia',
                  registration_type: 'baru',
                  status: 'aktif',
                  created_by: profile?.id ?? null,
                })
                .select('id')
                .single();
              if (error) throw new Error(error.message);
              studentId = inserted?.id ?? null;
            }

            // Link student to class enrollment if class_name mapped & exists in targetYearId
            if (studentId && row.mapped.class_name && targetYearId) {
              const matchedClassId = classByName.get(row.mapped.class_name.toLowerCase());
              if (matchedClassId) {
                const { data: hasActive } = await supabase
                  .from('student_enrollments')
                  .select('id')
                  .eq('student_id', studentId)
                  .eq('academic_year_id', targetYearId)
                  .eq('status', 'aktif')
                  .limit(1);

                if (!hasActive || hasActive.length === 0) {
                  await supabase.from('student_enrollments').insert({
                    student_id: studentId,
                    class_id: matchedClassId,
                    academic_year_id: targetYearId,
                    enrollment_date: row.mapped.entry_date || new Date().toISOString().slice(0, 10),
                    status: 'aktif',
                    created_by: profile?.id ?? null,
                  });
                }
              }
            }
          } else if (category === 'classes') {
            if (!school?.id || !targetYearId) {
              throw new Error('Sekolah atau Tahun Pelajaran target belum siap.');
            }
            const homeroomId = row.mapped.homeroom_key
              ? teacherByKey.get(row.mapped.homeroom_key.trim()) ?? null
              : null;
            const capNum = Number.parseInt(row.mapped.capacity || '36', 10);
            const payload = {
              school_id: school.id,
              academic_year_id: targetYearId,
              homeroom_teacher_id: homeroomId,
              name: row.mapped.name,
              grade_level: Number.parseInt(row.mapped.grade_level, 10),
              major_program: row.mapped.major_program || null,
              room_number: row.mapped.room_number || null,
              capacity: Number.isNaN(capNum) ? 36 : capNum,
              is_active: true,
            };

            if (row.action === 'update' && row.existingId) {
              const { error } = await supabase
                .from('classes')
                .update(payload)
                .eq('id', row.existingId);
              if (error) throw new Error(error.message);
            } else {
              const { error } = await supabase.from('classes').insert(payload);
              if (error) throw new Error(error.message);
            }
          } else if (category === 'teachers') {
            if (!school?.id) throw new Error('Profil sekolah belum tersedia.');
            const payload = {
              school_id: school.id,
              full_name: row.mapped.full_name,
              nip: row.mapped.nip || null,
              nuptk: row.mapped.nuptk || null,
              gender: normalizeGender(row.mapped.gender) ?? 'L',
              birth_place: row.mapped.birth_place || null,
              birth_date: row.mapped.birth_date || null,
              employment_status: row.mapped.employment_status || null,
              ptk_type: row.mapped.ptk_type || null,
              education_level: row.mapped.education_level || null,
              phone: row.mapped.phone || null,
              email: row.mapped.email || null,
              address: row.mapped.address || null,
              is_active: true,
            };

            if (row.action === 'update' && row.existingId) {
              const { error } = await supabase
                .from('teachers')
                .update(payload)
                .eq('id', row.existingId);
              if (error) throw new Error(error.message);
            } else {
              const { error } = await supabase.from('teachers').insert(payload);
              if (error) throw new Error(error.message);
            }
          } else if (category === 'schools') {
            const validLevels: SchoolLevel[] = ['SD', 'MI', 'SMP', 'MTs', 'SMA', 'MA', 'SMK'];
            const upperLevel = row.mapped.level.toUpperCase() as SchoolLevel;
            const payload = {
              npsn: row.mapped.npsn,
              name: row.mapped.name,
              level: validLevels.includes(upperLevel) ? upperLevel : 'SMP',
              status: row.mapped.status.toLowerCase().includes('swasta') ? 'Swasta' : 'Negeri',
              accreditation: row.mapped.accreditation || null,
              address: row.mapped.address || null,
              regency: row.mapped.regency || null,
              province: row.mapped.province || null,
              phone: row.mapped.phone || null,
              email: row.mapped.email || null,
              website: row.mapped.website || null,
              headmaster_name: row.mapped.headmaster_name || null,
              headmaster_nip: row.mapped.headmaster_nip || null,
            };

            if (row.action === 'update' && row.existingId) {
              const { error } = await supabase
                .from('schools')
                .update(payload)
                .eq('id', row.existingId);
              if (error) throw new Error(error.message);
              await refreshSchoolContext();
            } else {
              const { error } = await supabase.from('schools').insert(payload);
              if (error) throw new Error(error.message);
            }
          } else if (category === 'families') {
            if (!row.resolvedStudentId) throw new Error('ID siswa tidak ditemukan.');
            const rel = normalizeRelation(row.mapped.relation_type) ?? 'ayah';
            const payload = {
              student_id: row.resolvedStudentId,
              relation_type: rel,
              full_name: row.mapped.full_name,
              nik: row.mapped.nik || null,
              education_level: row.mapped.education_level || null,
              occupation: row.mapped.occupation || null,
              monthly_income: row.mapped.monthly_income || null,
              phone: row.mapped.phone || null,
              address: row.mapped.address || null,
              is_alive: true,
              is_primary_contact: rel === 'ayah',
            };

            if (row.action === 'update' && row.existingId) {
              const { error } = await supabase
                .from('student_families')
                .update(payload)
                .eq('id', row.existingId);
              if (error) throw new Error(error.message);
            } else {
              const { error } = await supabase.from('student_families').insert(payload);
              if (error) throw new Error(error.message);
            }
          }

          succeeded += 1;
        } catch (err) {
          failed += 1;
          errorLogs.push(
            `Baris Excel #${row.rowIndex}: ${err instanceof Error ? err.message : 'Gagal diproses'}`,
          );
        }
      }

      const finalReport: ImportReport = {
        totalRows: total,
        validCount: analysisStats?.valid ?? 0,
        invalidCount: analysisStats?.invalid ?? 0,
        newCount: analysisStats?.isNew ?? 0,
        matchedCount: analysisStats?.matched ?? 0,
        duplicateInFileCount: analysisStats?.dupFile ?? 0,
        succeededCount: succeeded,
        failedCount: failed,
        skippedCount: skipped,
        errorLogs,
      };
      setReport(finalReport);

      await logActivity({
        action: 'IMPORT',
        entityType: category,
        description: `Impor Dapodik kategori ${CATEGORY_META[category].label} dari ${fileName ?? 'berkas'}: ${succeeded} berhasil, ${failed} gagal, ${skipped} dilewati`,
        metadata: {
          file_name: fileName,
          sheet_name: selectedSheet,
          ...finalReport,
          errorLogs: errorLogs.slice(0, 10),
        },
        profile,
      });

      if (failed === 0 && succeeded > 0) {
        toast.success(
          'Impor Dapodik selesai',
          `${succeeded} baris berhasil disimpan (${skipped} dilewati).`,
        );
      } else if (succeeded > 0 && failed > 0) {
        toast.warning(
          'Impor selesai dengan sebagian galat',
          `${succeeded} berhasil, ${failed} gagal. Lihat laporan hasil di bawah.`,
        );
      } else if (failed > 0) {
        toast.error('Impor gagal', `${failed} baris gagal disimpan ke database.`);
      } else {
        toast.info('Tidak ada baris yang disimpan', 'Seluruh baris berstatus dilewati atau tidak valid.');
      }
    } finally {
      setRunning(false);
    }
  };

  if (!canManage) {
    return (
      <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-950">
        <Lock className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
        <div>
          <p className="font-semibold">Akses Modul Dibatasi</p>
          <p className="mt-1 text-xs text-amber-900">
            Modul Import Dapodik hanya dapat diakses oleh Administrator dan Operator Sekolah.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Integrasi & Laporan · Impor Excel / CSV SheetJS
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
            Import Dapodik
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Unggah berkas <span className="font-mono">.xlsx</span>, <span className="font-mono">.xls</span>, atau{' '}
            <span className="font-mono">.csv</span> dengan pemetaan kolom manual, deteksi duplikasi aman, dan laporan hasil lengkap.
          </p>
        </div>

        <button
          type="button"
          onClick={handleDownloadTemplate}
          className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-800 whitespace-nowrap hover:bg-slate-50"
        >
          <Download className="h-4 w-4 text-[#1E3A8A]" />
          Unduh Template {CATEGORY_META[category].label}
        </button>
      </div>

      {/* Security Rule Banner */}
      <div className="flex items-start gap-3 rounded-xl border border-blue-200 bg-blue-50/60 p-4 text-xs text-slate-800">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#1E3A8A]" />
        <div>
          <p className="font-semibold text-slate-900">
            Aturan Keamanan Impor Aktif: {CATEGORY_META[category].matchRuleNote}
          </p>
          <p className="mt-0.5 text-slate-600">
            Data eksisting tidak akan pernah ditimpa atau dihapus otomatis tanpa pemilihan aksi <strong>Update Lama</strong> dan konfirmasi eksplisit dari Anda.
          </p>
        </div>
      </div>

      {/* Step 1: Category & File Upload */}
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <h2 className="text-sm font-bold text-slate-900">
          1. Pilih Kategori Data & Unggah Berkas (.xlsx, .xls, .csv)
        </h2>

        {/* Category Tabs */}
        <div className="mt-3 flex flex-wrap gap-2">
          {(Object.keys(CATEGORY_META) as ImportCategory[]).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => handleCategoryChange(cat)}
              className={`h-9 rounded-lg border px-3.5 text-xs font-semibold transition-colors ${
                category === cat
                  ? 'border-[#1E3A8A] bg-[#1E3A8A] text-white'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {CATEGORY_META[cat].label}
            </button>
          ))}
        </div>

        <p className="mt-2.5 text-xs text-slate-500">{CATEGORY_META[category].description}</p>

        <div className="mt-4 grid gap-4 md:grid-cols-12">
          {(category === 'students' || category === 'classes') && (
            <div className="md:col-span-4">
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Tahun Pelajaran Target Penempatan
              </label>
              <select
                value={targetYearId}
                onChange={(e) => setTargetYearId(e.target.value)}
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
          )}

          <div
            className={
              category === 'students' || category === 'classes'
                ? 'md:col-span-5'
                : 'md:col-span-8'
            }
          >
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Unggah File Excel / CSV Dapodik
            </label>
            <div className="flex items-center gap-2.5">
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={(e) => void handleFileUpload(e)}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex h-10 shrink-0 items-center gap-2 rounded-lg bg-[#0F172A] px-4 text-xs font-semibold text-white hover:bg-[#1E3A8A]"
              >
                <Upload className="h-4 w-4" />
                {fileName ? 'Ganti Berkas' : 'Pilih Berkas'}
              </button>
              <div className="flex min-w-0 items-center gap-2 text-xs text-slate-600">
                <FileSpreadsheet className="h-4 w-4 shrink-0 text-emerald-700" />
                <span className="truncate">
                  {fileName
                    ? `${fileName} (${rawRows.length} baris terdeteksi)`
                    : 'Belum ada file dipilih'}
                </span>
              </div>
            </div>
          </div>

          {sheetNames.length > 0 && (
            <div className="md:col-span-3">
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Pilih Sheet ({sheetNames.length})
              </label>
              <select
                value={selectedSheet}
                onChange={(e) => {
                  setSelectedSheet(e.target.value);
                  if (workbook) loadSheetRows(workbook, e.target.value, category);
                }}
                className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
              >
                {sheetNames.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      </div>

      {/* Step 2: Manual Column Mapping UI */}
      {headers.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                2. Pemetaan Kolom Manual ({headers.length} Kolom Terdeteksi)
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Sesuaikan kolom dari berkas Excel/CSV Anda dengan kolom target database BISD.
              </p>
            </div>

            <button
              type="button"
              onClick={() => void handleAnalyzeRows()}
              disabled={analyzing || rawRows.length === 0}
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#1E3A8A] px-4 text-xs font-semibold text-white hover:bg-[#172D6B] disabled:opacity-60"
            >
              {analyzing ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <CheckCircle2 className="h-4 w-4" />
              )}
              Validasi & Deteksi Duplikasi ({rawRows.length} Baris)
            </button>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {currentFields.map((field) => (
              <div key={field.key} className="rounded-lg border border-slate-200 bg-slate-50/50 p-3">
                <label className="mb-1.5 block text-xs font-semibold text-slate-800">
                  {field.label}
                  {field.required && <span className="ml-1 text-rose-600">*</span>}
                  {field.isMatchKey && (
                    <span className="ml-1.5 font-normal text-[#1E3A8A]">(Kunci Cocok)</span>
                  )}
                </label>
                <select
                  value={columnMap[field.key] ?? ''}
                  onChange={(e) => {
                    setColumnMap((prev) => ({ ...prev, [field.key]: e.target.value }));
                    setAnalyzedRows(null);
                  }}
                  className="h-9 w-full rounded-md border border-slate-300 bg-white px-2.5 text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                >
                  <option value="">— Tidak dipetakan —</option>
                  {headers.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Step 3: Preview, Duplicate Detection & Action Selection */}
      {analyzedRows && analysisStats && (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="border-b border-slate-200 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  3. Preview Validasi & Penentuan Aksi Duplikasi
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Valid: <strong className="text-slate-900">{analysisStats.valid}</strong> · Tidak Valid:{' '}
                  <strong className="text-rose-700">{analysisStats.invalid}</strong> · Baru:{' '}
                  <strong className="text-emerald-700">{analysisStats.isNew}</strong> · Cocok Eksisting:{' '}
                  <strong className="text-[#1E3A8A]">{analysisStats.matched}</strong> · Duplikat Berkas:{' '}
                  <strong className="text-amber-700">{analysisStats.dupFile}</strong>
                </p>
              </div>

              {analysisStats.matched > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setBulkMatchedAction('update')}
                    className="h-8 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-800 hover:bg-slate-50"
                  >
                    Semua Cocok → Update Lama
                  </button>
                  <button
                    type="button"
                    onClick={() => setBulkMatchedAction('skip')}
                    className="h-8 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-800 hover:bg-slate-50"
                  >
                    Semua Cocok → Lewati
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="max-h-[420px] overflow-auto">
            <table className="w-full min-w-[880px] border-collapse text-left text-xs">
              <thead className="sticky top-0 z-10 bg-slate-50">
                <tr className="border-b border-slate-200 font-semibold uppercase tracking-wider text-slate-500">
                  <th className="px-4 py-3">Baris</th>
                  <th className="px-4 py-3">Ringkasan Data</th>
                  <th className="px-4 py-3">Status Deteksi</th>
                  <th className="px-4 py-3">Keterangan / Galat</th>
                  <th className="w-44 px-4 py-3">Aksi Impor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {analyzedRows.slice(0, 200).map((row) => (
                  <tr
                    key={row.rowIndex}
                    className={
                      row.status === 'invalid'
                        ? 'bg-rose-50/40'
                        : row.status === 'matched'
                          ? 'bg-blue-50/30'
                          : ''
                    }
                  >
                    <td className="px-4 py-2.5 font-mono text-slate-500 tabular-nums">
                      #{row.rowIndex}
                    </td>
                    <td className="px-4 py-2.5 text-slate-800">
                      <div className="font-semibold text-slate-900">
                        {row.mapped.full_name || row.mapped.name || row.mapped.npsn || '—'}
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                        {currentFields
                          .slice(0, 4)
                          .map((f) => (row.mapped[f.key] ? `${f.key}: ${row.mapped[f.key]}` : null))
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    </td>
                    <td className="px-4 py-2.5 font-semibold">
                      {row.status === 'new' && <span className="text-emerald-700">Data Baru</span>}
                      {row.status === 'matched' && <span className="text-[#1E3A8A]">Cocok (Eksisting)</span>}
                      {row.status === 'duplicate_in_file' && (
                        <span className="text-amber-700">Duplikat Berkas</span>
                      )}
                      {row.status === 'invalid' && <span className="text-rose-700">Tidak Valid</span>}
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">
                      {row.errors.length > 0 ? (
                        <span className="text-rose-700">{row.errors.join('; ')}</span>
                      ) : (
                        row.matchReason || 'Siap ditambahkan sebagai baris baru'
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      <select
                        disabled={row.status === 'invalid'}
                        value={row.action}
                        onChange={(e) => {
                          const next = e.target.value as RowAction;
                          setAnalyzedRows((prev) =>
                            prev
                              ? prev.map((r) =>
                                  r.rowIndex === row.rowIndex ? { ...r, action: next } : r,
                                )
                              : null,
                          );
                        }}
                        className="h-8 w-full rounded-md border border-slate-300 bg-white px-2 text-xs text-slate-900 disabled:bg-slate-100"
                      >
                        {row.status === 'new' && <option value="insert">Tambah Baru</option>}
                        {row.status === 'matched' && <option value="update">Update Lama</option>}
                        <option value="skip">Lewati</option>
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {analyzedRows.length > 200 && (
              <p className="border-t border-slate-100 bg-slate-50 px-4 py-2 text-xs text-slate-500">
                Menampilkan 200 baris pertama di pratinjau. Seluruh {analyzedRows.length} baris akan diproses saat eksekusi.
              </p>
            )}
          </div>

          {/* Explicit overwrite confirmation & Execute bar */}
          <div className="space-y-3 border-t border-slate-200 bg-slate-50/80 p-5">
            {analysisStats.plannedUpdates > 0 && (
              <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
                <input
                  type="checkbox"
                  checked={confirmOverwrite}
                  onChange={(e) => setConfirmOverwrite(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-amber-400 text-[#1E3A8A]"
                />
                <span>
                  Saya mengonfirmasi pembaruan data lama untuk{' '}
                  <strong>{analysisStats.plannedUpdates} baris yang cocok</strong> berdasarkan kunci
                  unik resmi (NISN/NIK/NIP/NUPTK/NPSN). Data yang tidak dicocokkan tidak akan dihapus.
                </span>
              </label>
            )}

            {running && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs text-slate-700">
                  <span>{progressLabel}</span>
                  <span className="font-mono font-bold tabular-nums">{progressPct}%</span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200">
                  <div
                    className="h-full bg-[#1E3A8A] transition-all duration-150"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                disabled={running}
                onClick={() => {
                  setAnalyzedRows(null);
                  setReport(null);
                }}
                className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Ubah Pemetaan
              </button>

              <button
                type="button"
                disabled={
                  running ||
                  (analysisStats.plannedInserts === 0 && analysisStats.plannedUpdates === 0) ||
                  (analysisStats.plannedUpdates > 0 && !confirmOverwrite)
                }
                onClick={() => void handleExecuteImport()}
                className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#1E3A8A] px-5 text-xs font-semibold text-white hover:bg-[#172D6B] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {running ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Play className="h-4 w-4" />
                )}
                Jalankan Impor ({analysisStats.plannedInserts} Baru · {analysisStats.plannedUpdates}{' '}
                Update)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Step 4: Final Import Report (7 Metrics) */}
      {report && (
        <div className="rounded-xl border border-slate-200 bg-white p-6">
          <h2 className="text-base font-bold text-slate-900">
            4. Laporan Hasil Impor Dapodik
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Ringkasan lengkap proses batch impor kategori {CATEGORY_META[category].label} dari{' '}
            <span className="font-mono">{fileName}</span>.
          </p>

          <div className="mt-4 grid gap-3 sm:grid-cols-4 lg:grid-cols-7">
            <div className="rounded-lg border border-slate-200 p-3">
              <p className="text-[11px] font-medium text-slate-500">Valid</p>
              <p className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums">
                {report.validCount}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 p-3">
              <p className="text-[11px] font-medium text-slate-500">Tidak Valid</p>
              <p className="mt-1 font-mono text-xl font-bold text-rose-700 tabular-nums">
                {report.invalidCount}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 p-3">
              <p className="text-[11px] font-medium text-slate-500">Baru</p>
              <p className="mt-1 font-mono text-xl font-bold text-emerald-700 tabular-nums">
                {report.newCount}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 p-3">
              <p className="text-[11px] font-medium text-slate-500">Cocok</p>
              <p className="mt-1 font-mono text-xl font-bold text-[#1E3A8A] tabular-nums">
                {report.matchedCount}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 p-3">
              <p className="text-[11px] font-medium text-slate-500">Duplikat</p>
              <p className="mt-1 font-mono text-xl font-bold text-amber-700 tabular-nums">
                {report.duplicateInFileCount}
              </p>
            </div>
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3">
              <p className="text-[11px] font-medium text-emerald-800">Berhasil</p>
              <p className="mt-1 font-mono text-xl font-bold text-emerald-800 tabular-nums">
                {report.succeededCount}
              </p>
            </div>
            <div className="rounded-lg border border-rose-200 bg-rose-50/50 p-3">
              <p className="text-[11px] font-medium text-rose-800">Gagal</p>
              <p className="mt-1 font-mono text-xl font-bold text-rose-800 tabular-nums">
                {report.failedCount}
              </p>
            </div>
          </div>

          {report.errorLogs.length > 0 && (
            <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 p-4 text-xs text-rose-900">
              <div className="flex items-center gap-2 font-semibold">
                <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
                Rincian Baris Gagal ({report.errorLogs.length})
              </div>
              <ul className="mt-2 max-h-40 list-disc space-y-1 overflow-y-auto pl-5">
                {report.errorLogs.map((msg, idx) => (
                  <li key={`${idx}-${msg}`}>{msg}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
