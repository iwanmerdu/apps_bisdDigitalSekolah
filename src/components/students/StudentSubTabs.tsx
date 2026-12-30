import React, { useRef, useState } from 'react';
import {
  Award,
  Download,
  Eye,
  FileText,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { getSupabaseClient } from '../../lib/supabase';
import { logActivity } from '../../lib/activityLogger';
import {
  formatBytes,
  getStudentDocumentSignedUrl,
  uploadStudentDocumentFile,
} from '../../lib/storageHelper';
import { useToast } from '../../contexts/ToastContext';
import {
  DOCUMENT_TYPE_LABELS,
  type AchievementCategory,
  type AchievementLevel,
  type StudentAchievement,
  type StudentDocument,
  type StudentDocumentType,
  type StudentNote,
  type StudentNoteType,
  type UserProfile,
} from '../../types/database';

const ACHIEVEMENT_CATEGORIES: { value: AchievementCategory; label: string }[] = [
  { value: 'akademik', label: 'Akademik' },
  { value: 'non_akademik', label: 'Non-Akademik' },
  { value: 'olahraga', label: 'Olahraga' },
  { value: 'seni', label: 'Seni & Budaya' },
  { value: 'keagamaan', label: 'Keagamaan' },
  { value: 'teknologi', label: 'Teknologi / Sains' },
  { value: 'lainnya', label: 'Lainnya' },
];

const ACHIEVEMENT_LEVELS: { value: AchievementLevel; label: string }[] = [
  { value: 'sekolah', label: 'Tingkat Sekolah' },
  { value: 'kecamatan', label: 'Tingkat Kecamatan' },
  { value: 'kabupaten', label: 'Tingkat Kabupaten / Kota' },
  { value: 'provinsi', label: 'Tingkat Provinsi' },
  { value: 'nasional', label: 'Tingkat Nasional' },
  { value: 'internasional', label: 'Tingkat Internasional' },
];

const NOTE_TYPES: { value: StudentNoteType; label: string }[] = [
  { value: 'akademik', label: 'Akademik' },
  { value: 'perilaku', label: 'Perilaku & Kedisiplinan' },
  { value: 'konseling', label: 'Bimbingan Konseling' },
  { value: 'kesehatan', label: 'Kesehatan' },
  { value: 'prestasi', label: 'Apresiasi / Prestasi' },
  { value: 'khusus', label: 'Catatan Khusus' },
];

const DOC_TYPES: StudentDocumentType[] = [
  'kartu_keluarga',
  'akta_lahir',
  'ijazah_sebelumnya',
  'surat_pindah',
  'skhun',
  'kip_pkh',
  'rapor',
  'sertifikat',
  'lainnya',
];

// ============================================================================
// TAB 6: PRESTASI (Multi-item CRUD)
// ============================================================================

interface AchievementsTabProps {
  studentId: string | null;
  studentName: string;
  readOnly: boolean;
  profile: UserProfile | null;
  items: StudentAchievement[];
  onRefresh: () => Promise<void>;
}

export function AchievementsTab({
  studentId,
  studentName,
  readOnly,
  profile,
  items,
  onRefresh,
}: AchievementsTabProps) {
  const toast = useToast();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<AchievementCategory>('akademik');
  const [level, setLevel] = useState<AchievementLevel>('kabupaten');
  const [rankPosition, setRankPosition] = useState('');
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [organizer, setOrganizer] = useState('');
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setCategory('akademik');
    setLevel('kabupaten');
    setRankPosition('');
    setYear(String(new Date().getFullYear()));
    setOrganizer('');
  };

  const handleEdit = (item: StudentAchievement) => {
    setEditingId(item.id);
    setTitle(item.title);
    setCategory(item.category);
    setLevel(item.level);
    setRankPosition(item.rank_position ?? '');
    setYear(item.achievement_year ? String(item.achievement_year) : '');
    setOrganizer(item.organizer ?? '');
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!studentId || readOnly) return;

    const cleanTitle = title.trim();
    if (!cleanTitle) {
      toast.error('Nama Kegiatan Wajib Diisi', 'Masukkan nama lomba atau kegiatan prestasi.');
      return;
    }

    const client = getSupabaseClient();
    if (!client) return;

    setSaving(true);
    try {
      const payload = {
        student_id: studentId,
        title: cleanTitle,
        category,
        level,
        rank_position: rankPosition.trim() || null,
        achievement_year: year ? Number.parseInt(year, 10) || null : null,
        organizer: organizer.trim() || null,
      };

      if (editingId) {
        const { error } = await client
          .from('student_achievements')
          .update(payload)
          .eq('id', editingId);
        if (error) throw new Error(error.message);

        await logActivity({
          action: 'UPDATE',
          entityType: 'student_achievements',
          entityId: editingId,
          description: `Memperbarui prestasi "${cleanTitle}" untuk siswa ${studentName}.`,
          profile,
        });
        toast.success('Prestasi Diperbarui', `"${cleanTitle}" telah diperbarui.`);
      } else {
        const { data, error } = await client
          .from('student_achievements')
          .insert(payload)
          .select('id')
          .single();
        if (error) throw new Error(error.message);

        await logActivity({
          action: 'CREATE',
          entityType: 'student_achievements',
          entityId: (data?.id as string | undefined) ?? null,
          description: `Menambahkan prestasi "${cleanTitle}" untuk siswa ${studentName}.`,
          profile,
        });
        toast.success('Prestasi Ditambahkan', `"${cleanTitle}" berhasil dicatat.`);
      }

      resetForm();
      await onRefresh();
    } catch (err) {
      toast.error(
        'Gagal Menyimpan Prestasi',
        err instanceof Error ? err.message : 'Terjadi kesalahan saat menyimpan prestasi.',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (item: StudentAchievement) => {
    if (readOnly) return;
    const client = getSupabaseClient();
    if (!client) return;

    setBusyId(item.id);
    try {
      const { error } = await client.from('student_achievements').delete().eq('id', item.id);
      if (error) throw new Error(error.message);

      await logActivity({
        action: 'DELETE',
        entityType: 'student_achievements',
        entityId: item.id,
        description: `Menghapus prestasi "${item.title}" milik siswa ${studentName}.`,
        profile,
      });
      toast.success('Prestasi Dihapus', `"${item.title}" telah dihapus.`);
      if (editingId === item.id) resetForm();
      await onRefresh();
    } catch (err) {
      toast.error(
        'Gagal Menghapus Prestasi',
        err instanceof Error ? err.message : 'Terjadi kesalahan saat menghapus.',
      );
    } finally {
      setBusyId(null);
    }
  };

  if (!studentId) {
    return (
      <div className="rounded-lg border border-amber-200 bg-amber-50 p-5 text-xs text-amber-900">
        Simpan <strong>Tab 1 (Identitas Siswa)</strong> terlebih dahulu agar data prestasi dapat ditautkan ke siswa ini.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {!readOnly && (
        <form
          onSubmit={handleSave}
          className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-slate-900">
              {editingId ? 'Edit Item Prestasi' : 'Tambah Prestasi Baru'}
            </h3>
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="text-xs font-medium text-slate-500 hover:text-slate-900"
              >
                Batal Edit
              </button>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-12">
            <div className="sm:col-span-6">
              <label className="block text-xs font-medium text-slate-700">Nama Kegiatan / Lomba *</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Contoh: Olimpiade Sains Nasional Matematika"
                className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
              />
            </div>

            <div className="sm:col-span-3">
              <label className="block text-xs font-medium text-slate-700">Jenis</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as AchievementCategory)}
                className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
              >
                {ACHIEVEMENT_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-3">
              <label className="block text-xs font-medium text-slate-700">Tingkat</label>
              <select
                value={level}
                onChange={(e) => setLevel(e.target.value as AchievementLevel)}
                className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
              >
                {ACHIEVEMENT_LEVELS.map((l) => (
                  <option key={l.value} value={l.value}>
                    {l.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-3">
              <label className="block text-xs font-medium text-slate-700">Peringkat / Juara</label>
              <input
                type="text"
                value={rankPosition}
                onChange={(e) => setRankPosition(e.target.value)}
                placeholder="Juara 1 / Medali Perak"
                className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700">Tahun</label>
              <input
                type="number"
                min={2000}
                max={2100}
                value={year}
                onChange={(e) => setYear(e.target.value)}
                className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
              />
            </div>

            <div className="sm:col-span-5">
              <label className="block text-xs font-medium text-slate-700">Penyelenggara</label>
              <input
                type="text"
                value={organizer}
                onChange={(e) => setOrganizer(e.target.value)}
                placeholder="Kemendikbudristek / Dinas Pendidikan"
                className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
              />
            </div>

            <div className="flex items-end sm:col-span-2">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-[#1E3A8A] px-3 text-xs font-semibold text-white hover:bg-[#172D6B] disabled:opacity-60"
              >
                {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                {editingId ? 'Perbarui' : 'Tambah'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Daftar Prestasi */}
      {items.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-200 px-6 py-10 text-center">
          <Award className="mx-auto h-7 w-7 text-slate-300" />
          <p className="mt-2 text-xs font-semibold text-slate-700">Belum Ada Prestasi Tercatat</p>
          <p className="mt-1 text-xs text-slate-500">
            Tambahkan prestasi akademik, olahraga, seni, atau keagamaan pada formulir di atas.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                <th className="px-4 py-2.5 font-semibold">Nama Kegiatan</th>
                <th className="px-3 py-2.5 font-semibold">Jenis & Tingkat</th>
                <th className="px-3 py-2.5 font-semibold">Peringkat</th>
                <th className="px-3 py-2.5 font-semibold">Tahun</th>
                <th className="px-3 py-2.5 font-semibold">Penyelenggara</th>
                {!readOnly && <th className="px-4 py-2.5 text-right font-semibold">Aksi</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {items.map((item) => (
                <tr key={item.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3 font-semibold text-slate-900">{item.title}</td>
                  <td className="px-3 py-3 text-slate-600">
                    {ACHIEVEMENT_CATEGORIES.find((c) => c.value === item.category)?.label ?? item.category}
                    <span className="mx-1.5 text-slate-400">·</span>
                    {ACHIEVEMENT_LEVELS.find((l) => l.value === item.level)?.label ?? item.level}
                  </td>
                  <td className="px-3 py-3 font-medium text-[#1E3A8A]">{item.rank_position || '—'}</td>
                  <td className="px-3 py-3 font-mono text-slate-700 tabular-nums">
                    {item.achievement_year ?? '—'}
                  </td>
                  <td className="px-3 py-3 text-slate-600">{item.organizer || '—'}</td>
                  {!readOnly && (
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleEdit(item)}
                          className="inline-flex h-7 items-center gap-1 rounded border border-slate-200 px-2 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <Pencil className="h-3 w-3" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(item)}
                          disabled={busyId === item.id}
                          className="inline-flex h-7 items-center gap-1 rounded border border-red-200 px-2 text-[11px] font-medium text-red-700 hover:bg-red-50 disabled:opacity-40"
                        >
                          <Trash2 className="h-3 w-3" />
                          Hapus
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// TAB 7: CATATAN KHUSUS & DOKUMEN DIGITAL
// ============================================================================

interface NotesAndDocumentsTabProps {
  studentId: string | null;
  studentName: string;
  readOnly: boolean;
  profile: UserProfile | null;
  notes: StudentNote[];
  documents: StudentDocument[];
  onRefresh: () => Promise<void>;
}

export function NotesAndDocumentsTab({
  studentId,
  studentName,
  readOnly,
  profile,
  notes,
  documents,
  onRefresh,
}: NotesAndDocumentsTabProps) {
  const toast = useToast();
  const docInputRef = useRef<HTMLInputElement | null>(null);

  // State Catatan Pembinaan
  const [noteTitle, setNoteTitle] = useState('');
  const [noteType, setNoteType] = useState<StudentNoteType>('perilaku');
  const [noteDate, setNoteDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [noteContent, setNoteContent] = useState('');
  const [noteConfidential, setNoteConfidential] = useState(false);
  const [savingNote, setSavingNote] = useState(false);

  // State Dokumen Digital
  const [docType, setDocType] = useState<StudentDocumentType>('kartu_keluarga');
  const [docTitle, setDocTitle] = useState('');
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Preview Modal
  const [previewDoc, setPreviewDoc] = useState<{
    title: string;
    mimeType: string | null;
    url: string;
  } | null>(null);

  const canWriteNotes =
    !readOnly &&
    (profile?.role === 'administrator' ||
      profile?.role === 'operator' ||
      profile?.role === 'kepala_sekolah');

  const canManageDocs =
    !readOnly && (profile?.role === 'administrator' || profile?.role === 'operator');

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!studentId || !canWriteNotes) return;

    if (!noteTitle.trim() || !noteContent.trim()) {
      toast.error('Data Catatan Belum Lengkap', 'Judul dan isi catatan pembinaan wajib diisi.');
      return;
    }

    const client = getSupabaseClient();
    if (!client) return;

    setSavingNote(true);
    try {
      const { data, error } = await client
        .from('student_notes')
        .insert({
          student_id: studentId,
          note_type: noteType,
          note_date: noteDate,
          title: noteTitle.trim(),
          content: noteContent.trim(),
          is_confidential: noteConfidential,
          author_id: profile?.id ?? null,
        })
        .select('id')
        .single();

      if (error) throw new Error(error.message);

      await logActivity({
        action: 'CREATE',
        entityType: 'student_notes',
        entityId: (data?.id as string | undefined) ?? null,
        description: `Menambahkan catatan pembinaan "${noteTitle.trim()}" untuk ${studentName}.`,
        profile,
      });

      setNoteTitle('');
      setNoteContent('');
      setNoteConfidential(false);
      toast.success('Catatan Tersimpan', 'Catatan pembinaan siswa berhasil ditambahkan.');
      await onRefresh();
    } catch (err) {
      toast.error(
        'Gagal Menyimpan Catatan',
        err instanceof Error ? err.message : 'Terjadi kesalahan saat menyimpan catatan.',
      );
    } finally {
      setSavingNote(false);
    }
  };

  const handleDeleteNote = async (note: StudentNote) => {
    if (!canManageDocs) return;
    const client = getSupabaseClient();
    if (!client) return;

    setBusyId(note.id);
    try {
      const { error } = await client.from('student_notes').delete().eq('id', note.id);
      if (error) throw new Error(error.message);

      await logActivity({
        action: 'DELETE',
        entityType: 'student_notes',
        entityId: note.id,
        description: `Menghapus catatan "${note.title}" milik ${studentName}.`,
        profile,
      });
      toast.success('Catatan Dihapus', `Catatan "${note.title}" telah dihapus.`);
      await onRefresh();
    } catch (err) {
      toast.error(
        'Gagal Menghapus Catatan',
        err instanceof Error ? err.message : 'Terjadi kesalahan.',
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleUploadDoc = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !studentId || !canManageDocs) return;

    const client = getSupabaseClient();
    if (!client) return;

    setUploadingDoc(true);
    try {
      const uploadRes = await uploadStudentDocumentFile(studentId, docType, file);
      if (uploadRes.error || !uploadRes.path) {
        throw new Error(uploadRes.error ?? 'Gagal mengunggah dokumen ke storage.');
      }

      const resolvedTitle = docTitle.trim() || DOCUMENT_TYPE_LABELS[docType];

      const { data, error: dbErr } = await client
        .from('student_documents')
        .insert({
          student_id: studentId,
          document_type: docType,
          title: resolvedTitle,
          file_path: uploadRes.path,
          file_name: file.name,
          mime_type: file.type,
          file_size_bytes: file.size,
          uploaded_by: profile?.id ?? null,
        })
        .select('id')
        .single();

      if (dbErr) throw new Error(dbErr.message);

      await logActivity({
        action: 'CREATE',
        entityType: 'student_documents',
        entityId: (data?.id as string | undefined) ?? null,
        description: `Mengunggah dokumen "${resolvedTitle}" (${file.name}) untuk ${studentName}.`,
        metadata: { documentType: docType, fileSize: file.size },
        profile,
      });

      setDocTitle('');
      toast.success('Dokumen Diunggah', `"${resolvedTitle}" tersimpan aman di bucket student-documents.`);
      await onRefresh();
    } catch (err) {
      toast.error(
        'Gagal Mengunggah Dokumen',
        err instanceof Error ? err.message : 'Pastikan format JPG/PNG/PDF maksimal 5 MB.',
      );
    } finally {
      setUploadingDoc(false);
    }
  };

  const handlePreviewDoc = async (doc: StudentDocument) => {
    setBusyId(doc.id);
    const signedUrl = await getStudentDocumentSignedUrl(doc.file_path);
    setBusyId(null);

    if (!signedUrl) {
      toast.error('Gagal Membuka Pratinjau', 'Tidak dapat membuat tautan aman dokumen.');
      return;
    }

    setPreviewDoc({
      title: `${doc.title} — ${doc.file_name}`,
      mimeType: doc.mime_type,
      url: signedUrl,
    });
  };

  const handleDownloadDoc = async (doc: StudentDocument) => {
    setBusyId(doc.id);
    const signedUrl = await getStudentDocumentSignedUrl(doc.file_path, doc.file_name);
    setBusyId(null);

    if (!signedUrl) {
      toast.error('Gagal Mengunduh Dokumen', 'Tidak dapat membuat tautan unduhan.');
      return;
    }

    const link = document.createElement('a');
    link.href = signedUrl;
    link.download = doc.file_name;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const handleDeleteDoc = async (doc: StudentDocument) => {
    if (!canManageDocs) return;
    const client = getSupabaseClient();
    if (!client) return;

    setBusyId(doc.id);
    try {
      await client.storage.from('student-documents').remove([doc.file_path]);
      const { error } = await client.from('student_documents').delete().eq('id', doc.id);
      if (error) throw new Error(error.message);

      await logActivity({
        action: 'DELETE',
        entityType: 'student_documents',
        entityId: doc.id,
        description: `Menghapus berkas "${doc.title}" (${doc.file_name}) milik ${studentName}.`,
        profile,
      });

      toast.success('Dokumen Dihapus', `Berkas "${doc.title}" telah dihapus.`);
      await onRefresh();
    } catch (err) {
      toast.error(
        'Gagal Menghapus Dokumen',
        err instanceof Error ? err.message : 'Terjadi kesalahan saat menghapus berkas.',
      );
    } finally {
      setBusyId(null);
    }
  };

  if (!studentId) {
    return (
      <div className="rounded-lg border border-amber-200 bg-amber-50 p-5 text-xs text-amber-900">
        Simpan <strong>Tab 1 (Identitas Siswa)</strong> terlebih dahulu untuk menambahkan catatan pembinaan dan mengunggah dokumen digital.
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* Bagian 1: Dokumen Digital Siswa */}
      <section className="space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            Arsip Dokumen Digital Siswa (`student-documents`)
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Unggah berkas KK, Akta Kelahiran, Ijazah, atau Surat Pindah (JPG, PNG, atau PDF · Maksimal 5 MB).
          </p>
        </div>

        {canManageDocs && (
          <div className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-4 sm:grid-cols-12">
            <div className="sm:col-span-4">
              <label className="block text-xs font-medium text-slate-700">Jenis Berkas</label>
              <select
                value={docType}
                onChange={(e) => setDocType(e.target.value as StudentDocumentType)}
                className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
              >
                {DOC_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {DOCUMENT_TYPE_LABELS[t]}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-5">
              <label className="block text-xs font-medium text-slate-700">
                Label / Keterangan (Opsional)
              </label>
              <input
                type="text"
                value={docTitle}
                onChange={(e) => setDocTitle(e.target.value)}
                placeholder={DOCUMENT_TYPE_LABELS[docType]}
                className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
              />
            </div>

            <div className="flex items-end sm:col-span-3">
              <input
                ref={docInputRef}
                type="file"
                accept="image/jpeg,image/png,application/pdf"
                onChange={handleUploadDoc}
                className="hidden"
              />
              <button
                type="button"
                disabled={uploadingDoc}
                onClick={() => docInputRef.current?.click()}
                className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-[#1E3A8A] px-3 text-xs font-semibold text-white hover:bg-[#172D6B] disabled:opacity-60"
              >
                {uploadingDoc ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Upload className="h-3.5 w-3.5" />
                )}
                {uploadingDoc ? 'Mengunggah...' : 'Pilih & Unggah'}
              </button>
            </div>
          </div>
        )}

        {documents.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-200 px-6 py-8 text-center text-xs text-slate-500">
            Belum ada berkas digital yang diunggah untuk siswa ini.
          </div>
        ) : (
          <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
            {documents.map((doc) => (
              <div
                key={doc.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <FileText className="h-4 w-4 shrink-0 text-[#1E3A8A]" />
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-slate-900">{doc.title}</p>
                    <p className="truncate text-[11px] text-slate-500">
                      {DOCUMENT_TYPE_LABELS[doc.document_type]} · {doc.file_name} ·{' '}
                      <span className="font-mono tabular-nums">{formatBytes(doc.file_size_bytes)}</span>
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={busyId === doc.id}
                    onClick={() => handlePreviewDoc(doc)}
                    className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    Pratinjau
                  </button>
                  <button
                    type="button"
                    disabled={busyId === doc.id}
                    onClick={() => handleDownloadDoc(doc)}
                    className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Unduh
                  </button>
                  {canManageDocs && (
                    <button
                      type="button"
                      disabled={busyId === doc.id}
                      onClick={() => handleDeleteDoc(doc)}
                      className="inline-flex h-8 items-center gap-1 rounded-md border border-red-200 px-2.5 text-[11px] font-semibold text-red-700 hover:bg-red-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Hapus
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Bagian 2: Catatan Khusus & Pembinaan */}
      <section className="space-y-4 border-t border-slate-200 pt-6">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">Catatan Pembinaan & Khusus</h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Catatan konseling, kedisiplinan, atau perkembangan belajar peserta didik.
          </p>
        </div>

        {canWriteNotes && (
          <form
            onSubmit={handleAddNote}
            className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/70 p-4"
          >
            <div className="grid gap-3 sm:grid-cols-12">
              <div className="sm:col-span-5">
                <label className="block text-xs font-medium text-slate-700">Judul Catatan *</label>
                <input
                  type="text"
                  required
                  value={noteTitle}
                  onChange={(e) => setNoteTitle(e.target.value)}
                  placeholder="Contoh: Pembinaan Kedisiplinan Kehadiran"
                  className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                />
              </div>
              <div className="sm:col-span-4">
                <label className="block text-xs font-medium text-slate-700">Kategori</label>
                <select
                  value={noteType}
                  onChange={(e) => setNoteType(e.target.value as StudentNoteType)}
                  className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                >
                  {NOTE_TYPES.map((nt) => (
                    <option key={nt.value} value={nt.value}>
                      {nt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-3">
                <label className="block text-xs font-medium text-slate-700">Tanggal</label>
                <input
                  type="date"
                  value={noteDate}
                  onChange={(e) => setNoteDate(e.target.value)}
                  className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">Isi Catatan *</label>
              <textarea
                rows={2}
                required
                value={noteContent}
                onChange={(e) => setNoteContent(e.target.value)}
                placeholder="Tuliskan ringkasan pembinaan atau tindak lanjut..."
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#1E3A8A] focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={noteConfidential}
                  onChange={(e) => setNoteConfidential(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-[#1E3A8A]"
                />
                Tandai sebagai catatan rahasia (disembunyikan dari role Viewer)
              </label>

              <button
                type="submit"
                disabled={savingNote}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#1E3A8A] px-4 text-xs font-semibold text-white hover:bg-[#172D6B] disabled:opacity-60"
              >
                {savingNote ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                Tambah Catatan
              </button>
            </div>
          </form>
        )}

        {notes.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-200 px-6 py-8 text-center text-xs text-slate-500">
            Belum ada catatan pembinaan untuk siswa ini.
          </div>
        ) : (
          <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
            {notes.map((n) => (
              <div key={n.id} className="p-4 text-xs">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold text-slate-900">{n.title}</p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      <span className="font-mono tabular-nums">{n.note_date}</span>
                      <span className="mx-1.5">·</span>
                      <span>{NOTE_TYPES.find((t) => t.value === n.note_type)?.label ?? n.note_type}</span>
                      {n.is_confidential && (
                        <>
                          <span className="mx-1.5">·</span>
                          <span className="font-semibold text-amber-700">Rahasia</span>
                        </>
                      )}
                    </p>
                  </div>
                  {canManageDocs && (
                    <button
                      type="button"
                      disabled={busyId === n.id}
                      onClick={() => handleDeleteNote(n)}
                      className="inline-flex h-7 items-center gap-1 rounded border border-red-200 px-2 text-[11px] font-medium text-red-700 hover:bg-red-50"
                    >
                      <Trash2 className="h-3 w-3" />
                      Hapus
                    </button>
                  )}
                </div>
                <p className="mt-2 leading-relaxed text-slate-700">{n.content}</p>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Modal Pratinjau Dokumen Aman */}
      {previewDoc && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/75 p-4"
        >
          <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 bg-[#0F172A] px-5 py-3.5 text-white">
              <p className="truncate text-sm font-semibold">{previewDoc.title}</p>
              <button
                type="button"
                onClick={() => setPreviewDoc(null)}
                aria-label="Tutup pratinjau dokumen"
                className="flex h-8 w-8 items-center justify-center rounded-md text-slate-300 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex flex-1 items-center justify-center overflow-auto bg-slate-100 p-4">
              {previewDoc.mimeType === 'application/pdf' ? (
                <iframe
                  src={previewDoc.url}
                  title={previewDoc.title}
                  className="h-[70vh] w-full rounded border border-slate-300 bg-white"
                />
              ) : (
                <img
                  src={previewDoc.url}
                  alt={previewDoc.title}
                  referrerPolicy="no-referrer"
                  className="max-h-[72vh] max-w-full rounded border border-slate-300 bg-white object-contain"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
