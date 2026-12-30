import React, { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Database,
  Download,
  FileCode2,
  Loader2,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import schemaSql from '../../../supabase_schema.sql?raw';
import {
  clearSupabaseConfig,
  getSupabaseConfig,
  isEnvConfigured,
  saveSupabaseConfig,
  testSupabaseConnection,
  type ConnectionTestResult,
} from '../../lib/supabase';
import { useToast } from '../../contexts/ToastContext';

interface SupabaseConfigModalProps {
  isOpen: boolean;
  initialTab?: 'connection' | 'sql';
  onClose: () => void;
  onConfigSaved: () => void;
}

export function SupabaseConfigModal({
  isOpen,
  initialTab = 'connection',
  onClose,
  onConfigSaved,
}: SupabaseConfigModalProps) {
  const toast = useToast();
  const [activeTab, setActiveTab] = useState<'connection' | 'sql'>(initialTab);
  const [url, setUrl] = useState('');
  const [anonKey, setAnonKey] = useState('');
  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] = useState<ConnectionTestResult | null>(null);
  const [copiedSql, setCopiedSql] = useState(false);
  const [copiedAdminSnippet, setCopiedAdminSnippet] = useState(false);

  const envLocked = isEnvConfigured();

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
      const current = getSupabaseConfig();
      setUrl(current.url);
      setAnonKey(current.anonKey);
      setTestResult(null);
    }
  }, [isOpen, initialTab]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const adminBootstrapSql = `UPDATE public.user_profiles
SET role = 'administrator', is_active = true
WHERE email = 'admin@sekolah.sch.id';`;

  const handleTest = async () => {
    setIsTesting(true);
    setTestResult(null);
    const result = await testSupabaseConnection(url, anonKey);
    setTestResult(result);
    setIsTesting(false);
    if (result.ok) {
      toast.success('Koneksi Supabase Valid', result.message);
    } else {
      toast.error('Koneksi Gagal', result.message);
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (envLocked) {
      toast.info(
        'Konfigurasi Dikunci oleh Environment',
        'Variabel VITE_SUPABASE_URL dan VITE_SUPABASE_ANON_KEY aktif dari .env.',
      );
      return;
    }

    const res = saveSupabaseConfig(url, anonKey);
    if (!res.ok) {
      setTestResult({ ok: false, message: res.error ?? 'Input konfigurasi tidak valid.' });
      toast.error('Gagal Menyimpan Konfigurasi', res.error);
      return;
    }

    toast.success(
      'Konfigurasi Supabase Tersimpan',
      'URL proyek dan Anon Key disimpan di localStorage browser untuk sesi ini.',
    );
    onConfigSaved();
    onClose();
  };

  const handleReset = () => {
    clearSupabaseConfig();
    setUrl('');
    setAnonKey('');
    setTestResult(null);
    toast.info('Konfigurasi Direset', 'Kredensial Supabase lokal telah dihapus dari browser.');
    onConfigSaved();
  };

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(schemaSql);
      setCopiedSql(true);
      toast.success('Skrip SQL Disalin', 'Tempelkan langsung ke Supabase SQL Editor lalu klik Run.');
      window.setTimeout(() => setCopiedSql(false), 2500);
    } catch {
      toast.error('Gagal Menyalin', 'Salin manual dari kotak pratinjau atau gunakan tombol Unduh .sql.');
    }
  };

  const handleCopyAdminSnippet = async () => {
    try {
      await navigator.clipboard.writeText(adminBootstrapSql);
      setCopiedAdminSnippet(true);
      toast.success('SQL Aktivasi Admin Disalin', 'Ganti alamat email lalu jalankan di SQL Editor.');
      window.setTimeout(() => setCopiedAdminSnippet(false), 2500);
    } catch {
      toast.error('Gagal Menyalin', 'Silakan salin kode secara manual.');
    }
  };

  const handleDownloadSql = () => {
    const blob = new Blob([schemaSql], { type: 'application/sql;charset=utf-8' });
    const downloadUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = downloadUrl;
    link.download = 'supabase_schema.sql';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(downloadUrl);
    toast.success('File Diunduh', 'supabase_schema.sql berhasil diunduh.');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="supabase-config-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
    >
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
        {/* Header Modal */}
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-900 px-6 py-4 text-white">
          <div className="min-w-0">
            <h2 id="supabase-config-title" className="text-base font-semibold tracking-tight">
              Konfigurasi Supabase & Skema Basis Data
            </h2>
            <p className="mt-0.5 text-xs text-slate-300">
              Sumber aktif: {envLocked ? 'Environment (.env)' : getSupabaseConfig().source === 'localStorage' ? 'Penyimpanan Lokal Browser (localStorage)' : 'Belum Dikonfigurasi'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal konfigurasi"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-300 transition-colors hover:bg-slate-800 hover:text-white focus-visible:outline-2 focus-visible:outline-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Tab Kontrol */}
        <div className="flex items-center gap-1 border-b border-slate-200 bg-slate-50 px-6 py-2.5">
          <button
            type="button"
            onClick={() => setActiveTab('connection')}
            className={`inline-flex items-center gap-2 rounded-md px-3.5 py-2 text-xs font-semibold whitespace-nowrap transition-colors ${
              activeTab === 'connection'
                ? 'bg-blue-900 text-white'
                : 'text-slate-600 hover:bg-slate-200/70 hover:text-slate-900'
            }`}
          >
            <Database className="h-3.5 w-3.5" />
            Koneksi Supabase
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('sql')}
            className={`inline-flex items-center gap-2 rounded-md px-3.5 py-2 text-xs font-semibold whitespace-nowrap transition-colors ${
              activeTab === 'sql'
                ? 'bg-blue-900 text-white'
                : 'text-slate-600 hover:bg-slate-200/70 hover:text-slate-900'
            }`}
          >
            <FileCode2 className="h-3.5 w-3.5" />
            Skrip SQL & Panduan (17 Tabel)
          </button>
        </div>

        {/* Isi Modal */}
        <div className="flex-1 overflow-y-auto p-6">
          {activeTab === 'connection' ? (
            <form onSubmit={handleSave} className="space-y-5">
              {envLocked ? (
                <div className="rounded-lg border border-blue-200 bg-blue-50/70 p-4 text-sm text-slate-800">
                  <div className="flex items-start gap-3">
                    <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-blue-900" />
                    <div>
                      <p className="font-semibold text-slate-900">
                        Konfigurasi Diatur Melalui Environment (.env)
                      </p>
                      <p className="mt-1 text-xs leading-relaxed text-slate-600">
                        Aplikasi mendeteksi variabel <span className="font-mono text-slate-900">VITE_SUPABASE_URL</span> dan{' '}
                        <span className="font-mono text-slate-900">VITE_SUPABASE_ANON_KEY</span>. Untuk mengubahnya, perbarui file environment Anda.
                      </p>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs leading-relaxed text-slate-600">
                  Variabel <span className="font-mono text-slate-900">.env</span> belum terisi. Masukkan{' '}
                  <strong className="text-slate-900">Project URL</strong> dan{' '}
                  <strong className="text-slate-900">Anon (Public) Key</strong> dari Supabase Dashboard (Project Settings → API) untuk langsung menguji aplikasi di browser ini.
                </div>
              )}

              <div>
                <label htmlFor="supabase-url" className="block text-sm font-semibold text-slate-900">
                  Supabase Project URL
                </label>
                <input
                  id="supabase-url"
                  type="url"
                  required
                  disabled={envLocked}
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://nama-proyek-anda.supabase.co"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-900 focus:ring-2 focus:ring-blue-900/15 focus:outline-none disabled:bg-slate-100 disabled:text-slate-500"
                />
              </div>

              <div>
                <label htmlFor="supabase-anon-key" className="block text-sm font-semibold text-slate-900">
                  Supabase Anon / Publishable Key (Public)
                </label>
                <textarea
                  id="supabase-anon-key"
                  required
                  rows={3}
                  disabled={envLocked}
                  value={anonKey}
                  onChange={(e) => setAnonKey(e.target.value)}
                  placeholder="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 font-mono text-xs leading-relaxed text-slate-900 placeholder:text-slate-400 focus:border-blue-900 focus:ring-2 focus:ring-blue-900/15 focus:outline-none disabled:bg-slate-100 disabled:text-slate-500"
                />
                <p className="mt-1.5 flex items-center gap-1.5 text-xs text-slate-500">
                  <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                  Gunakan hanya Anon Public Key. Sistem otomatis menolak Service Role / Secret Key.
                </p>
              </div>

              {testResult && (
                <div
                  className={`rounded-lg border p-3.5 text-xs ${
                    testResult.ok
                      ? testResult.schemaReady
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                        : 'border-amber-200 bg-amber-50 text-amber-900'
                      : 'border-red-200 bg-red-50 text-red-900'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    {testResult.ok ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                    ) : (
                      <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
                    )}
                    <div>
                      <p className="font-semibold">{testResult.message}</p>
                      {testResult.details && <p className="mt-1 opacity-90">{testResult.details}</p>}
                    </div>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleTest}
                    disabled={isTesting || !url.trim() || !anonKey.trim()}
                    className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-800 whitespace-nowrap transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {isTesting ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <ShieldCheck className="h-4 w-4 text-blue-900" />
                    )}
                    Uji Koneksi
                  </button>

                  {!envLocked && getSupabaseConfig().source === 'localStorage' && (
                    <button
                      type="button"
                      onClick={handleReset}
                      className="inline-flex h-10 items-center gap-1.5 rounded-lg px-3 text-xs font-medium text-red-700 whitespace-nowrap transition-colors hover:bg-red-50"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Hapus Lokal
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={onClose}
                    className="inline-flex h-10 items-center rounded-lg border border-slate-200 px-4 text-xs font-semibold text-slate-700 whitespace-nowrap hover:bg-slate-50"
                  >
                    Tutup
                  </button>
                  {!envLocked && (
                    <button
                      type="submit"
                      className="inline-flex h-10 items-center rounded-lg bg-blue-900 px-5 text-xs font-semibold text-white whitespace-nowrap transition-colors hover:bg-blue-950"
                    >
                      Simpan Konfigurasi
                    </button>
                  )}
                </div>
              </div>
            </form>
          ) : (
            <div className="space-y-5">
              {/* Panduan Ringkas 3 Langkah */}
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                  <p className="text-xs font-semibold text-blue-900">01. Jalankan Skrip SQL</p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">
                    Buka Supabase Dashboard → SQL Editor → New Query, tempel <span className="font-mono">supabase_schema.sql</span>, lalu klik Run.
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                  <p className="text-xs font-semibold text-blue-900">02. Buat Akun Auth</p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">
                    Buka Authentication → Users → Add User (Email & Password). Trigger otomatis membuat baris <span className="font-mono">user_profiles</span>.
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                  <p className="text-xs font-semibold text-blue-900">03. Tetapkan Admin Pertama</p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">
                    Jalankan query promosi di bawah lewat SQL Editor agar akun pertama memiliki role <span className="font-mono">administrator</span>.
                  </p>
                </div>
              </div>

              {/* Snippet Aktivasi Admin */}
              <div className="rounded-lg border border-slate-200 bg-slate-900 p-3.5 text-slate-100">
                <div className="flex items-center justify-between gap-2 pb-2">
                  <span className="text-xs font-medium text-slate-300">
                    Query Promosi Administrator Pertama (SQL Editor)
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyAdminSnippet}
                    className="inline-flex items-center gap-1.5 rounded-md bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-slate-700"
                  >
                    {copiedAdminSnippet ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedAdminSnippet ? 'Tersalin' : 'Salin'}
                  </button>
                </div>
                <pre className="overflow-x-auto font-mono text-xs leading-relaxed text-blue-200">
                  {adminBootstrapSql}
                </pre>
              </div>

              {/* Pratinjau supabase_schema.sql */}
              <div className="overflow-hidden rounded-lg border border-slate-200">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5">
                  <div className="text-xs text-slate-600">
                    <span className="font-mono font-semibold text-slate-900">supabase_schema.sql</span>
                    <span className="mx-2 text-slate-400">·</span>
                    <span>17 Tabel · 3 Storage Buckets · RLS 4 Role · Trigger Anti-Ubah Role</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleCopySql}
                      className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                    >
                      {copiedSql ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                      {copiedSql ? 'Disalin' : 'Salin SQL'}
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadSql}
                      className="inline-flex items-center gap-1.5 rounded-md bg-blue-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-950"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Unduh .sql
                    </button>
                  </div>
                </div>
                <pre className="max-h-72 overflow-auto bg-slate-950 p-4 font-mono text-[11px] leading-relaxed text-slate-200">
                  {schemaSql}
                </pre>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
