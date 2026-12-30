import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Loader2,
  Printer,
  Save,
  Upload,
  User,
  X,
} from 'lucide-react';
import { getSupabaseClient } from '../../lib/supabase';
import { logActivity } from '../../lib/activityLogger';
import { resolveStudentPhotoUrl, uploadStudentPhoto } from '../../lib/storageHelper';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { AchievementsTab, NotesAndDocumentsTab } from './StudentSubTabs';
import {
  STUDENT_STATUS_LABELS,
  type Gender,
  type RegistrationType,
  type Student,
  type StudentAchievement,
  type StudentDocument,
  type StudentEducation,
  type StudentFamily,
  type StudentHealth,
  type StudentNote,
  type StudentStatus,
} from '../../types/database';

type TabKey =
  | 'identitas'
  | 'orang_tua'
  | 'wali'
  | 'pendidikan'
  | 'kesehatan'
  | 'prestasi'
  | 'catatan_dokumen';

const TABS: { key: TabKey; label: string }[] = [
  { key: 'identitas', label: '1. Identitas' },
  { key: 'orang_tua', label: '2. Ayah & Ibu' },
  { key: 'wali', label: '3. Wali' },
  { key: 'pendidikan', label: '4. Pendidikan Awal' },
  { key: 'kesehatan', label: '5. Kesehatan' },
  { key: 'prestasi', label: '6. Prestasi' },
  { key: 'catatan_dokumen', label: '7. Catatan & Dokumen' },
];

const RELIGIONS = ['Islam', 'Kristen', 'Katolik', 'Hindu', 'Buddha', 'Konghucu', 'Lainnya'];
const EDUCATION_OPTIONS = ['Tidak Sekolah', 'SD/Sederajat', 'SMP/Sederajat', 'SMA/SMK', 'D1/D2/D3', 'S1/D4', 'S2', 'S3'];
const INCOME_OPTIONS = [
  '< Rp 1.000.000',
  'Rp 1.000.000 - Rp 2.500.000',
  'Rp 2.500.000 - Rp 5.000.000',
  'Rp 5.000.000 - Rp 10.000.000',
  '> Rp 10.000.000',
  'Tidak Berpenghasilan',
];
const ADMISSION_PATHS = ['Zonasi / Domisili', 'Afirmasi', 'Prestasi', 'Perpindahan Tugas Orang Tua', 'Reguler / Mandiri'];
const BLOOD_TYPES: StudentHealth['blood_type'][] = ['A', 'B', 'AB', 'O', 'Tidak Diketahui'];

interface ParentFormState {
  full_name: string;
  nik: string;
  birth_place: string;
  birth_date: string;
  education_level: string;
  occupation: string;
  monthly_income: string;
  phone: string;
  address: string;
  is_alive: boolean;
  relationship_detail: string;
}

const EMPTY_PARENT: ParentFormState = {
  full_name: '',
  nik: '',
  birth_place: '',
  birth_date: '',
  education_level: 'SMA/SMK',
  occupation: '',
  monthly_income: 'Rp 2.500.000 - Rp 5.000.000',
  phone: '',
  address: '',
  is_alive: true,
  relationship_detail: '',
};

interface StudentFormModalProps {
  isOpen: boolean;
  mode: 'create' | 'edit' | 'view';
  studentId: string | null;
  onClose: () => void;
  onSaved: () => void;
  onShortcutPrint?: (studentId: string) => void;
}

export function StudentFormModal({
  isOpen,
  mode,
  studentId: initialStudentId,
  onClose,
  onSaved,
  onShortcutPrint,
}: StudentFormModalProps) {
  const { profile, school } = useAuth();
  const toast = useToast();
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  const [activeTab, setActiveTab] = useState<TabKey>('identitas');
  const [currentStudentId, setCurrentStudentId] = useState<string | null>(initialStudentId);
  const [currentMode, setCurrentMode] = useState<'create' | 'edit' | 'view'>(mode);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Tab 1: Identitas
  const [nis, setNis] = useState('');
  const [nisn, setNisn] = useState('');
  const [nik, setNik] = useState('');
  const [fullName, setFullName] = useState('');
  const [nickname, setNickname] = useState('');
  const [gender, setGender] = useState<Gender>('L');
  const [birthPlace, setBirthPlace] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [religion, setReligion] = useState('Islam');
  const [citizenship, setCitizenship] = useState('WNI');
  const [childOrder, setChildOrder] = useState('');
  const [totalSiblings, setTotalSiblings] = useState('0');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [photoPath, setPhotoPath] = useState<string | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [status, setStatus] = useState<StudentStatus>('aktif');
  const [registrationType, setRegistrationType] = useState<RegistrationType>('baru');

  // Tab 2 & 3: Keluarga
  const [father, setFather] = useState<ParentFormState>(EMPTY_PARENT);
  const [mother, setMother] = useState<ParentFormState>(EMPTY_PARENT);
  const [guardian, setGuardian] = useState<ParentFormState>(EMPTY_PARENT);

  // Tab 4: Pendidikan Awal
  const [educationId, setEducationId] = useState<string | null>(null);
  const [prevSchoolName, setPrevSchoolName] = useState('');
  const [prevSchoolNpsn, setPrevSchoolNpsn] = useState('');
  const [certNumber, setCertNumber] = useState('');
  const [certDate, setCertDate] = useState('');
  const [entryDate, setEntryDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [regNumber, setRegNumber] = useState('');
  const [admissionPath, setAdmissionPath] = useState('Zonasi / Domisili');
  const [entryGrade, setEntryGrade] = useState('7');
  const [initialClassName, setInitialClassName] = useState('');
  const [entryYear, setEntryYear] = useState(String(new Date().getFullYear()));

  // Tab 5: Kesehatan
  const [bloodType, setBloodType] = useState<StudentHealth['blood_type']>('Tidak Diketahui');
  const [rhesus, setRhesus] = useState<StudentHealth['rhesus']>('Tidak Diketahui');
  const [heightCm, setHeightCm] = useState('');
  const [weightKg, setWeightKg] = useState('');
  const [diseaseHistory, setDiseaseHistory] = useState('');
  const [physicalDisabilities, setPhysicalDisabilities] = useState('');
  const [specialNeeds, setSpecialNeeds] = useState('');
  const [healthNotes, setHealthNotes] = useState('');

  // Tab 6 & 7 Lists
  const [achievements, setAchievements] = useState<StudentAchievement[]>([]);
  const [notes, setNotes] = useState<StudentNote[]>([]);
  const [documents, setDocuments] = useState<StudentDocument[]>([]);

  const canWriteRole = profile?.role === 'administrator' || profile?.role === 'operator';
  const readOnly = currentMode === 'view' || !canWriteRole;

  const resetAllState = useCallback(() => {
    setFormError(null);
    setActiveTab('identitas');
    setNis('');
    setNisn('');
    setNik('');
    setFullName('');
    setNickname('');
    setGender('L');
    setBirthPlace('');
    setBirthDate('');
    setReligion('Islam');
    setCitizenship('WNI');
    setChildOrder('');
    setTotalSiblings('0');
    setAddress('');
    setPhone('');
    setEmail('');
    setPhotoPath(null);
    setPhotoPreviewUrl(null);
    setStatus('aktif');
    setRegistrationType('baru');

    setFather(EMPTY_PARENT);
    setMother(EMPTY_PARENT);
    setGuardian(EMPTY_PARENT);

    setEducationId(null);
    setPrevSchoolName('');
    setPrevSchoolNpsn('');
    setCertNumber('');
    setCertDate('');
    setEntryDate(new Date().toISOString().slice(0, 10));
    setRegNumber('');
    setAdmissionPath('Zonasi / Domisili');
    setEntryGrade(
      school?.level === 'SD' || school?.level === 'MI'
        ? '1'
        : school?.level === 'SMA' || school?.level === 'MA' || school?.level === 'SMK'
          ? '10'
          : '7',
    );
    setInitialClassName('');
    setEntryYear(String(new Date().getFullYear()));

    setBloodType('Tidak Diketahui');
    setRhesus('Tidak Diketahui');
    setHeightCm('');
    setWeightKg('');
    setDiseaseHistory('');
    setPhysicalDisabilities('');
    setSpecialNeeds('');
    setHealthNotes('');

    setAchievements([]);
    setNotes([]);
    setDocuments([]);
  }, [school?.level]);

  const loadStudentBundle = useCallback(async (id: string) => {
    const client = getSupabaseClient();
    if (!client) return;

    setLoading(true);
    setFormError(null);
    try {
      const [stRes, famRes, eduRes, hlthRes, achRes, noteRes, docRes] = await Promise.all([
        client.from('students').select('*').eq('id', id).single(),
        client.from('student_families').select('*').eq('student_id', id),
        client
          .from('student_education')
          .select('*')
          .eq('student_id', id)
          .order('created_at', { ascending: true })
          .limit(1)
          .maybeSingle(),
        client.from('student_health').select('*').eq('student_id', id).maybeSingle(),
        client
          .from('student_achievements')
          .select('*')
          .eq('student_id', id)
          .order('achievement_year', { ascending: false }),
        client
          .from('student_notes')
          .select('*')
          .eq('student_id', id)
          .order('note_date', { ascending: false }),
        client
          .from('student_documents')
          .select('*')
          .eq('student_id', id)
          .order('created_at', { ascending: false }),
      ]);

      if (stRes.error || !stRes.data) {
        throw new Error(stRes.error?.message ?? 'Data siswa tidak ditemukan.');
      }

      const st = stRes.data as Student;
      setNis(st.nis ?? '');
      setNisn(st.nisn ?? '');
      setNik(st.nik ?? '');
      setFullName(st.full_name ?? '');
      setNickname(st.nickname ?? '');
      setGender(st.gender ?? 'L');
      setBirthPlace(st.birth_place ?? '');
      setBirthDate(st.birth_date ?? '');
      setReligion(st.religion ?? 'Islam');
      setCitizenship(st.citizenship ?? 'WNI');
      setChildOrder(st.child_order != null ? String(st.child_order) : '');
      setTotalSiblings(st.total_siblings != null ? String(st.total_siblings) : '0');
      setAddress(st.address ?? '');
      setPhone(st.phone ?? '');
      setEmail(st.email ?? '');
      setPhotoPath(st.photo_url ?? null);
      setStatus(st.status ?? 'aktif');
      setRegistrationType(st.registration_type ?? 'baru');
      setEntryDate(st.entry_date ?? '');
      setEntryGrade(st.entry_grade != null ? String(st.entry_grade) : '7');
      if (st.entry_date && st.entry_date.length >= 4) {
        setEntryYear(st.entry_date.slice(0, 4));
      }

      if (st.photo_url) {
        const signed = await resolveStudentPhotoUrl(st.photo_url);
        setPhotoPreviewUrl(signed);
      } else {
        setPhotoPreviewUrl(null);
      }

      // Families
      const famList = (famRes.data as StudentFamily[] | null) ?? [];
      const mapFam = (row?: StudentFamily): ParentFormState =>
        row
          ? {
              full_name: row.full_name ?? '',
              nik: row.nik ?? '',
              birth_place: row.birth_place ?? '',
              birth_date: row.birth_date ?? '',
              education_level: row.education_level ?? 'SMA/SMK',
              occupation: row.occupation ?? '',
              monthly_income: row.monthly_income ?? 'Rp 2.500.000 - Rp 5.000.000',
              phone: row.phone ?? '',
              address: row.address ?? '',
              is_alive: row.is_alive ?? true,
              relationship_detail: row.relationship_detail ?? '',
            }
          : EMPTY_PARENT;

      setFather(mapFam(famList.find((f) => f.relation_type === 'ayah')));
      setMother(mapFam(famList.find((f) => f.relation_type === 'ibu')));
      setGuardian(mapFam(famList.find((f) => f.relation_type === 'wali')));

      // Education
      const edu = (eduRes.data as StudentEducation | null) ?? null;
      if (edu) {
        setEducationId(edu.id);
        setPrevSchoolName(edu.previous_school_name ?? '');
        setPrevSchoolNpsn(edu.previous_school_npsn ?? '');
        setCertNumber(edu.certificate_number ?? '');
        setCertDate(edu.certificate_date ?? '');
        setRegNumber(edu.registration_number ?? '');
        setAdmissionPath(edu.admission_path ?? 'Zonasi / Domisili');
        setInitialClassName(edu.initial_class_name ?? '');
        if (edu.entry_year) setEntryYear(String(edu.entry_year));
      } else {
        setEducationId(null);
      }

      // Health
      const hlth = (hlthRes.data as StudentHealth | null) ?? null;
      if (hlth) {
        setBloodType(hlth.blood_type ?? 'Tidak Diketahui');
        setRhesus(hlth.rhesus ?? 'Tidak Diketahui');
        setHeightCm(hlth.height_cm != null ? String(hlth.height_cm) : '');
        setWeightKg(hlth.weight_kg != null ? String(hlth.weight_kg) : '');
        setDiseaseHistory(hlth.disease_history ?? '');
        setPhysicalDisabilities(hlth.physical_disabilities ?? '');
        setSpecialNeeds(hlth.special_needs ?? '');
        setHealthNotes(hlth.notes ?? hlth.vaccination_notes ?? '');
      }

      setAchievements((achRes.data as StudentAchievement[] | null) ?? []);
      setNotes((noteRes.data as StudentNote[] | null) ?? []);
      setDocuments((docRes.data as StudentDocument[] | null) ?? []);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Gagal memuat detail buku induk siswa.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    setCurrentStudentId(initialStudentId);
    setCurrentMode(mode);
    resetAllState();
    if (initialStudentId) {
      loadStudentBundle(initialStudentId);
    }
  }, [isOpen, initialStudentId, mode, resetAllState, loadStudentBundle]);

  const refreshSubLists = useCallback(async () => {
    if (!currentStudentId) return;
    const client = getSupabaseClient();
    if (!client) return;

    const [achRes, noteRes, docRes] = await Promise.all([
      client
        .from('student_achievements')
        .select('*')
        .eq('student_id', currentStudentId)
        .order('achievement_year', { ascending: false }),
      client
        .from('student_notes')
        .select('*')
        .eq('student_id', currentStudentId)
        .order('note_date', { ascending: false }),
      client
        .from('student_documents')
        .select('*')
        .eq('student_id', currentStudentId)
        .order('created_at', { ascending: false }),
    ]);

    setAchievements((achRes.data as StudentAchievement[] | null) ?? []);
    setNotes((noteRes.data as StudentNote[] | null) ?? []);
    setDocuments((docRes.data as StudentDocument[] | null) ?? []);
  }, [currentStudentId]);

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || readOnly) return;

    setUploadingPhoto(true);
    const key = currentStudentId ?? (nis.trim() || `draft-${Date.now()}`);
    const res = await uploadStudentPhoto(key, file);
    setUploadingPhoto(false);

    if (res.error || !res.path) {
      toast.error('Upload Foto Gagal', res.error ?? 'Format harus JPG/PNG maks 2 MB.');
      return;
    }

    setPhotoPath(res.path);
    setPhotoPreviewUrl(res.signedUrl ?? null);

    // Jika sedang mode edit, langsung perbarui kolom photo_url di tabel students
    if (currentStudentId) {
      const client = getSupabaseClient();
      if (client) {
        await client
          .from('students')
          .update({ photo_url: res.path, updated_by: profile?.id ?? null })
          .eq('id', currentStudentId);
        await logActivity({
          action: 'UPDATE',
          entityType: 'students',
          entityId: currentStudentId,
          description: `Memperbarui pas foto siswa ${fullName || nis}.`,
          profile,
        });
      }
    }

    toast.success('Pas Foto Diunggah', 'Foto siswa tersimpan di bucket student-photos.');
  };

  /**
   * Menyimpan seluruh Tab 1–5 secara aman.
   * ATURAN KETAT:
   * - Validasi duplikasi NIS & NISN sebelum simpan dan tangkap error 23505.
   * - Mode Edit WAJIB UPDATE ke currentStudentId (dilarang membuat baris baru).
   * - Setiap simpan/edit mencatat log ke activity_logs.
   */
  const handleSaveAllCoreTabs = async (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly) return;

    if (!school?.id) {
      setFormError('Identitas sekolah belum diatur. Lengkapi Pengaturan Sekolah terlebih dahulu.');
      return;
    }

    const cleanNis = nis.trim();
    const cleanNisn = nisn.trim() || null;
    const cleanFullName = fullName.trim();

    if (!cleanNis || !cleanFullName) {
      setFormError('NIS dan Nama Lengkap wajib diisi pada Tab 1 (Identitas).');
      setActiveTab('identitas');
      return;
    }

    const client = getSupabaseClient();
    if (!client) return;

    setSaving(true);
    setFormError(null);

    try {
      // 1. Cek duplikasi NIS
      let nisCheck = client.from('students').select('id, full_name').eq('nis', cleanNis);
      if (currentStudentId) {
        nisCheck = nisCheck.neq('id', currentStudentId);
      }
      const { data: dupNis } = await nisCheck.maybeSingle();
      if (dupNis) {
        const msg = `NIS "${cleanNis}" sudah digunakan oleh siswa lain (${dupNis.full_name}).`;
        setFormError(msg);
        setActiveTab('identitas');
        toast.error('NIS Duplikat', msg);
        setSaving(false);
        return;
      }

      // 2. Cek duplikasi NISN (jika diisi)
      if (cleanNisn) {
        let nisnCheck = client.from('students').select('id, full_name').eq('nisn', cleanNisn);
        if (currentStudentId) {
          nisnCheck = nisnCheck.neq('id', currentStudentId);
        }
        const { data: dupNisn } = await nisnCheck.maybeSingle();
        if (dupNisn) {
          const msg = `NISN "${cleanNisn}" sudah terdaftar atas nama ${dupNisn.full_name}.`;
          setFormError(msg);
          setActiveTab('identitas');
          toast.error('NISN Duplikat', msg);
          setSaving(false);
          return;
        }
      }

      // 3. Simpan Tab 1: Identitas (UPDATE ketat saat edit, INSERT hanya saat create baru)
      const studentPayload = {
        school_id: school.id,
        nis: cleanNis,
        nisn: cleanNisn,
        nik: nik.trim() || null,
        full_name: cleanFullName,
        nickname: nickname.trim() || null,
        gender,
        birth_place: birthPlace.trim() || null,
        birth_date: birthDate || null,
        religion: religion || null,
        citizenship: citizenship.trim() || 'WNI',
        child_order: childOrder ? Number.parseInt(childOrder, 10) || null : null,
        total_siblings: totalSiblings ? Number.parseInt(totalSiblings, 10) || 0 : 0,
        address: address.trim() || null,
        phone: phone.trim() || null,
        email: email.trim() || null,
        photo_url: photoPath,
        entry_date: entryDate || null,
        entry_grade: entryGrade ? Number.parseInt(entryGrade, 10) || null : null,
        registration_type: registrationType,
        status,
        updated_by: profile?.id ?? null,
      };

      let savedId = currentStudentId;
      const isEditOperation = Boolean(currentStudentId);

      if (isEditOperation && currentStudentId) {
        // MODE EDIT: DILARANG INSERT — HANYA UPDATE BARIS EKSISTING
        const { error: updateErr } = await client
          .from('students')
          .update(studentPayload)
          .eq('id', currentStudentId);

        if (updateErr) {
          if (updateErr.code === '23505') {
            throw new Error('NIS atau NISN sudah digunakan oleh peserta didik lain.');
          }
          throw new Error(updateErr.message);
        }
      } else {
        const { data: created, error: insertErr } = await client
          .from('students')
          .insert({
            ...studentPayload,
            created_by: profile?.id ?? null,
          })
          .select('id')
          .single();

        if (insertErr || !created) {
          if (insertErr?.code === '23505') {
            throw new Error('NIS atau NISN sudah terdaftar di database.');
          }
          throw new Error(insertErr?.message ?? 'Gagal menyimpan data induk siswa.');
        }
        savedId = created.id as string;
        setCurrentStudentId(savedId);
        setCurrentMode('edit');
      }

      if (!savedId) throw new Error('ID siswa tidak tersedia setelah penyimpanan.');

      // 4. Simpan Tab 2 & 3: Ayah, Ibu, Wali (upsert berdasarkan student_id + relation_type)
      const saveFamilyMember = async (
        relationType: 'ayah' | 'ibu' | 'wali',
        state: ParentFormState,
      ) => {
        if (!state.full_name.trim()) return;
        const baseFam = {
          student_id: savedId,
          relation_type: relationType,
          full_name: state.full_name.trim(),
          nik: state.nik.trim() || null,
          birth_place: state.birth_place.trim() || null,
          birth_date: state.birth_date || null,
          education_level: state.education_level || null,
          occupation: state.occupation.trim() || null,
          monthly_income: state.monthly_income || null,
          phone: state.phone.trim() || null,
          address: state.address.trim() || null,
          is_alive: state.is_alive,
        };
        const fullFam = {
          ...baseFam,
          relationship_detail:
            relationType === 'wali' ? state.relationship_detail.trim() || null : null,
        };

        let { error } = await client
          .from('student_families')
          .upsert(fullFam, { onConflict: 'student_id,relation_type' });

        if (error && (error.code === '42703' || error.code === 'PGRST204')) {
          const retry = await client
            .from('student_families')
            .upsert(baseFam, { onConflict: 'student_id,relation_type' });
          error = retry.error;
        }
        if (error) throw new Error(`Gagal menyimpan data ${relationType}: ${error.message}`);
      };

      await Promise.all([
        saveFamilyMember('ayah', father),
        saveFamilyMember('ibu', mother),
        saveFamilyMember('wali', guardian),
      ]);

      // 5. Simpan Tab 4: Pendidikan Awal (update jika sudah ada, insert jika belum)
      if (prevSchoolName.trim() || certNumber.trim() || regNumber.trim()) {
        const baseEdu = {
          student_id: savedId,
          entry_type: registrationType === 'pindahan' ? 'pindahan' : 'asal_sekolah',
          previous_school_name: prevSchoolName.trim() || '-',
          previous_school_npsn: prevSchoolNpsn.trim() || null,
          certificate_number: certNumber.trim() || null,
          certificate_date: certDate || null,
        };
        const fullEdu = {
          ...baseEdu,
          registration_number: regNumber.trim() || null,
          admission_path: admissionPath || null,
          initial_class_name: initialClassName.trim() || null,
          entry_year: entryYear ? Number.parseInt(entryYear, 10) || null : null,
        };

        if (educationId) {
          let { error } = await client
            .from('student_education')
            .update(fullEdu)
            .eq('id', educationId);
          if (error && (error.code === '42703' || error.code === 'PGRST204')) {
            const retry = await client
              .from('student_education')
              .update(baseEdu)
              .eq('id', educationId);
            error = retry.error;
          }
          if (error) throw new Error(`Gagal menyimpan pendidikan awal: ${error.message}`);
        } else {
          let { data: newEdu, error } = await client
            .from('student_education')
            .insert(fullEdu)
            .select('id')
            .single();
          if (error && (error.code === '42703' || error.code === 'PGRST204')) {
            const retry = await client
              .from('student_education')
              .insert(baseEdu)
              .select('id')
              .single();
            newEdu = retry.data;
            error = retry.error;
          }
          if (error) throw new Error(`Gagal menyimpan pendidikan awal: ${error.message}`);
          if (newEdu?.id) setEducationId(newEdu.id as string);
        }
      }

      // 6. Simpan Tab 5: Kesehatan (upsert berdasarkan student_id)
      const hasHealthInput =
        bloodType !== 'Tidak Diketahui' ||
        heightCm.trim() ||
        weightKg.trim() ||
        diseaseHistory.trim() ||
        physicalDisabilities.trim() ||
        specialNeeds.trim() ||
        healthNotes.trim();

      if (hasHealthInput) {
        const baseHealth = {
          student_id: savedId,
          blood_type: bloodType,
          rhesus,
          height_cm: heightCm ? Number.parseFloat(heightCm) || null : null,
          weight_kg: weightKg ? Number.parseFloat(weightKg) || null : null,
          disease_history: diseaseHistory.trim() || null,
          physical_disabilities: physicalDisabilities.trim() || null,
          special_needs: specialNeeds.trim() || null,
          vaccination_notes: healthNotes.trim() || null,
        };
        const fullHealth = {
          ...baseHealth,
          notes: healthNotes.trim() || null,
        };

        let { error } = await client
          .from('student_health')
          .upsert(fullHealth, { onConflict: 'student_id' });
        if (error && (error.code === '42703' || error.code === 'PGRST204')) {
          const retry = await client
            .from('student_health')
            .upsert(baseHealth, { onConflict: 'student_id' });
          error = retry.error;
        }
        if (error) throw new Error(`Gagal menyimpan data kesehatan: ${error.message}`);
      }

      // 7. Wajib catat ke activity_logs
      await logActivity({
        action: isEditOperation ? 'UPDATE' : 'CREATE',
        entityType: 'students',
        entityId: savedId,
        description: isEditOperation
          ? `Memperbarui Buku Induk Siswa ${cleanFullName} (NIS ${cleanNis}).`
          : `Menambahkan Data Induk Siswa baru ${cleanFullName} (NIS ${cleanNis}).`,
        metadata: { nis: cleanNis, nisn: cleanNisn, status },
        profile,
      });

      toast.success(
        isEditOperation ? 'Data Induk Siswa Diperbarui' : 'Siswa Baru Tersimpan',
        isEditOperation
          ? `Perubahan buku induk ${cleanFullName} berhasil disimpan.`
          : `${cleanFullName} tersimpan. Anda kini dapat melengkapi Prestasi & Dokumen di Tab 6–7.`,
      );
      onSaved();
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Terjadi kesalahan saat menyimpan data siswa.';
      setFormError(msg);
      toast.error('Gagal Menyimpan Data Siswa', msg);
    } finally {
      setSaving(false);
    }
  };

  if (!isOpen) return null;

  const modalTitle =
    currentMode === 'view'
      ? `Detail Buku Induk — ${fullName || 'Siswa'}`
      : currentMode === 'edit'
        ? `Edit Buku Induk — ${fullName || 'Siswa'}`
        : 'Tambah Data Induk Siswa Baru';

  const renderParentFields = (
    title: string,
    state: ParentFormState,
    setState: React.Dispatch<React.SetStateAction<ParentFormState>>,
  ) => (
    <div className="rounded-lg border border-slate-200 bg-slate-50/50 p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
        <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
        <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={state.is_alive}
            onChange={(e) => setState((p) => ({ ...p, is_alive: e.target.checked }))}
            className="h-4 w-4 rounded border-slate-300 text-[#1E3A8A]"
          />
          Masih Hidup
        </label>
      </div>

      <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
        <div>
          <label className="block text-xs font-semibold text-slate-700">Nama Lengkap</label>
          <input
            type="text"
            disabled={readOnly}
            value={state.full_name}
            onChange={(e) => setState((p) => ({ ...p, full_name: e.target.value }))}
            placeholder="Nama lengkap"
            className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-700">NIK (16 Digit)</label>
          <input
            type="text"
            disabled={readOnly}
            value={state.nik}
            onChange={(e) => setState((p) => ({ ...p, nik: e.target.value }))}
            placeholder="3273xxxxxxxxxxxx"
            className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-700">No. Telepon / HP</label>
          <input
            type="tel"
            disabled={readOnly}
            value={state.phone}
            onChange={(e) => setState((p) => ({ ...p, phone: e.target.value }))}
            placeholder="0812xxxxxxxx"
            className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-700">Tempat Lahir</label>
          <input
            type="text"
            disabled={readOnly}
            value={state.birth_place}
            onChange={(e) => setState((p) => ({ ...p, birth_place: e.target.value }))}
            placeholder="Kota kelahiran"
            className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-700">Tanggal Lahir</label>
          <input
            type="date"
            disabled={readOnly}
            value={state.birth_date}
            onChange={(e) => setState((p) => ({ ...p, birth_date: e.target.value }))}
            className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-700">Pendidikan Terakhir</label>
          <select
            disabled={readOnly}
            value={state.education_level}
            onChange={(e) => setState((p) => ({ ...p, education_level: e.target.value }))}
            className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
          >
            {EDUCATION_OPTIONS.map((ed) => (
              <option key={ed} value={ed}>
                {ed}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-700">Pekerjaan</label>
          <input
            type="text"
            disabled={readOnly}
            value={state.occupation}
            onChange={(e) => setState((p) => ({ ...p, occupation: e.target.value }))}
            placeholder="Wiraswasta / PNS / Karyawan"
            className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-700">Penghasilan Bulanan</label>
          <select
            disabled={readOnly}
            value={state.monthly_income}
            onChange={(e) => setState((p) => ({ ...p, monthly_income: e.target.value }))}
            className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
          >
            {INCOME_OPTIONS.map((inc) => (
              <option key={inc} value={inc}>
                {inc}
              </option>
            ))}
          </select>
        </div>
        <div className="sm:col-span-2 lg:col-span-3">
          <label className="block text-xs font-semibold text-slate-700">Alamat Lengkap</label>
          <input
            type="text"
            disabled={readOnly}
            value={state.address}
            onChange={(e) => setState((p) => ({ ...p, address: e.target.value }))}
            placeholder="Alamat domisili orang tua"
            className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
          />
        </div>
      </div>
    </div>
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="student-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-3 backdrop-blur-xs sm:p-5"
    >
      <div className="flex h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
        {/* Header Modal */}
        <div className="flex items-center justify-between gap-4 border-b border-slate-200 bg-[#0F172A] px-6 py-4 text-white">
          <div className="min-w-0">
            <h2 id="student-modal-title" className="truncate text-base font-semibold">
              {modalTitle}
            </h2>
            <p className="mt-0.5 text-xs text-slate-300">
              {currentStudentId
                ? `NIS ${nis || '—'} · Mode ${currentMode === 'view' ? 'Lihat Detail' : 'Edit (Update Baris Eksisting)'}`
                : 'Formulir Buku Induk Siswa 7 Tab Terintegrasi'}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {currentStudentId && onShortcutPrint && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onShortcutPrint(currentStudentId);
                }}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-slate-800 px-3 text-xs font-semibold text-slate-100 hover:bg-slate-700"
              >
                <Printer className="h-3.5 w-3.5" />
                Cetak Buku Induk
              </button>
            )}
            {currentMode === 'view' && canWriteRole && currentStudentId && (
              <button
                type="button"
                onClick={() => setCurrentMode('edit')}
                className="inline-flex h-9 items-center rounded-lg bg-[#1E3A8A] px-3.5 text-xs font-semibold text-white hover:bg-blue-800"
              >
                Ubah Data
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup formulir buku induk"
              className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-300 hover:bg-slate-800 hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Navigasi 7 Tab */}
        <div className="flex items-center gap-1 overflow-x-auto border-b border-slate-200 bg-slate-50 px-4 py-2">
          {TABS.map((tab) => {
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                className={`rounded-md px-3 py-2 text-xs font-semibold whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-[#1E3A8A] text-white'
                    : 'text-slate-600 hover:bg-slate-200/70 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Konten Tab */}
        <div className="flex-1 overflow-y-auto p-6">
          {loading ? (
            <div className="flex h-64 flex-col items-center justify-center gap-3 text-xs text-slate-500">
              <Loader2 className="h-6 w-6 animate-spin text-[#1E3A8A]" />
              Memuat seluruh 7 tab data buku induk siswa...
            </div>
          ) : (
            <div className="space-y-5">
              {formError && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-3.5 text-xs text-red-900"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                  <span>{formError}</span>
                </div>
              )}

              {/* Form Utama untuk Tab 1-5 */}
              <form id="student-core-form" onSubmit={handleSaveAllCoreTabs}>
                {activeTab === 'identitas' && (
                  <div className="grid gap-6 lg:grid-cols-12">
                    {/* Kolom Pas Foto */}
                    <div className="lg:col-span-3">
                      <div className="flex flex-col items-center rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-center">
                        {photoPreviewUrl ? (
                          <img
                            src={photoPreviewUrl}
                            alt={`Pas foto ${fullName || 'siswa'}`}
                            referrerPolicy="no-referrer"
                            className="h-44 w-36 rounded-lg border border-slate-200 bg-white object-cover"
                          />
                        ) : (
                          <div className="flex h-44 w-36 flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white text-slate-400">
                            <User className="h-10 w-10" />
                            <span className="mt-1 text-[11px]">Pas Foto 3×4</span>
                          </div>
                        )}

                        <input
                          ref={photoInputRef}
                          type="file"
                          accept="image/jpeg,image/png"
                          onChange={handlePhotoUpload}
                          className="hidden"
                        />

                        {!readOnly && (
                          <button
                            type="button"
                            disabled={uploadingPhoto}
                            onClick={() => photoInputRef.current?.click()}
                            className="mt-3 inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-60"
                          >
                            {uploadingPhoto ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Upload className="h-3.5 w-3.5 text-[#1E3A8A]" />
                            )}
                            {uploadingPhoto ? 'Mengunggah...' : 'Unggah Foto'}
                          </button>
                        )}
                        <p className="mt-2 text-[11px] text-slate-500">
                          JPG/PNG · Maks 2 MB · Bucket <span className="font-mono">student-photos</span>
                        </p>
                      </div>
                    </div>

                    {/* Kolom Field Identitas */}
                    <div className="grid gap-4 sm:grid-cols-2 lg:col-span-9">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700">
                          NIS (Wajib & Unik) *
                        </label>
                        <input
                          type="text"
                          required
                          disabled={readOnly}
                          value={nis}
                          onChange={(e) => setNis(e.target.value)}
                          placeholder="Contoh: 2526001"
                          className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700">
                          NISN (Unik Jika Diisi)
                        </label>
                        <input
                          type="text"
                          disabled={readOnly}
                          value={nisn}
                          onChange={(e) => setNisn(e.target.value)}
                          placeholder="10 digit NISN"
                          className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700">
                          Nama Lengkap *
                        </label>
                        <input
                          type="text"
                          required
                          disabled={readOnly}
                          value={fullName}
                          onChange={(e) => setFullName(e.target.value)}
                          placeholder="Nama sesuai akta kelahiran"
                          className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700">
                          Nama Panggilan
                        </label>
                        <input
                          type="text"
                          disabled={readOnly}
                          value={nickname}
                          onChange={(e) => setNickname(e.target.value)}
                          placeholder="Nama panggilan sehari-hari"
                          className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700">
                          Jenis Kelamin *
                        </label>
                        <select
                          disabled={readOnly}
                          value={gender}
                          onChange={(e) => setGender(e.target.value as Gender)}
                          className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                        >
                          <option value="L">Laki-laki</option>
                          <option value="P">Perempuan</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700">NIK Siswa</label>
                        <input
                          type="text"
                          disabled={readOnly}
                          value={nik}
                          onChange={(e) => setNik(e.target.value)}
                          placeholder="16 digit NIK"
                          className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700">
                          Tempat Lahir
                        </label>
                        <input
                          type="text"
                          disabled={readOnly}
                          value={birthPlace}
                          onChange={(e) => setBirthPlace(e.target.value)}
                          placeholder="Kota kelahiran"
                          className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700">
                          Tanggal Lahir
                        </label>
                        <input
                          type="date"
                          disabled={readOnly}
                          value={birthDate}
                          onChange={(e) => setBirthDate(e.target.value)}
                          className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700">Agama</label>
                        <select
                          disabled={readOnly}
                          value={religion}
                          onChange={(e) => setReligion(e.target.value)}
                          className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                        >
                          {RELIGIONS.map((r) => (
                            <option key={r} value={r}>
                              {r}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700">
                          Kewarganegaraan
                        </label>
                        <input
                          type="text"
                          disabled={readOnly}
                          value={citizenship}
                          onChange={(e) => setCitizenship(e.target.value)}
                          placeholder="WNI"
                          className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-semibold text-slate-700">
                            Anak ke-
                          </label>
                          <input
                            type="number"
                            min={1}
                            disabled={readOnly}
                            value={childOrder}
                            onChange={(e) => setChildOrder(e.target.value)}
                            placeholder="1"
                            className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-700">
                            Jumlah Saudara
                          </label>
                          <input
                            type="number"
                            min={0}
                            disabled={readOnly}
                            value={totalSiblings}
                            onChange={(e) => setTotalSiblings(e.target.value)}
                            placeholder="0"
                            className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-semibold text-slate-700">
                            Status Siswa
                          </label>
                          <select
                            disabled={readOnly}
                            value={status}
                            onChange={(e) => setStatus(e.target.value as StudentStatus)}
                            className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                          >
                            {(Object.keys(STUDENT_STATUS_LABELS) as StudentStatus[]).map((stKey) => (
                              <option key={stKey} value={stKey}>
                                {STUDENT_STATUS_LABELS[stKey]}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-700">
                            Jenis Pendaftaran
                          </label>
                          <select
                            disabled={readOnly}
                            value={registrationType}
                            onChange={(e) =>
                              setRegistrationType(e.target.value as RegistrationType)
                            }
                            className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                          >
                            <option value="baru">Siswa Baru</option>
                            <option value="pindahan">Pindahan</option>
                            <option value="kembali">Kembali Bersekolah</option>
                          </select>
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700">
                          Telepon / HP
                        </label>
                        <input
                          type="tel"
                          disabled={readOnly}
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          placeholder="0812xxxxxxxx"
                          className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700">Email</label>
                        <input
                          type="email"
                          disabled={readOnly}
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="siswa@email.com"
                          className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <label className="block text-xs font-semibold text-slate-700">
                          Alamat Lengkap
                        </label>
                        <textarea
                          rows={2}
                          disabled={readOnly}
                          value={address}
                          onChange={(e) => setAddress(e.target.value)}
                          placeholder="Jalan, RT/RW, Desa/Kelurahan, Kecamatan, Kabupaten/Kota"
                          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {activeTab === 'orang_tua' && (
                  <div className="space-y-6">
                    {renderParentFields('Data Ayah Kandung', father, setFather)}
                    {renderParentFields('Data Ibu Kandung', mother, setMother)}
                  </div>
                )}

                {activeTab === 'wali' && (
                  <div className="rounded-lg border border-slate-200 bg-slate-50/50 p-5 space-y-4">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900">Data Wali Murid</h3>
                      <p className="mt-0.5 text-xs text-slate-500">
                        Diisi apabila peserta didik tinggal atau berada dalam pengasuhan wali selain ayah/ibu kandung.
                      </p>
                    </div>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700">
                          Nama Wali
                        </label>
                        <input
                          type="text"
                          disabled={readOnly}
                          value={guardian.full_name}
                          onChange={(e) =>
                            setGuardian((p) => ({ ...p, full_name: e.target.value }))
                          }
                          placeholder="Nama lengkap wali"
                          className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700">
                          Hubungan Keluarga
                        </label>
                        <input
                          type="text"
                          disabled={readOnly}
                          value={guardian.relationship_detail}
                          onChange={(e) =>
                            setGuardian((p) => ({ ...p, relationship_detail: e.target.value }))
                          }
                          placeholder="Contoh: Paman, Bibi, Kakek, Kakak Kandung"
                          className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700">
                          Pendidikan Terakhir
                        </label>
                        <select
                          disabled={readOnly}
                          value={guardian.education_level}
                          onChange={(e) =>
                            setGuardian((p) => ({ ...p, education_level: e.target.value }))
                          }
                          className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                        >
                          {EDUCATION_OPTIONS.map((ed) => (
                            <option key={ed} value={ed}>
                              {ed}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700">
                          Pekerjaan
                        </label>
                        <input
                          type="text"
                          disabled={readOnly}
                          value={guardian.occupation}
                          onChange={(e) =>
                            setGuardian((p) => ({ ...p, occupation: e.target.value }))
                          }
                          placeholder="Pekerjaan wali"
                          className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700">
                          Telepon / HP
                        </label>
                        <input
                          type="tel"
                          disabled={readOnly}
                          value={guardian.phone}
                          onChange={(e) => setGuardian((p) => ({ ...p, phone: e.target.value }))}
                          placeholder="0812xxxxxxxx"
                          className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-semibold text-slate-700">
                          Alamat Wali
                        </label>
                        <textarea
                          rows={2}
                          disabled={readOnly}
                          value={guardian.address}
                          onChange={(e) => setGuardian((p) => ({ ...p, address: e.target.value }))}
                          placeholder="Alamat domisili wali"
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {activeTab === 'pendidikan' && (
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">
                        Sekolah Asal
                      </label>
                      <input
                        type="text"
                        disabled={readOnly}
                        value={prevSchoolName}
                        onChange={(e) => setPrevSchoolName(e.target.value)}
                        placeholder="Contoh: SD Negeri 01 Merdeka"
                        className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">
                        NPSN Sekolah Asal
                      </label>
                      <input
                        type="text"
                        disabled={readOnly}
                        value={prevSchoolNpsn}
                        onChange={(e) => setPrevSchoolNpsn(e.target.value)}
                        placeholder="8 digit NPSN"
                        className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">
                        Nomor Ijazah Sebelumnya
                      </label>
                      <input
                        type="text"
                        disabled={readOnly}
                        value={certNumber}
                        onChange={(e) => setCertNumber(e.target.value)}
                        placeholder="DN-02/D-SD/2025/..."
                        className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">
                        Tanggal Ijazah Sebelumnya
                      </label>
                      <input
                        type="date"
                        disabled={readOnly}
                        value={certDate}
                        onChange={(e) => setCertDate(e.target.value)}
                        className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">
                        Tanggal Diterima di Sekolah Ini
                      </label>
                      <input
                        type="date"
                        disabled={readOnly}
                        value={entryDate}
                        onChange={(e) => {
                          setEntryDate(e.target.value);
                          if (e.target.value.length >= 4) setEntryYear(e.target.value.slice(0, 4));
                        }}
                        className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">
                        Nomor Pendaftaran PPDB/PSB
                      </label>
                      <input
                        type="text"
                        disabled={readOnly}
                        value={regNumber}
                        onChange={(e) => setRegNumber(e.target.value)}
                        placeholder="PPDB-2025-00142"
                        className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">
                        Jalur Masuk
                      </label>
                      <select
                        disabled={readOnly}
                        value={admissionPath}
                        onChange={(e) => setAdmissionPath(e.target.value)}
                        className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                      >
                        {ADMISSION_PATHS.map((p) => (
                          <option key={p} value={p}>
                            {p}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="grid grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700">
                          Tingkat Awal
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={13}
                          disabled={readOnly}
                          value={entryGrade}
                          onChange={(e) => setEntryGrade(e.target.value)}
                          className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700">
                          Kelas Awal
                        </label>
                        <input
                          type="text"
                          disabled={readOnly}
                          value={initialClassName}
                          onChange={(e) => setInitialClassName(e.target.value)}
                          placeholder="VII-A"
                          className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700">
                          Tahun Masuk
                        </label>
                        <input
                          type="number"
                          min={1990}
                          max={2100}
                          disabled={readOnly}
                          value={entryYear}
                          onChange={(e) => setEntryYear(e.target.value)}
                          className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {activeTab === 'kesehatan' && (
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">
                        Golongan Darah
                      </label>
                      <select
                        disabled={readOnly}
                        value={bloodType}
                        onChange={(e) =>
                          setBloodType(e.target.value as StudentHealth['blood_type'])
                        }
                        className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                      >
                        {BLOOD_TYPES.map((bt) => (
                          <option key={bt} value={bt}>
                            {bt}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">Rhesus</label>
                      <select
                        disabled={readOnly}
                        value={rhesus}
                        onChange={(e) => setRhesus(e.target.value as StudentHealth['rhesus'])}
                        className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                      >
                        <option value="Tidak Diketahui">Tidak Diketahui</option>
                        <option value="+">Positif (+)</option>
                        <option value="-">Negatif (-)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">
                        Tinggi Badan (cm)
                      </label>
                      <input
                        type="number"
                        step="0.1"
                        min={30}
                        max={250}
                        disabled={readOnly}
                        value={heightCm}
                        onChange={(e) => setHeightCm(e.target.value)}
                        placeholder="155"
                        className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">
                        Berat Badan (kg)
                      </label>
                      <input
                        type="number"
                        step="0.1"
                        min={5}
                        max={200}
                        disabled={readOnly}
                        value={weightKg}
                        onChange={(e) => setWeightKg(e.target.value)}
                        placeholder="46"
                        className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-xs font-semibold text-slate-700">
                        Riwayat Penyakit
                      </label>
                      <textarea
                        rows={2}
                        disabled={readOnly}
                        value={diseaseHistory}
                        onChange={(e) => setDiseaseHistory(e.target.value)}
                        placeholder="Contoh: Asma ringan, alergi debu, atau Tidak Ada"
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-semibold text-slate-700">
                        Kelainan Jasmani
                      </label>
                      <textarea
                        rows={2}
                        disabled={readOnly}
                        value={physicalDisabilities}
                        onChange={(e) => setPhysicalDisabilities(e.target.value)}
                        placeholder="Keterangan kelainan jasmani (jika ada)"
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-semibold text-slate-700">
                        Kebutuhan Khusus
                      </label>
                      <input
                        type="text"
                        disabled={readOnly}
                        value={specialNeeds}
                        onChange={(e) => setSpecialNeeds(e.target.value)}
                        placeholder="Contoh: Tidak Ada / Tuna Netra / Kesulitan Belajar"
                        className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-semibold text-slate-700">
                        Catatan Kesehatan
                      </label>
                      <input
                        type="text"
                        disabled={readOnly}
                        value={healthNotes}
                        onChange={(e) => setHealthNotes(e.target.value)}
                        placeholder="Catatan imunisasi / obat rutin / rekomendasi UKS"
                        className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none disabled:bg-slate-100"
                      />
                    </div>
                  </div>
                )}
              </form>

              {/* Tab 6 & 7 memiliki sub-form CRUD mandiri */}
              {activeTab === 'prestasi' && (
                <AchievementsTab
                  studentId={currentStudentId}
                  studentName={fullName || nis}
                  readOnly={readOnly}
                  profile={profile}
                  items={achievements}
                  onRefresh={refreshSubLists}
                />
              )}

              {activeTab === 'catatan_dokumen' && (
                <NotesAndDocumentsTab
                  studentId={currentStudentId}
                  studentName={fullName || nis}
                  readOnly={readOnly}
                  profile={profile}
                  notes={notes}
                  documents={documents}
                  onRefresh={refreshSubLists}
                />
              )}
            </div>
          )}
        </div>

        {/* Footer Modal */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-6 py-3.5">
          <p className="text-xs text-slate-500">
            {activeTab === 'prestasi' || activeTab === 'catatan_dokumen'
              ? 'Item pada tab ini disimpan langsung per baris ke Supabase.'
              : 'Tombol Simpan menyimpan perubahan Tab 1 hingga Tab 5 sekaligus.'}
          </p>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-10 items-center rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              Tutup
            </button>
            {!readOnly && activeTab !== 'prestasi' && activeTab !== 'catatan_dokumen' && (
              <button
                type="submit"
                form="student-core-form"
                disabled={saving}
                className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#1E3A8A] px-5 text-xs font-semibold text-white hover:bg-[#172D6B] disabled:opacity-60"
              >
                {saving ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Save className="h-4 w-4" />
                )}
                {saving
                  ? 'Menyimpan...'
                  : currentStudentId
                    ? 'Simpan Perubahan (Update)'
                    : 'Simpan Data Induk Siswa'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
