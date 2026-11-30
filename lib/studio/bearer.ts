import { createClient } from "@supabase/supabase-js"
import { getSupabaseEnv } from "@/lib/supabase/env"

/** User-scoped client. The bearer token is the caller's own session, never a service key. */
export function createBearerSupabase(accessToken: string) {
  const env = getSupabaseEnv()
  if (!env || accessToken.length < 20) return null
  return createClient(env.url, env.anonKey, {
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
}
