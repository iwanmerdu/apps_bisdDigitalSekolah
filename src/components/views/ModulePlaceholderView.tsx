import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Database,
  FileCode2,
  Loader2,
  Lock,
  Printer,
  ShieldCheck,
  X,
} from 'lucide-react';
import { getSupabaseClient } from '../../lib/supabase';
import { logActivity } from '../../lib/activityLogger';
import { resolveStudentPhotoUrl } from '../../lib/storageHelper';
import { useAuth } from '../../contexts/AuthContext';
import type { NavItemConfig } from '../../config/navigation';
import {
  ROLE_LABELS,
  STUDENT_STATUS_LABELS,
  type MenuId,
  type Student,
  type StudentFamily,
  type UserRole,
} from '../../types/database';

interface ModulePlaceholderViewProps {
  item: NavItemConfig;
  userRole: UserRole;
  onSelectMenu: (menu: MenuId) => void;
  onOpenConfig: (tab?: 'connection' | 'sql') => void;
  selectedStudentId?: string | null;
  onClearSelectedStudent?: () => void;
}

const ALL_ROLES: UserRole[] = ['administrator', 'operator', 'kepala_sekolah', 'viewer'];

export function ModulePlaceholderView({
  item,
  userRole,
  onSelectMenu,
  onOpenConfig,
  selectedStudentId,
  onClearSelectedStudent,
}: ModulePlaceholderViewProps) {
  const { profile, school } = useAuth();
  const hasAccess = item.allowedRoles.includes(userRole);

  const [printStudent, setPrintStudent] = useState<Student | null>(null);
  const [printFamilies, setPrintFamilies] = useState<StudentFamily[]>([]);
  const [printPhotoUrl, setPrintPhotoUrl] = useState<string | null>(null);
  const [loadingPrint, setLoadingPrint] = useState(false);

  useEffect(() => {
    let cancelled = false;
    if (item.id !== 'cetak-buku-induk' || !selectedStudentId) {
      setPrintStudent(null);
      setPrintFamilies([]);
      setPrintPhotoUrl(null);
      return;
    }

    const loadPrintPreview = async () => {
      const supabase = getSupabaseClient();
      if (!supabase) return;
      setLoadingPrint(true);
      try {
        const [{ data: studentRow }, { data: familyRows }] = await Promise.all([
          supabase.from('students').select('*').eq('id', selectedStudentId).maybeSingle(),
          supabase
            .from('student_families')
            .select('*')
            .eq('student_id', selectedStudentId)
            .order('relation_type', { ascending: true }),
        ]);

        if (cancelled) return;
        const st = (studentRow as Student | null) ?? null;
        setPrintStudent(st);
        setPrintFamilies((familyRows ?? []) as StudentFamily[]);

        if (st?.photo_url) {
          const signed = await resolveStudentPhotoUrl(st.photo_url);
          if (!cancelled) setPrintPhotoUrl(signed);
        } else {
          setPrintPhotoUrl(null);
        }
      } finally {
        if (!cancelled) setLoadingPrint(false);
      }
    };

    void loadPrintPreview();
    return () => {
      cancelled = true;
    };
  }, [item.id, selectedStudentId]);

  const handleQuickPrint = async () => {
    if (printStudent) {
      await logActivity({
        action: 'PRINT',
        entityType: 'students',
        entityId: printStudent.id,
        description: `Mencetak ringkasan Buku Induk siswa ${printStudent.full_name} (NIS ${printStudent.nis})`,
        metadata: {
          nis: printStudent.nis,
          format: school?.default_print_format ?? 'F4',
        },
        profile,
      });
    }
    window.print();
  };

  return (
    <div className="space-y-6">
      {/* Header Modul */}
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-end print:hidden">
        <div>
          <p className="text-xs font-medium text-slate-500">
            {item.section} · Terjadwal di Tahap {item.phase}
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
            {item.label}
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-600">
            {item.description}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => onSelectMenu('dashboard')}
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-800 whitespace-nowrap hover:bg-slate-50"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Kembali ke Dashboard
          </button>
          <button
            type="button"
            onClick={() => onOpenConfig('sql')}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#1E3A8A] px-4 text-xs font-semibold text-white whitespace-nowrap hover:bg-[#172D6B]"
          >
            <FileCode2 className="h-3.5 w-3.5" />
            Lihat Skema Tabel
          </button>
        </div>
      </div>

      {/* Pintasan Pratinjau Cetak Buku Induk (dari tombol Cetak Data Induk Siswa) */}
      {item.id === 'cetak-buku-induk' && selectedStudentId && (
        <div className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4 print:hidden">
            <div>
              <p className="text-xs font-medium text-[#1E3A8A]">
                Pintasan Cetak Buku Induk · Format Default {school?.default_print_format ?? 'F4'}
              </p>
              <h2 className="mt-0.5 text-base font-bold text-slate-900">
                Pratinjau Lembar Identitas Siswa Terpilih
              </h2>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleQuickPrint()}
                disabled={loadingPrint || !printStudent}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#1E3A8A] px-4 text-xs font-semibold text-white hover:bg-[#172D6B] disabled:opacity-50"
              >
                <Printer className="h-3.5 w-3.5" />
                Cetak Lembar Ini
              </button>
              <button
                type="button"
                onClick={() => onSelectMenu('data-induk-siswa')}
                className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Kembali ke Data Induk
              </button>
              {onClearSelectedStudent && (
                <button
                  type="button"
                  onClick={onClearSelectedStudent}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50"
                  aria-label="Tutup pratinjau cetak"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>

          {loadingPrint ? (
            <div className="flex items-center justify-center gap-2 py-12 text-sm text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin text-[#1E3A8A]" />
              Memuat lembar Buku Induk siswa...
            </div>
          ) : printStudent ? (
            <div className="mt-5 space-y-5">
              {/* Kop Ringkas */}
              <div className="border-b-2 border-slate-900 pb-4 text-center">
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                  Lembar Buku Induk Peserta Didik
                </p>
                <h3 className="mt-1 text-lg font-bold uppercase text-slate-900">
                  {school?.name || 'Satuan Pendidikan'}
                </h3>
                <p className="mt-0.5 text-xs text-slate-600">
                  NPSN: {school?.npsn || '—'} · {school?.address || 'Alamat belum diatur'}
                </p>
              </div>

              {/* Biodata + Pas Foto */}
              <div className="grid gap-6 md:grid-cols-12">
                <div className="md:col-span-9">
                  <dl className="grid grid-cols-1 gap-x-6 gap-y-2.5 text-xs sm:grid-cols-2">
                    <div>
                      <dt className="text-slate-500">NIS / NISN</dt>
                      <dd className="font-mono font-semibold text-slate-900">
                        {printStudent.nis} / {printStudent.nisn || '—'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Status Peserta Didik</dt>
                      <dd className="font-semibold text-slate-900">
                        {STUDENT_STATUS_LABELS[printStudent.status]}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Nama Lengkap</dt>
                      <dd className="font-semibold text-slate-900">{printStudent.full_name}</dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Jenis Kelamin</dt>
                      <dd className="font-medium text-slate-900">
                        {printStudent.gender === 'L' ? 'Laki-laki' : 'Perempuan'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Tempat, Tanggal Lahir</dt>
                      <dd className="font-medium text-slate-900">
                        {printStudent.birth_place || '—'}, {printStudent.birth_date || '—'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Agama / Kewarganegaraan</dt>
                      <dd className="font-medium text-slate-900">
                        {printStudent.religion || '—'} / {printStudent.citizenship || 'Indonesia'}
                      </dd>
                    </div>
                    <div className="sm:col-span-2">
                      <dt className="text-slate-500">Alamat Tempat Tinggal</dt>
                      <dd className="font-medium text-slate-900">{printStudent.address || '—'}</dd>
                    </div>
                  </dl>
                </div>

                <div className="flex justify-start md:col-span-3 md:justify-end">
                  <div className="flex h-36 w-28 items-center justify-center overflow-hidden rounded-lg border border-slate-300 bg-slate-50 text-xs text-slate-400">
                    {printPhotoUrl ? (
                      <img
                        src={printPhotoUrl}
                        alt={`Foto ${printStudent.full_name}`}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <span>Foto 3×4</span>
                    )}
                  </div>
                </div>
              </div>

              {/* Ringkasan Orang Tua / Wali */}
              {printFamilies.length > 0 && (
                <div className="border-t border-slate-200 pt-4">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                    Data Orang Tua / Wali
                  </h4>
                  <div className="mt-2.5 grid gap-3 sm:grid-cols-3">
                    {printFamilies.map((fam) => (
                      <div key={fam.id} className="rounded-lg border border-slate-200 p-3 text-xs">
                        <p className="font-semibold capitalize text-slate-900">
                          {fam.relation_type}: {fam.full_name}
                        </p>
                        <p className="mt-0.5 text-slate-600">
                          {fam.occupation || 'Pekerjaan —'} · {fam.phone || 'Telp —'}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Blok Tanda Tangan Kepala Sekolah */}
              <div className="flex justify-end pt-4 text-xs text-slate-800">
                <div className="w-60 text-left">
                  <p>Mengetahui,</p>
                  <p className="font-semibold">Kepala Sekolah</p>
                  <div className="h-14" />
                  <p className="font-bold underline">{school?.headmaster_name || '________________________'}</p>
                  <p className="font-mono text-[11px] text-slate-600">
                    NIP. {school?.headmaster_nip || '—'}
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <p className="py-8 text-center text-xs text-slate-500">
              Data siswa terpilih tidak ditemukan.
            </p>
          )}
        </div>
      )}

      {/* Peringatan RBAC jika Role tidak memiliki akses */}
      {!hasAccess && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-950"
        >
          <Lock className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
          <div>
            <p className="font-semibold">Akses Modul Dibatasi oleh Kebijakan Role</p>
            <p className="mt-1 text-xs leading-relaxed text-amber-900">
              Akun Anda saat ini masuk sebagai <strong>{ROLE_LABELS[userRole]}</strong>. Modul{' '}
              <strong>{item.label}</strong> hanya tersedia untuk:{' '}
              {item.allowedRoles.map((r) => ROLE_LABELS[r]).join(', ')}.
            </p>
          </div>
        </div>
      )}

      {/* Detail Kesiapan Database & Rencana Fungsionalitas */}
      <div className="grid gap-6 lg:grid-cols-12 print:hidden">
        <div className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-7">
          <h2 className="text-base font-semibold text-slate-900">
            Rencana Implementasi Tahap {item.phase}
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-500">
            Antarmuka operasional modul ini disiapkan pada fase pengembangan berikutnya. Seluruh struktur tabel PostgreSQL, index, dan aturan RLS-nya telah tersedia pada skrip Tahap 1.
          </p>

          <ol className="mt-5 space-y-3 border-t border-slate-100 pt-5">
            {item.plannedFeatures.map((feature, index) => (
              <li key={feature} className="flex items-start gap-3 text-sm text-slate-700">
                <span className="font-mono text-xs font-semibold text-[#1E3A8A] tabular-nums">
                  0{index + 1}.
                </span>
                <span className="leading-relaxed">{feature}</span>
              </li>
            ))}
          </ol>
        </div>

        <div className="space-y-6 lg:col-span-5">
          {/* Relasi Tabel PostgreSQL */}
          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <div className="flex items-center gap-2 text-slate-900">
              <Database className="h-4 w-4 text-[#1E3A8A]" />
              <h2 className="text-base font-semibold">Tabel Database Terkait</h2>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Sudah terdefinisi di <span className="font-mono">supabase_schema.sql</span> dengan RLS aktif:
            </p>
            <div className="mt-4 divide-y divide-slate-100 border-t border-slate-100">
              {item.tables.map((tableName) => (
                <div key={tableName} className="flex items-center justify-between py-2.5 text-xs">
                  <span className="font-mono font-medium text-slate-900">public.{tableName}</span>
                  <span className="text-emerald-700">Skema Siap</span>
                </div>
              ))}
            </div>
          </div>

          {/* Matriks Hak Akses Role */}
          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <div className="flex items-center gap-2 text-slate-900">
              <ShieldCheck className="h-4 w-4 text-[#1E3A8A]" />
              <h2 className="text-base font-semibold">Matriks Akses 4 Role</h2>
            </div>
            <div className="mt-4 divide-y divide-slate-100 border-t border-slate-100 text-xs">
              {ALL_ROLES.map((role) => {
                const permitted = item.allowedRoles.includes(role);
                return (
                  <div key={role} className="flex items-center justify-between py-2.5">
                    <span className={role === userRole ? 'font-semibold text-slate-900' : 'text-slate-600'}>
                      {ROLE_LABELS[role]}
                      {role === userRole ? ' (Anda)' : ''}
                    </span>
                    <span className={permitted ? 'font-medium text-emerald-700' : 'text-slate-400'}>
                      {permitted ? 'Diizinkan' : 'Terbatas'}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
