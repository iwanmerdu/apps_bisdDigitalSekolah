import React, { useState } from 'react';
import {
  AlertCircle,
  BookOpenCheck,
  Database,
  Eye,
  EyeOff,
  FileCode2,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';

interface LoginPageProps {
  onOpenConfig: (tab?: 'connection' | 'sql') => void;
}

export function LoginPage({ onOpenConfig }: LoginPageProps) {
  const { isConfigured, config, isAuthenticating, authError, signIn } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const displayError = localError ?? authError;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);

    if (!isConfigured) {
      setLocalError('Konfigurasi Supabase belum diisi. Klik tombol Konfigurasi Supabase terlebih dahulu.');
      onOpenConfig('connection');
      return;
    }

    const res = await signIn(email, password);
    if (!res.ok && res.error) {
      setLocalError(res.error);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 lg:grid lg:grid-cols-12 lg:items-stretch">
      {/* Panel Kiri: Identitas Institusional Navy */}
      <aside className="relative flex flex-col justify-between overflow-hidden bg-[#0F172A] px-8 py-10 text-white lg:col-span-5 lg:px-12 lg:py-14 xl:col-span-6">
        {/* Pola geometris halus */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-20"
          style={{
            backgroundImage:
              'radial-gradient(circle at 20% 20%, #1E3A8A 0%, transparent 55%), radial-gradient(circle at 85% 80%, #1D4ED8 0%, transparent 50%)',
          }}
        />

        <div className="relative z-10">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-[#1E3A8A] text-white ring-1 ring-white/15">
              <BookOpenCheck className="h-6 w-6" />
            </div>
            <div>
              <p className="text-base font-bold tracking-tight text-white">BISD</p>
              <p className="text-xs text-slate-300">Buku Induk Siswa Digital</p>
            </div>
          </div>

          <div className="mt-12 max-w-xl">
            <p className="text-xs font-medium text-blue-300">
              SD/MI · SMP/MTs · SMA/MA · SMK
            </p>
            <h1 className="mt-3 text-3xl font-bold tracking-tight text-white sm:text-4xl">
              Sistem Registri & Buku Induk Peserta Didik Terpadu
            </h1>
            <p className="mt-4 text-sm leading-relaxed text-slate-300">
              Dirancang untuk tata usaha, operator Dapodik/EMIS, dan pimpinan sekolah guna
              mengelola data induk siswa, mutasi, kenaikan kelas, kelulusan, hingga pencetakan
              buku induk resmi dengan proteksi Row Level Security.
            </p>
          </div>

          <div className="mt-10 grid gap-6 border-t border-slate-800 pt-8 sm:grid-cols-2">
            <div>
              <p className="font-mono text-lg font-semibold text-white tabular-nums">17 Tabel</p>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">
                Skema relasional PostgreSQL lengkap dengan constraint unik NIS/NISN dan anti-ganda rombel.
              </p>
            </div>
            <div>
              <p className="font-mono text-lg font-semibold text-white tabular-nums">4 Role RLS</p>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">
                Hak akses terpisah untuk Administrator, Operator, Kepala Sekolah, dan Viewer.
              </p>
            </div>
          </div>
        </div>

        <div className="relative z-10 mt-12 flex flex-wrap items-center justify-between gap-4 border-t border-slate-800 pt-6 text-xs text-slate-400">
          <span>Tahap 1 · Database, Keamanan, Autentikasi & Layout Utama</span>
          <button
            type="button"
            onClick={() => onOpenConfig('sql')}
            className="inline-flex items-center gap-1.5 font-medium text-blue-300 transition-colors hover:text-white"
          >
            <FileCode2 className="h-3.5 w-3.5" />
            Lihat Skrip SQL
          </button>
        </div>
      </aside>

      {/* Panel Kanan: Form Autentikasi */}
      <main className="flex flex-col justify-center bg-white px-6 py-12 sm:px-12 lg:col-span-7 lg:px-16 xl:col-span-6">
        <div className="mx-auto w-full max-w-md">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="text-2xl font-bold tracking-tight text-slate-900">
                Masuk ke Sistem
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Gunakan akun Supabase Auth yang telah terdaftar pada profil sekolah.
              </p>
            </div>
          </div>

          {/* Status Koneksi Supabase */}
          <div
            className={`mt-6 rounded-lg border p-4 ${
              isConfigured
                ? 'border-slate-200 bg-slate-50'
                : 'border-amber-200 bg-amber-50/80'
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-900">
                  {isConfigured ? 'Koneksi Supabase Siap' : 'Konfigurasi Supabase Diperlukan'}
                </p>
                <p className="mt-1 truncate font-mono text-xs text-slate-600">
                  {isConfigured
                    ? `${config.url} (${config.source === 'env' ? '.env' : 'localStorage'})`
                    : 'Variabel .env kosong. Simpan URL & Anon Key melalui modal konfigurasi.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onOpenConfig('connection')}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 whitespace-nowrap transition-colors hover:bg-slate-100"
              >
                <Database className="h-3.5 w-3.5 text-[#1E3A8A]" />
                {isConfigured ? 'Ubah' : 'Konfigurasi'}
              </button>
            </div>
          </div>

          {displayError && (
            <div
              role="alert"
              className="mt-5 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-3.5 text-xs leading-relaxed text-red-900"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <span>{displayError}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-5">
            <div>
              <label htmlFor="login-email" className="block text-sm font-semibold text-slate-800">
                Alamat Email
              </label>
              <div className="relative mt-1.5">
                <Mail className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="login-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="operator@sekolah.sch.id"
                  className="h-11 w-full rounded-lg border border-slate-300 bg-white pr-3.5 pl-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1E3A8A] focus:ring-2 focus:ring-[#1E3A8A]/15 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label htmlFor="login-password" className="block text-sm font-semibold text-slate-800">
                Kata Sandi
              </label>
              <div className="relative mt-1.5">
                <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Masukkan kata sandi"
                  className="h-11 w-full rounded-lg border border-slate-300 bg-white pr-11 pl-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1E3A8A] focus:ring-2 focus:ring-[#1E3A8A]/15 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                  className="absolute top-1/2 right-2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={isAuthenticating}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#1E3A8A] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#172D6B] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E3A8A] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isAuthenticating ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Memverifikasi Akun & Profil...
                </>
              ) : (
                'Masuk ke Dashboard'
              )}
            </button>
          </form>

          {/* Catatan Keamanan Autentikasi */}
          <div className="mt-8 border-t border-slate-200 pt-6">
            <div className="flex items-start gap-2.5 text-xs leading-relaxed text-slate-500">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#1E3A8A]" />
              <p>
                Setiap proses masuk memverifikasi status aktif (<span className="font-mono text-slate-700">is_active</span>) dan hak akses (<span className="font-mono text-slate-700">role</span>) pada tabel <span className="font-mono text-slate-700">user_profiles</span> serta mencatat jejak audit ke <span className="font-mono text-slate-700">activity_logs</span>.
              </p>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
