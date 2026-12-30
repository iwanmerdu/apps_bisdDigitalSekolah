import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export const STORAGE_KEYS = {
  URL: 'bisd_supabase_url',
  ANON_KEY: 'bisd_supabase_anon_key',
} as const;

export type ConfigSource = 'env' | 'localStorage' | 'none';

export interface SupabaseConfig {
  url: string;
  anonKey: string;
  source: ConfigSource;
}

export interface ConnectionTestResult {
  ok: boolean;
  message: string;
  schemaReady?: boolean;
  details?: string;
}

let cachedClient: SupabaseClient | null = null;
let cachedSignature = '';

function sanitizeUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

/**
 * Memeriksa apakah JWT merupakan service_role key agar tidak pernah tersimpan di browser.
 */
export function isServiceRoleKey(key: string): boolean {
  const trimmed = key.trim();
  if (trimmed.startsWith('sb_secret_')) {
    return true;
  }
  const parts = trimmed.split('.');
  if (parts.length !== 3) return false;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
    const payload = JSON.parse(atob(padded)) as { role?: string };
    return payload.role === 'service_role';
  } catch {
    return false;
  }
}

export function validateSupabaseInputs(url: string, anonKey: string): string | null {
  const cleanUrl = sanitizeUrl(url);
  const cleanKey = anonKey.trim();

  if (!cleanUrl) {
    return 'URL Proyek Supabase wajib diisi.';
  }

  try {
    const parsed = new URL(cleanUrl);
    if (parsed.protocol !== 'https:' && parsed.hostname !== 'localhost' && parsed.hostname !== '127.0.0.1') {
      return 'URL Supabase harus menggunakan protokol HTTPS (kecuali localhost untuk pengembangan).';
    }
  } catch {
    return 'Format URL Supabase tidak valid. Contoh: https://xxxx.supabase.co';
  }

  if (!cleanKey || cleanKey.length < 20) {
    return 'Anon Key (Publishable Key) Supabase tidak valid atau terlalu pendek.';
  }

  if (isServiceRoleKey(cleanKey)) {
    return 'Ditolak demi keamanan: jangan pernah menggunakan Service Role / Secret Key di browser. Gunakan Anon (Public) Key.';
  }

  return null;
}

export function getEnvSupabaseConfig(): { url: string; anonKey: string } {
  const url = sanitizeUrl((import.meta.env.VITE_SUPABASE_URL as string | undefined) ?? '');
  const anonKey = ((import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) ?? '').trim();
  return { url, anonKey };
}

export function isEnvConfigured(): boolean {
  const { url, anonKey } = getEnvSupabaseConfig();
  return Boolean(url && anonKey);
}

export function getSupabaseConfig(): SupabaseConfig {
  const env = getEnvSupabaseConfig();
  if (env.url && env.anonKey) {
    return {
      url: env.url,
      anonKey: env.anonKey,
      source: 'env',
    };
  }

  if (typeof window !== 'undefined') {
    const storedUrl = sanitizeUrl(window.localStorage.getItem(STORAGE_KEYS.URL) ?? '');
    const storedKey = (window.localStorage.getItem(STORAGE_KEYS.ANON_KEY) ?? '').trim();
    if (storedUrl && storedKey) {
      return {
        url: storedUrl,
        anonKey: storedKey,
        source: 'localStorage',
      };
    }
  }

  return {
    url: '',
    anonKey: '',
    source: 'none',
  };
}

export function isSupabaseConfigured(): boolean {
  const cfg = getSupabaseConfig();
  return cfg.source !== 'none' && Boolean(cfg.url) && Boolean(cfg.anonKey);
}

export function saveSupabaseConfig(url: string, anonKey: string): { ok: boolean; error?: string } {
  const validationError = validateSupabaseInputs(url, anonKey);
  if (validationError) {
    return { ok: false, error: validationError };
  }

  const cleanUrl = sanitizeUrl(url);
  const cleanKey = anonKey.trim();

  if (typeof window !== 'undefined') {
    window.localStorage.setItem(STORAGE_KEYS.URL, cleanUrl);
    window.localStorage.setItem(STORAGE_KEYS.ANON_KEY, cleanKey);
  }

  cachedClient = null;
  cachedSignature = '';
  return { ok: true };
}

export function clearSupabaseConfig(): void {
  if (typeof window !== 'undefined') {
    window.localStorage.removeItem(STORAGE_KEYS.URL);
    window.localStorage.removeItem(STORAGE_KEYS.ANON_KEY);
  }
  cachedClient = null;
  cachedSignature = '';
}

export function getSupabaseClient(): SupabaseClient | null {
  const config = getSupabaseConfig();
  if (config.source === 'none' || !config.url || !config.anonKey) {
    return null;
  }

  const signature = `${config.url}::${config.anonKey}`;
  if (cachedClient && cachedSignature === signature) {
    return cachedClient;
  }

  cachedClient = createClient(config.url, config.anonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      storageKey: 'bisd-supabase-auth-token',
    },
  });
  cachedSignature = signature;
  return cachedClient;
}

/**
 * Klien sementara tanpa persistensi sesi agar Administrator dapat mendaftarkan
 * akun baru melalui Supabase Auth tanpa menimpa sesi login Administrator aktif.
 */
export function createIsolatedAuthClient(): SupabaseClient | null {
  const config = getSupabaseConfig();
  if (config.source === 'none' || !config.url || !config.anonKey) {
    return null;
  }

  return createClient(config.url, config.anonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
      storageKey: `bisd-temp-signup-${Date.now()}`,
    },
  });
}

/**
 * Menguji konektivitas ke REST API & Auth Supabase serta mengecek kesiapan tabel skema.
 */
export async function testSupabaseConnection(
  url: string,
  anonKey: string,
): Promise<ConnectionTestResult> {
  const validationError = validateSupabaseInputs(url, anonKey);
  if (validationError) {
    return { ok: false, message: validationError };
  }

  const cleanUrl = sanitizeUrl(url);
  const cleanKey = anonKey.trim();

  try {
    // 1. Uji endpoint auth settings untuk memastikan URL & Anon Key valid
    const authRes = await fetch(`${cleanUrl}/auth/v1/settings`, {
      method: 'GET',
      headers: {
        apikey: cleanKey,
        Authorization: `Bearer ${cleanKey}`,
      },
    });

    if (!authRes.ok) {
      if (authRes.status === 401 || authRes.status === 403) {
        return {
          ok: false,
          message: 'Anon Key ditolak oleh server Supabase (401/403). Periksa kembali key Anda.',
        };
      }
      return {
        ok: false,
        message: `Server Supabase merespons status ${authRes.status}. Pastikan URL proyek sudah benar.`,
      };
    }

    // 2. Uji apakah tabel user_profiles sudah tersedia pada skema public
    const restRes = await fetch(`${cleanUrl}/rest/v1/user_profiles?select=id&limit=1`, {
      method: 'GET',
      headers: {
        apikey: cleanKey,
        Authorization: `Bearer ${cleanKey}`,
      },
    });

    if (restRes.status === 404) {
      return {
        ok: true,
        schemaReady: false,
        message: 'Koneksi Supabase berhasil, tetapi tabel skema BISD belum dibuat.',
        details: 'Jalankan file supabase_schema.sql di Supabase SQL Editor terlebih dahulu.',
      };
    }

    // 200 (berhasil) atau 401/403 (RLS aktif menolak anon, yang artinya tabel sudah ada & aman)
    const schemaReady = restRes.ok || restRes.status === 401 || restRes.status === 403;

    return {
      ok: true,
      schemaReady,
      message: schemaReady
        ? 'Koneksi berhasil dan tabel skema BISD terdeteksi dengan proteksi RLS aktif.'
        : 'Koneksi Supabase berhasil, silakan pastikan skema SQL sudah dijalankan.',
    };
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Gagal menghubungi server Supabase.';
    return {
      ok: false,
      message: `Tidak dapat terhubung ke Supabase: ${message}`,
    };
  }
}
