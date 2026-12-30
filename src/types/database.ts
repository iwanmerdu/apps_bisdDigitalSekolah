export type UserRole = 'administrator' | 'operator' | 'kepala_sekolah' | 'viewer';

export type SchoolLevel = 'SD' | 'MI' | 'SMP' | 'MTs' | 'SMA' | 'MA' | 'SMK';

export type PrintFormat = 'A4' | 'F4';

export type Gender = 'L' | 'P';

export type StudentStatus =
  | 'aktif'
  | 'lulus'
  | 'pindah'
  | 'mutasi_keluar'
  | 'keluar'
  | 'meninggal'
  | 'nonaktif';

export type EnrollmentStatus =
  | 'aktif'
  | 'naik_kelas'
  | 'tinggal_kelas'
  | 'lulus'
  | 'mutasi'
  | 'keluar';

export type PromotionDecision = 'naik_kelas' | 'tinggal_kelas' | 'akselerasi';

export type TransferType = 'masuk' | 'keluar';

export type AlumniNextStatus =
  | 'melanjutkan_sekolah'
  | 'kuliah'
  | 'bekerja'
  | 'wirausaha'
  | 'mencari_kerja'
  | 'lainnya';

export type RegistrationType = 'baru' | 'pindahan' | 'kembali';

export type FamilyRelationType = 'ayah' | 'ibu' | 'wali';

export type AchievementCategory =
  | 'akademik'
  | 'non_akademik'
  | 'olahraga'
  | 'seni'
  | 'keagamaan'
  | 'teknologi'
  | 'lainnya';

export type AchievementLevel =
  | 'sekolah'
  | 'kecamatan'
  | 'kabupaten'
  | 'provinsi'
  | 'nasional'
  | 'internasional';

export type StudentNoteType =
  | 'akademik'
  | 'perilaku'
  | 'konseling'
  | 'kesehatan'
  | 'prestasi'
  | 'khusus';

export type StudentDocumentType =
  | 'pas_foto'
  | 'akta_lahir'
  | 'kartu_keluarga'
  | 'ijazah_sebelumnya'
  | 'skhun'
  | 'kip_pkh'
  | 'rapor'
  | 'surat_pindah'
  | 'sertifikat'
  | 'lainnya';

export interface School {
  id: string;
  npsn: string;
  nss: string | null;
  name: string;
  level: SchoolLevel;
  status: 'Negeri' | 'Swasta';
  accreditation: string | null;
  address: string | null;
  village?: string | null;
  district?: string | null;
  regency: string | null;
  province: string | null;
  postal_code?: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  headmaster_name: string | null;
  headmaster_nip: string | null;
  logo_url: string | null;
  stamp_url?: string | null;
  letterhead_url?: string | null;
  default_print_format?: PrintFormat | null;
  created_at: string;
  updated_at: string;
}

export interface UserProfile {
  id: string;
  school_id: string | null;
  full_name: string;
  email: string;
  nip: string | null;
  phone: string | null;
  avatar_url: string | null;
  role: UserRole;
  is_active: boolean;
  last_login_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AcademicYear {
  id: string;
  school_id: string;
  name: string;
  semester: 1 | 2;
  start_date: string;
  end_date: string;
  curriculum: string | null;
  is_active: boolean;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface Teacher {
  id: string;
  school_id: string;
  user_id: string | null;
  nip: string | null;
  nuptk: string | null;
  full_name: string;
  front_title: string | null;
  back_title: string | null;
  gender: Gender;
  birth_place: string | null;
  birth_date: string | null;
  religion: string | null;
  employment_status: string | null;
  ptk_type: string | null;
  education_level: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  photo_url: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface ClassRoom {
  id: string;
  school_id: string;
  academic_year_id: string;
  homeroom_teacher_id: string | null;
  name: string;
  grade_level: number;
  major_program: string | null;
  room_number: string | null;
  capacity: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  academic_years?: Pick<AcademicYear, 'id' | 'name' | 'semester' | 'is_active'> | null;
  teachers?: Pick<Teacher, 'id' | 'full_name' | 'front_title' | 'back_title' | 'nip'> | null;
}

export interface Student {
  id: string;
  school_id: string;
  nis: string;
  nisn: string | null;
  nik: string | null;
  kk_number: string | null;
  full_name: string;
  nickname: string | null;
  gender: Gender;
  birth_place: string | null;
  birth_date: string | null;
  religion: string | null;
  citizenship: string;
  child_order: number | null;
  total_siblings: number | null;
  step_siblings?: number | null;
  adopted_siblings?: number | null;
  orphan_status?: string | null;
  daily_language?: string | null;
  address: string | null;
  rt?: string | null;
  rw?: string | null;
  village?: string | null;
  district?: string | null;
  regency?: string | null;
  province?: string | null;
  postal_code?: string | null;
  living_with?: string | null;
  phone: string | null;
  email: string | null;
  photo_url: string | null;
  entry_date: string | null;
  entry_grade: number | null;
  registration_type: RegistrationType;
  status: StudentStatus;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface StudentFamily {
  id: string;
  student_id: string;
  relation_type: FamilyRelationType;
  full_name: string;
  nik: string | null;
  birth_place: string | null;
  birth_date: string | null;
  religion: string | null;
  citizenship: string | null;
  education_level: string | null;
  occupation: string | null;
  monthly_income: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  is_alive: boolean;
  is_primary_contact: boolean;
  relationship_detail?: string | null;
  created_at: string;
  updated_at: string;
}

export interface StudentEducation {
  id: string;
  student_id: string;
  entry_type: 'asal_sekolah' | 'pindahan' | 'paud_tk';
  previous_school_name: string;
  previous_school_npsn: string | null;
  previous_school_address: string | null;
  certificate_number: string | null;
  certificate_date: string | null;
  skhun_number: string | null;
  study_duration_years: number | null;
  transfer_from_grade: number | null;
  transfer_date: string | null;
  transfer_reason: string | null;
  registration_number?: string | null;
  admission_path?: string | null;
  initial_class_name?: string | null;
  entry_year?: number | null;
  created_at: string;
  updated_at: string;
}

export interface StudentHealth {
  id: string;
  student_id: string;
  blood_type: 'A' | 'B' | 'AB' | 'O' | 'Tidak Diketahui';
  rhesus: '+' | '-' | 'Tidak Diketahui';
  height_cm: number | null;
  weight_kg: number | null;
  head_circumference_cm: number | null;
  special_needs: string | null;
  disease_history: string | null;
  allergies: string | null;
  physical_disabilities: string | null;
  vaccination_notes: string | null;
  notes?: string | null;
  last_checkup_date: string | null;
  created_at: string;
  updated_at: string;
}

export interface StudentAchievement {
  id: string;
  student_id: string;
  academic_year_id: string | null;
  category: AchievementCategory;
  level: AchievementLevel;
  title: string;
  organizer: string | null;
  achievement_year: number | null;
  rank_position: string | null;
  certificate_number: string | null;
  certificate_url: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface StudentNote {
  id: string;
  student_id: string;
  academic_year_id: string | null;
  note_type: StudentNoteType;
  note_date: string;
  title: string;
  content: string;
  is_confidential: boolean;
  author_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface StudentDocument {
  id: string;
  student_id: string;
  document_type: StudentDocumentType;
  title: string;
  file_path: string;
  file_name: string;
  mime_type: string | null;
  file_size_bytes: number | null;
  is_verified: boolean;
  verified_by: string | null;
  verified_at: string | null;
  uploaded_by: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface StudentEnrollment {
  id: string;
  student_id: string;
  class_id: string;
  academic_year_id: string;
  enrollment_date: string;
  status: EnrollmentStatus;
  attendance_number: number | null;
  notes: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface StudentPromotion {
  id: string;
  student_id: string;
  from_academic_year_id: string;
  to_academic_year_id: string | null;
  from_class_id: string;
  to_class_id: string | null;
  decision: PromotionDecision;
  decision_date: string;
  decree_number: string | null;
  average_score: number | null;
  notes: string | null;
  processed_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface StudentTransfer {
  id: string;
  student_id: string;
  academic_year_id: string | null;
  transfer_type: TransferType;
  transfer_date: string;
  letter_number: string | null;
  origin_school_name: string | null;
  origin_school_npsn: string | null;
  destination_school_name: string | null;
  destination_school_npsn: string | null;
  destination_address: string | null;
  grade_at_transfer: number | null;
  reason: string | null;
  document_url: string | null;
  approved_by: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface StudentGraduation {
  id: string;
  student_id: string;
  academic_year_id: string;
  last_class_id: string | null;
  graduation_date: string;
  graduation_year?: number | null;
  graduation_status: 'lulus' | 'tidak_lulus';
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
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface StudentDashboardRow {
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
  photo_url: string | null;
  entry_date: string | null;
  registration_type: RegistrationType;
  status: StudentStatus;
}

export interface ActivityLog {
  id: string;
  user_id: string | null;
  user_email: string | null;
  user_role: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  description: string;
  metadata: Record<string, unknown>;
  ip_address: string | null;
  user_agent: string | null;
  created_at: string;
}

export type MenuId =
  | 'dashboard'
  | 'data-induk-siswa'
  | 'penerimaan-siswa-baru'
  | 'orang-tua-wali'
  | 'guru-ptk'
  | 'kelas-rombel'
  | 'tahun-pelajaran'
  | 'riwayat-pendidikan'
  | 'kenaikan-kelas'
  | 'mutasi'
  | 'kelulusan'
  | 'alumni'
  | 'import-dapodik'
  | 'laporan'
  | 'cetak-buku-induk'
  | 'pengaturan-sekolah'
  | 'manajemen-pengguna'
  | 'log-aktivitas'
  | 'backup-restore';

export const ROLE_LABELS: Record<UserRole, string> = {
  administrator: 'Administrator',
  operator: 'Operator Sekolah',
  kepala_sekolah: 'Kepala Sekolah',
  viewer: 'Viewer',
};

export const ROLE_DESCRIPTIONS: Record<UserRole, string> = {
  administrator: 'Akses penuh seluruh modul, konfigurasi sekolah, manajemen pengguna, dan cadangan data.',
  operator: 'Pengelolaan operasional data induk siswa, rombel, mutasi, kenaikan kelas, dan impor Dapodik.',
  kepala_sekolah: 'Pemantauan menyeluruh, persetujuan mutasi & kenaikan kelas, laporan, dan audit aktivitas.',
  viewer: 'Akses baca untuk penelusuran data induk siswa, statistik, dan pencetakan laporan non-rahasia.',
};

export const STUDENT_STATUS_LABELS: Record<StudentStatus, string> = {
  aktif: 'Aktif',
  lulus: 'Lulus',
  pindah: 'Pindah',
  mutasi_keluar: 'Mutasi Keluar',
  keluar: 'Keluar',
  meninggal: 'Meninggal',
  nonaktif: 'Diarsipkan',
};

export const ENROLLMENT_STATUS_LABELS: Record<EnrollmentStatus, string> = {
  aktif: 'Aktif di Kelas',
  naik_kelas: 'Naik Kelas',
  tinggal_kelas: 'Tinggal Kelas',
  lulus: 'Lulus',
  mutasi: 'Mutasi / Pindah',
  keluar: 'Keluar',
};

export const PROMOTION_DECISION_LABELS: Record<PromotionDecision, string> = {
  naik_kelas: 'Naik Kelas',
  tinggal_kelas: 'Tinggal Kelas',
  akselerasi: 'Akselerasi',
};

export const ALUMNI_NEXT_STATUS_LABELS: Record<AlumniNextStatus, string> = {
  melanjutkan_sekolah: 'Melanjutkan Sekolah',
  kuliah: 'Kuliah / Perguruan Tinggi',
  bekerja: 'Bekerja',
  wirausaha: 'Wirausaha',
  mencari_kerja: 'Belum / Mencari Kerja',
  lainnya: 'Lainnya',
};

export const DOCUMENT_TYPE_LABELS: Record<StudentDocumentType, string> = {
  kartu_keluarga: 'Kartu Keluarga (KK)',
  akta_lahir: 'Akta Kelahiran',
  ijazah_sebelumnya: 'Ijazah Sebelumnya',
  surat_pindah: 'Surat Pindah / Mutasi',
  skhun: 'SKHUN / SHUN',
  kip_pkh: 'KIP / PKH / KKS',
  rapor: 'Rapor',
  sertifikat: 'Sertifikat / Piagam',
  pas_foto: 'Pas Foto',
  lainnya: 'Dokumen Lainnya',
};

export function formatTeacherDisplayName(
  teacher: Pick<Teacher, 'full_name' | 'front_title' | 'back_title'>,
): string {
  const prefix = teacher.front_title?.trim() ? `${teacher.front_title.trim()} ` : '';
  const suffix = teacher.back_title?.trim() ? `, ${teacher.back_title.trim()}` : '';
  return `${prefix}${teacher.full_name}${suffix}`;
}
