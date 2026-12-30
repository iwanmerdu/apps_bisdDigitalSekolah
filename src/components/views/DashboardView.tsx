import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  Database,
  DatabaseZap,
  FileCode2,
  Loader2,
  RefreshCw,
  X,
} from 'lucide-react';
import { getSupabaseClient } from '../../lib/supabase';
import { runDemoSeeder } from '../../lib/demoSeeder';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import {
  ROLE_LABELS,
  type ActivityLog,
  type MenuId,
  type StudentDashboardRow,
} from '../../types/database';

interface ClassDistributionDatum {
  name: string;
  lakiLaki: number;
  perempuan: number;
  total: number;
}

interface YearlyTrendDatum {
  tahun: string;
  masuk: number;
  lulus: number;
}

interface CompletenessDatum {
  kategori: string;
  persen: number;
  terisi: number;
  total: number;
}

interface DashboardViewProps {
  onSelectMenu: (menu: MenuId) => void;
  onOpenConfig: (tab?: 'connection' | 'sql') => void;
}

function formatDateTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function DashboardView({ onSelectMenu, onOpenConfig }: DashboardViewProps) {
  const { profile, school, activeAcademicYear, refreshSchoolContext } = useAuth();
  const toast = useToast();

  const [students, setStudents] = useState<StudentDashboardRow[]>([]);
  const [classDistribution, setClassDistribution] = useState<ClassDistributionDatum[]>([]);
  const [yearlyTrend, setYearlyTrend] = useState<YearlyTrendDatum[]>([]);
  const [familyStudentIds, setFamilyStudentIds] = useState<Set<string>>(new Set());
  const [healthStudentIds, setHealthStudentIds] = useState<Set<string>>(new Set());
  const [recentLogs, setRecentLogs] = useState<ActivityLog[]>([]);

  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [seedModalOpen, setSeedModalOpen] = useState(false);
  const [seeding, setSeeding] = useState(false);

  const isAdmin = profile?.role === 'administrator';

  const loadDashboardData = useCallback(async () => {
    const client = getSupabaseClient();
    if (!client) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setErrorMsg(null);

    try {
      const [
        studentsRes,
        classesRes,
        enrollmentsRes,
        graduationsRes,
        familiesRes,
        healthRes,
        logsRes,
      ] = await Promise.all([
        client
          .from('students')
          .select(
            'id, nis, nisn, nik, full_name, gender, birth_place, birth_date, religion, address, phone, photo_url, entry_date, registration_type, status',
          ),
        client
          .from('classes')
          .select('id, name, grade_level, academic_year_id')
          .eq('is_active', true)
          .order('grade_level', { ascending: true })
          .order('name', { ascending: true }),
        client
          .from('student_enrollments')
          .select('student_id, class_id, status')
          .eq('status', 'aktif'),
        client
          .from('student_graduations')
          .select('student_id, graduation_date, graduation_status')
          .eq('graduation_status', 'lulus'),
        client.from('student_families').select('student_id'),
        client.from('student_health').select('student_id'),
        client
          .from('activity_logs')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(10),
      ]);

      const firstErr =
        studentsRes.error ||
        classesRes.error ||
        enrollmentsRes.error ||
        graduationsRes.error ||
        logsRes.error;

      if (firstErr) {
        setErrorMsg(`Sebagian data belum dapat dimuat: ${firstErr.message}`);
      }

      const loadedStudents = (studentsRes.data as StudentDashboardRow[] | null) ?? [];
      const loadedClasses =
        (classesRes.data as Array<{
          id: string;
          name: string;
          grade_level: number;
          academic_year_id: string;
        }> | null) ?? [];
      const loadedEnrollments =
        (enrollmentsRes.data as Array<{
          student_id: string;
          class_id: string;
          status: string;
        }> | null) ?? [];
      const loadedGraduations =
        (graduationsRes.data as Array<{
          student_id: string;
          graduation_date: string;
          graduation_status: string;
        }> | null) ?? [];

      setStudents(loadedStudents);
      setFamilyStudentIds(
        new Set(((familiesRes.data as Array<{ student_id: string }> | null) ?? []).map((f) => f.student_id)),
      );
      setHealthStudentIds(
        new Set(((healthRes.data as Array<{ student_id: string }> | null) ?? []).map((h) => h.student_id)),
      );
      setRecentLogs((logsRes.data as ActivityLog[] | null) ?? []);

      // 1. Hitung distribusi siswa per kelas
      const studentGenderMap = new Map<string, 'L' | 'P'>(
        loadedStudents.map((s) => [s.id, s.gender]),
      );
      const classStatsMap = new Map<string, ClassDistributionDatum>();

      const filteredClasses = activeAcademicYear
        ? loadedClasses.filter((c) => c.academic_year_id === activeAcademicYear.id)
        : loadedClasses;

      const targetClasses = filteredClasses.length > 0 ? filteredClasses : loadedClasses;

      for (const cls of targetClasses) {
        classStatsMap.set(cls.id, {
          name: cls.name,
          lakiLaki: 0,
          perempuan: 0,
          total: 0,
        });
      }

      for (const enr of loadedEnrollments) {
        const entry = classStatsMap.get(enr.class_id);
        if (!entry) continue;
        const g = studentGenderMap.get(enr.student_id);
        if (g === 'L') entry.lakiLaki += 1;
        else if (g === 'P') entry.perempuan += 1;
        entry.total += 1;
      }

      setClassDistribution(Array.from(classStatsMap.values()));

      // 2. Hitung tren tahun masuk vs kelulusan
      const yearBuckets = new Map<string, { masuk: number; lulus: number }>();

      for (const s of loadedStudents) {
        if (s.entry_date && s.entry_date.length >= 4) {
          const yr = s.entry_date.slice(0, 4);
          const cur = yearBuckets.get(yr) ?? { masuk: 0, lulus: 0 };
          cur.masuk += 1;
          yearBuckets.set(yr, cur);
        }
      }

      for (const g of loadedGraduations) {
        if (g.graduation_date && g.graduation_date.length >= 4) {
          const yr = g.graduation_date.slice(0, 4);
          const cur = yearBuckets.get(yr) ?? { masuk: 0, lulus: 0 };
          cur.lulus += 1;
          yearBuckets.set(yr, cur);
        }
      }

      const sortedYears = Array.from(yearBuckets.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([tahun, val]) => ({ tahun, masuk: val.masuk, lulus: val.lulus }));

      setYearlyTrend(sortedYears);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal memuat data dashboard.',
      );
    } finally {
      setLoading(false);
    }
  }, [activeAcademicYear]);

  useEffect(() => {
    loadDashboardData();
  }, [loadDashboardData]);

  // 8 KPI Dinamis
  const kpis = useMemo(() => {
    const total = students.length;
    const aktif = students.filter((s) => s.status === 'aktif').length;
    const lakiLaki = students.filter((s) => s.gender === 'L').length;
    const perempuan = students.filter((s) => s.gender === 'P').length;
    const siswaBaru = students.filter((s) => s.registration_type === 'baru').length;
    const pindahan = students.filter((s) => s.registration_type === 'pindahan').length;
    const lulus = students.filter((s) => s.status === 'lulus').length;
    const keluar = students.filter(
      (s) => s.status === 'keluar' || s.status === 'mutasi_keluar' || s.status === 'pindah',
    ).length;

    return { total, aktif, lakiLaki, perempuan, siswaBaru, pindahan, lulus, keluar };
  }, [students]);

  const genderChartData = useMemo(
    () => [
      { name: 'Laki-laki', value: kpis.lakiLaki, color: '#1E3A8A' },
      { name: 'Perempuan', value: kpis.perempuan, color: '#0284C7' },
    ],
    [kpis.lakiLaki, kpis.perempuan],
  );

  // Persentase Kelengkapan Data Induk
  const completenessData = useMemo<CompletenessDatum[]>(() => {
    const total = students.length;
    if (total === 0) return [];

    const pct = (count: number) => Math.round((count / total) * 100);

    const nisnCount = students.filter((s) => Boolean(s.nisn && s.nisn.trim())).length;
    const nikCount = students.filter((s) => Boolean(s.nik && s.nik.trim())).length;
    const birthCount = students.filter(
      (s) => Boolean(s.birth_place && s.birth_date),
    ).length;
    const addressCount = students.filter((s) => Boolean(s.address && s.address.trim())).length;
    const phoneCount = students.filter((s) => Boolean(s.phone && s.phone.trim())).length;
    const familyCount = students.filter((s) => familyStudentIds.has(s.id)).length;
    const healthCount = students.filter((s) => healthStudentIds.has(s.id)).length;

    return [
      { kategori: 'NISN', persen: pct(nisnCount), terisi: nisnCount, total },
      { kategori: 'NIK', persen: pct(nikCount), terisi: nikCount, total },
      { kategori: 'Tempat & Tgl Lahir', persen: pct(birthCount), terisi: birthCount, total },
      { kategori: 'Alamat Domisili', persen: pct(addressCount), terisi: addressCount, total },
      { kategori: 'Kontak / HP', persen: pct(phoneCount), terisi: phoneCount, total },
      { kategori: 'Data Orang Tua', persen: pct(familyCount), terisi: familyCount, total },
      { kategori: 'Data Kesehatan', persen: pct(healthCount), terisi: healthCount, total },
    ];
  }, [students, familyStudentIds, healthStudentIds]);

  const averageCompleteness = useMemo(() => {
    if (completenessData.length === 0) return 0;
    const sum = completenessData.reduce((acc, item) => acc + item.persen, 0);
    return Math.round(sum / completenessData.length);
  }, [completenessData]);

  const handleRunSeeder = async () => {
    if (!profile || !isAdmin) return;
    setSeeding(true);
    const res = await runDemoSeeder(profile);
    setSeeding(false);
    setSeedModalOpen(false);

    if (res.ok) {
      toast.success('Seeder Data Demo Selesai', res.message);
      await refreshSchoolContext();
      await loadDashboardData();
    } else {
      toast.error('Gagal Menjalankan Seeder', res.message);
    }
  };

  if (!profile) return null;

  const kpiCards = [
    { label: 'Total Siswa', value: kpis.total, note: 'Seluruh entri data induk' },
    { label: 'Siswa Aktif', value: kpis.aktif, note: 'Status aktif bersekolah' },
    {
      label: 'Laki-laki',
      value: kpis.lakiLaki,
      note: kpis.total > 0 ? `${Math.round((kpis.lakiLaki / kpis.total) * 100)}% dari total` : '0% dari total',
    },
    {
      label: 'Perempuan',
      value: kpis.perempuan,
      note: kpis.total > 0 ? `${Math.round((kpis.perempuan / kpis.total) * 100)}% dari total` : '0% dari total',
    },
    { label: 'Siswa Baru', value: kpis.siswaBaru, note: 'Jenis pendaftaran baru' },
    { label: 'Pindahan', value: kpis.pindahan, note: 'Siswa mutasi masuk' },
    { label: 'Lulus / Alumni', value: kpis.lulus, note: 'Telah menyelesaikan studi' },
    { label: 'Keluar / Mutasi', value: kpis.keluar, note: 'Mutasi keluar & berhenti' },
  ];

  return (
    <div className="space-y-7">
      {/* Header Halaman */}
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-medium text-slate-500">
            {school ? `${school.name} (${school.level} ${school.status})` : 'Dashboard Eksekutif'}
            <span className="mx-1.5">·</span>
            <span>{ROLE_LABELS[profile.role]}</span>
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            Dashboard Buku Induk Siswa
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Statistik kesiswaan, distribusi rombel, kelengkapan data induk, dan rekam aktivitas terbaru secara langsung dari Supabase.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={loadDashboardData}
            disabled={loading}
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-800 whitespace-nowrap hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Segarkan
          </button>

          {isAdmin && (
            <button
              type="button"
              onClick={() => setSeedModalOpen(true)}
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#1E3A8A] px-4 text-xs font-semibold text-white whitespace-nowrap transition-colors hover:bg-[#172D6B]"
            >
              <DatabaseZap className="h-3.5 w-3.5" />
              Isi Data Demo (Seeder)
            </button>
          )}
        </div>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-xs leading-relaxed text-amber-900"
        >
          {errorMsg}
        </div>
      )}

      {/* 8 KPI Cards (Grid 4x2 Desktop) */}
      <section aria-label="Indikator Utama Kesiswaan">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {kpiCards.map((card) => (
            <div
              key={card.label}
              className="rounded-xl border border-slate-200 bg-white p-5"
            >
              <p className="text-xs font-semibold text-slate-600">{card.label}</p>
              {loading ? (
                <div className="mt-3 h-9 w-20 animate-pulse rounded bg-slate-100" />
              ) : (
                <p className="mt-2.5 font-mono text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
                  {card.value.toLocaleString('id-ID')}
                </p>
              )}
              <p className="mt-1.5 text-xs text-slate-500 tabular-nums">{card.note}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Baris Grafik 1: Distribusi Siswa per Kelas (8 col) & Perbandingan Jenis Kelamin (4 col) */}
      <div className="grid gap-6 lg:grid-cols-12">
        <section className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-8">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Distribusi Siswa Aktif per Kelas
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                {activeAcademicYear
                  ? `Rombongan belajar TP ${activeAcademicYear.name} Semester ${activeAcademicYear.semester}`
                  : 'Seluruh kelas aktif berdasarkan penempatan siswa'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onSelectMenu('kelas-rombel')}
              className="text-xs font-semibold text-[#1E3A8A] hover:underline"
            >
              Kelola Kelas
            </button>
          </div>

          <div className="mt-5 h-72 w-full">
            {loading ? (
              <div className="h-full w-full animate-pulse rounded-lg bg-slate-50" />
            ) : classDistribution.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50/50 px-6 text-center">
                <p className="text-sm font-semibold text-slate-800">Belum Ada Distribusi Kelas</p>
                <p className="mt-1 max-w-sm text-xs text-slate-500">
                  Tambahkan data kelas atau klik <strong>Isi Data Demo (Seeder)</strong> untuk melihat grafik distribusi siswa per rombel.
                </p>
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={classDistribution} margin={{ top: 8, right: 12, left: -12, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis
                    dataKey="name"
                    tick={{ fill: '#475569', fontSize: 12 }}
                    axisLine={{ stroke: '#CBD5E1' }}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fill: '#475569', fontSize: 12 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      borderColor: '#CBD5E1',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                  <Bar
                    dataKey="lakiLaki"
                    name="Laki-laki"
                    fill="#1E3A8A"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={36}
                  />
                  <Bar
                    dataKey="perempuan"
                    name="Perempuan"
                    fill="#0284C7"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={36}
                  />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </section>

        <section className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-6 lg:col-span-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Perbandingan Jenis Kelamin
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Proporsi peserta didik Laki-laki vs Perempuan
            </p>
          </div>

          <div className="my-4 h-56 w-full">
            {loading ? (
              <div className="h-full w-full animate-pulse rounded-lg bg-slate-50" />
            ) : kpis.total === 0 ? (
              <div className="flex h-full items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50/50 text-xs text-slate-500">
                Belum ada data siswa
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={genderChartData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={54}
                    outerRadius={84}
                    paddingAngle={3}
                  >
                    {genderChartData.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    formatter={(val: unknown) => [`${String(val)} siswa`, 'Jumlah']}
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      borderColor: '#CBD5E1',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>

          <div className="divide-y divide-slate-100 border-t border-slate-100 pt-2 text-xs">
            {genderChartData.map((g) => {
              const pct = kpis.total > 0 ? Math.round((g.value / kpis.total) * 100) : 0;
              return (
                <div key={g.name} className="flex items-center justify-between py-2">
                  <span className="flex items-center gap-2 font-medium text-slate-700">
                    <span
                      className="inline-block h-2.5 w-2.5 rounded-xs"
                      style={{ backgroundColor: g.color }}
                      aria-hidden="true"
                    />
                    {g.name}
                  </span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {g.value.toLocaleString('id-ID')} ({pct}%)
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Baris Grafik 2: Tren Tahun Masuk vs Kelulusan (6 col) & Kelengkapan Data Induk (6 col) */}
      <div className="grid gap-6 lg:grid-cols-12">
        <section className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-6">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Tren Tahun Masuk vs Kelulusan
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Perbandingan jumlah siswa masuk per tahun dengan jumlah lulusan tercatat
            </p>
          </div>

          <div className="mt-5 h-68 w-full">
            {loading ? (
              <div className="h-full w-full animate-pulse rounded-lg bg-slate-50" />
            ) : yearlyTrend.length === 0 ? (
              <div className="flex h-full items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50/50 text-xs text-slate-500">
                Belum ada data riwayat tahun masuk & kelulusan
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={yearlyTrend} margin={{ top: 8, right: 16, left: -12, bottom: 4 }}>
                  <defs>
                    <linearGradient id="bisdMasukFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#1E3A8A" stopOpacity={0.22} />
                      <stop offset="95%" stopColor="#1E3A8A" stopOpacity={0.02} />
                    </linearGradient>
                    <linearGradient id="bisdLulusFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#16A34A" stopOpacity={0.22} />
                      <stop offset="95%" stopColor="#16A34A" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis
                    dataKey="tahun"
                    tick={{ fill: '#475569', fontSize: 12 }}
                    axisLine={{ stroke: '#CBD5E1' }}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fill: '#475569', fontSize: 12 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      borderColor: '#CBD5E1',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                  <Area
                    type="monotone"
                    dataKey="masuk"
                    name="Siswa Masuk"
                    stroke="#1E3A8A"
                    strokeWidth={2}
                    fill="url(#bisdMasukFill)"
                  />
                  <Area
                    type="monotone"
                    dataKey="lulus"
                    name="Lulusan"
                    stroke="#16A34A"
                    strokeWidth={2}
                    fill="url(#bisdLulusFill)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-6">
          <div className="flex items-baseline justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Kelengkapan Data Induk Siswa
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Persentase keterisian kolom penting pada data induk, keluarga, dan kesehatan
              </p>
            </div>
            {completenessData.length > 0 && (
              <span className="font-mono text-sm font-bold text-[#1E3A8A] tabular-nums">
                Rata-rata {averageCompleteness}%
              </span>
            )}
          </div>

          <div className="mt-5 h-68 w-full">
            {loading ? (
              <div className="h-full w-full animate-pulse rounded-lg bg-slate-50" />
            ) : completenessData.length === 0 ? (
              <div className="flex h-full items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50/50 text-xs text-slate-500">
                Belum ada data siswa untuk dihitung kelengkapannya
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={completenessData}
                  layout="vertical"
                  margin={{ top: 4, right: 24, left: 16, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                  <XAxis
                    type="number"
                    domain={[0, 100]}
                    unit="%"
                    tick={{ fill: '#475569', fontSize: 11 }}
                    axisLine={{ stroke: '#CBD5E1' }}
                    tickLine={false}
                  />
                  <YAxis
                    type="category"
                    dataKey="kategori"
                    width={120}
                    tick={{ fill: '#334155', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    formatter={(value: unknown, _name: unknown, item: { payload?: CompletenessDatum }) => [
                      `${String(value)}% (${item?.payload?.terisi ?? 0}/${item?.payload?.total ?? 0} siswa)`,
                      'Kelengkapan',
                    ]}
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      borderColor: '#CBD5E1',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="persen" name="Kelengkapan" fill="#1E3A8A" radius={[0, 4, 4, 0]} barSize={16}>
                    {completenessData.map((entry) => (
                      <Cell
                        key={entry.kategori}
                        fill={
                          entry.persen >= 85
                            ? '#1E3A8A'
                            : entry.persen >= 65
                              ? '#2563EB'
                              : '#D97706'
                        }
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </section>
      </div>

      {/* Panel Aktivitas Terbaru (10 Log Terakhir) */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <Activity className="h-4 w-4 text-[#1E3A8A]" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Aktivitas Terbaru (10 Log Terakhir)
              </h2>
              <p className="text-xs text-slate-500">
                Rekam jejak langsung dari tabel <span className="font-mono">activity_logs</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => onOpenConfig('sql')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
            >
              <FileCode2 className="h-3.5 w-3.5" />
              Skrip SQL
            </button>
            <button
              type="button"
              onClick={() => onOpenConfig('connection')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
            >
              <Database className="h-3.5 w-3.5" />
              Supabase
            </button>
            <button
              type="button"
              onClick={() => onSelectMenu('log-aktivitas')}
              className="text-xs font-semibold text-[#1E3A8A] hover:underline"
            >
              Buka Log Aktivitas
            </button>
          </div>
        </div>

        {loading ? (
          <div className="divide-y divide-slate-100 px-6 py-2">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="flex items-center justify-between gap-4 py-3">
                <div className="h-4 w-2/3 animate-pulse rounded bg-slate-100" />
                <div className="h-4 w-28 animate-pulse rounded bg-slate-100" />
              </div>
            ))}
          </div>
        ) : recentLogs.length === 0 ? (
          <div className="px-6 py-12 text-center text-xs text-slate-500">
            Belum ada aktivitas tercatat.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <th className="px-6 py-3 font-semibold">Waktu</th>
                  <th className="px-4 py-3 font-semibold">Aksi</th>
                  <th className="px-4 py-3 font-semibold">Entitas</th>
                  <th className="px-4 py-3 font-semibold">Pengguna</th>
                  <th className="px-6 py-3 font-semibold">Keterangan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {recentLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/80">
                    <td className="px-6 py-3 font-mono text-[11px] whitespace-nowrap text-slate-500 tabular-nums">
                      {formatDateTime(log.created_at)}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] font-semibold whitespace-nowrap text-[#1E3A8A]">
                      {log.action}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] whitespace-nowrap text-slate-600">
                      {log.entity_type}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-slate-700">
                      {log.user_email ?? 'Sistem'}
                    </td>
                    <td className="px-6 py-3 text-slate-700">{log.description}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Modal Konfirmasi Seeder Data Demo (Khusus Administrator) */}
      {seedModalOpen && isAdmin && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="seeder-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-md overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 bg-[#0F172A] px-6 py-4 text-white">
              <h2 id="seeder-modal-title" className="text-base font-semibold">
                Isi Data Demo (Seeder)
              </h2>
              <button
                type="button"
                onClick={() => !seeding && setSeedModalOpen(false)}
                aria-label="Tutup dialog seeder"
                className="flex h-8 w-8 items-center justify-center rounded-md text-slate-300 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 p-6 text-xs leading-relaxed text-slate-600">
              <p className="text-sm font-medium text-slate-900">
                Tambahkan paket data contoh awal langsung ke database Supabase Anda?
              </p>
              <ul className="list-disc space-y-1.5 pl-4">
                <li>1 Profil Sekolah (jika belum ada) dan 3 Tahun Pelajaran (2023/2024–2025/2026)</li>
                <li>8 Data Guru & PTK aktif serta 6 Kelas/Rombel (VII-A sampai IX-B)</li>
                <li>36 Data Induk Siswa lintas angkatan (Aktif, Baru, Pindahan, Lulus, Keluar)</li>
                <li>Penempatan kelas, data keluarga, kesehatan, dan data kelulusan alumni</li>
              </ul>
              <p className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-[11px] text-slate-600">
                Seeder bersifat idempoten: data yang sudah ada tidak akan dihapus dan duplikasi NIS otomatis dilewati.
              </p>

              <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 pt-4">
                <button
                  type="button"
                  disabled={seeding}
                  onClick={() => setSeedModalOpen(false)}
                  className="inline-flex h-10 items-center rounded-lg border border-slate-300 px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={seeding}
                  onClick={handleRunSeeder}
                  className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#1E3A8A] px-5 text-xs font-semibold text-white hover:bg-[#172D6B] disabled:opacity-60"
                >
                  {seeding ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Mengisi Data Demo...
                    </>
                  ) : (
                    <>
                      <DatabaseZap className="h-4 w-4" />
                      Jalankan Seeder
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
