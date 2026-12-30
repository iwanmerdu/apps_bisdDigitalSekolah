import React, { useCallback, useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Eye,
  FilterX,
  Loader2,
  Pencil,
  Phone,
  RefreshCw,
  Search,
  Users,
  X,
} from 'lucide-react';
import { getSupabaseClient } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { StudentFormModal } from '../students/StudentFormModal';
import {
  STUDENT_STATUS_LABELS,
  type FamilyRelationType,
  type StudentStatus,
} from '../../types/database';

interface ParentsDirectoryViewProps {
  onShortcutPrint: (studentId: string) => void;
}

interface ParentDirectoryRow {
  id: string;
  student_id: string;
  relation_type: FamilyRelationType;
  full_name: string;
  nik: string | null;
  education_level: string | null;
  occupation: string | null;
  monthly_income: string | null;
  phone: string | null;
  address: string | null;
  is_alive: boolean;
  is_primary_contact: boolean;
  relationship_detail?: string | null;
  students: {
    id: string;
    nis: string;
    nisn: string | null;
    full_name: string;
    gender: 'L' | 'P';
    status: StudentStatus;
  } | null;
}

const RELATION_LABELS: Record<FamilyRelationType, string> = {
  ayah: 'Ayah',
  ibu: 'Ibu',
  wali: 'Wali',
};

const PAGE_SIZE_OPTIONS = [10, 25, 50];

function sanitizeSearchTerm(raw: string): string {
  return raw.replace(/[,()%*\\]/g, ' ').trim();
}

export function ParentsDirectoryView({ onShortcutPrint }: ParentsDirectoryViewProps) {
  const { profile, school } = useAuth();
  const toast = useToast();

  const canManage = profile?.role === 'administrator' || profile?.role === 'operator';

  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [relationFilter, setRelationFilter] = useState<'ALL' | FamilyRelationType>('ALL');
  const [aliveFilter, setAliveFilter] = useState<'ALL' | 'ALIVE' | 'DECEASED'>('ALL');
  const [primaryOnly, setPrimaryOnly] = useState(false);

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [rows, setRows] = useState<ParentDirectoryRow[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);

  const [studentModal, setStudentModal] = useState<{
    open: boolean;
    mode: 'view' | 'edit';
    studentId: string | null;
  }>({ open: false, mode: 'view', studentId: null });

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput);
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const fetchDirectory = useCallback(async () => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const cleanSearch = sanitizeSearchTerm(debouncedSearch);

      // Find matching student IDs if searching (so search works for both parent & student names/NIS)
      let matchedStudentIds: string[] = [];
      if (cleanSearch) {
        let studentLookup = supabase
          .from('students')
          .select('id')
          .or(
            `nis.ilike.%${cleanSearch}%,nisn.ilike.%${cleanSearch}%,full_name.ilike.%${cleanSearch}%`,
          )
          .limit(300);

        if (school?.id) {
          studentLookup = studentLookup.eq('school_id', school.id);
        }

        const { data: matchedStudents } = await studentLookup;
        matchedStudentIds = (matchedStudents ?? []).map((s: { id: string }) => s.id);
      }

      const from = (page - 1) * pageSize;
      const to = from + pageSize - 1;

      const buildQuery = (includeRelationshipDetail: boolean) => {
        const selectFields = includeRelationshipDetail
          ? 'id, student_id, relation_type, full_name, nik, education_level, occupation, monthly_income, phone, address, is_alive, is_primary_contact, relationship_detail, students!inner(id, nis, nisn, full_name, gender, status, school_id)'
          : 'id, student_id, relation_type, full_name, nik, education_level, occupation, monthly_income, phone, address, is_alive, is_primary_contact, students!inner(id, nis, nisn, full_name, gender, status, school_id)';

        let query = supabase
          .from('student_families')
          .select(selectFields, { count: 'exact' });

        if (school?.id) {
          query = query.eq('students.school_id', school.id);
        }

        if (relationFilter !== 'ALL') {
          query = query.eq('relation_type', relationFilter);
        }

        if (aliveFilter === 'ALIVE') {
          query = query.eq('is_alive', true);
        } else if (aliveFilter === 'DECEASED') {
          query = query.eq('is_alive', false);
        }

        if (primaryOnly) {
          query = query.eq('is_primary_contact', true);
        }

        if (cleanSearch) {
          const parentFilters = [
            `full_name.ilike.%${cleanSearch}%`,
            `phone.ilike.%${cleanSearch}%`,
            `nik.ilike.%${cleanSearch}%`,
            `occupation.ilike.%${cleanSearch}%`,
          ];
          if (matchedStudentIds.length > 0) {
            parentFilters.push(`student_id.in.(${matchedStudentIds.join(',')})`);
          }
          query = query.or(parentFilters.join(','));
        }

        return query.order('full_name', { ascending: true }).range(from, to);
      };

      let result = await buildQuery(true);
      if (result.error && (result.error.code === '42703' || result.error.code === 'PGRST204')) {
        result = await buildQuery(false);
      }

      if (result.error) {
        toast.error('Gagal memuat direktori orang tua/wali', result.error.message);
        setLoading(false);
        return;
      }

      setRows((result.data ?? []) as unknown as ParentDirectoryRow[]);
      setTotalCount(result.count ?? 0);
    } finally {
      setLoading(false);
    }
  }, [aliveFilter, debouncedSearch, page, pageSize, primaryOnly, relationFilter, school?.id, toast]);

  useEffect(() => {
    void fetchDirectory();
  }, [fetchDirectory]);

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const startItem = totalCount === 0 ? 0 : (page - 1) * pageSize + 1;
  const endItem = Math.min(totalCount, page * pageSize);

  const hasFilters =
    searchInput.trim() !== '' ||
    relationFilter !== 'ALL' ||
    aliveFilter !== 'ALL' ||
    primaryOnly;

  const resetFilters = () => {
    setSearchInput('');
    setDebouncedSearch('');
    setRelationFilter('ALL');
    setAliveFilter('ALL');
    setPrimaryOnly(false);
    setPage(1);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Kesiswaan · Direktori Keluarga Peserta Didik
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
            Orang Tua / Wali
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Penelusuran cepat kontak ayah, ibu, dan wali murid yang terhubung langsung ke profil Buku Induk siswa terkait.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void fetchDirectory()}
          disabled={loading}
          className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 whitespace-nowrap hover:bg-slate-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Segarkan Data
        </button>
      </div>

      {/* Search & Filter Panel */}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="grid gap-3 md:grid-cols-12">
          <div className="md:col-span-5">
            <label htmlFor="parent-search" className="mb-1 block text-xs font-medium text-slate-600">
              Cari Nama Orang Tua/Wali, Telepon, NIK, Pekerjaan, atau Nama/NIS Siswa
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                id="parent-search"
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Ketik nama orang tua, nomor HP, atau nama/NIS siswa..."
                className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-8 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1E3A8A] focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/15"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => setSearchInput('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                  aria-label="Hapus pencarian"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="md:col-span-2">
            <label htmlFor="filter-relation" className="mb-1 block text-xs font-medium text-slate-600">
              Hubungan
            </label>
            <select
              id="filter-relation"
              value={relationFilter}
              onChange={(e) => {
                setRelationFilter(e.target.value as 'ALL' | FamilyRelationType);
                setPage(1);
              }}
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/15"
            >
              <option value="ALL">Semua</option>
              <option value="ayah">Ayah</option>
              <option value="ibu">Ibu</option>
              <option value="wali">Wali</option>
            </select>
          </div>

          <div className="md:col-span-2">
            <label htmlFor="filter-alive" className="mb-1 block text-xs font-medium text-slate-600">
              Status Hidup
            </label>
            <select
              id="filter-alive"
              value={aliveFilter}
              onChange={(e) => {
                setAliveFilter(e.target.value as 'ALL' | 'ALIVE' | 'DECEASED');
                setPage(1);
              }}
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#1E3A8A] focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/15"
            >
              <option value="ALL">Semua</option>
              <option value="ALIVE">Masih Hidup</option>
              <option value="DECEASED">Almarhum / Almarhumah</option>
            </select>
          </div>

          <div className="flex items-end md:col-span-3">
            <label className="flex h-10 w-full cursor-pointer items-center gap-2.5 rounded-lg border border-slate-300 bg-slate-50/70 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50">
              <input
                type="checkbox"
                checked={primaryOnly}
                onChange={(e) => {
                  setPrimaryOnly(e.target.checked);
                  setPage(1);
                }}
                className="h-4 w-4 rounded border-slate-300 text-[#1E3A8A] focus:ring-[#1E3A8A]"
              />
              Hanya Kontak Utama
            </label>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-500">
          <div className="flex items-center gap-2">
            <Users className="h-3.5 w-3.5 text-slate-400" />
            <span>
              Ditemukan{' '}
              <strong className="font-mono font-semibold text-slate-900 tabular-nums">
                {totalCount.toLocaleString('id-ID')}
              </strong>{' '}
              data orang tua / wali
            </span>
          </div>

          {hasFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1.5 font-semibold text-[#1E3A8A] hover:underline"
            >
              <FilterX className="h-3.5 w-3.5" />
              Reset Filter
            </button>
          )}
        </div>
      </div>

      {/* Directory Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <th className="px-4 py-3.5">Nama Orang Tua / Wali</th>
                <th className="px-4 py-3.5">Hubungan</th>
                <th className="px-4 py-3.5">Siswa Terkait</th>
                <th className="px-4 py-3.5">Pekerjaan & Pendidikan</th>
                <th className="px-4 py-3.5">Kontak & Alamat</th>
                <th className="px-4 py-3.5">Status</th>
                <th className="px-4 py-3.5 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-14 text-center text-slate-500">
                    <div className="inline-flex items-center gap-2 text-sm">
                      <Loader2 className="h-4 w-4 animate-spin text-[#1E3A8A]" />
                      Memuat direktori orang tua / wali...
                    </div>
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-14 text-center">
                    <p className="text-sm font-semibold text-slate-800">
                      {hasFilters
                        ? 'Tidak ada data orang tua/wali yang sesuai.'
                        : 'Belum ada data orang tua atau wali tercatat.'}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      Data orang tua dan wali dapat diisi melalui Tab 2 (Ayah & Ibu) dan Tab 3 (Wali) pada Data Induk Siswa.
                    </p>
                  </td>
                </tr>
              ) : (
                rows.map((item) => (
                  <tr key={item.id} className="transition-colors hover:bg-slate-50/80">
                    <td className="px-4 py-3.5 align-middle">
                      <div className="font-semibold text-slate-900">{item.full_name}</div>
                      <div className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
                        {item.nik ? `NIK ${item.nik}` : 'NIK belum diisi'}
                      </div>
                    </td>

                    <td className="px-4 py-3.5 align-middle">
                      <div className="text-xs font-semibold text-slate-800">
                        {RELATION_LABELS[item.relation_type]}
                        {item.relation_type === 'wali' && item.relationship_detail
                          ? ` (${item.relationship_detail})`
                          : ''}
                      </div>
                      {item.is_primary_contact && (
                        <div className="mt-0.5 text-[11px] font-medium text-[#1E3A8A]">
                          Kontak Utama
                        </div>
                      )}
                    </td>

                    <td className="px-4 py-3.5 align-middle">
                      {item.students ? (
                        <div>
                          <button
                            type="button"
                            onClick={() =>
                              setStudentModal({
                                open: true,
                                mode: 'view',
                                studentId: item.students!.id,
                              })
                            }
                            className="text-left text-xs font-semibold text-[#1E3A8A] hover:underline"
                          >
                            {item.students.full_name}
                          </button>
                          <div className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
                            NIS {item.students.nis} · {STUDENT_STATUS_LABELS[item.students.status]}
                          </div>
                        </div>
                      ) : (
                        <span className="text-xs text-slate-400">—</span>
                      )}
                    </td>

                    <td className="px-4 py-3.5 align-middle text-xs text-slate-700">
                      <div className="font-medium text-slate-800">{item.occupation || '—'}</div>
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        {item.education_level || '—'}
                        {item.monthly_income ? ` · ${item.monthly_income}` : ''}
                      </div>
                    </td>

                    <td className="max-w-[240px] px-4 py-3.5 align-middle text-xs text-slate-700">
                      <div className="flex items-center gap-1.5 font-mono text-xs text-slate-800">
                        <Phone className="h-3 w-3 shrink-0 text-slate-400" />
                        <span>{item.phone || '—'}</span>
                      </div>
                      <div className="mt-0.5 truncate text-[11px] text-slate-500" title={item.address || ''}>
                        {item.address || 'Alamat belum diisi'}
                      </div>
                    </td>

                    <td className="px-4 py-3.5 align-middle text-xs font-semibold">
                      <span className={item.is_alive ? 'text-emerald-700' : 'text-slate-500'}>
                        {item.is_alive ? 'Masih Hidup' : 'Almarhum/ah'}
                      </span>
                    </td>

                    <td className="px-4 py-3.5 align-middle text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            setStudentModal({
                              open: true,
                              mode: 'view',
                              studentId: item.student_id,
                            })
                          }
                          className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-[#1E3A8A]"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          Profil Siswa
                        </button>
                        {canManage && (
                          <button
                            type="button"
                            onClick={() =>
                              setStudentModal({
                                open: true,
                                mode: 'edit',
                                studentId: item.student_id,
                              })
                            }
                            className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-[#1E3A8A]"
                            title="Edit data keluarga pada profil siswa"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            Edit
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Bar */}
        <div className="flex flex-col items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/70 px-4 py-3 text-xs text-slate-600 sm:flex-row">
          <div className="flex flex-wrap items-center gap-3">
            <span>
              Menampilkan{' '}
              <strong className="font-mono font-semibold text-slate-900 tabular-nums">
                {startItem}–{endItem}
              </strong>{' '}
              dari{' '}
              <strong className="font-mono font-semibold text-slate-900 tabular-nums">
                {totalCount.toLocaleString('id-ID')}
              </strong>{' '}
              kontak keluarga
            </span>
            <span className="text-slate-300">·</span>
            <label className="inline-flex items-center gap-1.5">
              <span>Baris:</span>
              <select
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setPage(1);
                }}
                className="h-8 rounded-md border border-slate-300 bg-white px-2 text-xs font-medium text-slate-800 focus:border-[#1E3A8A] focus:outline-none"
              >
                {PAGE_SIZE_OPTIONS.map((size) => (
                  <option key={size} value={size}>
                    {size}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPage(1)}
              disabled={page <= 1 || loading}
              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40"
              aria-label="Halaman pertama"
            >
              <ChevronsLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page <= 1 || loading}
              className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Sebelumnya
            </button>
            <span className="px-2 font-mono text-xs font-semibold text-slate-900 tabular-nums">
              {page} / {totalPages}
            </span>
            <button
              type="button"
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={page >= totalPages || loading}
              className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40"
            >
              Berikutnya
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setPage(totalPages)}
              disabled={page >= totalPages || loading}
              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40"
              aria-label="Halaman terakhir"
            >
              <ChevronsRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Linked Student Profile 7-Tab Modal */}
      <StudentFormModal
        isOpen={studentModal.open}
        mode={studentModal.mode}
        studentId={studentModal.studentId}
        onClose={() => setStudentModal((prev) => ({ ...prev, open: false }))}
        onSaved={() => {
          void fetchDirectory();
        }}
        onShortcutPrint={(id) => {
          setStudentModal((prev) => ({ ...prev, open: false }));
          onShortcutPrint(id);
        }}
      />
    </div>
  );
}
