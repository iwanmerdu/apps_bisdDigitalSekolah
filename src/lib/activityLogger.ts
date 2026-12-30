import { getSupabaseClient } from './supabase';
import type { UserProfile } from '../types/database';

export type ActivityAction =
  | 'LOGIN'
  | 'LOGOUT'
  | 'CREATE'
  | 'UPDATE'
  | 'DELETE'
  | 'VIEW'
  | 'EXPORT'
  | 'IMPORT'
  | 'PRINT'
  | 'CONFIG';

export interface LogActivityParams {
  action: ActivityAction | string;
  entityType: string;
  entityId?: string | null;
  description: string;
  metadata?: Record<string, unknown>;
  profile?: Pick<UserProfile, 'id' | 'email' | 'role'> | null;
}

/**
 * Helper global untuk mencatat aktivitas pengguna ke tabel public.activity_logs.
 * Menggunakan kebijakan RLS append-only sehingga aman dan tidak mengganggu alur utama jika offline.
 */
export async function logActivity(params: LogActivityParams): Promise<{ ok: boolean; error?: string }> {
  const client = getSupabaseClient();
  if (!client) {
    return { ok: false, error: 'Klien Supabase belum dikonfigurasi.' };
  }

  try {
    let userId = params.profile?.id ?? null;
    let userEmail = params.profile?.email ?? null;
    let userRole = params.profile?.role ?? null;

    if (!userId) {
      const { data: sessionData } = await client.auth.getSession();
      const authUser = sessionData.session?.user;
      if (authUser) {
        userId = authUser.id;
        userEmail = userEmail ?? authUser.email ?? null;
      }
    }

    const userAgent =
      typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 300) : null;

    const { error } = await client.from('activity_logs').insert({
      user_id: userId,
      user_email: userEmail,
      user_role: userRole,
      action: params.action,
      entity_type: params.entityType,
      entity_id: params.entityId ?? null,
      description: params.description,
      metadata: params.metadata ?? {},
      user_agent: userAgent,
    });

    if (error) {
      return { ok: false, error: error.message };
    }

    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Gagal mencatat log aktivitas.',
    };
  }
}
