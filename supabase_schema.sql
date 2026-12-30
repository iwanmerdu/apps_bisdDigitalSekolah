-- ============================================================================
-- APLIKASI BUKU INDUK SISWA DIGITAL (BISD)
-- Skema Database PostgreSQL / Supabase — Tahap 1
-- Mendukung Jenjang: SD/MI, SMP/MTs, SMA/MA, dan SMK
-- ============================================================================
-- Cara menjalankan:
-- 1. Buka Dashboard Supabase -> SQL Editor -> New Query
-- 2. Tempel seluruh isi file ini lalu klik "Run"
-- 3. Setelah membuat akun pertama di Authentication -> Users, jalankan:
--    UPDATE public.user_profiles
--    SET role = 'administrator', is_active = true
--    WHERE email = 'admin@sekolah.sch.id';
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ============================================================================
-- 1. FUNGSI TRIGGER UNIVERSAL: updated_at
-- ============================================================================
CREATE OR REPLACE FUNCTION public.handle_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

-- ============================================================================
-- 2. 17 TABEL RELASIONAL UTAMA
-- ============================================================================

-- 2.1 Tabel Identitas Sekolah
CREATE TABLE IF NOT EXISTS public.schools (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  npsn VARCHAR(16) NOT NULL UNIQUE,
  nss VARCHAR(30),
  name VARCHAR(200) NOT NULL,
  level VARCHAR(10) NOT NULL CHECK (level IN ('SD', 'MI', 'SMP', 'MTs', 'SMA', 'MA', 'SMK')),
  status VARCHAR(20) NOT NULL DEFAULT 'Negeri' CHECK (status IN ('Negeri', 'Swasta')),
  accreditation VARCHAR(10) CHECK (accreditation IN ('A', 'B', 'C', 'Belum Terakreditasi')),
  address TEXT,
  village VARCHAR(120),
  district VARCHAR(120),
  regency VARCHAR(120),
  province VARCHAR(120),
  postal_code VARCHAR(10),
  phone VARCHAR(30),
  email VARCHAR(150),
  website VARCHAR(200),
  headmaster_name VARCHAR(150),
  headmaster_nip VARCHAR(30),
  logo_url TEXT,
  stamp_url TEXT,
  letterhead_url TEXT,
  default_print_format VARCHAR(10) NOT NULL DEFAULT 'F4' CHECK (default_print_format IN ('A4', 'F4')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Migrasi aman untuk database Tahap 1 yang sudah ada
ALTER TABLE public.schools
  ADD COLUMN IF NOT EXISTS default_print_format VARCHAR(10) NOT NULL DEFAULT 'F4'
  CHECK (default_print_format IN ('A4', 'F4'));

-- 2.2 Tabel Profil Pengguna (relasi 1-to-1 ke auth.users)
CREATE TABLE IF NOT EXISTS public.user_profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  school_id UUID REFERENCES public.schools(id) ON DELETE SET NULL,
  full_name VARCHAR(150) NOT NULL,
  email VARCHAR(255) NOT NULL UNIQUE,
  nip VARCHAR(30),
  phone VARCHAR(30),
  avatar_url TEXT,
  role VARCHAR(20) NOT NULL DEFAULT 'viewer'
    CHECK (role IN ('administrator', 'operator', 'kepala_sekolah', 'viewer')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2.3 Tabel Tahun Pelajaran & Semester
CREATE TABLE IF NOT EXISTS public.academic_years (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  name VARCHAR(20) NOT NULL, -- Contoh: 2025/2026
  semester SMALLINT NOT NULL CHECK (semester IN (1, 2)),
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  curriculum VARCHAR(80) DEFAULT 'Kurikulum Merdeka',
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_academic_years_school_name_sem UNIQUE (school_id, name, semester),
  CONSTRAINT chk_academic_years_date_range CHECK (end_date >= start_date)
);

-- Hanya boleh ada 1 tahun pelajaran aktif per sekolah
CREATE UNIQUE INDEX IF NOT EXISTS idx_academic_years_single_active
  ON public.academic_years (school_id)
  WHERE is_active = TRUE;

-- 2.4 Tabel Guru & PTK
CREATE TABLE IF NOT EXISTS public.teachers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  user_id UUID UNIQUE REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  nip VARCHAR(30),
  nuptk VARCHAR(30),
  full_name VARCHAR(150) NOT NULL,
  front_title VARCHAR(30),
  back_title VARCHAR(50),
  gender CHAR(1) NOT NULL CHECK (gender IN ('L', 'P')),
  birth_place VARCHAR(100),
  birth_date DATE,
  religion VARCHAR(30),
  employment_status VARCHAR(40), -- PNS, PPPK, GTY, GTT, Honorer
  ptk_type VARCHAR(60),          -- Guru Kelas, Guru Mapel, Guru BK, Kepala Sekolah, TU
  education_level VARCHAR(30),
  phone VARCHAR(30),
  email VARCHAR(150),
  address TEXT,
  photo_url TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_teachers_nip_unique
  ON public.teachers (school_id, nip)
  WHERE nip IS NOT NULL AND btrim(nip) <> '';

CREATE UNIQUE INDEX IF NOT EXISTS idx_teachers_nuptk_unique
  ON public.teachers (school_id, nuptk)
  WHERE nuptk IS NOT NULL AND btrim(nuptk) <> '';

-- 2.5 Tabel Kelas / Rombongan Belajar (Rombel)
CREATE TABLE IF NOT EXISTS public.classes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  academic_year_id UUID NOT NULL REFERENCES public.academic_years(id) ON DELETE RESTRICT,
  homeroom_teacher_id UUID REFERENCES public.teachers(id) ON DELETE SET NULL,
  name VARCHAR(50) NOT NULL,           -- Contoh: VII-A, X-TKJ-1
  grade_level SMALLINT NOT NULL CHECK (grade_level BETWEEN 1 AND 13),
  major_program VARCHAR(100),          -- Jurusan / Kompetensi Keahlian (SMA/MA/SMK)
  room_number VARCHAR(30),
  capacity SMALLINT NOT NULL DEFAULT 36 CHECK (capacity > 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_classes_school_year_name UNIQUE (school_id, academic_year_id, name)
);

-- 2.6 Tabel Data Induk Siswa
CREATE TABLE IF NOT EXISTS public.students (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  nis VARCHAR(30) NOT NULL UNIQUE,
  nisn VARCHAR(20),
  nik VARCHAR(20),
  kk_number VARCHAR(20),
  full_name VARCHAR(150) NOT NULL,
  nickname VARCHAR(60),
  gender CHAR(1) NOT NULL CHECK (gender IN ('L', 'P')),
  birth_place VARCHAR(100),
  birth_date DATE,
  religion VARCHAR(30),
  citizenship VARCHAR(40) NOT NULL DEFAULT 'WNI',
  child_order SMALLINT CHECK (child_order IS NULL OR child_order > 0),
  total_siblings SMALLINT DEFAULT 0 CHECK (total_siblings >= 0),
  step_siblings SMALLINT DEFAULT 0 CHECK (step_siblings >= 0),
  adopted_siblings SMALLINT DEFAULT 0 CHECK (adopted_siblings >= 0),
  orphan_status VARCHAR(30) DEFAULT 'Lengkap'
    CHECK (orphan_status IN ('Lengkap', 'Yatim', 'Piatu', 'Yatim Piatu')),
  daily_language VARCHAR(80) DEFAULT 'Bahasa Indonesia',
  address TEXT,
  rt VARCHAR(10),
  rw VARCHAR(10),
  hamlet VARCHAR(100),
  village VARCHAR(120),
  district VARCHAR(120),
  regency VARCHAR(120),
  province VARCHAR(120),
  postal_code VARCHAR(10),
  living_with VARCHAR(60),
  distance_to_school_km NUMERIC(6, 2),
  transport_mode VARCHAR(60),
  phone VARCHAR(30),
  email VARCHAR(150),
  kip_number VARCHAR(40),
  pkh_number VARCHAR(40),
  kks_number VARCHAR(40),
  photo_url TEXT,
  entry_date DATE,
  entry_grade SMALLINT CHECK (entry_grade IS NULL OR entry_grade BETWEEN 1 AND 13),
  registration_type VARCHAR(20) NOT NULL DEFAULT 'baru'
    CHECK (registration_type IN ('baru', 'pindahan', 'kembali')),
  status VARCHAR(20) NOT NULL DEFAULT 'aktif'
    CHECK (status IN ('aktif', 'lulus', 'pindah', 'mutasi_keluar', 'keluar', 'meninggal', 'nonaktif')),
  created_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  updated_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Pastikan constraint status students pada database lama juga mengizinkan nilai 'pindah'
DO $$
BEGIN
  ALTER TABLE public.students DROP CONSTRAINT IF EXISTS students_status_check;
  ALTER TABLE public.students
    ADD CONSTRAINT students_status_check
    CHECK (status IN ('aktif', 'lulus', 'pindah', 'mutasi_keluar', 'keluar', 'meninggal', 'nonaktif'));
EXCEPTION WHEN undefined_table THEN
  NULL;
END $$;

-- Partial unique index untuk NISN (unik hanya jika terisi / tidak NULL)
CREATE UNIQUE INDEX IF NOT EXISTS idx_students_nisn_unique
  ON public.students (nisn)
  WHERE nisn IS NOT NULL AND btrim(nisn) <> '';

-- 2.7 Tabel Data Orang Tua / Wali Siswa
CREATE TABLE IF NOT EXISTS public.student_families (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  relation_type VARCHAR(15) NOT NULL CHECK (relation_type IN ('ayah', 'ibu', 'wali')),
  full_name VARCHAR(150) NOT NULL,
  nik VARCHAR(20),
  birth_place VARCHAR(100),
  birth_date DATE,
  religion VARCHAR(30),
  citizenship VARCHAR(40) DEFAULT 'WNI',
  education_level VARCHAR(50),
  occupation VARCHAR(100),
  monthly_income VARCHAR(60),
  phone VARCHAR(30),
  email VARCHAR(150),
  address TEXT,
  is_alive BOOLEAN NOT NULL DEFAULT TRUE,
  is_primary_contact BOOLEAN NOT NULL DEFAULT FALSE,
  relationship_detail VARCHAR(60),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_student_families_student_relation UNIQUE (student_id, relation_type)
);

ALTER TABLE public.student_families
  ADD COLUMN IF NOT EXISTS relationship_detail VARCHAR(60);

-- 2.8 Tabel Riwayat Pendidikan Sebelumnya
CREATE TABLE IF NOT EXISTS public.student_education (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  entry_type VARCHAR(20) NOT NULL DEFAULT 'asal_sekolah'
    CHECK (entry_type IN ('asal_sekolah', 'pindahan', 'paud_tk')),
  previous_school_name VARCHAR(200) NOT NULL,
  previous_school_npsn VARCHAR(16),
  previous_school_address TEXT,
  certificate_number VARCHAR(80),
  certificate_date DATE,
  skhun_number VARCHAR(80),
  study_duration_years SMALLINT,
  transfer_from_grade SMALLINT,
  transfer_date DATE,
  transfer_reason TEXT,
  registration_number VARCHAR(60),
  admission_path VARCHAR(60),
  initial_class_name VARCHAR(50),
  entry_year SMALLINT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.student_education
  ADD COLUMN IF NOT EXISTS registration_number VARCHAR(60),
  ADD COLUMN IF NOT EXISTS admission_path VARCHAR(60),
  ADD COLUMN IF NOT EXISTS initial_class_name VARCHAR(50),
  ADD COLUMN IF NOT EXISTS entry_year SMALLINT;

-- 2.9 Tabel Kesehatan & Fisik Siswa
CREATE TABLE IF NOT EXISTS public.student_health (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL UNIQUE REFERENCES public.students(id) ON DELETE CASCADE,
  blood_type VARCHAR(20) DEFAULT 'Tidak Diketahui'
    CHECK (blood_type IN ('A', 'B', 'AB', 'O', 'Tidak Diketahui')),
  rhesus VARCHAR(20) DEFAULT 'Tidak Diketahui'
    CHECK (rhesus IN ('+', '-', 'Tidak Diketahui')),
  height_cm NUMERIC(5, 2),
  weight_kg NUMERIC(5, 2),
  head_circumference_cm NUMERIC(5, 2),
  special_needs VARCHAR(150),
  disease_history TEXT,
  allergies TEXT,
  physical_disabilities TEXT,
  vaccination_notes TEXT,
  notes TEXT,
  last_checkup_date DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.student_health
  ADD COLUMN IF NOT EXISTS notes TEXT;

-- 2.10 Tabel Prestasi & Beasiswa Siswa
CREATE TABLE IF NOT EXISTS public.student_achievements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  academic_year_id UUID REFERENCES public.academic_years(id) ON DELETE SET NULL,
  category VARCHAR(30) NOT NULL
    CHECK (category IN ('akademik', 'non_akademik', 'olahraga', 'seni', 'keagamaan', 'teknologi', 'lainnya')),
  level VARCHAR(30) NOT NULL
    CHECK (level IN ('sekolah', 'kecamatan', 'kabupaten', 'provinsi', 'nasional', 'internasional')),
  title VARCHAR(200) NOT NULL,
  organizer VARCHAR(180),
  achievement_year SMALLINT,
  rank_position VARCHAR(60),
  certificate_number VARCHAR(100),
  certificate_url TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2.11 Tabel Penempatan Kelas / Rombel Siswa
CREATE TABLE IF NOT EXISTS public.student_enrollments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  class_id UUID NOT NULL REFERENCES public.classes(id) ON DELETE RESTRICT,
  academic_year_id UUID NOT NULL REFERENCES public.academic_years(id) ON DELETE RESTRICT,
  enrollment_date DATE NOT NULL DEFAULT CURRENT_DATE,
  status VARCHAR(20) NOT NULL DEFAULT 'aktif'
    CHECK (status IN ('aktif', 'naik_kelas', 'tinggal_kelas', 'lulus', 'mutasi', 'keluar')),
  attendance_number SMALLINT,
  notes TEXT,
  created_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_student_enrollment_exact UNIQUE (student_id, class_id, academic_year_id)
);

-- Constraint Unik Parsial: Mencegah 1 siswa berstatus 'aktif' di 2 kelas pada periode (tahun pelajaran) yang sama
CREATE UNIQUE INDEX IF NOT EXISTS idx_student_enrollments_one_active_per_period
  ON public.student_enrollments (student_id, academic_year_id)
  WHERE status = 'aktif';

-- 2.12 Tabel Kenaikan Kelas
CREATE TABLE IF NOT EXISTS public.student_promotions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  from_academic_year_id UUID NOT NULL REFERENCES public.academic_years(id) ON DELETE RESTRICT,
  to_academic_year_id UUID REFERENCES public.academic_years(id) ON DELETE RESTRICT,
  from_class_id UUID NOT NULL REFERENCES public.classes(id) ON DELETE RESTRICT,
  to_class_id UUID REFERENCES public.classes(id) ON DELETE RESTRICT,
  decision VARCHAR(20) NOT NULL CHECK (decision IN ('naik_kelas', 'tinggal_kelas', 'akselerasi')),
  decision_date DATE NOT NULL DEFAULT CURRENT_DATE,
  decree_number VARCHAR(100),
  average_score NUMERIC(5, 2),
  notes TEXT,
  processed_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2.13 Tabel Mutasi Siswa (Masuk & Keluar)
CREATE TABLE IF NOT EXISTS public.student_transfers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  academic_year_id UUID REFERENCES public.academic_years(id) ON DELETE SET NULL,
  transfer_type VARCHAR(15) NOT NULL CHECK (transfer_type IN ('masuk', 'keluar')),
  transfer_date DATE NOT NULL,
  letter_number VARCHAR(100),
  origin_school_name VARCHAR(200),
  origin_school_npsn VARCHAR(16),
  destination_school_name VARCHAR(200),
  destination_school_npsn VARCHAR(16),
  destination_address TEXT,
  grade_at_transfer SMALLINT,
  reason TEXT,
  document_url TEXT,
  approved_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2.14 Tabel Kelulusan & Data Alumni
CREATE TABLE IF NOT EXISTS public.student_graduations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL UNIQUE REFERENCES public.students(id) ON DELETE CASCADE,
  academic_year_id UUID NOT NULL REFERENCES public.academic_years(id) ON DELETE RESTRICT,
  last_class_id UUID REFERENCES public.classes(id) ON DELETE SET NULL,
  graduation_date DATE NOT NULL,
  graduation_status VARCHAR(20) NOT NULL DEFAULT 'lulus'
    CHECK (graduation_status IN ('lulus', 'tidak_lulus')),
  graduation_year SMALLINT,
  diploma_number VARCHAR(100),
  skhu_number VARCHAR(100),
  skl_number VARCHAR(100),
  final_score NUMERIC(5, 2),
  next_status VARCHAR(40),
  continuing_to_school VARCHAR(200),
  continuing_major VARCHAR(150),
  alumni_phone VARCHAR(30),
  alumni_email VARCHAR(150),
  alumni_address TEXT,
  current_activity VARCHAR(150),
  notes TEXT,
  created_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.student_graduations
  ADD COLUMN IF NOT EXISTS graduation_year SMALLINT,
  ADD COLUMN IF NOT EXISTS skl_number VARCHAR(100),
  ADD COLUMN IF NOT EXISTS next_status VARCHAR(40);

-- 2.15 Tabel Dokumen Digital Siswa
CREATE TABLE IF NOT EXISTS public.student_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  document_type VARCHAR(30) NOT NULL
    CHECK (document_type IN (
      'pas_foto', 'akta_lahir', 'kartu_keluarga', 'ijazah_sebelumnya',
      'skhun', 'kip_pkh', 'rapor', 'surat_pindah', 'sertifikat', 'lainnya'
    )),
  title VARCHAR(200) NOT NULL,
  file_path TEXT NOT NULL,
  file_name VARCHAR(255) NOT NULL,
  mime_type VARCHAR(100),
  file_size_bytes BIGINT CHECK (file_size_bytes IS NULL OR file_size_bytes >= 0),
  is_verified BOOLEAN NOT NULL DEFAULT FALSE,
  verified_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  verified_at TIMESTAMPTZ,
  uploaded_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2.16 Tabel Catatan Khusus / Perkembangan Siswa
CREATE TABLE IF NOT EXISTS public.student_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  academic_year_id UUID REFERENCES public.academic_years(id) ON DELETE SET NULL,
  note_type VARCHAR(25) NOT NULL
    CHECK (note_type IN ('akademik', 'perilaku', 'konseling', 'kesehatan', 'prestasi', 'khusus')),
  note_date DATE NOT NULL DEFAULT CURRENT_DATE,
  title VARCHAR(200) NOT NULL,
  content TEXT NOT NULL,
  is_confidential BOOLEAN NOT NULL DEFAULT FALSE,
  author_id UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2.17 Tabel Log Aktivitas Sistem (Audit Trail)
CREATE TABLE IF NOT EXISTS public.activity_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  user_email VARCHAR(255),
  user_role VARCHAR(30),
  action VARCHAR(60) NOT NULL,      -- LOGIN, LOGOUT, CREATE, UPDATE, DELETE, EXPORT, IMPORT, PRINT
  entity_type VARCHAR(60) NOT NULL, -- auth, students, classes, schools, user_profiles, dll.
  entity_id VARCHAR(100),
  description TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::JSONB,
  ip_address VARCHAR(64),
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 3. INDEX PERFORMA & PENCARIAN
-- ============================================================================
CREATE INDEX IF NOT EXISTS idx_user_profiles_school_role ON public.user_profiles (school_id, role, is_active);
CREATE INDEX IF NOT EXISTS idx_academic_years_school ON public.academic_years (school_id, is_active);
CREATE INDEX IF NOT EXISTS idx_teachers_school_active ON public.teachers (school_id, is_active);
CREATE INDEX IF NOT EXISTS idx_classes_school_year ON public.classes (school_id, academic_year_id, grade_level);
CREATE INDEX IF NOT EXISTS idx_students_school_status ON public.students (school_id, status);
CREATE INDEX IF NOT EXISTS idx_students_full_name ON public.students (full_name);
CREATE INDEX IF NOT EXISTS idx_students_nis ON public.students (nis);
CREATE INDEX IF NOT EXISTS idx_student_families_student ON public.student_families (student_id);
CREATE INDEX IF NOT EXISTS idx_student_education_student ON public.student_education (student_id);
CREATE INDEX IF NOT EXISTS idx_student_achievements_student ON public.student_achievements (student_id, academic_year_id);
CREATE INDEX IF NOT EXISTS idx_student_enrollments_lookup ON public.student_enrollments (academic_year_id, class_id, status);
CREATE INDEX IF NOT EXISTS idx_student_promotions_student ON public.student_promotions (student_id, from_academic_year_id);
CREATE INDEX IF NOT EXISTS idx_student_transfers_student ON public.student_transfers (student_id, transfer_type, transfer_date);
CREATE INDEX IF NOT EXISTS idx_student_graduations_year ON public.student_graduations (academic_year_id, graduation_status);
CREATE INDEX IF NOT EXISTS idx_student_documents_student ON public.student_documents (student_id, document_type);
CREATE INDEX IF NOT EXISTS idx_student_notes_student ON public.student_notes (student_id, note_date DESC);
CREATE INDEX IF NOT EXISTS idx_activity_logs_created_at ON public.activity_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_activity_logs_user_action ON public.activity_logs (user_id, action, entity_type);

-- ============================================================================
-- 4. PASANG TRIGGER updated_at KE SELURUH 17 TABEL
-- ============================================================================
DO $$
DECLARE
  tbl TEXT;
  all_tables TEXT[] := ARRAY[
    'schools',
    'user_profiles',
    'academic_years',
    'teachers',
    'classes',
    'students',
    'student_families',
    'student_education',
    'student_health',
    'student_achievements',
    'student_enrollments',
    'student_promotions',
    'student_transfers',
    'student_graduations',
    'student_documents',
    'student_notes',
    'activity_logs'
  ];
BEGIN
  FOREACH tbl IN ARRAY all_tables LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_updated_at ON public.%I;', tbl, tbl);
    EXECUTE format(
      'CREATE TRIGGER trg_%I_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();',
      tbl, tbl
    );
  END LOOP;
END $$;

-- ============================================================================
-- 5. FUNGSI HELPER KEAMANAN & TRIGGER PROTEKSI ROLE
-- ============================================================================

-- Helper aman (SECURITY DEFINER) untuk menghindari rekursi RLS pada user_profiles
CREATE OR REPLACE FUNCTION public.get_my_profile_role()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role
  FROM public.user_profiles
  WHERE id = auth.uid() AND is_active = TRUE
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_active_user()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_profiles
    WHERE id = auth.uid() AND is_active = TRUE
  );
$$;

CREATE OR REPLACE FUNCTION public.has_any_role(allowed_roles TEXT[])
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_profiles
    WHERE id = auth.uid()
      AND is_active = TRUE
      AND role = ANY(allowed_roles)
  );
$$;

-- Trigger Proteksi: Melarang pengguna mengubah kolom role miliknya sendiri
-- sekaligus mencegah non-administrator mengubah role/status pengguna lain
CREATE OR REPLACE FUNCTION public.prevent_self_role_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Izinkan operasi dari SQL Editor / service_role / migrasi (auth.uid() IS NULL)
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  -- LARANGAN KERAS: Pengguna (termasuk administrator) tidak boleh mengubah role/status aktif dirinya sendiri
  IF OLD.id = auth.uid() THEN
    IF NEW.role IS DISTINCT FROM OLD.role THEN
      RAISE EXCEPTION 'Akses ditolak: pengguna tidak diperbolehkan mengubah kolom role miliknya sendiri.';
    END IF;
    IF NEW.is_active IS DISTINCT FROM OLD.is_active THEN
      RAISE EXCEPTION 'Akses ditolak: pengguna tidak diperbolehkan menonaktifkan/mengubah status miliknya sendiri.';
    END IF;
  END IF;

  -- Hanya administrator aktif yang boleh mengubah role atau is_active pengguna lain
  IF (NEW.role IS DISTINCT FROM OLD.role OR NEW.is_active IS DISTINCT FROM OLD.is_active)
     AND NOT public.has_any_role(ARRAY['administrator']) THEN
    RAISE EXCEPTION 'Akses ditolak: hanya administrator aktif yang dapat mengubah role atau status pengguna.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_self_role_change ON public.user_profiles;
CREATE TRIGGER trg_prevent_self_role_change
  BEFORE UPDATE ON public.user_profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_self_role_change();

-- Auto-sinkronisasi profil saat user baru dibuat di auth.users (default aman: 'viewer')
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.user_profiles (id, full_name, email, role, is_active)
  VALUES (
    NEW.id,
    COALESCE(NULLIF(NEW.raw_user_meta_data ->> 'full_name', ''), split_part(NEW.email, '@', 1)),
    NEW.email,
    'viewer',
    TRUE
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_auth_user();

-- ============================================================================
-- 5.5 HAK AKSES SQL EKSPLISIT (GRANT / REVOKE) UNTUK ROLE SUPABASE
--     RLS (Row Level Security) hanya bekerja SETELAH hak akses level SQL
--     (GRANT) diberikan ke role `authenticated` dan `service_role`.
-- ============================================================================

GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

-- Cabut akses langsung dari role anon (tidak login) untuk seluruh 17 tabel
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM anon, PUBLIC;

-- Berikan hak akses tabel operasional ke authenticated (dibatasi ketat oleh RLS 4 role)
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.schools,
  public.user_profiles,
  public.academic_years,
  public.teachers,
  public.classes,
  public.students,
  public.student_families,
  public.student_education,
  public.student_health,
  public.student_achievements,
  public.student_enrollments,
  public.student_promotions,
  public.student_transfers,
  public.student_graduations,
  public.student_documents,
  public.student_notes
TO authenticated;

-- Tabel activity_logs bersifat append-only: authenticated hanya boleh SELECT dan INSERT
GRANT SELECT, INSERT ON TABLE public.activity_logs TO authenticated;
REVOKE UPDATE, DELETE ON TABLE public.activity_logs FROM authenticated;

-- Hak akses penuh untuk service_role (backend/migrasi)
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated, service_role;

-- Hak eksekusi fungsi helper RLS untuk role authenticated
GRANT EXECUTE ON FUNCTION public.get_my_profile_role() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_active_user() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.has_any_role(TEXT[]) TO authenticated, service_role;

-- ============================================================================
-- 6. ROW LEVEL SECURITY (RLS) UNTUK 4 ROLE:
--    administrator | operator | kepala_sekolah | viewer
-- ============================================================================

-- Aktifkan RLS di semua 17 tabel
ALTER TABLE public.schools ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academic_years ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teachers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.classes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.students ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_families ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_education ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_health ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_achievements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_enrollments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_promotions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_transfers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_graduations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activity_logs ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- 6.1 Policy: schools
-- Semua user aktif bisa baca; hanya administrator yang bisa tambah/ubah/hapus
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "schools_select_active" ON public.schools;
CREATE POLICY "schools_select_active" ON public.schools
  FOR SELECT TO authenticated
  USING (public.is_active_user());

DROP POLICY IF EXISTS "schools_admin_all" ON public.schools;
CREATE POLICY "schools_admin_all" ON public.schools
  FOR ALL TO authenticated
  USING (public.has_any_role(ARRAY['administrator']))
  WITH CHECK (public.has_any_role(ARRAY['administrator']));

-- ----------------------------------------------------------------------------
-- 6.2 Policy: user_profiles
-- User bisa baca profilnya sendiri (dibutuhkan saat cek is_active waktu login),
-- Administrator & Kepala Sekolah bisa membaca semua profil,
-- User bisa memperbarui data non-role miliknya (kolom role dijaga trigger),
-- Administrator bisa mengelola semua profil (kecuali mengubah role diri sendiri).
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "profiles_select_self_or_leadership" ON public.user_profiles;
CREATE POLICY "profiles_select_self_or_leadership" ON public.user_profiles
  FOR SELECT TO authenticated
  USING (
    id = auth.uid()
    OR public.has_any_role(ARRAY['administrator', 'kepala_sekolah'])
  );

DROP POLICY IF EXISTS "profiles_insert_admin" ON public.user_profiles;
CREATE POLICY "profiles_insert_admin" ON public.user_profiles
  FOR INSERT TO authenticated
  WITH CHECK (public.has_any_role(ARRAY['administrator']));

DROP POLICY IF EXISTS "profiles_update_self_or_admin" ON public.user_profiles;
CREATE POLICY "profiles_update_self_or_admin" ON public.user_profiles
  FOR UPDATE TO authenticated
  USING (
    (id = auth.uid() AND is_active = TRUE)
    OR public.has_any_role(ARRAY['administrator'])
  )
  WITH CHECK (
    (id = auth.uid() AND is_active = TRUE)
    OR public.has_any_role(ARRAY['administrator'])
  );

DROP POLICY IF EXISTS "profiles_delete_admin" ON public.user_profiles;
CREATE POLICY "profiles_delete_admin" ON public.user_profiles
  FOR DELETE TO authenticated
  USING (public.has_any_role(ARRAY['administrator']) AND id <> auth.uid());

-- ----------------------------------------------------------------------------
-- 6.3 Policy Tabel Akademik & Kesiswaan Inti:
--     academic_years, teachers, classes, students, student_families,
--     student_education, student_health, student_achievements,
--     student_enrollments, student_graduations, student_documents
-- Baca: semua role aktif (administrator, operator, kepala_sekolah, viewer)
-- Tulis/Ubah/Hapus: administrator & operator
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  tbl TEXT;
  operational_tables TEXT[] := ARRAY[
    'academic_years',
    'teachers',
    'classes',
    'students',
    'student_families',
    'student_education',
    'student_health',
    'student_achievements',
    'student_enrollments',
    'student_graduations',
    'student_documents'
  ];
BEGIN
  FOREACH tbl IN ARRAY operational_tables LOOP
    EXECUTE format('DROP POLICY IF EXISTS "%I_select_active" ON public.%I;', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY "%I_select_active" ON public.%I FOR SELECT TO authenticated USING (public.is_active_user());',
      tbl, tbl
    );

    EXECUTE format('DROP POLICY IF EXISTS "%I_insert_admin_operator" ON public.%I;', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY "%I_insert_admin_operator" ON public.%I FOR INSERT TO authenticated WITH CHECK (public.has_any_role(ARRAY[''administrator'', ''operator'']));',
      tbl, tbl
    );

    EXECUTE format('DROP POLICY IF EXISTS "%I_update_admin_operator" ON public.%I;', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY "%I_update_admin_operator" ON public.%I FOR UPDATE TO authenticated USING (public.has_any_role(ARRAY[''administrator'', ''operator''])) WITH CHECK (public.has_any_role(ARRAY[''administrator'', ''operator'']));',
      tbl, tbl
    );

    EXECUTE format('DROP POLICY IF EXISTS "%I_delete_admin_operator" ON public.%I;', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY "%I_delete_admin_operator" ON public.%I FOR DELETE TO authenticated USING (public.has_any_role(ARRAY[''administrator'', ''operator'']));',
      tbl, tbl
    );
  END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- 6.4 Policy: student_promotions & student_transfers
-- Baca: semua role aktif
-- Tambah/Ubah: administrator, operator, kepala_sekolah (untuk persetujuan)
-- Hapus: administrator & operator
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  tbl TEXT;
  approval_tables TEXT[] := ARRAY['student_promotions', 'student_transfers'];
BEGIN
  FOREACH tbl IN ARRAY approval_tables LOOP
    EXECUTE format('DROP POLICY IF EXISTS "%I_select_active" ON public.%I;', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY "%I_select_active" ON public.%I FOR SELECT TO authenticated USING (public.is_active_user());',
      tbl, tbl
    );

    EXECUTE format('DROP POLICY IF EXISTS "%I_insert_staff" ON public.%I;', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY "%I_insert_staff" ON public.%I FOR INSERT TO authenticated WITH CHECK (public.has_any_role(ARRAY[''administrator'', ''operator'', ''kepala_sekolah'']));',
      tbl, tbl
    );

    EXECUTE format('DROP POLICY IF EXISTS "%I_update_staff" ON public.%I;', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY "%I_update_staff" ON public.%I FOR UPDATE TO authenticated USING (public.has_any_role(ARRAY[''administrator'', ''operator'', ''kepala_sekolah''])) WITH CHECK (public.has_any_role(ARRAY[''administrator'', ''operator'', ''kepala_sekolah'']));',
      tbl, tbl
    );

    EXECUTE format('DROP POLICY IF EXISTS "%I_delete_admin_operator" ON public.%I;', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY "%I_delete_admin_operator" ON public.%I FOR DELETE TO authenticated USING (public.has_any_role(ARRAY[''administrator'', ''operator'']));',
      tbl, tbl
    );
  END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- 6.5 Policy: student_notes
-- Catatan rahasia (is_confidential = true) hanya terlihat oleh administrator,
-- operator, dan kepala_sekolah; viewer hanya melihat catatan non-rahasia.
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "student_notes_select_policy" ON public.student_notes;
CREATE POLICY "student_notes_select_policy" ON public.student_notes
  FOR SELECT TO authenticated
  USING (
    public.has_any_role(ARRAY['administrator', 'operator', 'kepala_sekolah'])
    OR (public.has_any_role(ARRAY['viewer']) AND is_confidential = FALSE)
  );

DROP POLICY IF EXISTS "student_notes_write_policy" ON public.student_notes;
CREATE POLICY "student_notes_write_policy" ON public.student_notes
  FOR INSERT TO authenticated
  WITH CHECK (public.has_any_role(ARRAY['administrator', 'operator', 'kepala_sekolah']));

DROP POLICY IF EXISTS "student_notes_update_policy" ON public.student_notes;
CREATE POLICY "student_notes_update_policy" ON public.student_notes
  FOR UPDATE TO authenticated
  USING (
    public.has_any_role(ARRAY['administrator'])
    OR (public.has_any_role(ARRAY['operator', 'kepala_sekolah']) AND author_id = auth.uid())
  )
  WITH CHECK (
    public.has_any_role(ARRAY['administrator'])
    OR (public.has_any_role(ARRAY['operator', 'kepala_sekolah']) AND author_id = auth.uid())
  );

DROP POLICY IF EXISTS "student_notes_delete_policy" ON public.student_notes;
CREATE POLICY "student_notes_delete_policy" ON public.student_notes
  FOR DELETE TO authenticated
  USING (public.has_any_role(ARRAY['administrator', 'operator']));

-- ----------------------------------------------------------------------------
-- 6.6 Policy: activity_logs (Append-Only Audit Trail)
-- Semua user aktif boleh mencatat log miliknya sendiri (INSERT);
-- Administrator & Kepala Sekolah bisa membaca semua log;
-- Operator & Viewer hanya bisa membaca log miliknya sendiri;
-- Tidak ada policy UPDATE/DELETE agar jejak audit tidak dapat dimanipulasi.
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "activity_logs_select_policy" ON public.activity_logs;
CREATE POLICY "activity_logs_select_policy" ON public.activity_logs
  FOR SELECT TO authenticated
  USING (
    public.has_any_role(ARRAY['administrator', 'kepala_sekolah'])
    OR (public.is_active_user() AND user_id = auth.uid())
  );

DROP POLICY IF EXISTS "activity_logs_insert_policy" ON public.activity_logs;
CREATE POLICY "activity_logs_insert_policy" ON public.activity_logs
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_active_user()
    AND (user_id = auth.uid() OR user_id IS NULL)
  );

-- ============================================================================
-- 7. SUPABASE STORAGE BUCKETS & ACCESS POLICIES
--    Buckets: student-photos, student-documents, school-assets
-- ============================================================================

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  (
    'student-photos',
    'student-photos',
    FALSE,
    5242880, -- 5 MB
    ARRAY['image/jpeg', 'image/png', 'image/webp']
  ),
  (
    'student-documents',
    'student-documents',
    FALSE,
    10485760, -- 10 MB
    ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
  ),
  (
    'school-assets',
    'school-assets',
    TRUE,
    5242880, -- 5 MB
    ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml']
  )
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Policy Storage: student-photos (privat; baca semua user aktif, tulis admin & operator)
DROP POLICY IF EXISTS "student_photos_select" ON storage.objects;
CREATE POLICY "student_photos_select" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'student-photos' AND public.is_active_user());

DROP POLICY IF EXISTS "student_photos_insert" ON storage.objects;
CREATE POLICY "student_photos_insert" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'student-photos'
    AND public.has_any_role(ARRAY['administrator', 'operator'])
  );

DROP POLICY IF EXISTS "student_photos_update" ON storage.objects;
CREATE POLICY "student_photos_update" ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'student-photos'
    AND public.has_any_role(ARRAY['administrator', 'operator'])
  );

DROP POLICY IF EXISTS "student_photos_delete" ON storage.objects;
CREATE POLICY "student_photos_delete" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'student-photos'
    AND public.has_any_role(ARRAY['administrator', 'operator'])
  );

-- Policy Storage: student-documents (privat; baca semua user aktif, tulis admin & operator)
DROP POLICY IF EXISTS "student_documents_select" ON storage.objects;
CREATE POLICY "student_documents_select" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'student-documents' AND public.is_active_user());

DROP POLICY IF EXISTS "student_documents_insert" ON storage.objects;
CREATE POLICY "student_documents_insert" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'student-documents'
    AND public.has_any_role(ARRAY['administrator', 'operator'])
  );

DROP POLICY IF EXISTS "student_documents_update" ON storage.objects;
CREATE POLICY "student_documents_update" ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'student-documents'
    AND public.has_any_role(ARRAY['administrator', 'operator'])
  );

DROP POLICY IF EXISTS "student_documents_delete" ON storage.objects;
CREATE POLICY "student_documents_delete" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'student-documents'
    AND public.has_any_role(ARRAY['administrator', 'operator'])
  );

-- Policy Storage: school-assets (publik baca logo/kop surat; tulis khusus administrator)
DROP POLICY IF EXISTS "school_assets_select_public" ON storage.objects;
CREATE POLICY "school_assets_select_public" ON storage.objects
  FOR SELECT TO public
  USING (bucket_id = 'school-assets');

DROP POLICY IF EXISTS "school_assets_insert_admin" ON storage.objects;
CREATE POLICY "school_assets_insert_admin" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'school-assets'
    AND public.has_any_role(ARRAY['administrator'])
  );

DROP POLICY IF EXISTS "school_assets_update_admin" ON storage.objects;
CREATE POLICY "school_assets_update_admin" ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'school-assets'
    AND public.has_any_role(ARRAY['administrator'])
  );

DROP POLICY IF EXISTS "school_assets_delete_admin" ON storage.objects;
CREATE POLICY "school_assets_delete_admin" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'school-assets'
    AND public.has_any_role(ARRAY['administrator'])
  );

-- Segarkan cache skema & hak akses PostgREST agar perubahan langsung aktif
NOTIFY pgrst, 'reload schema';
