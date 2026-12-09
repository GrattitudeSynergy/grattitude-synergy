import { createClient, type SupabaseClient } from '@supabase/supabase-js';

// ============================================================================
// SUPABASE CLIENT CONFIGURATION (PostgreSQL + Realtime WebSockets)
// ============================================================================
// Uses environment variables when configured (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY),
// with the Grattitude Synergy production Supabase project configured as default.
// ============================================================================

const RAW_SUPABASE_URL =
  import.meta.env.VITE_SUPABASE_URL || 'https://jobjkrxibljkaphlrtec.supabase.co';

export const SUPABASE_URL = RAW_SUPABASE_URL.replace(/\/rest\/v1\/?$/i, '').replace(
  /\/+$/,
  ''
);

export const SUPABASE_ANON_KEY =
  import.meta.env.VITE_SUPABASE_ANON_KEY ||
  'sb_publishable_2-EK4pBMbciZUm_F3BNd1Q_1auuviS2';

export const PORTAL_DOCUMENTS_TABLE = 'portal_documents';

export const isSupabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

export interface PortalDocumentRow {
  collection_name: string;
  doc_id: string;
  data: Record<string, any>;
  deleted: boolean;
  updated_at: string;
}

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
      realtime: {
        params: {
          eventsPerSecond: 10,
        },
      },
    })
  : null;
