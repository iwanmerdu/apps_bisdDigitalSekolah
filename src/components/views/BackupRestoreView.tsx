import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Database,
  Download,
  FileJson,
  Loader2,
  Lock,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Upload,
  X,
} from 'lucide-react';
import { getSupabaseClient } from '../../lib/supabase';
import { logActivity } from '../../lib/activityLogger';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';

/**
 * Urutan tabel relasional sesuai ketergantungan Foreign Key (parent -> child)
 */
const BACKUP_TABLES = [
  { key: 'schools', label: 'Profil Sekolah', restorable: true },
  { key: 'academic_years', label: 'Tahun Pelajaran', restorable: true },
  { key: 'teachers', label: 'Guru / PTK', restorable: true },
  { key: 'classes', label: 'Kelas / Rombel', restorable: true },
  { key: 'students', label: 'Data Induk Siswa', restorable: true },
  { key: 'student_families', label: 'Orang Tua & Wali', restorable: true },
  { key: 'student_education', label: 'Pendidikan Awal', restorable: true },
  { key: 'student_health', label: 'Kesehatan Siswa', restorable: true },
  { key: 'student_achievements', label: 'Prestasi Siswa', restorable: true },
  { key: 'student_enrollments', label: 'Riwayat Kelas', restorable: true },
  { key: 'student_promotions', label: 'Kenaikan Kelas', restorable: true },
  { key: 'student_transfers', label: 'Mutasi Siswa', restorable: true },
  { key: 'student_graduations', label: 'Kelulusan & Alumni', restorable: true },
  { key: 'student_documents', label: 'Metadata Dokumen', restorable: true },
  { key: 'student_notes', label: 'Catatan Siswa', restorable: true },
  { key: 'activity_logs', label: 'Log Aktivitas (Arsip)', restorable: false },
] as const;

type BackupTableKey = (typeof BACKUP_TABLES)[number]['key'];

interface BackupPayload {
  app: string;
  schema_version: string;
  exported_at: string;
  exported_by: string | null;
  school_name: string | null;
  tables: Partial<Record<BackupTableKey, Record<string, unknown>[]>>;
}

interface RestoreReport {
  totalRestored: number;
  failedTables: { table: string; error: string }[];
}

const CONFIRM_PHRASE = 'PULIHKAN DATA';

export function BackupRestoreView() {
  const { profile, school, refreshSchoolContext } = useAuth();
  const toast = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const isAdmin = profile?.role === 'administrator';

  const [currentCounts, setCurrentCounts] = useState<Record<string, number>>({});
  const [loadingCounts, setLoadingCounts] = useState(true);
  const [exporting, setExporting] = useState(false);

  // Restore state
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const [parsedBackup, setParsedBackup] = useState<BackupPayload | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);

  // Double confirmation modal
  const [confirmModalOpen, setConfirmModalOpen] = useState(false);
  const [confirmChecked, setConfirmChecked] = useState(false);
  const [confirmInput, setConfirmInput] = useState('');
  const [restoring, setRestoring] = useState(false);
  const [restoreProgress, setRestoreProgress] = useState(0);
  const [restoreStepLabel, setRestoreStepLabel] = useState('');
  const [restoreReport, setRestoreReport] = useState<RestoreReport | null>(null);

  const loadCurrentCounts = useCallback(async () => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      setLoadingCounts(false);
      return;
    }

    setLoadingCounts(true);
    try {
      const entries = await Promise.all(
        BACKUP_TABLES.map(async (t) => {
          const { count } = await supabase
            .from(t.key)
            .select('*', { count: 'exact', head: true });
          return [t.key, count ?? 0] as const;
        }),
      );
      setCurrentCounts(Object.fromEntries(entries));
    } finally {
      setLoadingCounts(false);
    }
  }, []);

  useEffect(() => {
    if (isAdmin) {
      void loadCurrentCounts();
    } else {
      setLoadingCounts(false);
    }
  }, [isAdmin, loadCurrentCounts]);

  const handleExportBackup = async () => {
    if (!isAdmin) return;
    const supabase = getSupabaseClient();
    if (!supabase) return;

    setExporting(true);
    try {
      const tablesData: Partial<Record<BackupTableKey, Record<string, unknown>[]>> = {};
      const counts: Record<string, number> = {};
      const readErrors: string[] = [];

      for (const t of BACKUP_TABLES) {
        const { data, error } = await supabase.from(t.key).select('*');
        if (error) {
          readErrors.push(`${t.label}: ${error.message}`);
          tablesData[t.key] = [];
          counts[t.key] = 0;
        } else {
          const rows = (data ?? []) as Record<string, unknown>[];
          tablesData[t.key] = rows;
          counts[t.key] = rows.length;
        }
      }

      if (readErrors.length > 0) {
        toast.error('Backup gagal sebagian', readErrors[0]);
        return;
      }

      const payload: BackupPayload = {
        app: 'BISD',
        schema_version: '1.0',
        exported_at: new Date().toISOString(),
        exported_by: profile?.email ?? null,
        school_name: school?.name ?? null,
        tables: tablesData,
      };

      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const fileName = `backup-bisd-${new Date().toISOString().slice(0, 10)}.json`;
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      const totalRows = Object.values(counts).reduce((acc, n) => acc + n, 0);
      await logActivity({
        action: 'EXPORT',
        entityType: 'backup',
        description: `Mengunduh arsip Backup JSON lengkap (${totalRows} total baris dari ${BACKUP_TABLES.length} tabel)`,
        metadata: { file_name: fileName, counts },
        profile,
      });

      toast.success('Backup JSON berhasil diunduh', `${fileName} berisi ${totalRows.toLocaleString('id-ID')} baris data.`);
    } finally {
      setExporting(false);
    }
  };

  const handleUploadBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setParseError(null);
    setParsedBackup(null);
    setRestoreReport(null);

    if (!file.name.toLowerCase().endsWith('.json')) {
      setParseError('Berkas backup wajib berformat .json.');
      return;
    }

    if (file.size > 30 * 1024 * 1024) {
      setParseError('Ukuran berkas backup melebihi batas maksimal 30 MB.');
      return;
    }

    try {
      const text = await file.text();
      const raw = JSON.parse(text) as unknown;

      if (!raw || typeof raw !== 'object') {
        setParseError('Struktur JSON tidak valid: objek root tidak ditemukan.');
        return;
      }

      const candidate = raw as Partial<BackupPayload>;
      if (candidate.app !== 'BISD' || !candidate.tables || typeof candidate.tables !== 'object') {
        setParseError(
          'Berkas ini bukan arsip Backup BISD yang sah (properti "app": "BISD" dan "tables" tidak ditemukan).',
        );
        return;
      }

      // Validate each recognized table is an array of plain objects
      let recognizedCount = 0;
      for (const t of BACKUP_TABLES) {
        const rows = candidate.tables[t.key];
        if (rows !== undefined) {
          if (!Array.isArray(rows)) {
            setParseError(`Struktur tabel "${t.key}" tidak valid (harus berupa array).`);
            return;
          }
          const invalidEntry = rows.find((item) => !item || typeof item !== 'object' || Array.isArray(item));
          if (invalidEntry) {
            setParseError(`Terdapat entri tidak valid di dalam tabel "${t.key}".`);
            return;
          }
          recognizedCount += 1;
        }
      }

      if (recognizedCount === 0) {
        setParseError('Berkas JSON tidak mengandung satu pun tabel relasional BISD.');
        return;
      }

      setUploadedFileName(file.name);
      setParsedBackup(candidate as BackupPayload);
      toast.info('Berkas backup tervalidasi', 'Periksa preview jumlah data per tabel sebelum pemulihan.');
    } catch {
      setParseError('Gagal membaca berkas JSON. Pastikan format JSON valid dan tidak rusak.');
    }
  };

  const handleExecuteRestore = async () => {
    if (!isAdmin || !parsedBackup) return;
    if (!confirmChecked || confirmInput.trim().toUpperCase() !== CONFIRM_PHRASE) {
      toast.warning(
        'Konfirmasi ganda belum lengkap',
        `Centang persetujuan dan ketik "${CONFIRM_PHRASE}" untuk melanjutkan.`,
      );
      return;
    }

    const supabase = getSupabaseClient();
    if (!supabase) return;

    setRestoring(true);
    setRestoreProgress(0);
    setRestoreReport(null);

    const restorableTables = BACKUP_TABLES.filter((t) => t.restorable);
    let totalRestored = 0;
    const failedTables: { table: string; error: string }[] = [];

    try {
      for (let i = 0; i < restorableTables.length; i++) {
        const tbl = restorableTables[i];
        const rows = parsedBackup.tables[tbl.key] ?? [];
        setRestoreStepLabel(`Memulihkan ${tbl.label} (${rows.length} baris)...`);
        setRestoreProgress(Math.round(((i + 1) / restorableTables.length) * 100));

        if (rows.length === 0) continue;

        // Upsert in chunks of 100 rows
        const chunkSize = 100;
        let tableFailed = false;
        for (let offset = 0; offset < rows.length; offset += chunkSize) {
          const chunk = rows.slice(offset, offset + chunkSize);
          const { error } = await supabase
            .from(tbl.key)
            .upsert(chunk, { onConflict: 'id' });
          if (error) {
            failedTables.push({ table: tbl.label, error: error.message });
            tableFailed = true;
            break;
          }
        }

        if (!tableFailed) {
          totalRestored += rows.length;
        }
      }

      setRestoreReport({ totalRestored, failedTables });

      await logActivity({
        action: 'IMPORT',
        entityType: 'backup',
        description: `Menjalankan Restore JSON dari ${uploadedFileName ?? 'berkas'}: ${totalRestored} baris dipulihkan${failedTables.length > 0 ? `, ${failedTables.length} tabel gagal` : ''}`,
        metadata: {
          file_name: uploadedFileName,
          total_restored: totalRestored,
          failed_tables: failedTables,
        },
        profile,
      });

      await refreshSchoolContext();
      await loadCurrentCounts();

      if (failedTables.length === 0) {
        toast.success(
          'Restore basis data selesai',
          `${totalRestored.toLocaleString('id-ID')} baris berhasil dipulihkan ke Supabase.`,
        );
      } else {
        toast.warning(
          'Restore selesai dengan sebagian galat',
          `${totalRestored} baris dipulihkan, ${failedTables.length} tabel mengalami galat.`,
        );
      }
    } finally {
      setRestoring(false);
    }
  };

  if (!isAdmin) {
    return (
      <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-950">
        <Lock className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
        <div>
          <p className="font-semibold">Akses Khusus Administrator</p>
          <p className="mt-1 text-xs leading-relaxed text-amber-900">
            Modul Backup & Restore Basis Data hanya dapat diakses oleh pengguna dengan peran{' '}
            <strong>Administrator</strong> untuk menjaga keamanan integritas data sekolah.
          </p>
        </div>
      </div>
    );
  }

  const totalDbRows = Object.values(currentCounts).reduce((a, b) => a + b, 0);
  const totalBackupRows = parsedBackup
    ? BACKUP_TABLES.reduce((acc, t) => acc + (parsedBackup.tables[t.key]?.length ?? 0), 0)
    : 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Administrasi Sistem · Khusus Administrator
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
            Backup & Restore Basis Data
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Unduh salinan lengkap seluruh tabel relasional ke format JSON dan pulihkan secara terverifikasi dengan konfirmasi ganda.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadCurrentCounts()}
          disabled={loadingCounts}
          className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 whitespace-nowrap hover:bg-slate-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loadingCounts ? 'animate-spin' : ''}`} />
          Hitung Ulang Tabel
        </button>
      </div>

      {/* Section 1: Export Backup JSON */}
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-col justify-between gap-4 border-b border-slate-100 pb-4 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#0F172A] text-white">
              <Database className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                1. Export Backup JSON Lengkap
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Total saat ini:{' '}
                <strong className="font-mono text-slate-900 tabular-nums">
                  {totalDbRows.toLocaleString('id-ID')}
                </strong>{' '}
                baris tersebar di {BACKUP_TABLES.length} tabel relasional.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleExportBackup()}
            disabled={exporting || loadingCounts}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#1E3A8A] px-5 text-xs font-semibold text-white whitespace-nowrap hover:bg-[#172D6B] disabled:opacity-60"
          >
            {exporting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Download className="h-4 w-4" />
            )}
            {exporting ? 'Menyusun Backup...' : 'Unduh Backup JSON'}
          </button>
        </div>

        <div className="mt-4 grid gap-2.5 sm:grid-cols-2 md:grid-cols-4">
          {BACKUP_TABLES.map((t) => (
            <div
              key={t.key}
              className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-2 text-xs"
            >
              <span className="truncate font-medium text-slate-700">{t.label}</span>
              <span className="font-mono font-bold text-slate-900 tabular-nums">
                {loadingCounts ? '…' : (currentCounts[t.key] ?? 0)}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Section 2: Restore JSON with Structure Validation & Preview */}
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex items-start gap-3 border-b border-slate-100 pb-4">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-800">
            <RotateCcw className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">
              2. Restore dari Berkas Backup JSON
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Unggah berkas <span className="font-mono">.json</span> hasil ekspor BISD. Sistem memvalidasi struktur, menampilkan preview jumlah data, dan meminta konfirmasi ganda sebelum pemulihan.
            </p>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={(e) => void handleUploadBackupFile(e)}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#0F172A] px-4 text-xs font-semibold text-white hover:bg-[#1E3A8A]"
          >
            <Upload className="h-4 w-4" />
            Pilih Berkas Backup JSON
          </button>

          {uploadedFileName && (
            <div className="flex items-center gap-2 text-xs text-slate-700">
              <FileJson className="h-4 w-4 text-[#1E3A8A]" />
              <span className="font-mono font-medium">{uploadedFileName}</span>
            </div>
          )}
        </div>

        {parseError && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-900"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
            <span>{parseError}</span>
          </div>
        )}

        {/* Validated Preview Table */}
        {parsedBackup && (
          <div className="mt-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50/50 p-4 text-xs text-slate-800">
              <div>
                <p className="font-semibold text-slate-900">
                  Struktur Backup Valid · Versi Skema {parsedBackup.schema_version}
                </p>
                <p className="mt-0.5 text-slate-600">
                  Sekolah: <strong>{parsedBackup.school_name || '—'}</strong> · Diekspor:{' '}
                  <span className="font-mono">{parsedBackup.exported_at}</span> · Total{' '}
                  <strong className="font-mono">{totalBackupRows.toLocaleString('id-ID')}</strong>{' '}
                  baris dalam arsip
                </p>
              </div>

              <button
                type="button"
                onClick={() => {
                  setConfirmChecked(false);
                  setConfirmInput('');
                  setRestoreReport(null);
                  setConfirmModalOpen(true);
                }}
                className="inline-flex h-10 items-center gap-2 rounded-lg bg-amber-700 px-4 text-xs font-semibold text-white hover:bg-amber-800"
              >
                <ShieldAlert className="h-4 w-4" />
                Lanjut ke Konfirmasi Restore
              </button>
            </div>

            <div className="overflow-hidden rounded-lg border border-slate-200">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                    <th className="px-4 py-2.5">Tabel Relasional</th>
                    <th className="px-4 py-2.5 text-right">Data Saat Ini di DB</th>
                    <th className="px-4 py-2.5 text-right">Data di Berkas Backup</th>
                    <th className="px-4 py-2.5">Mode Pemulihan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {BACKUP_TABLES.map((t) => {
                    const backupCount = parsedBackup.tables[t.key]?.length ?? 0;
                    return (
                      <tr key={t.key}>
                        <td className="px-4 py-2 font-medium text-slate-900">
                          {t.label}{' '}
                          <span className="font-mono text-[11px] text-slate-400">({t.key})</span>
                        </td>
                        <td className="px-4 py-2 text-right font-mono text-slate-600 tabular-nums">
                          {currentCounts[t.key] ?? 0}
                        </td>
                        <td className="px-4 py-2 text-right font-mono font-bold text-[#1E3A8A] tabular-nums">
                          {backupCount}
                        </td>
                        <td className="px-4 py-2 text-slate-600">
                          {t.restorable
                            ? 'Upsert berdasarkan ID (urutan FK)'
                            : 'Arsip audit (tidak ditimpa)'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Double Confirmation Restore Modal */}
      {confirmModalOpen && parsedBackup && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="restore-confirm-title"
        >
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <div className="flex items-center gap-2.5">
                <ShieldAlert className="h-5 w-5 text-amber-700" />
                <h2 id="restore-confirm-title" className="text-base font-bold text-slate-900">
                  Konfirmasi Ganda Pemulihan Basis Data
                </h2>
              </div>
              <button
                type="button"
                disabled={restoring}
                onClick={() => setConfirmModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 p-6 text-xs text-slate-700">
              <p className="leading-relaxed">
                Anda akan memulihkan data dari berkas{' '}
                <strong className="font-mono text-slate-900">{uploadedFileName}</strong> secara
                berurutan mengikuti relasi Foreign Key. Data dengan ID yang sama akan diperbarui
                sesuai arsip backup; akun autentikasi (<span className="font-mono">user_profiles</span>)
                dan jejak audit (<span className="font-mono">activity_logs</span>) tetap terlindungi.
              </p>

              {/* Confirmation 1: Checkbox */}
              <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-950">
                <input
                  type="checkbox"
                  disabled={restoring}
                  checked={confirmChecked}
                  onChange={(e) => setConfirmChecked(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-amber-400 text-[#1E3A8A]"
                />
                <span>
                  <strong>Konfirmasi 1:</strong> Saya sudah mengunduh backup kondisi terbaru saat
                  ini dan memahami dampak pemulihan data.
                </span>
              </label>

              {/* Confirmation 2: Exact Phrase */}
              <div>
                <label className="mb-1 block font-semibold text-slate-800">
                  Konfirmasi 2: Ketik <span className="font-mono text-rose-700">{CONFIRM_PHRASE}</span>{' '}
                  untuk mengaktifkan tombol Restore
                </label>
                <input
                  type="text"
                  disabled={restoring}
                  value={confirmInput}
                  onChange={(e) => setConfirmInput(e.target.value)}
                  placeholder={CONFIRM_PHRASE}
                  className="h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                />
              </div>

              {restoring && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-medium text-slate-700">
                    <span>{restoreStepLabel}</span>
                    <span className="font-mono font-bold tabular-nums">{restoreProgress}%</span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200">
                    <div
                      className="h-full bg-[#1E3A8A] transition-all duration-150"
                      style={{ width: `${restoreProgress}%` }}
                    />
                  </div>
                </div>
              )}

              {restoreReport && (
                <div
                  className={`rounded-lg border p-3.5 ${
                    restoreReport.failedTables.length === 0
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
                      : 'border-amber-200 bg-amber-50 text-amber-950'
                  }`}
                >
                  <div className="flex items-center gap-2 font-semibold">
                    <CheckCircle2 className="h-4 w-4" />
                    Selesai: {restoreReport.totalRestored.toLocaleString('id-ID')} baris dipulihkan.
                  </div>
                  {restoreReport.failedTables.length > 0 && (
                    <ul className="mt-2 list-disc space-y-1 pl-5">
                      {restoreReport.failedTables.map((f) => (
                        <li key={f.table}>
                          <strong>{f.table}:</strong> {f.error}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 bg-slate-50 px-6 py-4">
              <button
                type="button"
                disabled={restoring}
                onClick={() => setConfirmModalOpen(false)}
                className="h-9 rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                {restoreReport ? 'Tutup' : 'Batal'}
              </button>
              {!restoreReport && (
                <button
                  type="button"
                  disabled={
                    restoring ||
                    !confirmChecked ||
                    confirmInput.trim().toUpperCase() !== CONFIRM_PHRASE
                  }
                  onClick={() => void handleExecuteRestore()}
                  className="inline-flex h-9 items-center gap-2 rounded-lg bg-amber-700 px-4 text-xs font-semibold text-white hover:bg-amber-800 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {restoring && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Jalankan Restore Sekarang
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
