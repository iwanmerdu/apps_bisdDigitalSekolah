import { getSupabaseClient } from './supabase';

export const PHOTO_ALLOWED_TYPES = ['image/jpeg', 'image/png'] as const;
export const PHOTO_MAX_BYTES = 2 * 1024 * 1024; // 2 MB

export const DOC_ALLOWED_TYPES = ['image/jpeg', 'image/png', 'application/pdf'] as const;
export const DOC_MAX_BYTES = 5 * 1024 * 1024; // 5 MB

function sanitizeFilename(name: string): string {
  const trimmed = name.trim().toLowerCase();
  const safe = trimmed.replace(/[^a-z0-9._-]/g, '_').replace(/_+/g, '_');
  return safe.slice(0, 80) || 'file';
}

export function validateStudentPhotoFile(file: File): string | null {
  if (!PHOTO_ALLOWED_TYPES.includes(file.type as (typeof PHOTO_ALLOWED_TYPES)[number])) {
    return 'Foto siswa wajib berformat JPG atau PNG.';
  }
  if (file.size > PHOTO_MAX_BYTES) {
    return 'Ukuran foto siswa melebihi batas maksimal 2 MB.';
  }
  return null;
}

export function validateStudentDocumentFile(file: File): string | null {
  if (!DOC_ALLOWED_TYPES.includes(file.type as (typeof DOC_ALLOWED_TYPES)[number])) {
    return 'Berkas dokumen wajib berformat JPG, PNG, atau PDF.';
  }
  if (file.size > DOC_MAX_BYTES) {
    return 'Ukuran berkas melebihi batas maksimal 5 MB.';
  }
  return null;
}

/**
 * Mengunggah foto siswa ke bucket privat `student-photos`.
 * Mengembalikan storage path (bukan public URL karena bucket bersifat privat).
 */
export async function uploadStudentPhoto(
  studentKey: string,
  file: File,
): Promise<{ path?: string; signedUrl?: string; error?: string }> {
  const validationError = validateStudentPhotoFile(file);
  if (validationError) return { error: validationError };

  const client = getSupabaseClient();
  if (!client) return { error: 'Klien Supabase belum dikonfigurasi.' };

  const ext = file.type === 'image/png' ? 'png' : 'jpg';
  const safeKey = sanitizeFilename(studentKey);
  const path = `photos/${safeKey}/${Date.now()}.${ext}`;

  const { error: uploadErr } = await client.storage.from('student-photos').upload(path, file, {
    cacheControl: '3600',
    upsert: true,
    contentType: file.type,
  });

  if (uploadErr) {
    return { error: uploadErr.message };
  }

  const signedUrl = await resolveStudentPhotoUrl(path);
  return { path, signedUrl: signedUrl ?? undefined };
}

/**
 * Menghasilkan signed URL aman untuk foto pada bucket privat `student-photos`.
 * Jika nilai sudah berupa URL https://, langsung dikembalikan.
 */
export async function resolveStudentPhotoUrl(
  storedPathOrUrl: string | null | undefined,
): Promise<string | null> {
  if (!storedPathOrUrl) return null;
  if (/^https?:\/\//i.test(storedPathOrUrl)) {
    return storedPathOrUrl;
  }

  const client = getSupabaseClient();
  if (!client) return null;

  const { data, error } = await client.storage
    .from('student-photos')
    .createSignedUrl(storedPathOrUrl, 3600);

  if (error || !data?.signedUrl) return null;
  return data.signedUrl;
}

/**
 * Mengunggah berkas dokumen siswa ke bucket privat `student-documents`.
 */
export async function uploadStudentDocumentFile(
  studentId: string,
  documentType: string,
  file: File,
): Promise<{ path?: string; error?: string }> {
  const validationError = validateStudentDocumentFile(file);
  if (validationError) return { error: validationError };

  const client = getSupabaseClient();
  if (!client) return { error: 'Klien Supabase belum dikonfigurasi.' };

  const safeName = sanitizeFilename(file.name);
  const path = `students/${studentId}/${documentType}-${Date.now()}-${safeName}`;

  const { error: uploadErr } = await client.storage
    .from('student-documents')
    .upload(path, file, {
      cacheControl: '3600',
      upsert: false,
      contentType: file.type,
    });

  if (uploadErr) {
    return { error: uploadErr.message };
  }

  return { path };
}

/**
 * Menghasilkan signed URL untuk pratinjau atau unduhan dokumen dari `student-documents`.
 */
export async function getStudentDocumentSignedUrl(
  filePath: string,
  downloadFileName?: string,
): Promise<string | null> {
  const client = getSupabaseClient();
  if (!client || !filePath) return null;

  const { data, error } = await client.storage
    .from('student-documents')
    .createSignedUrl(
      filePath,
      3600,
      downloadFileName ? { download: downloadFileName } : undefined,
    );

  if (error || !data?.signedUrl) return null;
  return data.signedUrl;
}

export function formatBytes(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
