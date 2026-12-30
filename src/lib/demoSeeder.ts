import { getSupabaseClient } from './supabase';
import { logActivity } from './activityLogger';
import type { UserProfile } from '../types/database';

export interface SeedResult {
  ok: boolean;
  message: string;
  summary?: {
    schoolName: string;
    academicYears: number;
    teachers: number;
    classes: number;
    students: number;
    enrollments: number;
    graduations: number;
  };
}

/**
 * Seeder data demo idempoten khusus Administrator untuk menguji Dashboard Dinamis
 * dan Master Data Tahap 2 langsung di database Supabase.
 */
export async function runDemoSeeder(profile: UserProfile): Promise<SeedResult> {
  if (profile.role !== 'administrator') {
    return {
      ok: false,
      message: 'Hanya Administrator yang diizinkan menjalankan Seeder Data Demo.',
    };
  }

  const client = getSupabaseClient();
  if (!client) {
    return { ok: false, message: 'Klien Supabase belum dikonfigurasi.' };
  }

  try {
    // 1. Pastikan 1 Sekolah tersedia
    const { data: existingSchool, error: schoolReadErr } = await client
      .from('schools')
      .select('id, name, level')
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle();

    if (schoolReadErr) throw new Error(`Gagal membaca tabel schools: ${schoolReadErr.message}`);

    let schoolId = existingSchool?.id as string | undefined;
    let schoolName = (existingSchool?.name as string | undefined) ?? 'SMP Negeri 1 Nusantara';

    if (!schoolId) {
      const { data: createdSchool, error: schoolInsertErr } = await client
        .from('schools')
        .insert({
          npsn: '20219001',
          nss: '201026001001',
          name: 'SMP Negeri 1 Nusantara',
          level: 'SMP',
          status: 'Negeri',
          accreditation: 'A',
          address: 'Jl. Pendidikan Merdeka No. 45, Coblong',
          regency: 'Kota Bandung',
          province: 'Jawa Barat',
          phone: '(022) 2501234',
          email: 'tatausaha@smpn1nusantara.sch.id',
          website: 'https://smpn1nusantara.sch.id',
          headmaster_name: 'Drs. H. Ahmad Fauzi, M.Pd.',
          headmaster_nip: '197005141996031002',
        })
        .select('id, name')
        .single();

      if (schoolInsertErr || !createdSchool) {
        throw new Error(`Gagal membuat data sekolah demo: ${schoolInsertErr?.message ?? ''}`);
      }
      schoolId = createdSchool.id as string;
      schoolName = createdSchool.name as string;

      if (!profile.school_id) {
        await client
          .from('user_profiles')
          .update({ school_id: schoolId })
          .eq('id', profile.id);
      }
    }

    // 2. Pastikan 3 Tahun Pelajaran (2023/2024, 2024/2025, 2025/2026) tersedia
    const { data: existingYears } = await client
      .from('academic_years')
      .select('id, name, semester, is_active')
      .eq('school_id', schoolId);

    const hasActiveYear = (existingYears ?? []).some((y) => y.is_active);
    const demoYears = [
      {
        school_id: schoolId,
        name: '2023/2024',
        semester: 2,
        start_date: '2024-01-08',
        end_date: '2024-06-22',
        curriculum: 'Kurikulum Merdeka',
        is_active: false,
      },
      {
        school_id: schoolId,
        name: '2024/2025',
        semester: 2,
        start_date: '2025-01-06',
        end_date: '2025-06-21',
        curriculum: 'Kurikulum Merdeka',
        is_active: false,
      },
      {
        school_id: schoolId,
        name: '2025/2026',
        semester: 1,
        start_date: '2025-07-14',
        end_date: '2025-12-20',
        curriculum: 'Kurikulum Merdeka',
        is_active: !hasActiveYear,
      },
    ];

    for (const yr of demoYears) {
      const exists = (existingYears ?? []).some(
        (e) => e.name === yr.name && Number(e.semester) === yr.semester,
      );
      if (!exists) {
        await client.from('academic_years').insert(yr);
      }
    }

    const { data: allYears, error: yearsReloadErr } = await client
      .from('academic_years')
      .select('id, name, semester, is_active')
      .eq('school_id', schoolId);

    if (yearsReloadErr || !allYears || allYears.length === 0) {
      throw new Error('Gagal memuat tahun pelajaran setelah seeding.');
    }

    const activeYear = allYears.find((y) => y.is_active) ?? allYears[allYears.length - 1];
    const year2024 = allYears.find((y) => y.name === '2023/2024') ?? activeYear;
    const year2025 = allYears.find((y) => y.name === '2024/2025') ?? activeYear;

    // 3. Guru / PTK Demo (6 wali kelas + 2 staf PTK)
    const demoTeachers = [
      {
        nip: '198103152008011005',
        nuptk: '3647759660200011',
        full_name: 'Hendra Wijaya',
        back_title: 'S.Pd.',
        gender: 'L',
        ptk_type: 'Guru Mata Pelajaran',
        employment_status: 'PNS',
        education_level: 'S1 / D4',
        phone: '081223450001',
        email: 'hendra.wijaya@smpn1nusantara.sch.id',
      },
      {
        nip: '198407222010012014',
        nuptk: '4054762663300022',
        full_name: 'Ratna Sari Dewi',
        back_title: 'S.Pd., M.Pd.',
        gender: 'P',
        ptk_type: 'Guru Mata Pelajaran',
        employment_status: 'PNS',
        education_level: 'S2',
        phone: '081223450002',
        email: 'ratna.dewi@smpn1nusantara.sch.id',
      },
      {
        nip: '198711042014021003',
        nuptk: '5436765666200033',
        full_name: 'Agus Setiawan',
        back_title: 'S.Si.',
        gender: 'L',
        ptk_type: 'Guru Mata Pelajaran',
        employment_status: 'PNS',
        education_level: 'S1 / D4',
        phone: '081223450003',
        email: 'agus.setiawan@smpn1nusantara.sch.id',
      },
      {
        nip: '199002182019032008',
        nuptk: '6550768669300044',
        full_name: 'Nurul Hidayah',
        back_title: 'S.Pd.',
        gender: 'P',
        ptk_type: 'Guru Mata Pelajaran',
        employment_status: 'PPPK',
        education_level: 'S1 / D4',
        phone: '081223450004',
        email: 'nurul.hidayah@smpn1nusantara.sch.id',
      },
      {
        nip: '199108292020121009',
        nuptk: '7161769670200055',
        full_name: 'Dimas Pratama',
        back_title: 'S.Kom.',
        gender: 'L',
        ptk_type: 'Guru Mata Pelajaran',
        employment_status: 'PPPK',
        education_level: 'S1 / D4',
        phone: '081223450005',
        email: 'dimas.pratama@smpn1nusantara.sch.id',
      },
      {
        nip: '198605122011012011',
        nuptk: '8844764665300066',
        full_name: 'Lestari Handayani',
        back_title: 'S.Pd.',
        gender: 'P',
        ptk_type: 'Guru BK / Konselor',
        employment_status: 'PNS',
        education_level: 'S1 / D4',
        phone: '081223450006',
        email: 'lestari.h@smpn1nusantara.sch.id',
      },
      {
        nip: '197909032006041007',
        nuptk: '9235757658200077',
        full_name: 'Mulyono',
        back_title: 'S.Sos.',
        gender: 'L',
        ptk_type: 'Staf Tata Usaha',
        employment_status: 'PNS',
        education_level: 'S1 / D4',
        phone: '081223450007',
        email: 'mulyono.tu@smpn1nusantara.sch.id',
      },
      {
        nip: null,
        nuptk: '1948772673300088',
        full_name: 'Rina Kurniawati',
        back_title: 'S.Pd.',
        gender: 'P',
        ptk_type: 'Guru Mata Pelajaran',
        employment_status: 'GTY',
        education_level: 'S1 / D4',
        phone: '081223450008',
        email: 'rina.k@smpn1nusantara.sch.id',
      },
    ];

    const { data: existingTeachers } = await client
      .from('teachers')
      .select('id, nip, nuptk, full_name')
      .eq('school_id', schoolId);

    for (const tch of demoTeachers) {
      const exists = (existingTeachers ?? []).some(
        (e) =>
          (tch.nip && e.nip === tch.nip) ||
          (tch.nuptk && e.nuptk === tch.nuptk) ||
          e.full_name === tch.full_name,
      );
      if (!exists) {
        await client.from('teachers').insert({
          school_id: schoolId,
          ...tch,
          is_active: true,
        });
      }
    }

    const { data: allTeachers } = await client
      .from('teachers')
      .select('id, full_name')
      .eq('school_id', schoolId)
      .eq('is_active', true)
      .order('created_at', { ascending: true });

    const teacherIds = (allTeachers ?? []).map((t) => t.id as string);

    // 4. Kelas / Rombel Demo (6 kelas pada tahun pelajaran aktif)
    const demoClasses = [
      { name: 'VII-A', grade_level: 7, room_number: 'R-101', capacity: 32 },
      { name: 'VII-B', grade_level: 7, room_number: 'R-102', capacity: 32 },
      { name: 'VIII-A', grade_level: 8, room_number: 'R-201', capacity: 32 },
      { name: 'VIII-B', grade_level: 8, room_number: 'R-202', capacity: 32 },
      { name: 'IX-A', grade_level: 9, room_number: 'R-301', capacity: 32 },
      { name: 'IX-B', grade_level: 9, room_number: 'R-302', capacity: 32 },
    ];

    const { data: existingClasses } = await client
      .from('classes')
      .select('id, name, grade_level')
      .eq('school_id', schoolId)
      .eq('academic_year_id', activeYear.id);

    for (let i = 0; i < demoClasses.length; i++) {
      const cls = demoClasses[i];
      const exists = (existingClasses ?? []).some((e) => e.name === cls.name);
      if (!exists) {
        await client.from('classes').insert({
          school_id: schoolId,
          academic_year_id: activeYear.id,
          homeroom_teacher_id: teacherIds[i % Math.max(1, teacherIds.length)] ?? null,
          name: cls.name,
          grade_level: cls.grade_level,
          room_number: cls.room_number,
          capacity: cls.capacity,
          is_active: true,
        });
      }
    }

    const { data: allClasses } = await client
      .from('classes')
      .select('id, name, grade_level')
      .eq('school_id', schoolId)
      .eq('academic_year_id', activeYear.id)
      .order('grade_level', { ascending: true })
      .order('name', { ascending: true });

    const activeClassList = allClasses ?? [];

    // 5. Data Siswa Demo (36 siswa realistis lintas angkatan, gender, status, & kelengkapan)
    const demoStudents: Array<{
      nis: string;
      nisn: string | null;
      nik: string | null;
      full_name: string;
      gender: 'L' | 'P';
      birth_place: string;
      birth_date: string;
      religion: string;
      address: string | null;
      phone: string | null;
      entry_date: string;
      entry_grade: number;
      registration_type: 'baru' | 'pindahan';
      status: 'aktif' | 'lulus' | 'mutasi_keluar' | 'keluar';
      targetClassName?: string;
      gradYear?: '2024' | '2025';
      includeFamily?: boolean;
      includeHealth?: boolean;
    }> = [
      // Kelas VII-A (5 aktif, masuk 2025)
      { nis: '2526001', nisn: '0123456001', nik: '3273011205120001', full_name: 'Aditya Nugraha', gender: 'L', birth_place: 'Bandung', birth_date: '2012-05-12', religion: 'Islam', address: 'Jl. Dago Asri No. 12', phone: '081310001001', entry_date: '2025-07-14', entry_grade: 7, registration_type: 'baru', status: 'aktif', targetClassName: 'VII-A', includeFamily: true, includeHealth: true },
      { nis: '2526002', nisn: '0123456002', nik: '3273015408120002', full_name: 'Aulia Putri Ramadhani', gender: 'P', birth_place: 'Bandung', birth_date: '2012-08-14', religion: 'Islam', address: 'Jl. Dipatiukur No. 24', phone: '081310001002', entry_date: '2025-07-14', entry_grade: 7, registration_type: 'baru', status: 'aktif', targetClassName: 'VII-A', includeFamily: true, includeHealth: true },
      { nis: '2526003', nisn: '0123456003', nik: '3273011803120003', full_name: 'Bagas Prakoso', gender: 'L', birth_place: 'Cimahi', birth_date: '2012-03-18', religion: 'Islam', address: 'Jl. Sukajadi No. 88', phone: '081310001003', entry_date: '2025-07-14', entry_grade: 7, registration_type: 'baru', status: 'aktif', targetClassName: 'VII-A', includeFamily: true, includeHealth: false },
      { nis: '2526004', nisn: '0123456004', nik: null, full_name: 'Citra Kirana Maharani', gender: 'P', birth_place: 'Garut', birth_date: '2012-11-02', religion: 'Islam', address: 'Jl. Cihampelas No. 51', phone: null, entry_date: '2025-07-14', entry_grade: 7, registration_type: 'baru', status: 'aktif', targetClassName: 'VII-A', includeFamily: true, includeHealth: true },
      { nis: '2526005', nisn: '0123456005', nik: '3273012109120005', full_name: 'Daniel Kristianto', gender: 'L', birth_place: 'Bandung', birth_date: '2012-09-21', religion: 'Kristen', address: 'Jl. Setiabudi No. 19', phone: '081310001005', entry_date: '2025-07-14', entry_grade: 7, registration_type: 'baru', status: 'aktif', targetClassName: 'VII-A', includeFamily: true, includeHealth: true },
      // Kelas VII-B (5 aktif, masuk 2025)
      { nis: '2526006', nisn: '0123456006', nik: '3273014506120006', full_name: 'Dinda Safitri', gender: 'P', birth_place: 'Sumedang', birth_date: '2012-06-05', religion: 'Islam', address: 'Jl. Tubagus Ismail No. 9', phone: '081310001006', entry_date: '2025-07-14', entry_grade: 7, registration_type: 'baru', status: 'aktif', targetClassName: 'VII-B', includeFamily: true, includeHealth: true },
      { nis: '2526007', nisn: '0123456007', nik: '3273010904120007', full_name: 'Fajar Maulana', gender: 'L', birth_place: 'Bandung', birth_date: '2012-04-09', religion: 'Islam', address: 'Jl. Cisitu Baru No. 31', phone: '081310001007', entry_date: '2025-07-14', entry_grade: 7, registration_type: 'baru', status: 'aktif', targetClassName: 'VII-B', includeFamily: true, includeHealth: true },
      { nis: '2526008', nisn: null, nik: null, full_name: 'Gita Permatasari', gender: 'P', birth_place: 'Tasikmalaya', birth_date: '2012-10-17', religion: 'Islam', address: 'Jl. Cikutra Barat No. 7', phone: '081310001008', entry_date: '2025-08-04', entry_grade: 7, registration_type: 'pindahan', status: 'aktif', targetClassName: 'VII-B', includeFamily: false, includeHealth: false },
      { nis: '2526009', nisn: '0123456009', nik: '3273012701120009', full_name: 'Hafiz Ramadhan', gender: 'L', birth_place: 'Bandung', birth_date: '2012-01-27', religion: 'Islam', address: 'Jl. Antapani Lama No. 40', phone: '081310001009', entry_date: '2025-07-14', entry_grade: 7, registration_type: 'baru', status: 'aktif', targetClassName: 'VII-B', includeFamily: true, includeHealth: true },
      { nis: '2526010', nisn: '0123456010', nik: '3273016207120010', full_name: 'Intan Kusuma', gender: 'P', birth_place: 'Bandung', birth_date: '2012-07-22', religion: 'Katolik', address: 'Jl. Merdeka No. 18', phone: '081310001010', entry_date: '2025-07-14', entry_grade: 7, registration_type: 'baru', status: 'aktif', targetClassName: 'VII-B', includeFamily: true, includeHealth: true },
      // Kelas VIII-A (4 aktif, masuk 2024)
      { nis: '2425011', nisn: '0113456011', nik: '3273011502110011', full_name: 'Kevin Alvaro', gender: 'L', birth_place: 'Jakarta', birth_date: '2011-02-15', religion: 'Kristen', address: 'Jl. Riau No. 62', phone: '081310001011', entry_date: '2024-07-15', entry_grade: 7, registration_type: 'baru', status: 'aktif', targetClassName: 'VIII-A', includeFamily: true, includeHealth: true },
      { nis: '2425012', nisn: '0113456012', nik: '3273015905110012', full_name: 'Laila Azzahra', gender: 'P', birth_place: 'Bandung', birth_date: '2011-05-19', religion: 'Islam', address: 'Jl. Buah Batu No. 104', phone: '081310001012', entry_date: '2024-07-15', entry_grade: 7, registration_type: 'baru', status: 'aktif', targetClassName: 'VIII-A', includeFamily: true, includeHealth: true },
      { nis: '2425013', nisn: '0113456013', nik: '3273010409110013', full_name: 'Muhammad Rizky Akbar', gender: 'L', birth_place: 'Bandung', birth_date: '2011-09-04', religion: 'Islam', address: 'Jl. Turangga No. 15', phone: '081310001013', entry_date: '2024-07-15', entry_grade: 7, registration_type: 'baru', status: 'aktif', targetClassName: 'VIII-A', includeFamily: true, includeHealth: false },
      { nis: '2425014', nisn: '0113456014', nik: '3273014811110014', full_name: 'Nadia Larasati', gender: 'P', birth_place: 'Bogor', birth_date: '2011-11-08', religion: 'Islam', address: 'Jl. Pelajar Pejuang No. 33', phone: '081310001014', entry_date: '2025-01-13', entry_grade: 8, registration_type: 'pindahan', status: 'aktif', targetClassName: 'VIII-A', includeFamily: true, includeHealth: true },
      // Kelas VIII-B (4 aktif, masuk 2024)
      { nis: '2425015', nisn: '0113456015', nik: '3273012306110015', full_name: 'Oktavianus Putra', gender: 'L', birth_place: 'Bandung', birth_date: '2011-06-23', religion: 'Katolik', address: 'Jl. Pasteur No. 28', phone: '081310001015', entry_date: '2024-07-15', entry_grade: 7, registration_type: 'baru', status: 'aktif', targetClassName: 'VIII-B', includeFamily: true, includeHealth: true },
      { nis: '2425016', nisn: '0113456016', nik: null, full_name: 'Putri Wulandari', gender: 'P', birth_place: 'Cirebon', birth_date: '2011-08-30', religion: 'Islam', address: null, phone: '081310001016', entry_date: '2024-07-15', entry_grade: 7, registration_type: 'baru', status: 'aktif', targetClassName: 'VIII-B', includeFamily: false, includeHealth: true },
      { nis: '2425017', nisn: '0113456017', nik: '3273011103110017', full_name: 'Rafi Alfarizi', gender: 'L', birth_place: 'Bandung', birth_date: '2011-03-11', religion: 'Islam', address: 'Jl. Arcamanik Endah No. 5', phone: '081310001017', entry_date: '2024-07-15', entry_grade: 7, registration_type: 'baru', status: 'aktif', targetClassName: 'VIII-B', includeFamily: true, includeHealth: true },
      { nis: '2425018', nisn: '0113456018', nik: '3273015210110018', full_name: 'Salma Khairunnisa', gender: 'P', birth_place: 'Bandung', birth_date: '2011-10-12', religion: 'Islam', address: 'Jl. Margahayu Raya No. 72', phone: '081310001018', entry_date: '2024-07-15', entry_grade: 7, registration_type: 'baru', status: 'aktif', targetClassName: 'VIII-B', includeFamily: true, includeHealth: true },
      // Kelas IX-A (4 aktif, masuk 2023)
      { nis: '2324019', nisn: '0103456019', nik: '3273011901100019', full_name: 'Taufik Hidayatullah', gender: 'L', birth_place: 'Bandung', birth_date: '2010-01-19', religion: 'Islam', address: 'Jl. Kiaracondong No. 91', phone: '081310001019', entry_date: '2023-07-17', entry_grade: 7, registration_type: 'baru', status: 'aktif', targetClassName: 'IX-A', includeFamily: true, includeHealth: true },
      { nis: '2324020', nisn: '0103456020', nik: '3273014604100020', full_name: 'Vania Maharani', gender: 'P', birth_place: 'Semarang', birth_date: '2010-04-06', religion: 'Hindu', address: 'Jl. Pajajaran No. 41', phone: '081310001020', entry_date: '2023-07-17', entry_grade: 7, registration_type: 'baru', status: 'aktif', targetClassName: 'IX-A', includeFamily: true, includeHealth: true },
      { nis: '2324021', nisn: '0103456021', nik: '3273012507100021', full_name: 'Wahyu Saputra', gender: 'L', birth_place: 'Bandung', birth_date: '2010-07-25', religion: 'Islam', address: 'Jl. Cigadung Selatan No. 16', phone: '081310001021', entry_date: '2023-07-17', entry_grade: 7, registration_type: 'baru', status: 'aktif', targetClassName: 'IX-A', includeFamily: true, includeHealth: true },
      { nis: '2324022', nisn: '0103456022', nik: '3273015709100022', full_name: 'Zahra Amelia', gender: 'P', birth_place: 'Bandung', birth_date: '2010-09-17', religion: 'Islam', address: 'Jl. Ciumbuleuit No. 63', phone: '081310001022', entry_date: '2024-08-05', entry_grade: 8, registration_type: 'pindahan', status: 'aktif', targetClassName: 'IX-A', includeFamily: true, includeHealth: false },
      // Kelas IX-B (4 aktif, masuk 2023)
      { nis: '2324023', nisn: '0103456023', nik: '3273010805100023', full_name: 'Arif Budiman', gender: 'L', birth_place: 'Subang', birth_date: '2010-05-08', religion: 'Islam', address: 'Jl. Soekarno Hatta No. 210', phone: '081310001023', entry_date: '2023-07-17', entry_grade: 7, registration_type: 'baru', status: 'aktif', targetClassName: 'IX-B', includeFamily: true, includeHealth: true },
      { nis: '2324024', nisn: '0103456024', nik: '3273016402100024', full_name: 'Bella Oktaviani', gender: 'P', birth_place: 'Bandung', birth_date: '2010-02-24', religion: 'Islam', address: 'Jl. Ujungberung No. 27', phone: '081310001024', entry_date: '2023-07-17', entry_grade: 7, registration_type: 'baru', status: 'aktif', targetClassName: 'IX-B', includeFamily: true, includeHealth: true },
      { nis: '2324025', nisn: '0103456025', nik: '3273011312100025', full_name: 'Candra Wijaya', gender: 'L', birth_place: 'Bandung', birth_date: '2010-12-13', religion: 'Buddha', address: 'Jl. Gardujati No. 55', phone: '081310001025', entry_date: '2023-07-17', entry_grade: 7, registration_type: 'baru', status: 'aktif', targetClassName: 'IX-B', includeFamily: true, includeHealth: true },
      { nis: '2324026', nisn: null, nik: '3273015008100026', full_name: 'Dewi Anggraini', gender: 'P', birth_place: 'Bandung', birth_date: '2010-08-10', religion: 'Islam', address: 'Jl. Sarijadi Blok 4', phone: null, entry_date: '2023-07-17', entry_grade: 7, registration_type: 'baru', status: 'aktif', targetClassName: 'IX-B', includeFamily: false, includeHealth: true },
      // Alumni / Lulus 2025 (4 siswa, masuk 2022)
      { nis: '2223027', nisn: '0093456027', nik: '3273011004090027', full_name: 'Eko Prasetyo', gender: 'L', birth_place: 'Bandung', birth_date: '2009-04-10', religion: 'Islam', address: 'Jl. Gegerkalong No. 14', phone: '081310001027', entry_date: '2022-07-18', entry_grade: 7, registration_type: 'baru', status: 'lulus', gradYear: '2025', includeFamily: true, includeHealth: true },
      { nis: '2223028', nisn: '0093456028', nik: '3273015506090028', full_name: 'Farah Nabila', gender: 'P', birth_place: 'Bandung', birth_date: '2009-06-15', religion: 'Islam', address: 'Jl. Sadang Serang No. 8', phone: '081310001028', entry_date: '2022-07-18', entry_grade: 7, registration_type: 'baru', status: 'lulus', gradYear: '2025', includeFamily: true, includeHealth: true },
      { nis: '2223029', nisn: '0093456029', nik: '3273012209090029', full_name: 'Gilang Ramadhan', gender: 'L', birth_place: 'Cimahi', birth_date: '2009-09-22', religion: 'Islam', address: 'Jl. Cibabat No. 39', phone: '081310001029', entry_date: '2022-07-18', entry_grade: 7, registration_type: 'baru', status: 'lulus', gradYear: '2025', includeFamily: true, includeHealth: true },
      { nis: '2223030', nisn: '0093456030', nik: '3273014311090030', full_name: 'Hana Pertiwi', gender: 'P', birth_place: 'Bandung', birth_date: '2009-11-03', religion: 'Kristen', address: 'Jl. Burangrang No. 22', phone: '081310001030', entry_date: '2022-07-18', entry_grade: 7, registration_type: 'baru', status: 'lulus', gradYear: '2025', includeFamily: true, includeHealth: true },
      // Alumni / Lulus 2024 (2 siswa, masuk 2022 akselerasi / pindahan)
      { nis: '2223031', nisn: '0083456031', nik: '3273010703080031', full_name: 'Ilham Kurniawan', gender: 'L', birth_place: 'Bandung', birth_date: '2008-03-07', religion: 'Islam', address: 'Jl. Lengkong Kecil No. 11', phone: '081310001031', entry_date: '2022-07-18', entry_grade: 8, registration_type: 'pindahan', status: 'lulus', gradYear: '2024', includeFamily: true, includeHealth: true },
      { nis: '2223032', nisn: '0083456032', nik: '3273016108080032', full_name: 'Jasmine Putri', gender: 'P', birth_place: 'Bandung', birth_date: '2008-08-21', religion: 'Islam', address: 'Jl. Karapitan No. 49', phone: '081310001032', entry_date: '2022-07-18', entry_grade: 8, registration_type: 'pindahan', status: 'lulus', gradYear: '2024', includeFamily: true, includeHealth: true },
      // Mutasi Keluar & Keluar (4 siswa)
      { nis: '2425033', nisn: '0113456033', nik: '3273012904110033', full_name: 'Miko Pradipta', gender: 'L', birth_place: 'Surabaya', birth_date: '2011-04-29', religion: 'Islam', address: 'Jl. Cibiru Indah No. 3', phone: '081310001033', entry_date: '2024-07-15', entry_grade: 7, registration_type: 'baru', status: 'mutasi_keluar', includeFamily: true, includeHealth: false },
      { nis: '2324034', nisn: '0103456034', nik: '3273015407100034', full_name: 'Salsa Bila', gender: 'P', birth_place: 'Bandung', birth_date: '2010-07-14', religion: 'Islam', address: 'Jl. Kopo Permai No. 17', phone: '081310001034', entry_date: '2023-07-17', entry_grade: 7, registration_type: 'baru', status: 'mutasi_keluar', includeFamily: true, includeHealth: true },
      { nis: '2425035', nisn: null, nik: null, full_name: 'Reza Mahendra', gender: 'L', birth_place: 'Bandung', birth_date: '2011-12-01', religion: 'Islam', address: null, phone: null, entry_date: '2024-07-15', entry_grade: 7, registration_type: 'baru', status: 'keluar', includeFamily: false, includeHealth: false },
      { nis: '2324036', nisn: '0103456036', nik: null, full_name: 'Tania Salsabila', gender: 'P', birth_place: 'Garut', birth_date: '2010-10-28', religion: 'Islam', address: 'Jl. Gedebage No. 6', phone: '081310001036', entry_date: '2023-07-17', entry_grade: 7, registration_type: 'pindahan', status: 'keluar', includeFamily: true, includeHealth: false },
    ];

    const { data: existingStudents } = await client
      .from('students')
      .select('id, nis')
      .eq('school_id', schoolId);

    const existingNisMap = new Map<string, string>(
      (existingStudents ?? []).map((s) => [s.nis as string, s.id as string]),
    );

    let insertedStudents = 0;
    let insertedEnrollments = 0;
    let insertedGraduations = 0;

    for (const s of demoStudents) {
      let studentId = existingNisMap.get(s.nis);

      if (!studentId) {
        const { data: createdStudent, error: stErr } = await client
          .from('students')
          .insert({
            school_id: schoolId,
            nis: s.nis,
            nisn: s.nisn,
            nik: s.nik,
            full_name: s.full_name,
            gender: s.gender,
            birth_place: s.birth_place,
            birth_date: s.birth_date,
            religion: s.religion,
            address: s.address,
            phone: s.phone,
            entry_date: s.entry_date,
            entry_grade: s.entry_grade,
            registration_type: s.registration_type,
            status: s.status,
            created_by: profile.id,
            updated_by: profile.id,
          })
          .select('id')
          .single();

        if (stErr || !createdStudent) {
          continue;
        }
        studentId = createdStudent.id as string;
        insertedStudents += 1;

        if (s.includeFamily) {
          await client.from('student_families').insert({
            student_id: studentId,
            relation_type: 'ayah',
            full_name: `Bapak ${s.full_name.split(' ')[0]}`,
            occupation: 'Karyawan Swasta',
            phone: s.phone ?? '081200000000',
            is_primary_contact: true,
          });
        }

        if (s.includeHealth) {
          await client.from('student_health').insert({
            student_id: studentId,
            blood_type: 'O',
            rhesus: '+',
            height_cm: 152,
            weight_kg: 44,
          });
        }
      }

      // Penempatan kelas untuk siswa aktif
      if (s.status === 'aktif' && s.targetClassName && studentId) {
        const cls = activeClassList.find((c) => c.name === s.targetClassName);
        if (cls) {
          const { error: enrErr } = await client.from('student_enrollments').insert({
            student_id: studentId,
            class_id: cls.id,
            academic_year_id: activeYear.id,
            enrollment_date: s.entry_date,
            status: 'aktif',
            created_by: profile.id,
          });
          if (!enrErr) insertedEnrollments += 1;
        }
      }

      // Data kelulusan untuk siswa lulus
      if (s.status === 'lulus' && s.gradYear && studentId) {
        const gradYearObj = s.gradYear === '2024' ? year2024 : year2025;
        const { error: gradErr } = await client.from('student_graduations').insert({
          student_id: studentId,
          academic_year_id: gradYearObj.id,
          graduation_date: s.gradYear === '2024' ? '2024-06-10' : '2025-06-12',
          graduation_status: 'lulus',
          diploma_number: `DN-02/D-SMP/${s.gradYear}/${s.nis}`,
          final_score: 88.5,
          continuing_to_school: 'SMA Negeri 3 Bandung',
          created_by: profile.id,
        });
        if (!gradErr) insertedGraduations += 1;
      }
    }

    await logActivity({
      action: 'CREATE',
      entityType: 'seeder',
      entityId: schoolId,
      description: `Menjalankan Seeder Data Demo Tahap 2 (${insertedStudents} siswa baru, ${activeClassList.length} kelas, ${teacherIds.length} PTK).`,
      metadata: {
        insertedStudents,
        insertedEnrollments,
        insertedGraduations,
      },
      profile,
    });

    return {
      ok: true,
      message:
        insertedStudents > 0
          ? `Berhasil mengisi ${insertedStudents} siswa demo, ${activeClassList.length} kelas, dan ${teacherIds.length} PTK ke Supabase.`
          : 'Data demo sudah tersedia di database Supabase dan disinkronkan ulang.',
      summary: {
        schoolName,
        academicYears: allYears.length,
        teachers: teacherIds.length,
        classes: activeClassList.length,
        students: insertedStudents,
        enrollments: insertedEnrollments,
        graduations: insertedGraduations,
      },
    };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Gagal menjalankan Seeder Data Demo.',
    };
  }
}
