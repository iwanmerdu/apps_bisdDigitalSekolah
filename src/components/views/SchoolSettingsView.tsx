import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Loader2,
  Lock,
  Printer,
  RefreshCw,
  Save,
  Trash2,
  Upload,
} from 'lucide-react';
import { getSupabaseClient } from '../../lib/supabase';
import { logActivity } from '../../lib/activityLogger';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import type { AcademicYear, PrintFormat, School, SchoolLevel } from '../../types/database';

const SCHOOL_LEVELS: SchoolLevel[] = ['SD', 'MI', 'SMP', 'MTs', 'SMA', 'MA', 'SMK'];
const ACCREDITATION_OPTIONS = ['A', 'B', 'C', 'Belum Terakreditasi'] as const;
const PRINT_FORMAT_STORAGE_KEY = 'bisd_default_print_format';
const ALLOWED_LOGO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_LOGO_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

interface SchoolFormState {
  name: string;
  npsn: string;
  nss: string;
  level: SchoolLevel;
  status: 'Negeri' | 'Swasta';
  accreditation: string;
  address: string;
  regency: string;
  province: string;
  phone: string;
  email: string;
  website: string;
  headmaster_name: string;
  headmaster_nip: string;
  logo_url: string;
  default_print_format: PrintFormat;
}

const INITIAL_FORM: SchoolFormState = {
  name: '',
  npsn: '',
  nss: '',
  level: 'SMP',
  status: 'Negeri',
  accreditation: 'A',
  address: '',
  regency: '',
  province: '',
  phone: '',
  email: '',
  website: '',
  headmaster_name: '',
  headmaster_nip: '',
  logo_url: '',
  default_print_format: 'F4',
};

function getStoredPrintFormat(): PrintFormat {
  if (typeof window === 'undefined') return 'F4';
  const saved = window.localStorage.getItem(PRINT_FORMAT_STORAGE_KEY);
  return saved === 'A4' || saved === 'F4' ? saved : 'F4';
}

export function SchoolSettingsView() {
  const { profile, school, activeAcademicYear, refreshSchoolContext } = useAuth();
  const toast = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [schoolId, setSchoolId] = useState<string | null>(school?.id ?? null);
  const [form, setForm] = useState<SchoolFormState>(INITIAL_FORM);
  const [academicYears, setAcademicYears] = useState<AcademicYear[]>([]);
  const [selectedYearId, setSelectedYearId] = useState<string>('');
  const [quickYearName, setQuickYearName] = useState('2025/2026');
  const [quickSemester, setQuickSemester] = useState<1 | 2>(1);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [logoPreviewError, setLogoPreviewError] = useState(false);

  const canEdit = profile?.role === 'administrator';
  const canView = profile?.role === 'administrator' || profile?.role === 'kepala_sekolah';

  const loadData = useCallback(async () => {
    const client = getSupabaseClient();
    if (!client) {
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const { data: schoolRow } = await client
        .from('schools')
        .select('*')
        .order('created_at', { ascending: true })
        .limit(1)
        .maybeSingle();

      const loadedSchool = (schoolRow as School | null) ?? null;
      if (loadedSchool) {
        setSchoolId(loadedSchool.id);
        setForm({
          name: loadedSchool.name ?? '',
          npsn: loadedSchool.npsn ?? '',
          nss: loadedSchool.nss ?? '',
          level: loadedSchool.level ?? 'SMP',
          status: loadedSchool.status ?? 'Negeri',
          accreditation: loadedSchool.accreditation ?? 'A',
          address: loadedSchool.address ?? '',
          regency: loadedSchool.regency ?? '',
          province: loadedSchool.province ?? '',
          phone: loadedSchool.phone ?? '',
          email: loadedSchool.email ?? '',
          website: loadedSchool.website ?? '',
          headmaster_name: loadedSchool.headmaster_name ?? '',
          headmaster_nip: loadedSchool.headmaster_nip ?? '',
          logo_url: loadedSchool.logo_url ?? '',
          default_print_format:
            loadedSchool.default_print_format === 'A4' || loadedSchool.default_print_format === 'F4'
              ? loadedSchool.default_print_format
              : getStoredPrintFormat(),
        });

        const { data: yearsData } = await client
          .from('academic_years')
          .select('*')
          .eq('school_id', loadedSchool.id)
          .order('name', { ascending: false })
          .order('semester', { ascending: false });

        const list = (yearsData as AcademicYear[] | null) ?? [];
        setAcademicYears(list);

        const active = list.find((y) => y.is_active);
        if (active) {
          setSelectedYearId(active.id);
          setQuickYearName(active.name);
          setQuickSemester(active.semester);
        } else if (list.length > 0) {
          setSelectedYearId(list[0].id);
        }
      } else {
        setSchoolId(null);
        setForm({ ...INITIAL_FORM, default_print_format: getStoredPrintFormat() });
        setAcademicYears([]);
      }
    } catch (err) {
      toast.error(
        'Gagal Memuat Pengaturan',
        err instanceof Error ? err.message : 'Terjadi gangguan saat memuat data sekolah.',
      );
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    setLogoPreviewError(false);
  }, [form.logo_url]);

  const handleFieldChange = <K extends keyof SchoolFormState>(
    field: K,
    value: SchoolFormState[K],
  ) => {
    setForm((prev) => ({ ...prev, [field]: value }));
  };

  const handleUploadLogo = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !canEdit) return;

    if (!ALLOWED_LOGO_TYPES.includes(file.type)) {
      toast.error(
        'Format File Tidak Didukung',
        'Unggah logo sekolah dengan format PNG, JPG, atau WebP.',
      );
      return;
    }

    if (file.size > MAX_LOGO_SIZE_BYTES) {
      toast.error('Ukuran File Terlalu Besar', 'Maksimal ukuran file logo adalah 5 MB.');
      return;
    }

    const client = getSupabaseClient();
    if (!client) return;

    setUploadingLogo(true);
    try {
      const ext = file.name.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '') || 'png';
      const filePath = `logos/school-logo-${Date.now()}.${ext}`;

      const { error: uploadErr } = await client.storage
        .from('school-assets')
        .upload(filePath, file, {
          cacheControl: '3600',
          upsert: true,
          contentType: file.type,
        });

      if (uploadErr) {
        throw new Error(uploadErr.message);
      }

      const { data: publicUrlData } = client.storage
        .from('school-assets')
        .getPublicUrl(filePath);

      const publicUrl = publicUrlData.publicUrl;
      setForm((prev) => ({ ...prev, logo_url: publicUrl }));

      // Jika record sekolah sudah ada, langsung simpan logo_url agar header & sidebar langsung terbarui
      if (schoolId) {
        const { error: updateLogoErr } = await client
          .from('schools')
          .update({ logo_url: publicUrl })
          .eq('id', schoolId);

        if (!updateLogoErr) {
          await refreshSchoolContext();
        }
      }

      await logActivity({
        action: 'UPDATE',
        entityType: 'schools',
        entityId: schoolId,
        description: `Mengunggah logo sekolah baru ke bucket school-assets (${file.name}).`,
        metadata: { filePath, fileSize: file.size, mimeType: file.type },
        profile,
      });

      toast.success(
        'Logo Sekolah Diunggah',
        'Logo tersimpan di bucket school-assets dan siap tampil di Header/Sidebar.',
      );
    } catch (err) {
      toast.error(
        'Gagal Mengunggah Logo',
        err instanceof Error
          ? err.message
          : 'Pastikan bucket school-assets dan policy Storage sudah aktif.',
      );
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleRemoveLogo = async () => {
    if (!canEdit) return;
    setForm((prev) => ({ ...prev, logo_url: '' }));
    if (schoolId) {
      const client = getSupabaseClient();
      if (client) {
        await client.from('schools').update({ logo_url: null }).eq('id', schoolId);
        await refreshSchoolContext();
      }
    }
    toast.info('Logo Dihapus', 'Logo sekolah telah dikosongkan. Klik Simpan Perubahan jika diperlukan.');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;

    const cleanName = form.name.trim();
    const cleanNpsn = form.npsn.trim();
    if (!cleanName || !cleanNpsn) {
      toast.error('Data Wajib Belum Lengkap', 'Nama Sekolah dan NPSN wajib diisi.');
      return;
    }

    if (form.website.trim() && !/^https?:\/\//i.test(form.website.trim())) {
      toast.error('Format Website Tidak Valid', 'Awali alamat website dengan https:// atau http://');
      return;
    }

    const client = getSupabaseClient();
    if (!client) return;

    setSaving(true);
    try {
      const basePayload = {
        name: cleanName,
        npsn: cleanNpsn,
        nss: form.nss.trim() || null,
        level: form.level,
        status: form.status,
        accreditation: form.accreditation || null,
        address: form.address.trim() || null,
        regency: form.regency.trim() || null,
        province: form.province.trim() || null,
        phone: form.phone.trim() || null,
        email: form.email.trim() || null,
        website: form.website.trim() || null,
        headmaster_name: form.headmaster_name.trim() || null,
        headmaster_nip: form.headmaster_nip.trim() || null,
        logo_url: form.logo_url.trim() || null,
      };

      const fullPayload = {
        ...basePayload,
        default_print_format: form.default_print_format,
      };

      window.localStorage.setItem(PRINT_FORMAT_STORAGE_KEY, form.default_print_format);

      let savedSchoolId = schoolId;
      let printColumnMissing = false;

      if (schoolId) {
        let { error } = await client.from('schools').update(fullPayload).eq('id', schoolId);
        if (error && (error.code === '42703' || error.code === 'PGRST204')) {
          printColumnMissing = true;
          const retry = await client.from('schools').update(basePayload).eq('id', schoolId);
          error = retry.error;
        }
        if (error) throw new Error(error.message);
      } else {
        let { data, error } = await client
          .from('schools')
          .insert(fullPayload)
          .select('id')
          .single();
        if (error && (error.code === '42703' || error.code === 'PGRST204')) {
          printColumnMissing = true;
          const retry = await client
            .from('schools')
            .insert(basePayload)
            .select('id')
            .single();
          data = retry.data;
          error = retry.error;
        }
        if (error || !data) throw new Error(error?.message ?? 'Gagal membuat profil sekolah.');
        savedSchoolId = data.id as string;
        setSchoolId(savedSchoolId);

        // Tautkan profil admin aktif ke school_id jika belum tertaut
        if (profile && !profile.school_id) {
          await client
            .from('user_profiles')
            .update({ school_id: savedSchoolId })
            .eq('id', profile.id);
        }
      }

      // Sinkronisasi Tahun Pelajaran & Semester Aktif bila dipilih atau dibuat cepat
      if (savedSchoolId) {
        if (selectedYearId && academicYears.some((y) => y.id === selectedYearId)) {
          const targetYear = academicYears.find((y) => y.id === selectedYearId);
          if (targetYear && !targetYear.is_active) {
            await client
              .from('academic_years')
              .update({ is_active: false })
              .eq('school_id', savedSchoolId)
              .eq('is_active', true);

            await client
              .from('academic_years')
              .update({ is_active: true })
              .eq('id', selectedYearId);
          }
        } else if (academicYears.length === 0 && quickYearName.trim()) {
          const startYear = Number.parseInt(quickYearName.slice(0, 4), 10) || new Date().getFullYear();
          const startDate = quickSemester === 1 ? `${startYear}-07-01` : `${startYear + 1}-01-02`;
          const endDate = quickSemester === 1 ? `${startYear}-12-31` : `${startYear + 1}-06-30`;

          await client.from('academic_years').insert({
            school_id: savedSchoolId,
            name: quickYearName.trim(),
            semester: quickSemester,
            start_date: startDate,
            end_date: endDate,
            curriculum: 'Kurikulum Merdeka',
            is_active: true,
          });
        }
      }

      await logActivity({
        action: schoolId ? 'UPDATE' : 'CREATE',
        entityType: 'schools',
        entityId: savedSchoolId,
        description: `Menyimpan pengaturan sekolah ${cleanName} (NPSN ${cleanNpsn}, format cetak ${form.default_print_format}).`,
        metadata: { level: form.level, status: form.status, printFormat: form.default_print_format },
        profile,
      });

      await refreshSchoolContext();
      await loadData();

      if (printColumnMissing) {
        toast.warning(
          'Profil Sekolah Tersimpan (Catatan Migrasi)',
          'Format cetak disimpan sementara secara lokal. Jalankan patch ALTER TABLE default_print_format di SQL Editor agar tersimpan permanen di database.',
        );
      } else {
        toast.success(
          'Pengaturan Sekolah Tersimpan',
          'Identitas, logo, dan periode aktif telah disinkronkan ke Header dan Sidebar.',
        );
      }
    } catch (err) {
      toast.error(
        'Gagal Menyimpan Pengaturan',
        err instanceof Error ? err.message : 'Terjadi kesalahan saat menyimpan ke Supabase.',
      );
    } finally {
      setSaving(false);
    }
  };

  if (!canView) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-amber-950">
        <div className="flex items-start gap-3">
          <Lock className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
          <div>
            <h1 className="text-base font-semibold">Akses Pengaturan Sekolah Dibatasi</h1>
            <p className="mt-1 text-xs leading-relaxed text-amber-900">
              Hanya Administrator (akses penuh) dan Kepala Sekolah (baca) yang dapat membuka halaman Pengaturan Sekolah.
            </p>
          </div>
        </div>
      </div>
    );
  }

  const safeLogoPreview =
    form.logo_url && /^https?:\/\//i.test(form.logo_url) && !logoPreviewError
      ? form.logo_url
      : null;

  return (
    <div className="space-y-6">
      {/* Header Halaman */}
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Administrasi Sistem · Profil Satuan Pendidikan
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
            Pengaturan Sekolah
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Kelola identitas sekolah, logo resmi pada bucket <span className="font-mono text-xs">school-assets</span>, Kepala Sekolah, periode aktif, dan format cetak default Buku Induk.
          </p>
        </div>

        <button
          type="button"
          onClick={loadData}
          disabled={loading}
          className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-800 whitespace-nowrap hover:bg-slate-50 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Muat Ulang
        </button>
      </div>

      {!canEdit && (
        <div className="rounded-lg border border-blue-200 bg-blue-50/70 p-4 text-xs text-slate-700">
          Anda masuk sebagai <strong>Kepala Sekolah</strong> (mode baca). Perubahan data identitas dan logo hanya dapat dilakukan oleh <strong>Administrator</strong>.
        </div>
      )}

      {loading ? (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="h-80 animate-pulse rounded-xl border border-slate-200 bg-white lg:col-span-4" />
          <div className="h-80 animate-pulse rounded-xl border border-slate-200 bg-white lg:col-span-8" />
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="grid gap-6 lg:grid-cols-12">
          {/* Kolom Kiri: Logo Sekolah & Format Cetak */}
          <div className="space-y-6 lg:col-span-4">
            <section className="rounded-xl border border-slate-200 bg-white p-6">
              <h2 className="text-sm font-semibold text-slate-900">Logo Satuan Pendidikan</h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-500">
                Otomatis ditampilkan pada Sidebar, Header aplikasi, dan kop cetak Buku Induk.
              </p>

              <div className="mt-5 flex flex-col items-center rounded-lg border border-dashed border-slate-300 bg-slate-50/70 p-6 text-center">
                {safeLogoPreview ? (
                  <img
                    src={safeLogoPreview}
                    alt="Pratinjau Logo Sekolah"
                    referrerPolicy="no-referrer"
                    onError={() => setLogoPreviewError(true)}
                    className="h-28 w-28 rounded-lg border border-slate-200 bg-white object-contain p-2"
                  />
                ) : (
                  <div className="flex h-28 w-28 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-400">
                    <Building2 className="h-10 w-10" />
                  </div>
                )}

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleUploadLogo}
                  className="hidden"
                />

                {canEdit && (
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={uploadingLogo}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#1E3A8A] px-3.5 text-xs font-semibold text-white whitespace-nowrap hover:bg-[#172D6B] disabled:opacity-60"
                    >
                      {uploadingLogo ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Upload className="h-3.5 w-3.5" />
                      )}
                      {uploadingLogo ? 'Mengunggah...' : 'Unggah Logo'}
                    </button>

                    {form.logo_url && (
                      <button
                        type="button"
                        onClick={handleRemoveLogo}
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-red-700 hover:bg-red-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Hapus
                      </button>
                    )}
                  </div>
                )}

                <p className="mt-3 text-[11px] text-slate-500">
                  PNG, JPG, atau WebP · Maksimal 5 MB · Bucket <span className="font-mono">school-assets</span>
                </p>
              </div>
            </section>

            {/* Format Cetak & Tahun Pelajaran Aktif */}
            <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
              <div>
                <div className="flex items-center gap-2 text-slate-900">
                  <Printer className="h-4 w-4 text-[#1E3A8A]" />
                  <h2 className="text-sm font-semibold">Format Cetak Buku Induk</h2>
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  Ukuran kertas bawaan untuk pencetakan lembar Buku Induk & laporan resmi.
                </p>
                <div className="mt-3 grid grid-cols-2 gap-2.5">
                  {(['F4', 'A4'] as PrintFormat[]).map((fmt) => {
                    const selected = form.default_print_format === fmt;
                    return (
                      <button
                        key={fmt}
                        type="button"
                        disabled={!canEdit}
                        onClick={() => handleFieldChange('default_print_format', fmt)}
                        className={`flex flex-col items-start rounded-lg border p-3 text-left transition-colors disabled:opacity-60 ${
                          selected
                            ? 'border-[#1E3A8A] bg-blue-50/70 text-[#0F172A]'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        <span className="font-mono text-sm font-bold">{fmt}</span>
                        <span className="mt-0.5 text-[11px] text-slate-500">
                          {fmt === 'F4' ? '215 × 330 mm (Folio)' : '210 × 297 mm (ISO)'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="border-t border-slate-100 pt-5">
                <h3 className="text-sm font-semibold text-slate-900">Tahun Pelajaran & Semester Aktif</h3>
                {academicYears.length > 0 ? (
                  <div className="mt-2.5 space-y-2">
                    <label htmlFor="active-year-select" className="block text-xs font-medium text-slate-600">
                      Pilih Periode Aktif
                    </label>
                    <select
                      id="active-year-select"
                      disabled={!canEdit}
                      value={selectedYearId}
                      onChange={(e) => setSelectedYearId(e.target.value)}
                      className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                    >
                      {academicYears.map((y) => (
                        <option key={y.id} value={y.id}>
                          {y.name} — Semester {y.semester === 1 ? '1 (Ganjil)' : '2 (Genap)'}
                          {y.is_active ? ' [Aktif]' : ''}
                        </option>
                      ))}
                    </select>
                    <p className="text-[11px] text-slate-500">
                      Tambah periode baru melalui menu <strong>Tahun Pelajaran</strong>.
                    </p>
                  </div>
                ) : (
                  <div className="mt-2.5 grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="quick-year-name" className="block text-xs font-medium text-slate-600">
                        Tahun Pelajaran
                      </label>
                      <input
                        id="quick-year-name"
                        type="text"
                        disabled={!canEdit}
                        value={quickYearName}
                        onChange={(e) => setQuickYearName(e.target.value)}
                        placeholder="2025/2026"
                        className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                      />
                    </div>
                    <div>
                      <label htmlFor="quick-semester" className="block text-xs font-medium text-slate-600">
                        Semester
                      </label>
                      <select
                        id="quick-semester"
                        disabled={!canEdit}
                        value={quickSemester}
                        onChange={(e) => setQuickSemester(Number(e.target.value) as 1 | 2)}
                        className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                      >
                        <option value={1}>1 (Ganjil)</option>
                        <option value={2}>2 (Genap)</option>
                      </select>
                    </div>
                  </div>
                )}
                {activeAcademicYear && (
                  <p className="mt-2 flex items-center gap-1.5 text-[11px] text-emerald-700">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    Aktif saat ini: {activeAcademicYear.name} Semester {activeAcademicYear.semester === 1 ? 'Ganjil' : 'Genap'}
                  </p>
                )}
              </div>
            </section>
          </div>

          {/* Kolom Kanan: Identitas Utama, Alamat, Kontak, Kepala Sekolah */}
          <div className="space-y-6 lg:col-span-8">
            <section className="rounded-xl border border-slate-200 bg-white p-6">
              <h2 className="text-base font-semibold text-slate-900">Identitas Satuan Pendidikan</h2>
              <div className="mt-5 grid gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label htmlFor="school-name" className="block text-xs font-semibold text-slate-700">
                    Nama Sekolah *
                  </label>
                  <input
                    id="school-name"
                    type="text"
                    required
                    disabled={!canEdit}
                    value={form.name}
                    onChange={(e) => handleFieldChange('name', e.target.value)}
                    placeholder="Contoh: SMP Negeri 1 Nusantara"
                    className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 px-3.5 text-sm text-slate-900 focus:border-[#1E3A8A] focus:ring-2 focus:ring-[#1E3A8A]/15 focus:outline-none disabled:bg-slate-100"
                  />
                </div>

                <div>
                  <label htmlFor="school-npsn" className="block text-xs font-semibold text-slate-700">
                    NPSN *
                  </label>
                  <input
                    id="school-npsn"
                    type="text"
                    required
                    disabled={!canEdit}
                    value={form.npsn}
                    onChange={(e) => handleFieldChange('npsn', e.target.value)}
                    placeholder="20104567"
                    className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 px-3.5 font-mono text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                  />
                </div>

                <div>
                  <label htmlFor="school-nss" className="block text-xs font-semibold text-slate-700">
                    NSS / NSM (Opsional)
                  </label>
                  <input
                    id="school-nss"
                    type="text"
                    disabled={!canEdit}
                    value={form.nss}
                    onChange={(e) => handleFieldChange('nss', e.target.value)}
                    placeholder="201026001001"
                    className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 px-3.5 font-mono text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                  />
                </div>

                <div>
                  <label htmlFor="school-level" className="block text-xs font-semibold text-slate-700">
                    Jenjang Pendidikan *
                  </label>
                  <select
                    id="school-level"
                    disabled={!canEdit}
                    value={form.level}
                    onChange={(e) => handleFieldChange('level', e.target.value as SchoolLevel)}
                    className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                  >
                    {SCHOOL_LEVELS.map((lvl) => (
                      <option key={lvl} value={lvl}>
                        {lvl}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="school-status" className="block text-xs font-semibold text-slate-700">
                      Status *
                    </label>
                    <select
                      id="school-status"
                      disabled={!canEdit}
                      value={form.status}
                      onChange={(e) =>
                        handleFieldChange('status', e.target.value as 'Negeri' | 'Swasta')
                      }
                      className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                    >
                      <option value="Negeri">Negeri</option>
                      <option value="Swasta">Swasta</option>
                    </select>
                  </div>

                  <div>
                    <label htmlFor="school-accreditation" className="block text-xs font-semibold text-slate-700">
                      Akreditasi
                    </label>
                    <select
                      id="school-accreditation"
                      disabled={!canEdit}
                      value={form.accreditation}
                      onChange={(e) => handleFieldChange('accreditation', e.target.value)}
                      className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                    >
                      {ACCREDITATION_OPTIONS.map((acc) => (
                        <option key={acc} value={acc}>
                          {acc}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            </section>

            {/* Alamat & Kontak */}
            <section className="rounded-xl border border-slate-200 bg-white p-6">
              <h2 className="text-base font-semibold text-slate-900">Alamat & Kontak Resmi</h2>
              <div className="mt-5 grid gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label htmlFor="school-address" className="block text-xs font-semibold text-slate-700">
                    Alamat Lengkap
                  </label>
                  <textarea
                    id="school-address"
                    rows={2}
                    disabled={!canEdit}
                    value={form.address}
                    onChange={(e) => handleFieldChange('address', e.target.value)}
                    placeholder="Jl. Pendidikan No. 10, Kelurahan Merdeka"
                    className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                  />
                </div>

                <div>
                  <label htmlFor="school-regency" className="block text-xs font-semibold text-slate-700">
                    Kabupaten / Kota
                  </label>
                  <input
                    id="school-regency"
                    type="text"
                    disabled={!canEdit}
                    value={form.regency}
                    onChange={(e) => handleFieldChange('regency', e.target.value)}
                    placeholder="Kota Bandung"
                    className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 px-3.5 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                  />
                </div>

                <div>
                  <label htmlFor="school-province" className="block text-xs font-semibold text-slate-700">
                    Provinsi
                  </label>
                  <input
                    id="school-province"
                    type="text"
                    disabled={!canEdit}
                    value={form.province}
                    onChange={(e) => handleFieldChange('province', e.target.value)}
                    placeholder="Jawa Barat"
                    className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 px-3.5 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                  />
                </div>

                <div>
                  <label htmlFor="school-phone" className="block text-xs font-semibold text-slate-700">
                    Nomor Telepon
                  </label>
                  <input
                    id="school-phone"
                    type="tel"
                    disabled={!canEdit}
                    value={form.phone}
                    onChange={(e) => handleFieldChange('phone', e.target.value)}
                    placeholder="(022) 4201234"
                    className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 px-3.5 font-mono text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                  />
                </div>

                <div>
                  <label htmlFor="school-email" className="block text-xs font-semibold text-slate-700">
                    Email Sekolah
                  </label>
                  <input
                    id="school-email"
                    type="email"
                    disabled={!canEdit}
                    value={form.email}
                    onChange={(e) => handleFieldChange('email', e.target.value)}
                    placeholder="info@smpn1nusantara.sch.id"
                    className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 px-3.5 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label htmlFor="school-website" className="block text-xs font-semibold text-slate-700">
                    Website Resmi
                  </label>
                  <input
                    id="school-website"
                    type="url"
                    disabled={!canEdit}
                    value={form.website}
                    onChange={(e) => handleFieldChange('website', e.target.value)}
                    placeholder="https://smpn1nusantara.sch.id"
                    className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 px-3.5 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                  />
                </div>
              </div>
            </section>

            {/* Kepala Sekolah */}
            <section className="rounded-xl border border-slate-200 bg-white p-6">
              <h2 className="text-base font-semibold text-slate-900">Pimpinan / Penandatangan Buku Induk</h2>
              <div className="mt-5 grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="headmaster-name" className="block text-xs font-semibold text-slate-700">
                    Nama Kepala Sekolah
                  </label>
                  <input
                    id="headmaster-name"
                    type="text"
                    disabled={!canEdit}
                    value={form.headmaster_name}
                    onChange={(e) => handleFieldChange('headmaster_name', e.target.value)}
                    placeholder="Drs. H. Ahmad Fauzi, M.Pd."
                    className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 px-3.5 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                  />
                </div>

                <div>
                  <label htmlFor="headmaster-nip" className="block text-xs font-semibold text-slate-700">
                    NIP Kepala Sekolah
                  </label>
                  <input
                    id="headmaster-nip"
                    type="text"
                    disabled={!canEdit}
                    value={form.headmaster_nip}
                    onChange={(e) => handleFieldChange('headmaster_nip', e.target.value)}
                    placeholder="197205141998021001"
                    className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 px-3.5 font-mono text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                  />
                </div>
              </div>

              {canEdit && (
                <div className="mt-6 flex items-center justify-end gap-3 border-t border-slate-100 pt-5">
                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#1E3A8A] px-5 text-xs font-semibold text-white whitespace-nowrap transition-colors hover:bg-[#172D6B] disabled:opacity-60"
                  >
                    {saving ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Save className="h-4 w-4" />
                    )}
                    {saving ? 'Menyimpan...' : 'Simpan Pengaturan Sekolah'}
                  </button>
                </div>
              )}
            </section>
          </div>
        </form>
      )}
    </div>
  );
}
