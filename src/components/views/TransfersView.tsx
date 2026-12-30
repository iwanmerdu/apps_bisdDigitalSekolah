import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  Download,
  Eye,
  FileText,
  Loader2,
  Lock,
  RefreshCw,
  Search,
  Upload,
  X,
} from 'lucide-react';
import { getSupabaseClient } from '../../lib/supabase';
import { logActivity } from '../../lib/activityLogger';
import {
  getStudentDocumentSignedUrl,
  uploadStudentDocumentFile,
  validateStudentDocumentFile,
} from '../../lib/storageHelper';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { StudentFormModal } from '../students/StudentFormModal';
import {
  STUDENT_STATUS_LABELS,
  type Student,
  type StudentStatus,
  type TransferType,
} from '../../types/database';

interface TransfersViewProps {
  onShortcutPrint: (studentId: string) => void;
}

type StudentOption = Pick<Student, 'id' | 'nis' | 'nisn' | 'full_name' | 'gender' | 'status'>;

interface TransferListRow {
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
  notes: string | null;
  created_at: string;
  students: {
    id: string;
    nis: string;
    full_name: string;
    status: StudentStatus;
  } | null;
}

function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

export function TransfersView({ onShortcutPrint }: TransfersViewProps) {
  const { profile, school, activeAcademicYear } = useAuth();
  const toast = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const canManage = profile?.role === 'administrator' || profile?.role === 'operator';
  const canView =
    profile?.role === 'administrator' ||
    profile?.role === 'operator' ||
    profile?.role === 'kepala_sekolah';

  // Data
  const [students, setStudents] = useState<StudentOption[]>([]);
  const [transfers, setTransfers] = useState<TransferListRow[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters on history list
  const [typeFilter, setTypeFilter] = useState<'ALL' | TransferType>('ALL');
  const [listSearch, setListSearch] = useState('');

  // Form states
  const [transferType, setTransferType] = useState<TransferType>('keluar');
  const [studentSearch, setStudentSearch] = useState('');
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [schoolNameInput, setSchoolNameInput] = useState('');
  const [schoolNpsnInput, setSchoolNpsnInput] = useState('');
  const [destinationAddress, setDestinationAddress] = useState('');
  const [transferDate, setTransferDate] = useState(todayISO());
  const [letterNumber, setLetterNumber] = useState('');
  const [gradeAtTransfer, setGradeAtTransfer] = useState('');
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Preview Document Modal
  const [docPreview, setDocPreview] = useState<{
    open: boolean;
    title: string;
    url: string | null;
    isPdf: boolean;
    loading: boolean;
  }>({ open: false, title: '', url: null, isPdf: false, loading: false });

  // Student 7-Tab Profile Modal
  const [profileModal, setProfileModal] = useState<{
    open: boolean;
    studentId: string | null;
  }>({ open: false, studentId: null });

  const loadData = useCallback(async () => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      let studentQuery = supabase
        .from('students')
        .select('id, nis, nisn, full_name, gender, status')
        .order('full_name', { ascending: true })
        .limit(500);

      if (school?.id) {
        studentQuery = studentQuery.eq('school_id', school.id);
      }

      const [studentsRes, transfersRes] = await Promise.all([
        studentQuery,
        supabase
          .from('student_transfers')
          .select(
            'id, student_id, academic_year_id, transfer_type, transfer_date, letter_number, origin_school_name, origin_school_npsn, destination_school_name, destination_school_npsn, destination_address, grade_at_transfer, reason, document_url, notes, created_at, students(id, nis, full_name, status)',
          )
          .order('transfer_date', { ascending: false })
          .order('created_at', { ascending: false })
          .limit(100),
      ]);

      setStudents((studentsRes.data ?? []) as StudentOption[]);
      setTransfers((transfersRes.data ?? []) as unknown as TransferListRow[]);
    } finally {
      setLoading(false);
    }
  }, [school?.id]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Filtered student choices for picker
  const selectableStudents = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    return students.filter((s) => {
      // Mutasi keluar hanya relevan untuk siswa yang masih aktif
      if (transferType === 'keluar' && s.status !== 'aktif') return false;
      if (!q) return true;
      return (
        s.full_name.toLowerCase().includes(q) ||
        s.nis.toLowerCase().includes(q) ||
        (s.nisn ?? '').toLowerCase().includes(q)
      );
    });
  }, [studentSearch, students, transferType]);

  // Reset selectedStudentId if no longer in filtered list when switching transferType
  useEffect(() => {
    if (
      selectedStudentId &&
      !selectableStudents.some((s) => s.id === selectedStudentId)
    ) {
      setSelectedStudentId('');
    }
  }, [selectableStudents, selectedStudentId]);

  const filteredTransfers = useMemo(() => {
    const q = listSearch.trim().toLowerCase();
    return transfers.filter((tr) => {
      if (typeFilter !== 'ALL' && tr.transfer_type !== typeFilter) return false;
      if (!q) return true;
      return (
        (tr.students?.full_name ?? '').toLowerCase().includes(q) ||
        (tr.students?.nis ?? '').toLowerCase().includes(q) ||
        (tr.letter_number ?? '').toLowerCase().includes(q) ||
        (tr.origin_school_name ?? '').toLowerCase().includes(q) ||
        (tr.destination_school_name ?? '').toLowerCase().includes(q)
      );
    });
  }, [listSearch, transfers, typeFilter]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    if (!file) {
      setSelectedFile(null);
      return;
    }
    const err = validateStudentDocumentFile(file);
    if (err) {
      setFormError(err);
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
    setFormError(null);
    setSelectedFile(file);
  };

  const resetForm = () => {
    setSelectedStudentId('');
    setStudentSearch('');
    setSchoolNameInput('');
    setSchoolNpsnInput('');
    setDestinationAddress('');
    setTransferDate(todayISO());
    setLetterNumber('');
    setGradeAtTransfer('');
    setReason('');
    setNotes('');
    setSelectedFile(null);
    setFormError(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage) return;

    const supabase = getSupabaseClient();
    if (!supabase) return;

    if (!selectedStudentId) {
      setFormError('Pilih siswa yang akan dimutasi terlebih dahulu.');
      return;
    }
    if (!schoolNameInput.trim()) {
      setFormError(
        transferType === 'masuk'
          ? 'Nama sekolah asal wajib diisi.'
          : 'Nama sekolah tujuan wajib diisi.',
      );
      return;
    }
    if (!transferDate) {
      setFormError('Tanggal mutasi wajib diisi.');
      return;
    }

    const chosenStudent = students.find((s) => s.id === selectedStudentId);
    if (!chosenStudent) return;

    setFormError(null);
    setSubmitting(true);

    try {
      // 1. Optional Surat Pindah upload to private bucket student-documents
      let uploadedDocPath: string | null = null;
      if (selectedFile) {
        const uploadRes = await uploadStudentDocumentFile(
          selectedStudentId,
          'surat_pindah',
          selectedFile,
        );
        if (uploadRes.error || !uploadRes.path) {
          setFormError(`Gagal mengunggah surat pindah: ${uploadRes.error ?? 'Error tidak diketahui'}`);
          setSubmitting(false);
          return;
        }
        uploadedDocPath = uploadRes.path;

        // Also register in student_documents so it appears in Tab 7 of Buku Induk
        await supabase.from('student_documents').insert({
          student_id: selectedStudentId,
          document_type: 'surat_pindah',
          title: `Surat Pindah (${transferType === 'masuk' ? 'Mutasi Masuk' : 'Mutasi Keluar'})${letterNumber.trim() ? ` - ${letterNumber.trim()}` : ''}`,
          file_path: uploadedDocPath,
          file_name: selectedFile.name,
          mime_type: selectedFile.type,
          file_size_bytes: selectedFile.size,
          is_verified: true,
          verified_by: profile?.id ?? null,
          verified_at: new Date().toISOString(),
          uploaded_by: profile?.id ?? null,
          notes: reason.trim() || null,
        });
      }

      const gradeNum = gradeAtTransfer.trim()
        ? Number.parseInt(gradeAtTransfer.trim(), 10)
        : null;

      // 2. Insert transfer record in student_transfers
      const { data: insertedTransfer, error: transferErr } = await supabase
        .from('student_transfers')
        .insert({
          student_id: selectedStudentId,
          academic_year_id: activeAcademicYear?.id ?? null,
          transfer_type: transferType,
          transfer_date: transferDate,
          letter_number: letterNumber.trim() || null,
          origin_school_name: transferType === 'masuk' ? schoolNameInput.trim() : school?.name ?? null,
          origin_school_npsn: transferType === 'masuk' ? schoolNpsnInput.trim() || null : school?.npsn ?? null,
          destination_school_name: transferType === 'keluar' ? schoolNameInput.trim() : school?.name ?? null,
          destination_school_npsn: transferType === 'keluar' ? schoolNpsnInput.trim() || null : school?.npsn ?? null,
          destination_address: transferType === 'keluar' ? destinationAddress.trim() || null : null,
          grade_at_transfer: gradeNum !== null && !Number.isNaN(gradeNum) ? gradeNum : null,
          reason: reason.trim() || null,
          document_url: uploadedDocPath,
          approved_by: profile?.id ?? null,
          notes: notes.trim() || null,
        })
        .select('id')
        .single();

      if (transferErr) {
        setFormError(`Gagal menyimpan catatan mutasi: ${transferErr.message}`);
        setSubmitting(false);
        return;
      }

      // 3. Automatic status synchronization WITHOUT deleting historical records
      let appliedStatusLabel = STUDENT_STATUS_LABELS[chosenStudent.status];
      if (transferType === 'keluar') {
        // Attempt status = 'pindah'; gracefully fallback to 'mutasi_keluar' if Phase 1 CHECK constraint has not been migrated yet
        let statusUpdateErr = (
          await supabase
            .from('students')
            .update({ status: 'pindah', updated_by: profile?.id ?? null })
            .eq('id', selectedStudentId)
        ).error;

        if (statusUpdateErr && statusUpdateErr.code === '23514') {
          statusUpdateErr = (
            await supabase
              .from('students')
              .update({ status: 'mutasi_keluar', updated_by: profile?.id ?? null })
              .eq('id', selectedStudentId)
          ).error;
          appliedStatusLabel = STUDENT_STATUS_LABELS.mutasi_keluar;
        } else {
          appliedStatusLabel = STUDENT_STATUS_LABELS.pindah;
        }

        // Preserve enrollment history by marking currently active enrollment as 'mutasi'
        await supabase
          .from('student_enrollments')
          .update({ status: 'mutasi' })
          .eq('student_id', selectedStudentId)
          .eq('status', 'aktif');
      } else {
        // Mutasi Masuk: ensure student is marked pindahan & aktif
        await supabase
          .from('students')
          .update({
            status: 'aktif',
            registration_type: 'pindahan',
            updated_by: profile?.id ?? null,
          })
          .eq('id', selectedStudentId);
        appliedStatusLabel = STUDENT_STATUS_LABELS.aktif;
      }

      // 4. Activity Log
      await logActivity({
        action: 'CREATE',
        entityType: 'student_transfers',
        entityId: insertedTransfer?.id ?? selectedStudentId,
        description:
          transferType === 'keluar'
            ? `Mencatat mutasi keluar ${chosenStudent.full_name} (NIS ${chosenStudent.nis}) ke ${schoolNameInput.trim()} — status siswa diubah menjadi ${appliedStatusLabel}`
            : `Mencatat mutasi masuk ${chosenStudent.full_name} (NIS ${chosenStudent.nis}) dari ${schoolNameInput.trim()}`,
        metadata: {
          student_id: selectedStudentId,
          nis: chosenStudent.nis,
          transfer_type: transferType,
          letter_number: letterNumber.trim() || null,
          school_name: schoolNameInput.trim(),
          school_npsn: schoolNpsnInput.trim() || null,
          has_document: Boolean(uploadedDocPath),
          new_student_status: appliedStatusLabel,
        },
        profile,
      });

      toast.success(
        transferType === 'keluar' ? 'Mutasi keluar berhasil dicatat' : 'Mutasi masuk berhasil dicatat',
        transferType === 'keluar'
          ? `Status ${chosenStudent.full_name} kini ${appliedStatusLabel}. Seluruh data historis tetap tersimpan utuh.`
          : `Mutasi masuk untuk ${chosenStudent.full_name} telah tercatat.`,
      );

      resetForm();
      await loadData();
    } finally {
      setSubmitting(false);
    }
  };

  const handlePreviewDocument = async (tr: TransferListRow) => {
    if (!tr.document_url) return;
    const isPdf = tr.document_url.toLowerCase().endsWith('.pdf');
    setDocPreview({
      open: true,
      title: `Surat Pindah — ${tr.students?.full_name ?? 'Siswa'}`,
      url: null,
      isPdf,
      loading: true,
    });
    const signedUrl = await getStudentDocumentSignedUrl(tr.document_url);
    if (!signedUrl) {
      toast.error('Gagal membuka dokumen', 'Tidak dapat menghasilkan tautan akses aman.');
      setDocPreview((prev) => ({ ...prev, open: false, loading: false }));
      return;
    }
    setDocPreview((prev) => ({ ...prev, url: signedUrl, loading: false }));
  };

  const handleDownloadDocument = async (tr: TransferListRow) => {
    if (!tr.document_url) return;
    const fileName = `surat-pindah-${tr.students?.nis ?? 'siswa'}.${tr.document_url.split('.').pop() || 'pdf'}`;
    const signedUrl = await getStudentDocumentSignedUrl(tr.document_url, fileName);
    if (!signedUrl) {
      toast.error('Gagal mengunduh berkas', 'Tautan unduhan tidak tersedia.');
      return;
    }
    const anchor = document.createElement('a');
    anchor.href = signedUrl;
    anchor.download = fileName;
    anchor.rel = 'noopener noreferrer';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  };

  if (!canView) {
    return (
      <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-950">
        <Lock className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
        <div>
          <p className="font-semibold">Akses Modul Dibatasi</p>
          <p className="mt-1 text-xs text-amber-900">
            Modul Mutasi Siswa hanya tersedia untuk Administrator, Operator Sekolah, dan Kepala Sekolah.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Akademik & Rombel · Pencatatan Perpindahan Peserta Didik
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
            Mutasi Masuk & Keluar
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Catat perpindahan masuk/keluar sekolah beserta lampiran surat pindah. Mutasi keluar otomatis mengubah status siswa menjadi Pindah tanpa menghapus riwayat.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadData()}
          disabled={loading}
          className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 whitespace-nowrap hover:bg-slate-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Segarkan Data
        </button>
      </div>

      {/* Form Mutasi */}
      {canManage ? (
        <form onSubmit={handleSubmit} className="rounded-xl border border-slate-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-6 py-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Formulir Pencatatan Mutasi Siswa
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Unggah salinan Surat Pindah (JPG/PNG/PDF maks 5MB) ke bucket privat{' '}
                <span className="font-mono text-slate-700">student-documents</span>.
              </p>
            </div>

            {/* Segmented Transfer Type Switch */}
            <div className="inline-flex rounded-lg border border-slate-300 bg-slate-100 p-0.5 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setTransferType('keluar')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 transition-colors ${
                  transferType === 'keluar'
                    ? 'bg-[#0F172A] text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <ArrowUpRight className="h-3.5 w-3.5" />
                Mutasi Keluar
              </button>
              <button
                type="button"
                onClick={() => setTransferType('masuk')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 transition-colors ${
                  transferType === 'masuk'
                    ? 'bg-[#1E3A8A] text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <ArrowDownLeft className="h-3.5 w-3.5" />
                Mutasi Masuk
              </button>
            </div>
          </div>

          <div className="space-y-4 p-6">
            {formError && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                <span>{formError}</span>
              </div>
            )}

            <div className="grid gap-4 md:grid-cols-12">
              {/* Filter + Select Student */}
              <div className="md:col-span-4">
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Cari Siswa (NIS / Nama)
                </label>
                <input
                  type="text"
                  value={studentSearch}
                  onChange={(e) => setStudentSearch(e.target.value)}
                  placeholder="Filter daftar siswa..."
                  className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                />
              </div>

              <div className="md:col-span-8">
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Pilih Peserta Didik <span className="text-rose-600">*</span>
                </label>
                <select
                  required
                  value={selectedStudentId}
                  onChange={(e) => setSelectedStudentId(e.target.value)}
                  className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                >
                  <option value="">
                    {selectableStudents.length === 0
                      ? 'Tidak ada siswa sesuai filter'
                      : `— Pilih dari ${selectableStudents.length} siswa ${transferType === 'keluar' ? 'aktif' : ''} —`}
                  </option>
                  {selectableStudents.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.nis} — {s.full_name} ({STUDENT_STATUS_LABELS[s.status]})
                    </option>
                  ))}
                </select>
              </div>

              {/* Sekolah Asal / Tujuan & NPSN */}
              <div className="md:col-span-5">
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  {transferType === 'masuk' ? 'Sekolah Asal' : 'Sekolah Tujuan'}{' '}
                  <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={schoolNameInput}
                  onChange={(e) => setSchoolNameInput(e.target.value)}
                  placeholder={
                    transferType === 'masuk'
                      ? 'Nama sekolah sebelumnya'
                      : 'Nama sekolah tujuan perpindahan'
                  }
                  className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                />
              </div>

              <div className="md:col-span-3">
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  NPSN {transferType === 'masuk' ? 'Sekolah Asal' : 'Sekolah Tujuan'}
                </label>
                <input
                  type="text"
                  value={schoolNpsnInput}
                  onChange={(e) => setSchoolNpsnInput(e.target.value)}
                  placeholder="8 digit NPSN"
                  className="h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                />
              </div>

              <div className="md:col-span-2">
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Tanggal Mutasi <span className="text-rose-600">*</span>
                </label>
                <input
                  type="date"
                  required
                  value={transferDate}
                  onChange={(e) => setTransferDate(e.target.value)}
                  className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                />
              </div>

              <div className="md:col-span-2">
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Tingkat Kelas
                </label>
                <input
                  type="number"
                  min={1}
                  max={13}
                  value={gradeAtTransfer}
                  onChange={(e) => setGradeAtTransfer(e.target.value)}
                  placeholder="1-13"
                  className="h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                />
              </div>

              <div className="md:col-span-4">
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Nomor Surat Pindah
                </label>
                <input
                  type="text"
                  value={letterNumber}
                  onChange={(e) => setLetterNumber(e.target.value)}
                  placeholder="Contoh: 421/SP/2026"
                  className="h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                />
              </div>

              <div className="md:col-span-8">
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Alasan Mutasi
                </label>
                <input
                  type="text"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Contoh: Mengikuti perpindahan tugas orang tua / domisili baru"
                  className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                />
              </div>

              {transferType === 'keluar' && (
                <div className="md:col-span-6">
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Alamat Sekolah Tujuan (Opsional)
                  </label>
                  <input
                    type="text"
                    value={destinationAddress}
                    onChange={(e) => setDestinationAddress(e.target.value)}
                    placeholder="Kota/Kabupaten tujuan"
                    className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                  />
                </div>
              )}

              <div className={transferType === 'keluar' ? 'md:col-span-6' : 'md:col-span-12'}>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Upload Surat Pindah (JPG/PNG/PDF, maks 5MB)
                </label>
                <div className="flex items-center gap-2.5">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,application/pdf"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-slate-50 px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    <Upload className="h-3.5 w-3.5 text-[#1E3A8A]" />
                    {selectedFile ? 'Ganti Berkas' : 'Pilih Surat Pindah'}
                  </button>
                  <span className="truncate text-xs text-slate-600">
                    {selectedFile ? selectedFile.name : 'Belum ada berkas dipilih (opsional)'}
                  </span>
                  {selectedFile && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedFile(null);
                        if (fileInputRef.current) fileInputRef.current.value = '';
                      }}
                      className="text-slate-400 hover:text-rose-600"
                      aria-label="Hapus file terpilih"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>

              <div className="md:col-span-12">
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Catatan Tambahan (Opsional)
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Catatan verifikasi tata usaha"
                  className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/70 px-6 py-4">
            <p className="text-xs text-slate-500">
              {transferType === 'keluar'
                ? 'Mutasi keluar otomatis mengubah status siswa menjadi Pindah tanpa menghapus riwayat kelas.'
                : 'Mutasi masuk mencatat asal sekolah & surat pindah dan memastikan status siswa Aktif.'}
            </p>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={resetForm}
                disabled={submitting}
                className="h-10 rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Reset
              </button>
              <button
                type="submit"
                disabled={submitting || !selectedStudentId}
                className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#1E3A8A] px-5 text-xs font-semibold text-white hover:bg-[#172D6B] disabled:opacity-60"
              >
                {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                Simpan {transferType === 'keluar' ? 'Mutasi Keluar' : 'Mutasi Masuk'}
              </button>
            </div>
          </div>
        </form>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white p-5 text-xs text-slate-600">
          Anda masuk sebagai <strong>Kepala Sekolah</strong> (mode pantau). Pencatatan mutasi baru dilakukan oleh Operator Sekolah atau Administrator.
        </div>
      )}

      {/* Transfers History Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-col justify-between gap-3 border-b border-slate-200 p-5 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Daftar Riwayat Mutasi Siswa
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Total {filteredTransfers.length} catatan mutasi tercatat di basis data.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={listSearch}
                onChange={(e) => setListSearch(e.target.value)}
                placeholder="Cari siswa, no. surat, sekolah..."
                className="h-9 w-56 rounded-lg border border-slate-300 pl-8 pr-3 text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
              />
            </div>

            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as 'ALL' | TransferType)}
              className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-800 focus:border-[#1E3A8A] focus:outline-none"
            >
              <option value="ALL">Semua Jenis</option>
              <option value="keluar">Mutasi Keluar</option>
              <option value="masuk">Mutasi Masuk</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[920px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 font-semibold uppercase tracking-wider text-slate-500">
                <th className="px-4 py-3">Tanggal & Jenis</th>
                <th className="px-4 py-3">Siswa</th>
                <th className="px-4 py-3">Sekolah Asal / Tujuan</th>
                <th className="px-4 py-3">No. Surat & Alasan</th>
                <th className="px-4 py-3">Surat Pindah</th>
                <th className="px-4 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center text-slate-500">
                    <div className="inline-flex items-center gap-2">
                      <Loader2 className="h-4 w-4 animate-spin text-[#1E3A8A]" />
                      Memuat riwayat mutasi...
                    </div>
                  </td>
                </tr>
              ) : filteredTransfers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center text-slate-500">
                    Belum ada catatan mutasi sesuai filter.
                  </td>
                </tr>
              ) : (
                filteredTransfers.map((tr) => (
                  <tr key={tr.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3.5 align-middle">
                      <div className="font-mono font-semibold text-slate-800 tabular-nums">
                        {tr.transfer_date}
                      </div>
                      <div
                        className={`mt-0.5 font-semibold ${
                          tr.transfer_type === 'keluar' ? 'text-amber-700' : 'text-emerald-700'
                        }`}
                      >
                        {tr.transfer_type === 'keluar' ? 'Mutasi Keluar' : 'Mutasi Masuk'}
                      </div>
                    </td>

                    <td className="px-4 py-3.5 align-middle">
                      <button
                        type="button"
                        onClick={() =>
                          setProfileModal({ open: true, studentId: tr.student_id })
                        }
                        className="text-left font-semibold text-slate-900 hover:text-[#1E3A8A] hover:underline"
                      >
                        {tr.students?.full_name ?? '—'}
                      </button>
                      <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                        NIS {tr.students?.nis ?? '—'} ·{' '}
                        {tr.students ? STUDENT_STATUS_LABELS[tr.students.status] : '—'}
                      </div>
                    </td>

                    <td className="px-4 py-3.5 align-middle text-slate-700">
                      <div className="font-medium text-slate-900">
                        {tr.transfer_type === 'keluar'
                          ? tr.destination_school_name || '—'
                          : tr.origin_school_name || '—'}
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                        NPSN:{' '}
                        {tr.transfer_type === 'keluar'
                          ? tr.destination_school_npsn || '—'
                          : tr.origin_school_npsn || '—'}
                      </div>
                    </td>

                    <td className="max-w-[260px] px-4 py-3.5 align-middle text-slate-700">
                      <div className="font-mono font-medium text-slate-800">
                        {tr.letter_number || 'Tanpa nomor surat'}
                      </div>
                      <div className="mt-0.5 truncate text-[11px] text-slate-500" title={tr.reason || ''}>
                        {tr.reason || '—'}
                      </div>
                    </td>

                    <td className="px-4 py-3.5 align-middle">
                      {tr.document_url ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handlePreviewDocument(tr)}
                            className="inline-flex h-7 items-center gap-1 rounded border border-slate-200 bg-white px-2 font-medium text-[#1E3A8A] hover:bg-slate-50"
                          >
                            <FileText className="h-3.5 w-3.5" />
                            Lihat
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDownloadDocument(tr)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                            title="Unduh Surat Pindah"
                          >
                            <Download className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : (
                        <span className="text-slate-400">Tidak dilampirkan</span>
                      )}
                    </td>

                    <td className="px-4 py-3.5 align-middle text-right">
                      <button
                        type="button"
                        onClick={() =>
                          setProfileModal({ open: true, studentId: tr.student_id })
                        }
                        className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 font-medium text-slate-700 hover:bg-slate-50 hover:text-[#1E3A8A]"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        Profil
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Document Preview Modal */}
      {docPreview.open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <h3 className="text-sm font-bold text-slate-900">{docPreview.title}</h3>
              <button
                type="button"
                onClick={() =>
                  setDocPreview({ open: false, title: '', url: null, isPdf: false, loading: false })
                }
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex flex-1 items-center justify-center overflow-auto bg-slate-100 p-4">
              {docPreview.loading ? (
                <div className="flex items-center gap-2 py-16 text-xs text-slate-600">
                  <Loader2 className="h-4 w-4 animate-spin text-[#1E3A8A]" />
                  Memuat pratinjau surat pindah...
                </div>
              ) : docPreview.url ? (
                docPreview.isPdf ? (
                  <iframe
                    src={docPreview.url}
                    title={docPreview.title}
                    className="h-[68vh] w-full rounded border border-slate-200 bg-white"
                  />
                ) : (
                  <img
                    src={docPreview.url}
                    alt={docPreview.title}
                    className="max-h-[70vh] rounded object-contain shadow-sm"
                  />
                )
              ) : (
                <p className="py-12 text-xs text-slate-500">Pratinjau tidak tersedia.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 7-Tab Student Profile Modal */}
      <StudentFormModal
        isOpen={profileModal.open}
        mode="view"
        studentId={profileModal.studentId}
        onClose={() => setProfileModal({ open: false, studentId: null })}
        onSaved={() => {
          void loadData();
        }}
        onShortcutPrint={(id) => {
          setProfileModal({ open: false, studentId: null });
          onShortcutPrint(id);
        }}
      />
    </div>
  );
}
