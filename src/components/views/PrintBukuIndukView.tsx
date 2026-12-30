import React, { useCallback, useEffect, useMemo, useState } from 'react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  CheckSquare,
  FileDown,
  FileSpreadsheet,
  Loader2,
  Printer,
  RefreshCw,
  Search,
  Square,
  Users,
} from 'lucide-react';
import { getSupabaseClient } from '../../lib/supabase';
import { logActivity } from '../../lib/activityLogger';
import { resolveStudentPhotoUrl } from '../../lib/storageHelper';
import {
  exportRowsToXlsx,
  formatIndonesianDate,
  getPaperDimensionsMm,
  loadImageAsDataUrl,
} from '../../lib/exportHelper';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import {
  ALUMNI_NEXT_STATUS_LABELS,
  ENROLLMENT_STATUS_LABELS,
  STUDENT_STATUS_LABELS,
  type AlumniNextStatus,
  type EnrollmentStatus,
  type PrintFormat,
  type Student,
  type StudentAchievement,
  type StudentEducation,
  type StudentFamily,
  type StudentGraduation,
  type StudentHealth,
  type StudentTransfer,
} from '../../types/database';

interface PrintBukuIndukViewProps {
  initialStudentId?: string | null;
  onClearInitialStudent?: () => void;
}

type PrintScopeMode = 'single' | 'class' | 'bulk';

interface ClassOption {
  id: string;
  name: string;
  grade_level: number;
  academic_years: { name: string; semester: number; is_active: boolean } | null;
}

interface EnrollmentPrintRow {
  id: string;
  enrollment_date: string;
  status: EnrollmentStatus;
  academic_years: { name: string; semester: number; start_date: string } | null;
  classes: { name: string; grade_level: number } | null;
}

interface FullStudentBundle {
  student: Student;
  photoSignedUrl: string | null;
  families: StudentFamily[];
  educations: StudentEducation[];
  health: StudentHealth | null;
  achievements: StudentAchievement[];
  enrollments: EnrollmentPrintRow[];
  transfers: StudentTransfer[];
  graduation: StudentGraduation | null;
}

function fmtDate(val: string | null | undefined): string {
  if (!val) return '—';
  const p = val.split('-');
  return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : val;
}

export function PrintBukuIndukView({
  initialStudentId,
  onClearInitialStudent,
}: PrintBukuIndukViewProps) {
  const { profile, school } = useAuth();
  const toast = useToast();

  const [scopeMode, setScopeMode] = useState<PrintScopeMode>('single');
  const [paperFormat, setPaperFormat] = useState<PrintFormat>(
    school?.default_print_format ?? 'F4',
  );

  // Master lists
  const [allStudents, setAllStudents] = useState<
    Pick<Student, 'id' | 'nis' | 'nisn' | 'full_name' | 'gender' | 'status'>[]
  >([]);
  const [allClasses, setAllClasses] = useState<ClassOption[]>([]);
  const [loadingMaster, setLoadingMaster] = useState(true);

  // Selection states
  const [studentSearch, setStudentSearch] = useState('');
  const [singleStudentId, setSingleStudentId] = useState<string>(initialStudentId ?? '');
  const [selectedClassId, setSelectedClassId] = useState<string>('');
  const [bulkIds, setBulkIds] = useState<string[]>([]);

  // Loaded bundles for preview / print / PDF / Excel
  const [bundles, setBundles] = useState<FullStudentBundle[]>([]);
  const [loadingBundles, setLoadingBundles] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  // Sync default paper format from school settings
  useEffect(() => {
    if (school?.default_print_format) {
      setPaperFormat(school.default_print_format);
    }
  }, [school?.default_print_format]);

  // Sync initialStudentId from shortcut button
  useEffect(() => {
    if (initialStudentId) {
      setScopeMode('single');
      setSingleStudentId(initialStudentId);
    }
  }, [initialStudentId]);

  const loadMasterLists = useCallback(async () => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      setLoadingMaster(false);
      return;
    }

    setLoadingMaster(true);
    try {
      let stQ = supabase
        .from('students')
        .select('id, nis, nisn, full_name, gender, status')
        .order('nis', { ascending: true })
        .limit(1000);
      if (school?.id) stQ = stQ.eq('school_id', school.id);

      const [stRes, clsRes] = await Promise.all([
        stQ,
        supabase
          .from('classes')
          .select('id, name, grade_level, academic_years(name, semester, is_active)')
          .eq('is_active', true)
          .order('grade_level', { ascending: true })
          .order('name', { ascending: true }),
      ]);

      const stList = (stRes.data ?? []) as Pick<
        Student,
        'id' | 'nis' | 'nisn' | 'full_name' | 'gender' | 'status'
      >[];
      const clsList = (clsRes.data ?? []) as unknown as ClassOption[];
      setAllStudents(stList);
      setAllClasses(clsList);

      if (!initialStudentId && stList.length > 0) {
        setSingleStudentId((prev) => prev || stList[0].id);
      }
      if (clsList.length > 0) {
        setSelectedClassId((prev) => prev || clsList[0].id);
      }
    } finally {
      setLoadingMaster(false);
    }
  }, [initialStudentId, school?.id]);

  useEffect(() => {
    void loadMasterLists();
  }, [loadMasterLists]);

  const filteredStudentChoices = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    if (!q) return allStudents;
    return allStudents.filter(
      (s) =>
        s.full_name.toLowerCase().includes(q) ||
        s.nis.toLowerCase().includes(q) ||
        (s.nisn ?? '').toLowerCase().includes(q),
    );
  }, [allStudents, studentSearch]);

  // Fetch complete 6-section bundles for given student IDs
  const fetchBundlesByIds = useCallback(
    async (studentIds: string[]) => {
      const supabase = getSupabaseClient();
      if (!supabase || studentIds.length === 0) {
        setBundles([]);
        return;
      }

      setLoadingBundles(true);
      try {
        const [
          studentsRes,
          familiesRes,
          eduRes,
          healthRes,
          achRes,
          enrollRes,
          transferRes,
          gradRes,
        ] = await Promise.all([
          supabase.from('students').select('*').in('id', studentIds).order('nis', { ascending: true }),
          supabase.from('student_families').select('*').in('student_id', studentIds),
          supabase.from('student_education').select('*').in('student_id', studentIds),
          supabase.from('student_health').select('*').in('student_id', studentIds),
          supabase
            .from('student_achievements')
            .select('*')
            .in('student_id', studentIds)
            .order('achievement_year', { ascending: false }),
          supabase
            .from('student_enrollments')
            .select(
              'id, student_id, enrollment_date, status, academic_years(name, semester, start_date), classes(name, grade_level)',
            )
            .in('student_id', studentIds)
            .order('enrollment_date', { ascending: true }),
          supabase
            .from('student_transfers')
            .select('*')
            .in('student_id', studentIds)
            .order('transfer_date', { ascending: true }),
          supabase.from('student_graduations').select('*').in('student_id', studentIds),
        ]);

        if (studentsRes.error) {
          toast.error('Gagal memuat data Buku Induk', studentsRes.error.message);
          setBundles([]);
          return;
        }

        const subErrors = [
          familiesRes.error && `Orang Tua/Wali: ${familiesRes.error.message}`,
          eduRes.error && `Pendidikan: ${eduRes.error.message}`,
          healthRes.error && `Kesehatan: ${healthRes.error.message}`,
          achRes.error && `Prestasi: ${achRes.error.message}`,
          enrollRes.error && `Riwayat Kelas: ${enrollRes.error.message}`,
          transferRes.error && `Mutasi: ${transferRes.error.message}`,
          gradRes.error && `Kelulusan: ${gradRes.error.message}`,
        ].filter(Boolean) as string[];
        if (subErrors.length > 0) {
          toast.warning('Sebagian bagian Buku Induk gagal dimuat', subErrors[0]);
        }

        const loadedStudents = (studentsRes.data ?? []) as Student[];
        const families = (familiesRes.data ?? []) as StudentFamily[];
        const educations = (eduRes.data ?? []) as StudentEducation[];
        const healths = (healthRes.data ?? []) as StudentHealth[];
        const achievements = (achRes.data ?? []) as StudentAchievement[];
        const enrollments = (enrollRes.data ?? []) as unknown as (EnrollmentPrintRow & {
          student_id: string;
        })[];
        const transfers = (transferRes.data ?? []) as StudentTransfer[];
        const graduations = (gradRes.data ?? []) as StudentGraduation[];

        // Resolve private student photo signed URLs concurrently
        const photoUrls = await Promise.all(
          loadedStudents.map((st) => resolveStudentPhotoUrl(st.photo_url)),
        );

        const assembled: FullStudentBundle[] = loadedStudents.map((st, idx) => {
          const stEnrolls = enrollments
            .filter((e) => e.student_id === st.id)
            .sort((a, b) => {
              const aKey = a.academic_years?.start_date ?? a.enrollment_date;
              const bKey = b.academic_years?.start_date ?? b.enrollment_date;
              return aKey.localeCompare(bKey);
            });

          return {
            student: st,
            photoSignedUrl: photoUrls[idx] ?? null,
            families: families.filter((f) => f.student_id === st.id),
            educations: educations.filter((e) => e.student_id === st.id),
            health: healths.find((h) => h.student_id === st.id) ?? null,
            achievements: achievements.filter((a) => a.student_id === st.id),
            enrollments: stEnrolls,
            transfers: transfers.filter((t) => t.student_id === st.id),
            graduation: graduations.find((g) => g.student_id === st.id) ?? null,
          };
        });

        setBundles(assembled);
      } finally {
        setLoadingBundles(false);
      }
    },
    [toast],
  );

  // Auto-load preview when singleStudentId changes in single mode
  useEffect(() => {
    if (scopeMode === 'single' && singleStudentId) {
      void fetchBundlesByIds([singleStudentId]);
    }
  }, [fetchBundlesByIds, scopeMode, singleStudentId]);

  const handleLoadPreview = async () => {
    const supabase = getSupabaseClient();
    if (!supabase) return;

    if (scopeMode === 'single') {
      if (!singleStudentId) {
        toast.warning('Pilih siswa', 'Pilih 1 siswa untuk memuat pratinjau Buku Induk.');
        return;
      }
      await fetchBundlesByIds([singleStudentId]);
    } else if (scopeMode === 'class') {
      if (!selectedClassId) {
        toast.warning('Pilih kelas', 'Pilih kelas untuk mencetak Buku Induk satu rombel.');
        return;
      }
      setLoadingBundles(true);
      const { data, error } = await supabase
        .from('student_enrollments')
        .select('student_id')
        .eq('class_id', selectedClassId)
        .eq('status', 'aktif');

      if (error) {
        setLoadingBundles(false);
        toast.error('Gagal mengambil daftar anggota kelas', error.message);
        return;
      }
      const ids = Array.from(
        new Set(((data ?? []) as Array<{ student_id: string }>).map((r) => r.student_id)),
      );
      if (ids.length === 0) {
        setLoadingBundles(false);
        setBundles([]);
        toast.info('Kelas kosong', 'Tidak ada siswa aktif pada kelas terpilih.');
        return;
      }
      await fetchBundlesByIds(ids);
    } else {
      if (bulkIds.length === 0) {
        toast.warning('Belum ada siswa dicentang', 'Pilih minimal 1 siswa untuk cetak massal.');
        return;
      }
      await fetchBundlesByIds(bulkIds);
    }
  };

  // Real Browser Print via @media print
  const handleBrowserPrint = async () => {
    if (bundles.length === 0) {
      toast.warning('Pratinjau masih kosong', 'Muat pratinjau Buku Induk terlebih dahulu.');
      return;
    }

    await logActivity({
      action: 'PRINT',
      entityType: 'students',
      entityId: bundles.length === 1 ? bundles[0].student.id : null,
      description: `Mencetak Buku Induk Formal (${paperFormat}) untuk ${bundles.length} peserta didik`,
      metadata: {
        paper_format: paperFormat,
        scope_mode: scopeMode,
        student_count: bundles.length,
        nis_list: bundles.slice(0, 10).map((b) => b.student.nis),
      },
      profile,
    });

    window.print();
  };

  // Real jsPDF Multi-Page 6-Section Export (A4 or F4 215 x 330 mm)
  const handleExportPdf = async () => {
    if (bundles.length === 0) {
      toast.warning('Pratinjau masih kosong', 'Muat pratinjau Buku Induk terlebih dahulu.');
      return;
    }

    setExportingPdf(true);
    try {
      const [w, h] = getPaperDimensionsMm(paperFormat);
      const doc = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: [w, h],
      });

      const pageWidth = doc.internal.pageSize.getWidth();
      const pageHeight = doc.internal.pageSize.getHeight();
      const marginX = 14;
      const logoImg = await loadImageAsDataUrl(school?.logo_url);

      const getLastY = () =>
        (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 50;

      const drawSectionTitle = (title: string, y: number): number => {
        if (y > pageHeight - 36) {
          doc.addPage();
          y = 18;
        }
        doc.setFillColor(15, 23, 42);
        doc.rect(marginX, y, pageWidth - marginX * 2, 6, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.5);
        doc.setTextColor(255, 255, 255);
        doc.text(title, marginX + 2.5, y + 4.2);
        doc.setTextColor(15, 23, 42);
        return y + 7.5;
      };

      for (let idx = 0; idx < bundles.length; idx++) {
        const b = bundles[idx];
        if (idx > 0) doc.addPage();

        // Kop Sekolah Dinamis
        if (logoImg) {
          try {
            doc.addImage(logoImg.dataUrl, logoImg.format, marginX, 10, 16, 16);
          } catch {
            // Skip invalid logo
          }
        }

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(11.5);
        doc.text((school?.name || 'SATUAN PENDIDIKAN').toUpperCase(), pageWidth / 2, 14.5, {
          align: 'center',
        });
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        const kopAddress = [
          school?.npsn ? `NPSN: ${school.npsn}` : null,
          school?.address || null,
        ]
          .filter(Boolean)
          .join(' · ');
        doc.text(kopAddress || 'Alamat Sekolah', pageWidth / 2, 19.5, { align: 'center' });
        const kopContact = [
          school?.phone ? `Telp. ${school.phone}` : null,
          school?.email ? `Email: ${school.email}` : null,
          school?.website || null,
        ]
          .filter(Boolean)
          .join(' · ');
        if (kopContact) {
          doc.text(kopContact, pageWidth / 2, 23.5, { align: 'center' });
        }

        doc.setDrawColor(15, 23, 42);
        doc.setLineWidth(0.7);
        doc.line(marginX, 27, pageWidth - marginX, 27);
        doc.setLineWidth(0.2);
        doc.line(marginX, 28.2, pageWidth - marginX, 28.2);

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(10.5);
        doc.text('LEMBAR BUKU INDUK PESERTA DIDIK', pageWidth / 2, 34, { align: 'center' });
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.5);
        doc.text(
          `NIS: ${b.student.nis}   ·   NISN: ${b.student.nisn || '—'}   ·   Status: ${STUDENT_STATUS_LABELS[b.student.status]}`,
          pageWidth / 2,
          38.8,
          { align: 'center' },
        );

        // BAGIAN 1: Identitas & Foto
        let cursorY = drawSectionTitle('1. IDENTITAS PESERTA DIDIK', 42);
        const photoW = 24;
        const photoH = 31;
        const photoX = pageWidth - marginX - photoW;

        // Draw student photo box on right
        doc.setDrawColor(148, 163, 184);
        doc.rect(photoX, cursorY, photoW, photoH);
        const studentPhotoImg = await loadImageAsDataUrl(b.photoSignedUrl);
        if (studentPhotoImg) {
          try {
            doc.addImage(
              studentPhotoImg.dataUrl,
              studentPhotoImg.format,
              photoX + 0.5,
              cursorY + 0.5,
              photoW - 1,
              photoH - 1,
            );
          } catch {
            doc.setFontSize(7);
            doc.text('Foto 3x4', photoX + photoW / 2, cursorY + photoH / 2, { align: 'center' });
          }
        } else {
          doc.setFontSize(7);
          doc.setTextColor(100, 116, 139);
          doc.text('Pas Foto', photoX + photoW / 2, cursorY + photoH / 2 - 1, { align: 'center' });
          doc.text('3 x 4', photoX + photoW / 2, cursorY + photoH / 2 + 3, { align: 'center' });
          doc.setTextColor(15, 23, 42);
        }

        autoTable(doc, {
          startY: cursorY,
          margin: { left: marginX, right: marginX + photoW + 4 },
          theme: 'grid',
          styles: { fontSize: 7.5, cellPadding: 1.6, textColor: [15, 23, 42] },
          columnStyles: { 0: { cellWidth: 38, fontStyle: 'bold', fillColor: [248, 250, 252] } },
          body: [
            ['Nama Lengkap', b.student.full_name],
            ['Nama Panggilan', b.student.nickname || '—'],
            ['NIS / NISN / NIK', `${b.student.nis} / ${b.student.nisn || '—'} / ${b.student.nik || '—'}`],
            ['Jenis Kelamin', b.student.gender === 'L' ? 'Laki-laki' : 'Perempuan'],
            ['Tempat, Tgl Lahir', `${b.student.birth_place || '—'}, ${fmtDate(b.student.birth_date)}`],
            ['Agama / Kewarganegaraan', `${b.student.religion || '—'} / ${b.student.citizenship || 'Indonesia'}`],
            ['Anak ke / Jml Saudara', `${b.student.child_order ?? '—'} / ${b.student.total_siblings ?? '—'}`],
            ['Alamat Lengkap', b.student.address || '—'],
            ['Telepon / Email', `${b.student.phone || '—'} / ${b.student.email || '—'}`],
          ],
        });

        // BAGIAN 2: Orang Tua / Wali
        cursorY = drawSectionTitle('2. DATA ORANG TUA & WALI', Math.max(getLastY(), cursorY + photoH) + 4);
        const ayah = b.families.find((f) => f.relation_type === 'ayah');
        const ibu = b.families.find((f) => f.relation_type === 'ibu');
        const wali = b.families.find((f) => f.relation_type === 'wali');
        const famBody: string[][] = [
          [
            'Ayah',
            ayah?.full_name || '—',
            ayah?.education_level || '—',
            ayah?.occupation || '—',
            ayah?.phone || '—',
            ayah ? (ayah.is_alive ? 'Hidup' : 'Almarhum') : '—',
          ],
          [
            'Ibu',
            ibu?.full_name || '—',
            ibu?.education_level || '—',
            ibu?.occupation || '—',
            ibu?.phone || '—',
            ibu ? (ibu.is_alive ? 'Hidup' : 'Almarhumah') : '—',
          ],
        ];
        if (wali) {
          famBody.push([
            `Wali${wali.relationship_detail ? ` (${wali.relationship_detail})` : ''}`,
            wali.full_name,
            wali.education_level || '—',
            wali.occupation || '—',
            wali.phone || '—',
            wali.is_alive ? 'Hidup' : 'Meninggal',
          ]);
        }

        autoTable(doc, {
          startY: cursorY,
          margin: { left: marginX, right: marginX },
          theme: 'grid',
          head: [['Hubungan', 'Nama Lengkap', 'Pendidikan', 'Pekerjaan', 'Telepon', 'Status']],
          body: famBody,
          styles: { fontSize: 7.2, cellPadding: 1.6, textColor: [15, 23, 42] },
          headStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold' },
        });

        // BAGIAN 3: Pendidikan Awal
        cursorY = drawSectionTitle('3. PENDIDIKAN AWAL & PENERIMAAN', getLastY() + 4);
        const edu = b.educations[0];
        autoTable(doc, {
          startY: cursorY,
          margin: { left: marginX, right: marginX },
          theme: 'grid',
          styles: { fontSize: 7.2, cellPadding: 1.6, textColor: [15, 23, 42] },
          columnStyles: {
            0: { cellWidth: 36, fontStyle: 'bold', fillColor: [248, 250, 252] },
            2: { cellWidth: 36, fontStyle: 'bold', fillColor: [248, 250, 252] },
          },
          body: [
            ['Sekolah Asal', edu?.previous_school_name || '—', 'NPSN Asal', edu?.previous_school_npsn || '—'],
            ['No. / Tgl Ijazah', `${edu?.certificate_number || '—'} (${fmtDate(edu?.certificate_date)})`, 'Tgl Diterima', fmtDate(b.student.entry_date)],
            ['No. Pendaftaran', edu?.registration_number || '—', 'Jalur Masuk', edu?.admission_path || b.student.registration_type],
          ],
        });

        // BAGIAN 4: Kesehatan & Prestasi
        cursorY = drawSectionTitle('4. KESEHATAN & PRESTASI PESERTA DIDIK', getLastY() + 4);
        autoTable(doc, {
          startY: cursorY,
          margin: { left: marginX, right: marginX },
          theme: 'grid',
          styles: { fontSize: 7.2, cellPadding: 1.6, textColor: [15, 23, 42] },
          columnStyles: {
            0: { cellWidth: 36, fontStyle: 'bold', fillColor: [248, 250, 252] },
            2: { cellWidth: 36, fontStyle: 'bold', fillColor: [248, 250, 252] },
          },
          body: [
            ['Golongan Darah', b.health?.blood_type || '—', 'Tinggi / Berat', `${b.health?.height_cm ?? '—'} cm / ${b.health?.weight_kg ?? '—'} kg`],
            ['Riwayat Penyakit', b.health?.disease_history || 'Tidak ada', 'Kelainan / Kebutuhan', b.health?.physical_disabilities || b.health?.special_needs || 'Tidak ada'],
          ],
        });

        if (b.achievements.length > 0) {
          autoTable(doc, {
            startY: getLastY() + 2,
            margin: { left: marginX, right: marginX },
            theme: 'grid',
            head: [['Tahun', 'Prestasi / Kegiatan', 'Tingkat', 'Peringkat', 'Penyelenggara']],
            body: b.achievements.map((a) => [
              String(a.achievement_year ?? '—'),
              a.title,
              a.level,
              a.rank_position || '—',
              a.organizer || '—',
            ]),
            styles: { fontSize: 7, cellPadding: 1.5, textColor: [15, 23, 42] },
            headStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold' },
          });
        }

        // BAGIAN 5: Riwayat Kelas
        cursorY = drawSectionTitle('5. RIWAYAT KELAS / ROMBONGAN BELAJAR', getLastY() + 4);
        autoTable(doc, {
          startY: cursorY,
          margin: { left: marginX, right: marginX },
          theme: 'grid',
          head: [['No', 'Tahun Pelajaran', 'Sem', 'Kelas', 'Tgl Masuk', 'Status']],
          body:
            b.enrollments.length > 0
              ? b.enrollments.map((enr, i) => [
                  String(i + 1),
                  enr.academic_years?.name || '—',
                  enr.academic_years ? String(enr.academic_years.semester) : '—',
                  enr.classes?.name || '—',
                  fmtDate(enr.enrollment_date),
                  ENROLLMENT_STATUS_LABELS[enr.status],
                ])
              : [['—', 'Belum ada catatan penempatan kelas', '—', '—', '—', '—']],
          styles: { fontSize: 7.2, cellPadding: 1.5, textColor: [15, 23, 42] },
          headStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold' },
        });

        // BAGIAN 6: Mutasi & Kelulusan
        cursorY = drawSectionTitle('6. MUTASI & KELULUSAN', getLastY() + 4);
        const mutasiSummary =
          b.transfers.length > 0
            ? b.transfers
                .map(
                  (t) =>
                    `${t.transfer_type === 'keluar' ? 'Keluar ke' : 'Masuk dari'} ${
                      t.transfer_type === 'keluar'
                        ? t.destination_school_name || '—'
                        : t.origin_school_name || '—'
                    } (${fmtDate(t.transfer_date)}, No. ${t.letter_number || '—'})`,
                )
                .join('; ')
            : 'Tidak ada catatan mutasi';

        const gradNextStatus = b.graduation?.next_status
          ? ALUMNI_NEXT_STATUS_LABELS[b.graduation.next_status as AlumniNextStatus]
          : b.graduation?.current_activity || '—';

        autoTable(doc, {
          startY: cursorY,
          margin: { left: marginX, right: marginX },
          theme: 'grid',
          styles: { fontSize: 7.2, cellPadding: 1.6, textColor: [15, 23, 42] },
          columnStyles: { 0: { cellWidth: 40, fontStyle: 'bold', fillColor: [248, 250, 252] } },
          body: [
            ['Riwayat Mutasi', mutasiSummary],
            [
              'Status Kelulusan',
              b.graduation
                ? `Lulus tanggal ${fmtDate(b.graduation.graduation_date)} (Tahun ${b.graduation.graduation_year ?? b.graduation.graduation_date.slice(0, 4)})`
                : 'Belum lulus / Masih aktif',
            ],
            [
              'No. Ijazah / SKL',
              b.graduation
                ? `${b.graduation.diploma_number || '—'} / ${b.graduation.skl_number || b.graduation.skhu_number || '—'}`
                : '—',
            ],
            [
              'Status Lanjutan Alumni',
              b.graduation
                ? `${gradNextStatus}${b.graduation.continuing_to_school ? ` — ${b.graduation.continuing_to_school}` : ''}`
                : '—',
            ],
          ],
        });

        // Headmaster Signature Block
        let sigY = getLastY() + 8;
        if (sigY + 32 > pageHeight - 14) {
          doc.addPage();
          sigY = 22;
        }
        const sigX = pageWidth - marginX - 65;
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.2);
        doc.text(`${school?.regency || 'Tempat'}, ${formatIndonesianDate(new Date())}`, sigX, sigY);
        doc.text('Mengetahui,', sigX, sigY + 4.5);
        doc.setFont('helvetica', 'bold');
        doc.text('Kepala Sekolah', sigX, sigY + 9);
        doc.text(school?.headmaster_name || '__________________________', sigX, sigY + 24);
        doc.setFont('helvetica', 'normal');
        doc.text(`NIP. ${school?.headmaster_nip || '—'}`, sigX, sigY + 28.5);
      }

      // Page numbers & print date on every page
      const totalPages = doc.getNumberOfPages();
      const stamp = `Dicetak: ${formatIndonesianDate(new Date())} · Kertas ${paperFormat}`;
      for (let p = 1; p <= totalPages; p++) {
        doc.setPage(p);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.5);
        doc.setTextColor(100, 116, 139);
        doc.text(stamp, marginX, pageHeight - 7.5);
        doc.text(`Halaman ${p} dari ${totalPages}`, pageWidth - marginX, pageHeight - 7.5, {
          align: 'right',
        });
      }

      const fileName =
        bundles.length === 1
          ? `buku-induk-${bundles[0].student.nis}-${paperFormat}.pdf`
          : `buku-induk-massal-${bundles.length}-siswa-${paperFormat}.pdf`;
      doc.save(fileName);

      await logActivity({
        action: 'EXPORT',
        entityType: 'students',
        entityId: bundles.length === 1 ? bundles[0].student.id : null,
        description: `Mengekspor PDF Buku Induk (${paperFormat}) untuk ${bundles.length} peserta didik`,
        metadata: { file_name: fileName, paper_format: paperFormat, count: bundles.length },
        profile,
      });

      toast.success('PDF Buku Induk diunduh', `${fileName} berhasil dibuat.`);
    } catch (err) {
      toast.error(
        'Gagal mengekspor PDF',
        err instanceof Error ? err.message : 'Terjadi kesalahan saat menyusun dokumen PDF.',
      );
    } finally {
      setExportingPdf(false);
    }
  };

  // Real Excel Export of Selected Buku Induk Bundles
  const handleExportExcel = async () => {
    if (bundles.length === 0) {
      toast.warning('Pratinjau masih kosong', 'Muat pratinjau Buku Induk terlebih dahulu.');
      return;
    }

    const flatRows = bundles.map((b, i) => {
      const ayah = b.families.find((f) => f.relation_type === 'ayah');
      const ibu = b.families.find((f) => f.relation_type === 'ibu');
      const wali = b.families.find((f) => f.relation_type === 'wali');
      const edu = b.educations[0];
      const latestEnroll = b.enrollments[b.enrollments.length - 1];

      return {
        No: i + 1,
        NIS: b.student.nis,
        NISN: b.student.nisn || '',
        NIK: b.student.nik || '',
        'Nama Lengkap': b.student.full_name,
        JK: b.student.gender,
        'Tempat Lahir': b.student.birth_place || '',
        'Tanggal Lahir': b.student.birth_date || '',
        Agama: b.student.religion || '',
        Alamat: b.student.address || '',
        Telepon: b.student.phone || '',
        Status: STUDENT_STATUS_LABELS[b.student.status],
        'Nama Ayah': ayah?.full_name || '',
        'Pekerjaan Ayah': ayah?.occupation || '',
        'Nama Ibu': ibu?.full_name || '',
        'Nama Wali': wali?.full_name || '',
        'Sekolah Asal': edu?.previous_school_name || '',
        'Golongan Darah': b.health?.blood_type || '',
        'Jumlah Prestasi': b.achievements.length,
        'Kelas Terakhir': latestEnroll?.classes?.name || '',
        'No Ijazah Lulus': b.graduation?.diploma_number || '',
        'No SKL': b.graduation?.skl_number || b.graduation?.skhu_number || '',
      };
    });

    const fileName =
      bundles.length === 1
        ? `buku-induk-${bundles[0].student.nis}.xlsx`
        : `buku-induk-${bundles.length}-siswa.xlsx`;
    exportRowsToXlsx(fileName, 'Buku Induk', flatRows);

    await logActivity({
      action: 'EXPORT',
      entityType: 'students',
      description: `Mengekspor Excel Buku Induk untuk ${bundles.length} peserta didik`,
      metadata: { file_name: fileName, count: bundles.length },
      profile,
    });

    toast.success('Excel Buku Induk diunduh', `${fileName} berhasil dibuat.`);
  };

  const toggleBulkStudent = (id: string) => {
    setBulkIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const pageSizeCss =
    paperFormat === 'F4' ? '@page { size: 215mm 330mm; margin: 12mm; }' : '@page { size: A4; margin: 12mm; }';

  return (
    <div className="space-y-6">
      {/* Dynamic @page size for browser @media print */}
      <style>{pageSizeCss}</style>

      {/* Header & Controls (hidden in print) */}
      <div className="space-y-5 print:hidden">
        <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-end">
          <div>
            <p className="text-xs font-medium text-slate-500">
              Integrasi & Laporan · Lembar Register Resmi 6 Bagian
            </p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
              Cetak Buku Induk Formal
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Format A4 dan F4 (215 × 330 mm) lengkap dengan kop sekolah dinamis, pas foto, 6 bagian terstruktur, nomor halaman, dan tanda tangan Kepala Sekolah.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleBrowserPrint()}
              disabled={bundles.length === 0 || loadingBundles}
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#0F172A] px-4 text-xs font-semibold text-white whitespace-nowrap hover:bg-[#1E3A8A] disabled:opacity-50"
            >
              <Printer className="h-4 w-4" />
              Cetak ({paperFormat})
            </button>
            <button
              type="button"
              onClick={() => void handleExportPdf()}
              disabled={bundles.length === 0 || loadingBundles || exportingPdf}
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#1E3A8A] px-4 text-xs font-semibold text-white whitespace-nowrap hover:bg-[#172D6B] disabled:opacity-50"
            >
              {exportingPdf ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <FileDown className="h-4 w-4" />
              )}
              Export PDF
            </button>
            <button
              type="button"
              onClick={() => void handleExportExcel()}
              disabled={bundles.length === 0 || loadingBundles}
              className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-800 whitespace-nowrap hover:bg-slate-50 disabled:opacity-50"
            >
              <FileSpreadsheet className="h-4 w-4 text-emerald-700" />
              Export Excel
            </button>
          </div>
        </div>

        {/* Filter / Scope Control Panel */}
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div className="inline-flex rounded-lg border border-slate-300 bg-slate-100 p-0.5 text-xs font-semibold">
              <button
                type="button"
                onClick={() => {
                  setScopeMode('single');
                  if (onClearInitialStudent) onClearInitialStudent();
                }}
                className={`rounded-md px-3.5 py-1.5 transition-colors ${
                  scopeMode === 'single' ? 'bg-[#0F172A] text-white' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Per Siswa
              </button>
              <button
                type="button"
                onClick={() => setScopeMode('class')}
                className={`rounded-md px-3.5 py-1.5 transition-colors ${
                  scopeMode === 'class' ? 'bg-[#0F172A] text-white' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Per Kelas / Rombel
              </button>
              <button
                type="button"
                onClick={() => setScopeMode('bulk')}
                className={`rounded-md px-3.5 py-1.5 transition-colors ${
                  scopeMode === 'bulk' ? 'bg-[#0F172A] text-white' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Massal ({bulkIds.length})
              </button>
            </div>

            <div className="flex items-center gap-2 text-xs">
              <span className="font-medium text-slate-600">Ukuran Kertas:</span>
              <select
                value={paperFormat}
                onChange={(e) => setPaperFormat(e.target.value as PrintFormat)}
                className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
              >
                <option value="F4">F4 / Folio (215 × 330 mm)</option>
                <option value="A4">A4 (210 × 297 mm)</option>
              </select>
            </div>
          </div>

          <div className="mt-4">
            {scopeMode === 'single' && (
              <div className="grid gap-3 md:grid-cols-12">
                <div className="md:col-span-4">
                  <label className="mb-1 block text-xs font-medium text-slate-600">
                    Cari NIS / Nama Siswa
                  </label>
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={studentSearch}
                      onChange={(e) => setStudentSearch(e.target.value)}
                      placeholder="Filter daftar siswa..."
                      className="h-10 w-full rounded-lg border border-slate-300 pl-9 pr-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                    />
                  </div>
                </div>
                <div className="md:col-span-6">
                  <label className="mb-1 block text-xs font-medium text-slate-600">
                    Pilih Peserta Didik
                  </label>
                  <select
                    value={singleStudentId}
                    onChange={(e) => setSingleStudentId(e.target.value)}
                    disabled={loadingMaster}
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                  >
                    <option value="">— Pilih Siswa —</option>
                    {filteredStudentChoices.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.nis} — {s.full_name} ({STUDENT_STATUS_LABELS[s.status]})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex items-end md:col-span-2">
                  <button
                    type="button"
                    onClick={() => void handleLoadPreview()}
                    disabled={loadingBundles || !singleStudentId}
                    className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-lg bg-[#1E3A8A] px-3 text-xs font-semibold text-white hover:bg-[#172D6B] disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${loadingBundles ? 'animate-spin' : ''}`} />
                    Pratinjau
                  </button>
                </div>
              </div>
            )}

            {scopeMode === 'class' && (
              <div className="grid gap-3 md:grid-cols-12">
                <div className="md:col-span-9">
                  <label className="mb-1 block text-xs font-medium text-slate-600">
                    Pilih Kelas / Rombongan Belajar
                  </label>
                  <select
                    value={selectedClassId}
                    onChange={(e) => setSelectedClassId(e.target.value)}
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                  >
                    {allClasses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} — Tingkat {c.grade_level}
                        {c.academic_years ? ` (${c.academic_years.name} Sem. ${c.academic_years.semester})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex items-end md:col-span-3">
                  <button
                    type="button"
                    onClick={() => void handleLoadPreview()}
                    disabled={loadingBundles || !selectedClassId}
                    className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-[#1E3A8A] px-4 text-xs font-semibold text-white hover:bg-[#172D6B] disabled:opacity-50"
                  >
                    <Users className="h-4 w-4" />
                    Muat Pratinjau Kelas
                  </button>
                </div>
              </div>
            )}

            {scopeMode === 'bulk' && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="relative w-full max-w-xs">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={studentSearch}
                      onChange={(e) => setStudentSearch(e.target.value)}
                      placeholder="Cari siswa untuk cetak massal..."
                      className="h-9 w-full rounded-lg border border-slate-300 pl-8 pr-3 text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setBulkIds(filteredStudentChoices.slice(0, 50).map((s) => s.id))}
                      className="h-8 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Pilih Terlihat (Maks 50)
                    </button>
                    <button
                      type="button"
                      onClick={() => setBulkIds([])}
                      className="h-8 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Bersihkan
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleLoadPreview()}
                      disabled={loadingBundles || bulkIds.length === 0}
                      className="h-8 rounded-md bg-[#1E3A8A] px-3.5 text-xs font-semibold text-white hover:bg-[#172D6B] disabled:opacity-50"
                    >
                      Muat Pratinjau ({bulkIds.length})
                    </button>
                  </div>
                </div>

                <div className="grid max-h-44 gap-1.5 overflow-y-auto rounded-lg border border-slate-200 p-2 sm:grid-cols-2 lg:grid-cols-3">
                  {filteredStudentChoices.slice(0, 120).map((s) => {
                    const checked = bulkIds.includes(s.id);
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => toggleBulkStudent(s.id)}
                        className={`flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-left text-xs transition-colors ${
                          checked
                            ? 'border-[#1E3A8A] bg-blue-50/60 text-slate-900'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {checked ? (
                          <CheckSquare className="h-3.5 w-3.5 shrink-0 text-[#1E3A8A]" />
                        ) : (
                          <Square className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                        )}
                        <span className="truncate font-medium">
                          <span className="font-mono text-[11px] text-slate-500">{s.nis}</span> ·{' '}
                          {s.full_name}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Print Preview Workspace */}
      {loadingBundles ? (
        <div className="flex items-center justify-center gap-2.5 rounded-xl border border-slate-200 bg-white py-20 text-sm text-slate-600 print:hidden">
          <Loader2 className="h-5 w-5 animate-spin text-[#1E3A8A]" />
          Menyusun lembar Buku Induk formal 6 bagian...
        </div>
      ) : bundles.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-14 text-center print:hidden">
          <Printer className="mx-auto h-8 w-8 text-slate-300" />
          <p className="mt-3 text-sm font-semibold text-slate-800">
            Belum Ada Lembar Buku Induk Dimuat
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Pilih siswa, kelas, atau daftar massal di atas lalu klik <strong>Pratinjau</strong> untuk menampilkan lembar cetak A4/F4.
          </p>
        </div>
      ) : (
        <div className="space-y-8 print:space-y-0">
          {bundles.map((b, index) => {
            const ayah = b.families.find((f) => f.relation_type === 'ayah');
            const ibu = b.families.find((f) => f.relation_type === 'ibu');
            const wali = b.families.find((f) => f.relation_type === 'wali');
            const edu = b.educations[0];

            return (
              <article
                key={b.student.id}
                className="buku-induk-sheet mx-auto max-w-[820px] rounded-xl border border-slate-300 bg-white p-8 text-slate-900 shadow-xs"
              >
                {/* KOP SEKOLAH DINAMIS */}
                <header className="buku-induk-section flex items-center gap-4 border-b-2 border-slate-900 pb-3.5">
                  <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden">
                    {school?.logo_url ? (
                      <img
                        src={school.logo_url}
                        alt={school.name}
                        className="h-16 w-16 object-contain"
                      />
                    ) : (
                      <div className="flex h-14 w-14 items-center justify-center rounded-lg border border-slate-300 text-[10px] font-bold text-slate-400">
                        LOGO
                      </div>
                    )}
                  </div>
                  <div className="flex-1 text-center">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                      Buku Induk Register Peserta Didik
                    </p>
                    <h2 className="mt-0.5 text-lg font-bold uppercase tracking-tight text-slate-950">
                      {school?.name || 'SATUAN PENDIDIKAN'}
                    </h2>
                    <p className="text-[11px] text-slate-700">
                      NPSN: {school?.npsn || '—'} · {school?.address || 'Alamat belum diatur'}
                    </p>
                    <p className="text-[10px] text-slate-600">
                      {[
                        school?.phone ? `Telp. ${school.phone}` : null,
                        school?.email ? `Email: ${school.email}` : null,
                        school?.website || null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>
                  <div className="hidden w-16 shrink-0 sm:block" />
                </header>

                <div className="mt-4 text-center">
                  <h3 className="text-sm font-bold uppercase tracking-wide text-slate-950">
                    Lembar Identitas & Riwayat Peserta Didik
                  </h3>
                  <p className="mt-0.5 font-mono text-xs text-slate-700">
                    NIS: <strong>{b.student.nis}</strong> · NISN:{' '}
                    <strong>{b.student.nisn || '—'}</strong> · Status:{' '}
                    <strong>{STUDENT_STATUS_LABELS[b.student.status]}</strong>
                  </p>
                </div>

                {/* BAGIAN 1: IDENTITAS & FOTO */}
                <section className="buku-induk-section mt-5">
                  <div className="bg-[#0F172A] px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-white">
                    1. Identitas Peserta Didik
                  </div>
                  <div className="mt-2.5 grid grid-cols-12 gap-4">
                    <div className="col-span-9">
                      <table className="w-full border-collapse text-xs">
                        <tbody className="divide-y divide-slate-200 border border-slate-300">
                          <tr>
                            <td className="w-40 bg-slate-50 px-2.5 py-1.5 font-semibold">Nama Lengkap</td>
                            <td className="px-2.5 py-1.5 font-semibold">{b.student.full_name}</td>
                          </tr>
                          <tr>
                            <td className="bg-slate-50 px-2.5 py-1.5 font-semibold">Nama Panggilan / NIK</td>
                            <td className="px-2.5 py-1.5">
                              {b.student.nickname || '—'} / <span className="font-mono">{b.student.nik || '—'}</span>
                            </td>
                          </tr>
                          <tr>
                            <td className="bg-slate-50 px-2.5 py-1.5 font-semibold">Jenis Kelamin</td>
                            <td className="px-2.5 py-1.5">
                              {b.student.gender === 'L' ? 'Laki-laki' : 'Perempuan'}
                            </td>
                          </tr>
                          <tr>
                            <td className="bg-slate-50 px-2.5 py-1.5 font-semibold">Tempat, Tgl Lahir</td>
                            <td className="px-2.5 py-1.5">
                              {b.student.birth_place || '—'}, {fmtDate(b.student.birth_date)}
                            </td>
                          </tr>
                          <tr>
                            <td className="bg-slate-50 px-2.5 py-1.5 font-semibold">Agama / Kewarganegaraan</td>
                            <td className="px-2.5 py-1.5">
                              {b.student.religion || '—'} / {b.student.citizenship || 'Indonesia'}
                            </td>
                          </tr>
                          <tr>
                            <td className="bg-slate-50 px-2.5 py-1.5 font-semibold">Anak ke / Jml Saudara</td>
                            <td className="px-2.5 py-1.5">
                              Anak ke-{b.student.child_order ?? '—'} dari {b.student.total_siblings ?? '—'} bersaudara
                            </td>
                          </tr>
                          <tr>
                            <td className="bg-slate-50 px-2.5 py-1.5 font-semibold">Alamat Lengkap</td>
                            <td className="px-2.5 py-1.5">{b.student.address || '—'}</td>
                          </tr>
                          <tr>
                            <td className="bg-slate-50 px-2.5 py-1.5 font-semibold">Telepon / Email</td>
                            <td className="px-2.5 py-1.5">
                              {b.student.phone || '—'} / {b.student.email || '—'}
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                    <div className="col-span-3 flex justify-end">
                      <div className="flex h-36 w-28 items-center justify-center overflow-hidden border border-slate-400 bg-slate-50 text-[11px] text-slate-400">
                        {b.photoSignedUrl ? (
                          <img
                            src={b.photoSignedUrl}
                            alt={`Pas foto ${b.student.full_name}`}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <span>Pas Foto 3×4</span>
                        )}
                      </div>
                    </div>
                  </div>
                </section>

                {/* BAGIAN 2: ORANG TUA / WALI */}
                <section className="buku-induk-section mt-4">
                  <div className="bg-[#0F172A] px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-white">
                    2. Data Orang Tua & Wali
                  </div>
                  <table className="mt-2 w-full border-collapse border border-slate-300 text-xs">
                    <thead>
                      <tr className="bg-slate-100 text-left">
                        <th className="border border-slate-300 px-2 py-1.5">Hubungan</th>
                        <th className="border border-slate-300 px-2 py-1.5">Nama Lengkap</th>
                        <th className="border border-slate-300 px-2 py-1.5">Pendidikan</th>
                        <th className="border border-slate-300 px-2 py-1.5">Pekerjaan</th>
                        <th className="border border-slate-300 px-2 py-1.5">Telepon</th>
                        <th className="border border-slate-300 px-2 py-1.5">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[
                        { label: 'Ayah', data: ayah },
                        { label: 'Ibu', data: ibu },
                        ...(wali
                          ? [
                              {
                                label: `Wali${wali.relationship_detail ? ` (${wali.relationship_detail})` : ''}`,
                                data: wali,
                              },
                            ]
                          : []),
                      ].map((row) => (
                        <tr key={row.label}>
                          <td className="border border-slate-300 px-2 py-1.5 font-semibold">{row.label}</td>
                          <td className="border border-slate-300 px-2 py-1.5">{row.data?.full_name || '—'}</td>
                          <td className="border border-slate-300 px-2 py-1.5">{row.data?.education_level || '—'}</td>
                          <td className="border border-slate-300 px-2 py-1.5">{row.data?.occupation || '—'}</td>
                          <td className="border border-slate-300 px-2 py-1.5 font-mono">{row.data?.phone || '—'}</td>
                          <td className="border border-slate-300 px-2 py-1.5">
                            {row.data ? (row.data.is_alive ? 'Masih Hidup' : 'Almarhum/ah') : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>

                {/* BAGIAN 3: PENDIDIKAN AWAL */}
                <section className="buku-induk-section mt-4">
                  <div className="bg-[#0F172A] px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-white">
                    3. Pendidikan Awal & Penerimaan
                  </div>
                  <table className="mt-2 w-full border-collapse border border-slate-300 text-xs">
                    <tbody>
                      <tr>
                        <td className="w-36 border border-slate-300 bg-slate-50 px-2 py-1.5 font-semibold">Sekolah Asal</td>
                        <td className="border border-slate-300 px-2 py-1.5">{edu?.previous_school_name || '—'}</td>
                        <td className="w-36 border border-slate-300 bg-slate-50 px-2 py-1.5 font-semibold">NPSN Asal</td>
                        <td className="border border-slate-300 px-2 py-1.5 font-mono">{edu?.previous_school_npsn || '—'}</td>
                      </tr>
                      <tr>
                        <td className="border border-slate-300 bg-slate-50 px-2 py-1.5 font-semibold">No. / Tgl Ijazah</td>
                        <td className="border border-slate-300 px-2 py-1.5">
                          {edu?.certificate_number || '—'} ({fmtDate(edu?.certificate_date)})
                        </td>
                        <td className="border border-slate-300 bg-slate-50 px-2 py-1.5 font-semibold">Tanggal Diterima</td>
                        <td className="border border-slate-300 px-2 py-1.5 font-mono">{fmtDate(b.student.entry_date)}</td>
                      </tr>
                      <tr>
                        <td className="border border-slate-300 bg-slate-50 px-2 py-1.5 font-semibold">No. Pendaftaran</td>
                        <td className="border border-slate-300 px-2 py-1.5 font-mono">{edu?.registration_number || '—'}</td>
                        <td className="border border-slate-300 bg-slate-50 px-2 py-1.5 font-semibold">Jalur / Jenis</td>
                        <td className="border border-slate-300 px-2 py-1.5 capitalize">
                          {edu?.admission_path || b.student.registration_type}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </section>

                {/* BAGIAN 4: KESEHATAN & PRESTASI */}
                <section className="buku-induk-section mt-4">
                  <div className="bg-[#0F172A] px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-white">
                    4. Kesehatan & Prestasi Peserta Didik
                  </div>
                  <table className="mt-2 w-full border-collapse border border-slate-300 text-xs">
                    <tbody>
                      <tr>
                        <td className="w-36 border border-slate-300 bg-slate-50 px-2 py-1.5 font-semibold">Golongan Darah</td>
                        <td className="border border-slate-300 px-2 py-1.5">{b.health?.blood_type || '—'}</td>
                        <td className="w-36 border border-slate-300 bg-slate-50 px-2 py-1.5 font-semibold">Tinggi / Berat</td>
                        <td className="border border-slate-300 px-2 py-1.5">
                          {b.health?.height_cm ?? '—'} cm / {b.health?.weight_kg ?? '—'} kg
                        </td>
                      </tr>
                      <tr>
                        <td className="border border-slate-300 bg-slate-50 px-2 py-1.5 font-semibold">Riwayat Penyakit</td>
                        <td className="border border-slate-300 px-2 py-1.5">{b.health?.disease_history || 'Tidak ada'}</td>
                        <td className="border border-slate-300 bg-slate-50 px-2 py-1.5 font-semibold">Kebutuhan Khusus</td>
                        <td className="border border-slate-300 px-2 py-1.5">
                          {b.health?.special_needs || b.health?.physical_disabilities || 'Tidak ada'}
                        </td>
                      </tr>
                    </tbody>
                  </table>

                  {b.achievements.length > 0 && (
                    <table className="mt-2 w-full border-collapse border border-slate-300 text-xs">
                      <thead>
                        <tr className="bg-slate-100 text-left">
                          <th className="border border-slate-300 px-2 py-1">Tahun</th>
                          <th className="border border-slate-300 px-2 py-1">Nama Prestasi / Kegiatan</th>
                          <th className="border border-slate-300 px-2 py-1">Tingkat</th>
                          <th className="border border-slate-300 px-2 py-1">Peringkat</th>
                          <th className="border border-slate-300 px-2 py-1">Penyelenggara</th>
                        </tr>
                      </thead>
                      <tbody>
                        {b.achievements.map((a) => (
                          <tr key={a.id}>
                            <td className="border border-slate-300 px-2 py-1 font-mono">{a.achievement_year ?? '—'}</td>
                            <td className="border border-slate-300 px-2 py-1">{a.title}</td>
                            <td className="border border-slate-300 px-2 py-1 capitalize">{a.level}</td>
                            <td className="border border-slate-300 px-2 py-1">{a.rank_position || '—'}</td>
                            <td className="border border-slate-300 px-2 py-1">{a.organizer || '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </section>

                {/* BAGIAN 5: RIWAYAT KELAS */}
                <section className="buku-induk-section mt-4">
                  <div className="bg-[#0F172A] px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-white">
                    5. Riwayat Kelas / Rombongan Belajar
                  </div>
                  <table className="mt-2 w-full border-collapse border border-slate-300 text-xs">
                    <thead>
                      <tr className="bg-slate-100 text-left">
                        <th className="w-10 border border-slate-300 px-2 py-1.5">No</th>
                        <th className="border border-slate-300 px-2 py-1.5">Tahun Pelajaran</th>
                        <th className="border border-slate-300 px-2 py-1.5">Semester</th>
                        <th className="border border-slate-300 px-2 py-1.5">Kelas</th>
                        <th className="border border-slate-300 px-2 py-1.5">Tgl Masuk</th>
                        <th className="border border-slate-300 px-2 py-1.5">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {b.enrollments.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="border border-slate-300 px-2 py-2 text-center text-slate-500">
                            Belum ada riwayat penempatan kelas tercatat.
                          </td>
                        </tr>
                      ) : (
                        b.enrollments.map((enr, idx) => (
                          <tr key={enr.id}>
                            <td className="border border-slate-300 px-2 py-1 font-mono">{idx + 1}</td>
                            <td className="border border-slate-300 px-2 py-1">{enr.academic_years?.name || '—'}</td>
                            <td className="border border-slate-300 px-2 py-1">
                              {enr.academic_years ? `Semester ${enr.academic_years.semester}` : '—'}
                            </td>
                            <td className="border border-slate-300 px-2 py-1 font-semibold">{enr.classes?.name || '—'}</td>
                            <td className="border border-slate-300 px-2 py-1 font-mono">{fmtDate(enr.enrollment_date)}</td>
                            <td className="border border-slate-300 px-2 py-1">{ENROLLMENT_STATUS_LABELS[enr.status]}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </section>

                {/* BAGIAN 6: MUTASI & KELULUSAN */}
                <section className="buku-induk-section mt-4">
                  <div className="bg-[#0F172A] px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-white">
                    6. Mutasi & Kelulusan
                  </div>
                  <table className="mt-2 w-full border-collapse border border-slate-300 text-xs">
                    <tbody>
                      <tr>
                        <td className="w-40 border border-slate-300 bg-slate-50 px-2 py-1.5 font-semibold">
                          Catatan Mutasi
                        </td>
                        <td className="border border-slate-300 px-2 py-1.5">
                          {b.transfers.length === 0
                            ? 'Tidak ada catatan mutasi'
                            : b.transfers
                                .map(
                                  (t) =>
                                    `Mutasi ${t.transfer_type} (${fmtDate(t.transfer_date)}) — ${
                                      t.transfer_type === 'keluar'
                                        ? t.destination_school_name || '—'
                                        : t.origin_school_name || '—'
                                    }${t.letter_number ? ` · No. ${t.letter_number}` : ''}`,
                                )
                                .join('; ')}
                        </td>
                      </tr>
                      <tr>
                        <td className="border border-slate-300 bg-slate-50 px-2 py-1.5 font-semibold">
                          Status Kelulusan
                        </td>
                        <td className="border border-slate-300 px-2 py-1.5">
                          {b.graduation
                            ? `Lulus tanggal ${fmtDate(b.graduation.graduation_date)} (Tahun ${b.graduation.graduation_year ?? b.graduation.graduation_date.slice(0, 4)})`
                            : 'Belum lulus'}
                        </td>
                      </tr>
                      <tr>
                        <td className="border border-slate-300 bg-slate-50 px-2 py-1.5 font-semibold">
                          Nomor Ijazah / SKL
                        </td>
                        <td className="border border-slate-300 px-2 py-1.5 font-mono">
                          {b.graduation
                            ? `${b.graduation.diploma_number || '—'} / ${b.graduation.skl_number || b.graduation.skhu_number || '—'}`
                            : '—'}
                        </td>
                      </tr>
                      <tr>
                        <td className="border border-slate-300 bg-slate-50 px-2 py-1.5 font-semibold">
                          Status Lanjutan Alumni
                        </td>
                        <td className="border border-slate-300 px-2 py-1.5">
                          {b.graduation
                            ? `${
                                b.graduation.next_status
                                  ? ALUMNI_NEXT_STATUS_LABELS[b.graduation.next_status as AlumniNextStatus]
                                  : b.graduation.current_activity || '—'
                              }${b.graduation.continuing_to_school ? ` — ${b.graduation.continuing_to_school}` : ''}`
                            : '—'}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </section>

                {/* SIGNATURE & PRINT FOOTER */}
                <footer className="buku-induk-section mt-6">
                  <div className="flex justify-end">
                    <div className="w-64 text-xs">
                      <p>
                        {school?.regency || 'Tempat'}, {formatIndonesianDate(new Date())}
                      </p>
                      <p className="mt-0.5">Mengetahui,</p>
                      <p className="font-bold">Kepala Sekolah</p>
                      <div className="h-14" />
                      <p className="font-bold underline">
                        {school?.headmaster_name || '__________________________'}
                      </p>
                      <p className="font-mono text-[11px] text-slate-700">
                        NIP. {school?.headmaster_nip || '—'}
                      </p>
                    </div>
                  </div>

                  <div className="mt-5 flex items-center justify-between border-t border-slate-200 pt-2 text-[10px] text-slate-500">
                    <span>
                      Dicetak: {formatIndonesianDate(new Date())} · Kertas {paperFormat}
                    </span>
                    <span className="font-mono">
                      Lembar {index + 1} dari {bundles.length}
                    </span>
                  </div>
                </footer>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
