import type { MenuId, UserRole } from '../types/database';

export interface NavItemConfig {
  id: MenuId;
  label: string;
  section: 'Utama' | 'Kesiswaan' | 'Akademik & Rombel' | 'Integrasi & Laporan' | 'Administrasi Sistem';
  phase: 1 | 2 | 3 | 4 | 5;
  description: string;
  tables: string[];
  allowedRoles: UserRole[];
  plannedFeatures: string[];
}

export const NAV_SECTIONS: NavItemConfig['section'][] = [
  'Utama',
  'Kesiswaan',
  'Akademik & Rombel',
  'Integrasi & Laporan',
  'Administrasi Sistem',
];

/**
 * Seluruh 19 menu navigasi Aplikasi Buku Induk Siswa Digital (BISD)
 */
export const NAVIGATION_ITEMS: NavItemConfig[] = [
  {
    id: 'dashboard',
    label: 'Dashboard',
    section: 'Utama',
    phase: 1,
    description: 'Ringkasan eksekutif jumlah siswa aktif, rombel, PTK, status koneksi basis data, dan aktivitas terbaru.',
    tables: ['schools', 'students', 'teachers', 'classes', 'academic_years', 'activity_logs'],
    allowedRoles: ['administrator', 'operator', 'kepala_sekolah', 'viewer'],
    plannedFeatures: [
      'Statistik langsung siswa aktif, kelas, dan PTK dari Supabase',
      'Identitas sekolah dan tahun pelajaran aktif',
      'Ringkasan log aktivitas terbaru dan akses cepat konfigurasi',
    ],
  },
  {
    id: 'data-induk-siswa',
    label: 'Data Induk Siswa',
    section: 'Kesiswaan',
    phase: 3,
    description: 'Master data lengkap biodata peserta didik (7 Tab: Identitas, Orang Tua, Wali, Pendidikan Awal, Kesehatan, Prestasi, Catatan & Dokumen).',
    tables: ['students', 'student_families', 'student_education', 'student_health', 'student_achievements', 'student_documents', 'student_notes'],
    allowedRoles: ['administrator', 'operator', 'kepala_sekolah', 'viewer'],
    plannedFeatures: [
      'Tabel server-side pagination dengan pencarian cepat NIS/NISN/Nama dan filter multi-kriteria',
      'Formulir Buku Induk 7 Tab lengkap dengan validasi duplikasi NIS/NISN',
      'Unggah pas foto (student-photos max 2MB) dan berkas digital (student-documents max 5MB)',
    ],
  },
  {
    id: 'penerimaan-siswa-baru',
    label: 'Penerimaan Siswa Baru',
    section: 'Kesiswaan',
    phase: 3,
    description: 'Alur PPDB/PSB yang otomatis membentuk data siswa, riwayat pendidikan awal, dan penempatan kelas awal pada tahun pelajaran aktif.',
    tables: ['students', 'student_families', 'student_education', 'student_enrollments'],
    allowedRoles: ['administrator', 'operator', 'kepala_sekolah'],
    plannedFeatures: [
      'Generator nomor NIS otomatis berdasarkan tahun masuk dan nomor urut',
      'Validasi keunikan NIS dan NISN secara real-time di PostgreSQL',
      'Penempatan langsung ke kelas awal tahun pelajaran aktif dengan cek kapasitas',
    ],
  },
  {
    id: 'orang-tua-wali',
    label: 'Orang Tua/Wali',
    section: 'Kesiswaan',
    phase: 3,
    description: 'Direktori pencarian ayah, ibu, dan wali murid yang terhubung langsung ke profil 7 Tab peserta didik terkait.',
    tables: ['student_families', 'students'],
    allowedRoles: ['administrator', 'operator', 'kepala_sekolah', 'viewer'],
    plannedFeatures: [
      'Pencarian lintas nama orang tua/wali, telepon, NIK, pekerjaan, maupun nama/NIS siswa',
      'Filter hubungan (Ayah/Ibu/Wali), status hidup, dan kontak utama',
      'Tautan langsung membuka profil Buku Induk siswa terkait',
    ],
  },
  {
    id: 'riwayat-pendidikan',
    label: 'Riwayat Pendidikan',
    section: 'Kesiswaan',
    phase: 4,
    description: 'Linimasa kronologis riwayat kelas, asal sekolah, kenaikan kelas, mutasi, dan kelulusan dengan proteksi anti-duplikasi periode aktif.',
    tables: ['student_enrollments', 'student_education', 'students'],
    allowedRoles: ['administrator', 'operator', 'kepala_sekolah', 'viewer'],
    plannedFeatures: [
      'Linimasa kronologis riwayat kelas per siswa dari masuk hingga sekarang tanpa menimpa data lama',
      'Validasi UI dan proteksi constraint PostgreSQL cegah 1 siswa aktif di 2 kelas periode sama',
      'Tautan langsung ke profil 7 Tab dan riwayat promosi/mutasi/kelulusan',
    ],
  },
  {
    id: 'guru-ptk',
    label: 'Guru/PTK',
    section: 'Akademik & Rombel',
    phase: 2,
    description: 'Data Pendidik dan Tenaga Kependidikan (NIP, NUPTK, status kepegawaian) untuk penugasan wali kelas.',
    tables: ['teachers', 'classes', 'user_profiles'],
    allowedRoles: ['administrator', 'operator', 'kepala_sekolah', 'viewer'],
    plannedFeatures: [
      'Master data Guru Kelas, Guru Mapel, Guru BK, dan Staf Tata Usaha',
      'Penautan opsional akun PTK ke user_profiles',
      'Validasi keunikan NIP dan NUPTK per satuan pendidikan',
    ],
  },
  {
    id: 'kelas-rombel',
    label: 'Kelas/Rombel',
    section: 'Akademik & Rombel',
    phase: 2,
    description: 'Pengaturan rombongan belajar, tingkat kelas (1–13), jurusan/kompetensi keahlian, kapasitas, dan wali kelas.',
    tables: ['classes', 'student_enrollments', 'teachers', 'academic_years'],
    allowedRoles: ['administrator', 'operator', 'kepala_sekolah', 'viewer'],
    plannedFeatures: [
      'Mendukung jenjang SD/MI (1–6), SMP/MTs (7–9), SMA/MA (10–12), dan SMK (10–13)',
      'Proteksi constraint agar 1 siswa tidak aktif di 2 kelas pada periode yang sama',
      'Daftar absensi dan pengisian anggota rombel massal',
    ],
  },
  {
    id: 'tahun-pelajaran',
    label: 'Tahun Pelajaran',
    section: 'Akademik & Rombel',
    phase: 2,
    description: 'Manajemen tahun ajaran, semester ganjil/genap, kurikulum aktif, dan penetapan periode berjalan.',
    tables: ['academic_years', 'schools'],
    allowedRoles: ['administrator', 'operator', 'kepala_sekolah', 'viewer'],
    plannedFeatures: [
      'Jaminan hanya 1 tahun pelajaran & semester aktif per sekolah (partial unique index)',
      'Pengarsipan otomatis riwayat kelas lintas tahun pelajaran',
      'Pemilihan kurikulum (Kurikulum Merdeka, K13, KTSP)',
    ],
  },
  {
    id: 'kenaikan-kelas',
    label: 'Kenaikan Kelas',
    section: 'Akademik & Rombel',
    phase: 4,
    description: 'Proses kolektif kenaikan kelas dan tinggal kelas antar tahun pelajaran dengan modal pratinjau konfirmasi dan pencatatan SK.',
    tables: ['student_promotions', 'student_enrollments', 'classes', 'academic_years'],
    allowedRoles: ['administrator', 'operator', 'kepala_sekolah'],
    plannedFeatures: [
      'Pemrosesan kenaikan kelas massal per rombel asal ke rombel tujuan',
      'Modal preview & konfirmasi sebelum pembaruan enrollment lama dan pembuatan enrollment baru',
      'Rollback aman jika terjadi konflik constraint serta pencatatan ke log aktivitas',
    ],
  },
  {
    id: 'mutasi',
    label: 'Mutasi',
    section: 'Akademik & Rombel',
    phase: 4,
    description: 'Pencatatan mutasi masuk dan mutasi keluar lengkap dengan nomor surat pindah, unggah berkas ke student-documents, dan sinkronisasi status.',
    tables: ['student_transfers', 'students', 'student_enrollments', 'student_documents'],
    allowedRoles: ['administrator', 'operator', 'kepala_sekolah'],
    plannedFeatures: [
      'Formulir mutasi masuk & keluar dengan unggah dan pratinjau Surat Pindah',
      'Mutasi keluar otomatis mengubah status siswa menjadi Pindah tanpa menghapus riwayat',
      'Pencatatan otomatis ke log aktivitas dan arsip dokumen siswa',
    ],
  },
  {
    id: 'kelulusan',
    label: 'Kelulusan',
    section: 'Akademik & Rombel',
    phase: 4,
    description: 'Penetapan kelulusan massal per kelas tingkat akhir maupun individu dengan nomor ijazah, nomor SKL, dan pembaruan status ke Lulus.',
    tables: ['student_graduations', 'students', 'student_enrollments'],
    allowedRoles: ['administrator', 'operator', 'kepala_sekolah'],
    plannedFeatures: [
      'Input massal per kelas tingkat akhir maupun kelulusan individu',
      'Pencatatan tahun lulus, tanggal lulus, nomor ijazah, nomor SKL, dan nilai akhir',
      'Konversi otomatis status peserta didik dan enrollment aktif menjadi Lulus',
    ],
  },
  {
    id: 'alumni',
    label: 'Alumni',
    section: 'Akademik & Rombel',
    phase: 4,
    description: 'Direktori seluruh lulusan berstatus Lulus dengan filter tahun lulus, pencarian, dan pemutakhiran status lanjutan alumni.',
    tables: ['student_graduations', 'students'],
    allowedRoles: ['administrator', 'operator', 'kepala_sekolah', 'viewer'],
    plannedFeatures: [
      'Pencarian alumni lintas angkatan dan filter tahun lulus serta status lanjutan',
      'Pemutakhiran data melanjutkan sekolah, kuliah, bekerja, wirausaha, serta kontak alumni',
      'Tautan langsung ke profil 7 Tab dan pintasan cetak Buku Induk',
    ],
  },
  {
    id: 'import-dapodik',
    label: 'Import Dapodik',
    section: 'Integrasi & Laporan',
    phase: 5,
    description: 'Impor peserta didik, rombel, guru/PTK, profil sekolah, dan keluarga dari file Excel/CSV Dapodik dengan pemetaan kolom manual dan validasi NISN/NIK.',
    tables: ['students', 'student_families', 'teachers', 'classes', 'schools', 'student_enrollments', 'activity_logs'],
    allowedRoles: ['administrator', 'operator'],
    plannedFeatures: [
      'Deteksi sheet & header otomatis + UI pemetaan kolom manual untuk 5 kategori',
      'Pencocokan ketat berdasarkan NISN/NIK/NIP/NUPTK/NPSN tanpa update berbasis nama saja',
      'Progress bar eksekusi batch dan laporan 7 metrik hasil impor',
    ],
  },
  {
    id: 'laporan',
    label: 'Laporan',
    section: 'Integrasi & Laporan',
    phase: 5,
    description: '10 kategori laporan kesiswaan dan alumni dengan ekspor nyata ke PDF formal, Excel (XLSX), dan CSV.',
    tables: ['students', 'classes', 'student_enrollments', 'student_transfers', 'student_graduations'],
    allowedRoles: ['administrator', 'operator', 'kepala_sekolah', 'viewer'],
    plannedFeatures: [
      'Filter seluruh siswa, aktif, per kelas, jenis kelamin, tahun masuk, pindahan, lulus, keluar, kelengkapan data, dan alumni',
      'Ekspor PDF formal A4/F4 dengan kop sekolah, nomor halaman, dan tanda tangan Kepala Sekolah',
      'Ekspor spreadsheet Excel (XLSX) dan CSV UTF-8',
    ],
  },
  {
    id: 'cetak-buku-induk',
    label: 'Cetak Buku Induk',
    section: 'Integrasi & Laporan',
    phase: 5,
    description: 'Pencetakan Lembar Buku Induk Siswa 6 Bagian resmi (A4 / F4 215×330mm) dengan kop sekolah, pas foto, nomor halaman, dan tanda tangan Kepala Sekolah.',
    tables: ['schools', 'students', 'student_families', 'student_education', 'student_health', 'student_achievements', 'student_enrollments', 'student_transfers', 'student_graduations'],
    allowedRoles: ['administrator', 'operator', 'kepala_sekolah', 'viewer'],
    plannedFeatures: [
      'Format formal 6 bagian dengan page-break-inside: avoid untuk cetak per siswa, per kelas, maupun massal',
      'Print Preview (@media print), Export PDF (jsPDF A4/F4), dan Export Excel',
      'Kop sekolah + logo dan blok tanda tangan Kepala Sekolah otomatis dari Pengaturan Sekolah',
    ],
  },
  {
    id: 'pengaturan-sekolah',
    label: 'Pengaturan Sekolah',
    section: 'Administrasi Sistem',
    phase: 2,
    description: 'Pengelolaan profil satuan pendidikan (NPSN, NSS, jenjang, akreditasi, Kepala Sekolah, logo, format cetak A4/F4, dan periode aktif).',
    tables: ['schools', 'academic_years'],
    allowedRoles: ['administrator', 'kepala_sekolah'],
    plannedFeatures: [
      'Pemilihan jenjang SD/MI, SMP/MTs, SMA/MA, atau SMK dan format cetak A4/F4',
      'Unggah logo resmi ke bucket school-assets dengan sinkronisasi otomatis ke Header & Sidebar',
      'Konfigurasi identitas penandatangan resmi Buku Induk dan periode aktif',
    ],
  },
  {
    id: 'manajemen-pengguna',
    label: 'Manajemen Pengguna',
    section: 'Administrasi Sistem',
    phase: 2,
    description: 'Pengelolaan akun staf, penetapan 4 role (Administrator, Operator, Kepala Sekolah, Viewer), status aktif, dan reset password.',
    tables: ['user_profiles', 'activity_logs'],
    allowedRoles: ['administrator'],
    plannedFeatures: [
      'Tambah akun, edit profil, atur role, dan aktif/nonaktifkan akun pengguna',
      'Proteksi UI dan trigger database yang melarang perubahan role milik sendiri',
      'Pengiriman email reset password melalui Supabase Auth',
    ],
  },
  {
    id: 'log-aktivitas',
    label: 'Log Aktivitas',
    section: 'Administrasi Sistem',
    phase: 1,
    description: 'Jejak audit append-only seluruh aksi login, logout, perubahan data, pencetakan, dan konfigurasi sistem.',
    tables: ['activity_logs', 'user_profiles'],
    allowedRoles: ['administrator', 'operator', 'kepala_sekolah', 'viewer'],
    plannedFeatures: [
      'Pencatatan otomatis menggunakan helper logActivity() ke tabel activity_logs',
      'Filter berdasarkan aksi, entitas, dan kata kunci secara langsung',
      'Kebijakan RLS append-only agar catatan audit tidak dapat diubah atau dihapus',
    ],
  },
  {
    id: 'backup-restore',
    label: 'Backup & Restore',
    section: 'Administrasi Sistem',
    phase: 5,
    description: 'Ekspor seluruh tabel relasional ke berkas JSON dan pemulihan (Restore) dengan validasi struktur, pratinjau jumlah baris, serta konfirmasi ganda khusus Administrator.',
    tables: ['schools', 'students', 'student_families', 'student_enrollments', 'activity_logs'],
    allowedRoles: ['administrator'],
    plannedFeatures: [
      'Ekspor arsip JSON seluruh 16 tabel relasional sekolah',
      'Validasi struktur file backup dan pratinjau perbandingan jumlah baris sebelum restore',
      'Konfirmasi ganda sebelum pemulihan bertahap sesuai urutan relasi tabel',
    ],
  },
];

export function getNavItemById(id: MenuId): NavItemConfig {
  return NAVIGATION_ITEMS.find((item) => item.id === id) ?? NAVIGATION_ITEMS[0];
}
