import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  FileText,
  FilterX,
  RefreshCw,
  Search,
} from 'lucide-react';
import { getSupabaseClient } from '../../lib/supabase';
import { logActivity } from '../../lib/activityLogger';
import { exportRowsToCsv } from '../../lib/exportHelper';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { ROLE_LABELS, type ActivityLog, type UserRole } from '../../types/database';

const ACTION_FILTERS = [
  'ALL',
  'LOGIN',
  'LOGOUT',
  'CREATE',
  'UPDATE',
  'DELETE',
  'IMPORT',
  'EXPORT',
  'PRINT',
  'CONFIG',
] as const;

const MODULE_LABELS: Record<string, string> = {
  auth: 'Autentikasi',
  schools: 'Pengaturan Sekolah',
  user_profiles: 'Manajemen Pengguna',
  academic_years: 'Tahun Pelajaran',
  teachers: 'Guru / PTK',
  classes: 'Kelas / Rombel',
  students: 'Data Induk Siswa',
  student_families: 'Orang Tua / Wali',
  student_achievements: 'Prestasi Siswa',
  student_notes: 'Catatan Siswa',
  student_documents: 'Dokumen Siswa',
  student_enrollments: 'Riwayat Pendidikan',
  student_promotions: 'Kenaikan Kelas',
  student_transfers: 'Mutasi Siswa',
  student_graduations: 'Kelulusan & Alumni',
  reports: 'Laporan',
  backup: 'Backup & Restore',
  activity_logs: 'Log Aktivitas',
};

function formatTimestamp(iso: string): string {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function ActivityLogsView() {
  const { profile } = useAuth();
  const toast = useToast();

  const [logs, setLogs] = useState<ActivityLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Filters: keyword, user, module, action, date range
  const [search, setSearch] = useState('');
  const [userFilter, setUserFilter] = useState('ALL');
  const [moduleFilter, setModuleFilter] = useState('ALL');
  const [actionFilter, setActionFilter] = useState<(typeof ACTION_FILTERS)[number]>('ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [creatingTest, setCreatingTest] = useState(false);

  const fetchLogs = useCallback(async () => {
    const client = getSupabaseClient();
    if (!client) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setErrorMsg(null);

    try {
      let query = client
        .from('activity_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(500);

      if (dateFrom) {
        query = query.gte('created_at', `${dateFrom}T00:00:00.000Z`);
      }
      if (dateTo) {
        query = query.lte('created_at', `${dateTo}T23:59:59.999Z`);
      }

      const { data, error } = await query;

      if (error) {
        setErrorMsg(`Gagal mengambil log aktivitas: ${error.message}`);
        setLogs([]);
      } else {
        setLogs((data as ActivityLog[] | null) ?? []);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Terjadi kesalahan saat memuat log.');
    } finally {
      setLoading(false);
    }
  }, [dateFrom, dateTo]);

  useEffect(() => {
    void fetchLogs();
  }, [fetchLogs]);

  const userOptions = useMemo(() => {
    const emails = new Set<string>();
    for (const row of logs) {
      if (row.user_email) emails.add(row.user_email);
    }
    return Array.from(emails).sort((a, b) => a.localeCompare(b));
  }, [logs]);

  const moduleOptions = useMemo(() => {
    const mods = new Set<string>();
    for (const row of logs) {
      if (row.entity_type) mods.add(row.entity_type);
    }
    return Array.from(mods).sort((a, b) => a.localeCompare(b));
  }, [logs]);

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((item) => {
      if (actionFilter !== 'ALL' && item.action !== actionFilter) return false;
      if (userFilter !== 'ALL' && (item.user_email ?? '') !== userFilter) return false;
      if (moduleFilter !== 'ALL' && item.entity_type !== moduleFilter) return false;
      if (!q) return true;
      return (
        (item.user_email ?? '').toLowerCase().includes(q) ||
        item.action.toLowerCase().includes(q) ||
        item.entity_type.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q)
      );
    });
  }, [logs, search, actionFilter, userFilter, moduleFilter]);

  const hasFilters =
    search.trim() !== '' ||
    userFilter !== 'ALL' ||
    moduleFilter !== 'ALL' ||
    actionFilter !== 'ALL' ||
    dateFrom !== '' ||
    dateTo !== '';

  const resetFilters = () => {
    setSearch('');
    setUserFilter('ALL');
    setModuleFilter('ALL');
    setActionFilter('ALL');
    setDateFrom('');
    setDateTo('');
  };

  const handleExportCsv = () => {
    if (filteredLogs.length === 0) {
      toast.info('Tidak ada log', 'Tidak ada baris log untuk diekspor.');
      return;
    }
    const rows = filteredLogs.map((l, i) => ({
      No: i + 1,
      Waktu: formatTimestamp(l.created_at),
      Pengguna: l.user_email ?? 'Sistem',
      Role: l.user_role ?? '',
      Aksi: l.action,
      Modul: MODULE_LABELS[l.entity_type] ?? l.entity_type,
      Keterangan: l.description,
    }));
    const fileName = `log-aktivitas-${new Date().toISOString().slice(0, 10)}.csv`;
    exportRowsToCsv(fileName, rows);
    toast.success('Log Aktivitas diekspor', `${fileName} berhasil diunduh.`);
  };

  const handleCreateTestLog = async () => {
    if (!profile) return;
    setCreatingTest(true);
    const res = await logActivity({
      action: 'CONFIG',
      entityType: 'activity_logs',
      description: `Pengujian pencatatan audit trail oleh ${profile.full_name} (${ROLE_LABELS[profile.role]}).`,
      metadata: { module: 'log-aktivitas', testedAt: new Date().toISOString() },
      profile,
    });
    setCreatingTest(false);

    if (res.ok) {
      toast.success('Entri Log Tersimpan', 'Log pengujian berhasil dicatat ke database.');
      await fetchLogs();
    } else {
      toast.error('Gagal Menyimpan Log', res.error);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Administrasi Sistem · Audit Trail Append-Only
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
            Log Aktivitas
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Riwayat jejak audit operasional sistem dengan filter pengguna, modul, aksi, dan rentang tanggal.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={loading || filteredLogs.length === 0}
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-800 whitespace-nowrap hover:bg-slate-50 disabled:opacity-50"
          >
            <FileText className="h-3.5 w-3.5 text-slate-600" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => void fetchLogs()}
            disabled={loading}
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-800 whitespace-nowrap hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Segarkan
          </button>
          <button
            type="button"
            onClick={() => void handleCreateTestLog()}
            disabled={creatingTest}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#1E3A8A] px-4 text-xs font-semibold text-white whitespace-nowrap hover:bg-[#172D6B] disabled:opacity-60"
          >
            <Activity className="h-3.5 w-3.5" />
            {creatingTest ? 'Mencatat...' : 'Catat Log Uji'}
          </button>
        </div>
      </div>

      {/* Multi-Criteria Filter Panel */}
      <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="grid gap-3 md:grid-cols-12">
          <div className="md:col-span-4">
            <label className="mb-1 block text-xs font-medium text-slate-600">
              Kata Kunci (Email / Keterangan)
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari aktivitas..."
                className="h-10 w-full rounded-lg border border-slate-300 bg-white pr-3 pl-9 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#1E3A8A] focus:outline-none"
              />
            </div>
          </div>

          <div className="md:col-span-2">
            <label className="mb-1 block text-xs font-medium text-slate-600">Pengguna</label>
            <select
              value={userFilter}
              onChange={(e) => setUserFilter(e.target.value)}
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
            >
              <option value="ALL">Semua Pengguna</option>
              {userOptions.map((email) => (
                <option key={email} value={email}>
                  {email}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <label className="mb-1 block text-xs font-medium text-slate-600">Modul</label>
            <select
              value={moduleFilter}
              onChange={(e) => setModuleFilter(e.target.value)}
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
            >
              <option value="ALL">Semua Modul</option>
              {moduleOptions.map((mod) => (
                <option key={mod} value={mod}>
                  {MODULE_LABELS[mod] ?? mod}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <label className="mb-1 block text-xs font-medium text-slate-600">Dari Tanggal</label>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
            />
          </div>

          <div className="md:col-span-2">
            <label className="mb-1 block text-xs font-medium text-slate-600">Sampai Tanggal</label>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
            {ACTION_FILTERS.map((act) => (
              <button
                key={act}
                type="button"
                onClick={() => setActionFilter(act)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                  actionFilter === act
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {act === 'ALL' ? 'Semua Aksi' : act}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-3 text-xs text-slate-500">
            <span>
              <strong className="font-mono text-slate-900 tabular-nums">
                {filteredLogs.length}
              </strong>{' '}
              entri ditampilkan
            </span>
            {hasFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex items-center gap-1 font-semibold text-[#1E3A8A] hover:underline"
              >
                <FilterX className="h-3.5 w-3.5" />
                Reset
              </button>
            )}
          </div>
        </div>
      </div>

      {errorMsg && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-xs text-red-900">
          {errorMsg}
        </div>
      )}

      {/* Tabel Data */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {loading ? (
          <div className="divide-y divide-slate-100 p-6">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="flex items-center justify-between gap-4 py-3">
                <div className="h-4 w-36 animate-pulse rounded bg-slate-100" />
                <div className="h-4 w-1/2 animate-pulse rounded bg-slate-100" />
                <div className="h-4 w-24 animate-pulse rounded bg-slate-100" />
              </div>
            ))}
          </div>
        ) : filteredLogs.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-sm font-semibold text-slate-900">Tidak Ada Log yang Cocok</p>
            <p className="mt-1 text-xs text-slate-500">
              Ubah filter pengguna, modul, atau rentang tanggal untuk melihat riwayat aktivitas lainnya.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[880px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <th className="px-5 py-3 font-semibold">Waktu</th>
                  <th className="px-4 py-3 font-semibold">Pengguna</th>
                  <th className="px-4 py-3 font-semibold">Role</th>
                  <th className="px-4 py-3 font-semibold">Aksi</th>
                  <th className="px-4 py-3 font-semibold">Modul</th>
                  <th className="px-5 py-3 font-semibold">Keterangan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredLogs.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/80">
                    <td className="px-5 py-3 font-mono text-[11px] whitespace-nowrap text-slate-500 tabular-nums">
                      {formatTimestamp(row.created_at)}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap font-medium text-slate-900">
                      {row.user_email ?? 'Sistem'}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-slate-600">
                      {row.user_role && row.user_role in ROLE_LABELS
                        ? ROLE_LABELS[row.user_role as UserRole]
                        : row.user_role ?? '—'}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] font-semibold whitespace-nowrap text-[#1E3A8A]">
                      {row.action}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-slate-700">
                      {MODULE_LABELS[row.entity_type] ?? row.entity_type}
                    </td>
                    <td className="px-5 py-3 leading-relaxed text-slate-700">{row.description}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
