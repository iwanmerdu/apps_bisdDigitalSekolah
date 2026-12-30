import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import {
  getSupabaseClient,
  getSupabaseConfig,
  type SupabaseConfig,
} from '../lib/supabase';
import { logActivity } from '../lib/activityLogger';
import { useToast } from './ToastContext';
import type { AcademicYear, School, UserProfile, UserRole } from '../types/database';

const VALID_ROLES: UserRole[] = ['administrator', 'operator', 'kepala_sekolah', 'viewer'];

interface AuthContextValue {
  config: SupabaseConfig;
  isConfigured: boolean;
  isLoading: boolean;
  isAuthenticating: boolean;
  session: Session | null;
  authUser: User | null;
  profile: UserProfile | null;
  school: School | null;
  activeAcademicYear: AcademicYear | null;
  authError: string | null;
  signIn: (email: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  signOut: () => Promise<void>;
  refreshSessionAndProfile: () => Promise<void>;
  refreshSchoolContext: () => Promise<void>;
  notifyConfigUpdated: () => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const toast = useToast();
  const [configVersion, setConfigVersion] = useState(0);
  const [config, setConfig] = useState<SupabaseConfig>(() => getSupabaseConfig());
  const [isLoading, setIsLoading] = useState(true);
  const [isAuthenticating, setIsAuthenticating] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [school, setSchool] = useState<School | null>(null);
  const [activeAcademicYear, setActiveAcademicYear] = useState<AcademicYear | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  const isConfigured = config.source !== 'none' && Boolean(config.url) && Boolean(config.anonKey);

  const clearLocalAuthState = useCallback(() => {
    setSession(null);
    setProfile(null);
    setSchool(null);
    setActiveAcademicYear(null);
  }, []);

  /**
   * Memuat profil dari tabel public.user_profiles serta memvalidasi is_active dan role.
   */
  const validateAndLoadProfile = useCallback(
    async (
      currentSession: Session | null,
      options?: { recordLoginLog?: boolean },
    ): Promise<{ ok: boolean; profile?: UserProfile; error?: string }> => {
      const client = getSupabaseClient();
      if (!client || !currentSession?.user) {
        clearLocalAuthState();
        return { ok: false };
      }

      const userId = currentSession.user.id;
      const { data: profileRow, error: profileErr } = await client
        .from('user_profiles')
        .select('*')
        .eq('id', userId)
        .maybeSingle();

      if (profileErr) {
        let msg = `Gagal memuat profil pengguna: ${profileErr.message}`;
        if (profileErr.code === '42P01') {
          msg =
            'Tabel user_profiles belum ditemukan di database Supabase. Jalankan skrip supabase_schema.sql terlebih dahulu.';
        } else if (
          profileErr.code === '42501' ||
          profileErr.message.toLowerCase().includes('permission denied')
        ) {
          msg =
            'Izin SQL tabel user_profiles belum diberikan untuk role authenticated (42501). Jalankan ulang skrip supabase_schema.sql terbaru (bagian GRANT) di Supabase SQL Editor lalu coba masuk kembali.';
        }
        await client.auth.signOut();
        clearLocalAuthState();
        setAuthError(msg);
        return { ok: false, error: msg };
      }

      if (!profileRow) {
        const msg =
          'Akun autentikasi ditemukan, tetapi profil pada tabel user_profiles belum tersedia. Hubungi Administrator sekolah.';
        await client.auth.signOut();
        clearLocalAuthState();
        setAuthError(msg);
        return { ok: false, error: msg };
      }

      const loadedProfile = profileRow as UserProfile;

      // Validasi status aktif
      if (!loadedProfile.is_active) {
        const msg =
          'Akun Anda berstatus nonaktif (is_active = false). Silakan hubungi Administrator sekolah untuk mengaktifkan akun.';
        await client.auth.signOut();
        clearLocalAuthState();
        setAuthError(msg);
        return { ok: false, error: msg };
      }

      // Validasi role sesuai 4 role resmi sistem
      if (!VALID_ROLES.includes(loadedProfile.role)) {
        const msg =
          'Role akun Anda tidak dikenali oleh sistem BISD. Hubungi Administrator sekolah.';
        await client.auth.signOut();
        clearLocalAuthState();
        setAuthError(msg);
        return { ok: false, error: msg };
      }

      setAuthError(null);
      setSession(currentSession);
      setProfile(loadedProfile);

      // Muat data sekolah dan tahun pelajaran aktif (tidak memblokir login jika tabel masih kosong)
      try {
        const schoolQuery = loadedProfile.school_id
          ? client.from('schools').select('*').eq('id', loadedProfile.school_id).maybeSingle()
          : client.from('schools').select('*').order('created_at', { ascending: true }).limit(1).maybeSingle();

        const { data: schoolData } = await schoolQuery;
        const resolvedSchool = (schoolData as School | null) ?? null;
        setSchool(resolvedSchool);

        if (resolvedSchool) {
          const { data: yearData } = await client
            .from('academic_years')
            .select('*')
            .eq('school_id', resolvedSchool.id)
            .eq('is_active', true)
            .maybeSingle();
          setActiveAcademicYear((yearData as AcademicYear | null) ?? null);
        } else {
          const { data: yearData } = await client
            .from('academic_years')
            .select('*')
            .eq('is_active', true)
            .limit(1)
            .maybeSingle();
          setActiveAcademicYear((yearData as AcademicYear | null) ?? null);
        }
      } catch {
        setSchool(null);
        setActiveAcademicYear(null);
      }

      if (options?.recordLoginLog) {
        // Perbarui last_login_at (non-role column, diizinkan oleh RLS & trigger)
        await client
          .from('user_profiles')
          .update({ last_login_at: new Date().toISOString() })
          .eq('id', loadedProfile.id);

        await logActivity({
          action: 'LOGIN',
          entityType: 'auth',
          entityId: loadedProfile.id,
          description: `Pengguna ${loadedProfile.full_name} berhasil masuk sebagai ${loadedProfile.role}.`,
          metadata: { role: loadedProfile.role },
          profile: loadedProfile,
        });
      }

      return { ok: true, profile: loadedProfile };
    },
    [clearLocalAuthState],
  );

  const refreshSessionAndProfile = useCallback(async () => {
    const latestConfig = getSupabaseConfig();
    setConfig(latestConfig);

    const client = getSupabaseClient();
    if (!client) {
      clearLocalAuthState();
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    try {
      const { data, error } = await client.auth.getSession();
      if (error || !data.session) {
        clearLocalAuthState();
      } else {
        await validateAndLoadProfile(data.session, { recordLoginLog: false });
      }
    } catch {
      clearLocalAuthState();
    } finally {
      setIsLoading(false);
    }
  }, [clearLocalAuthState, validateAndLoadProfile]);

  const refreshSchoolContext = useCallback(async () => {
    const client = getSupabaseClient();
    if (!client) return;
    try {
      let currentSchoolId = profile?.school_id ?? null;

      if (profile?.id) {
        const { data: latestProfile } = await client
          .from('user_profiles')
          .select('*')
          .eq('id', profile.id)
          .maybeSingle();
        if (latestProfile) {
          const typedProfile = latestProfile as UserProfile;
          setProfile(typedProfile);
          currentSchoolId = typedProfile.school_id;
        }
      }

      const schoolQuery = currentSchoolId
        ? client.from('schools').select('*').eq('id', currentSchoolId).maybeSingle()
        : client.from('schools').select('*').order('created_at', { ascending: true }).limit(1).maybeSingle();

      const { data: schoolData } = await schoolQuery;
      const resolvedSchool = (schoolData as School | null) ?? null;
      setSchool(resolvedSchool);

      if (resolvedSchool) {
        const { data: yearData } = await client
          .from('academic_years')
          .select('*')
          .eq('school_id', resolvedSchool.id)
          .eq('is_active', true)
          .maybeSingle();
        setActiveAcademicYear((yearData as AcademicYear | null) ?? null);
      } else {
        setActiveAcademicYear(null);
      }
    } catch {
      // Pertahankan state terakhir jika terjadi gangguan jaringan sesaat
    }
  }, [profile?.id, profile?.school_id]);

  useEffect(() => {
    const latestConfig = getSupabaseConfig();
    setConfig(latestConfig);

    const client = getSupabaseClient();
    if (!client) {
      clearLocalAuthState();
      setIsLoading(false);
      return;
    }

    let isMounted = true;
    setIsLoading(true);

    client.auth
      .getSession()
      .then(async ({ data, error }) => {
        if (!isMounted) return;
        if (error || !data.session) {
          clearLocalAuthState();
        } else {
          await validateAndLoadProfile(data.session, { recordLoginLog: false });
        }
      })
      .finally(() => {
        if (isMounted) setIsLoading(false);
      });

    const {
      data: { subscription },
    } = client.auth.onAuthStateChange((event, nextSession) => {
      if (!isMounted) return;
      if (event === 'SIGNED_OUT' || !nextSession) {
        clearLocalAuthState();
        setIsLoading(false);
      } else if (event === 'TOKEN_REFRESHED') {
        setSession(nextSession);
      }
    });

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, [configVersion, clearLocalAuthState, validateAndLoadProfile]);

  const signIn = useCallback(
    async (email: string, password: string): Promise<{ ok: boolean; error?: string }> => {
      const client = getSupabaseClient();
      if (!client) {
        const msg = 'Koneksi Supabase belum dikonfigurasi. Buka Konfigurasi Supabase terlebih dahulu.';
        setAuthError(msg);
        return { ok: false, error: msg };
      }

      const cleanEmail = email.trim().toLowerCase();
      if (!cleanEmail || !password) {
        const msg = 'Email dan kata sandi wajib diisi.';
        setAuthError(msg);
        return { ok: false, error: msg };
      }

      setIsAuthenticating(true);
      setAuthError(null);

      try {
        const { data, error } = await client.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });

        if (error || !data.session) {
          const msg =
            error?.message === 'Invalid login credentials'
              ? 'Email atau kata sandi tidak sesuai. Periksa kembali kredensial akun Anda.'
              : error?.message ?? 'Gagal masuk ke sistem.';
          setAuthError(msg);
          return { ok: false, error: msg };
        }

        const validation = await validateAndLoadProfile(data.session, {
          recordLoginLog: true,
        });

        if (!validation.ok) {
          return { ok: false, error: validation.error ?? 'Validasi profil akun gagal.' };
        }

        toast.success(
          'Berhasil Masuk',
          `Selamat datang kembali, ${validation.profile?.full_name ?? cleanEmail}.`,
        );
        return { ok: true };
      } catch (err) {
        const msg =
          err instanceof Error
            ? `Terjadi gangguan jaringan saat login: ${err.message}`
            : 'Terjadi kesalahan yang tidak terduga saat login.';
        setAuthError(msg);
        return { ok: false, error: msg };
      } finally {
        setIsAuthenticating(false);
      }
    },
    [toast, validateAndLoadProfile],
  );

  const signOut = useCallback(async () => {
    const client = getSupabaseClient();
    const currentProfile = profile;

    if (client && currentProfile) {
      await logActivity({
        action: 'LOGOUT',
        entityType: 'auth',
        entityId: currentProfile.id,
        description: `Pengguna ${currentProfile.full_name} keluar dari sesi BISD.`,
        metadata: { role: currentProfile.role },
        profile: currentProfile,
      });
    }

    if (client) {
      await client.auth.signOut();
    }

    clearLocalAuthState();
    setAuthError(null);
    toast.info('Sesi Berakhir', 'Anda telah keluar dari Aplikasi Buku Induk Siswa Digital.');
  }, [clearLocalAuthState, profile, toast]);

  const notifyConfigUpdated = useCallback(() => {
    setAuthError(null);
    setConfig(getSupabaseConfig());
    setConfigVersion((prev) => prev + 1);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      config,
      isConfigured,
      isLoading,
      isAuthenticating,
      session,
      authUser: session?.user ?? null,
      profile,
      school,
      activeAcademicYear,
      authError,
      signIn,
      signOut,
      refreshSessionAndProfile,
      refreshSchoolContext,
      notifyConfigUpdated,
    }),
    [
      config,
      isConfigured,
      isLoading,
      isAuthenticating,
      session,
      profile,
      school,
      activeAcademicYear,
      authError,
      signIn,
      signOut,
      refreshSessionAndProfile,
      refreshSchoolContext,
      notifyConfigUpdated,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth harus digunakan di dalam AuthProvider.');
  }
  return ctx;
}
