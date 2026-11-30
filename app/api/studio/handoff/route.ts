import { NextResponse } from "next/server"
import { getCurrentAuthUser, getCurrentProfile, needsOnboarding } from "@/lib/auth/session"
import { isLang, type Lang } from "@/lib/i18n"
import { loginHref, welcomeHref } from "@/lib/paths"
import { handoffDocument } from "@/lib/studio/bridge"
import { sealStudioHandoff } from "@/lib/studio/handoff"
import { rememberHandoff } from "@/lib/studio/handoff-store"
import { PRIVATE_RESPONSE_HEADERS, studioOrigins } from "@/lib/studio/origins"
import { createServerSupabase } from "@/lib/supabase/server"

const BRIDGE_HEADERS = {
  ...PRIVATE_RESPONSE_HEADERS,
  "Content-Type": "text/html; charset=utf-8",
  "Content-Security-Policy": "default-src 'none'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'",
  "X-Content-Type-Options": "nosniff",
}

export async function GET(request: Request) {
  const url = new URL(request.url)
  const lang: Lang = isLang(url.searchParams.get("lang") ?? "") ? (url.searchParams.get("lang") as Lang) : "en"
  const user = await getCurrentAuthUser()
  const profile = await getCurrentProfile()
  if (!user || !profile) {
    return NextResponse.redirect(new URL(loginHref(lang, "/api/studio/handoff"), url.origin), {
      headers: PRIVATE_RESPONSE_HEADERS,
    })
  }
  if (needsOnboarding(profile)) {
    return NextResponse.redirect(new URL(welcomeHref(lang), url.origin), { headers: PRIVATE_RESPONSE_HEADERS })
  }

  const supabase = await createServerSupabase()
  const session = supabase ? (await supabase.auth.getSession()).data.session : null
  if (!supabase || !session || session.user.id !== user.id || !session.refresh_token) {
    return NextResponse.json({ error: "session_unavailable" }, { status: 401, headers: PRIVATE_RESPONSE_HEADERS })
  }

  const epochRow = await supabase
    .from("studio_session_epoch")
    .select("epoch")
    .eq("user_id", profile.id)
    .maybeSingle()
  const epoch = epochRow.error ? 0 : Number(epochRow.data?.epoch ?? 0)
  const exp = Date.now() + 60_000
  const nonce = crypto.randomUUID()
  const sealed = await sealStudioHandoff({
    v: 1,
    exp,
    nonce,
    epoch: Number.isInteger(epoch) && epoch >= 0 ? epoch : 0,
    user: {
      id: profile.id,
      username: profile.username,
      displayName: profile.display_name,
      avatarUrl: profile.avatar_url,
      role: profile.role,
    },
    accessToken: session.access_token,
    refreshToken: session.refresh_token,
    expiresAt: (session.expires_at ?? 0) * 1000,
  })
  if (!sealed) {
    return NextResponse.json({ error: "handoff_not_configured" }, { status: 503, headers: PRIVATE_RESPONSE_HEADERS })
  }

  const inserted = await supabase.from("studio_handoffs").insert({
    nonce,
    user_id: profile.id,
    sealed,
    expires_at: new Date(exp).toISOString(),
  })
  if (inserted.error) {
    if (process.env.NODE_ENV !== "development") {
      return NextResponse.json(
        { error: "handoff_store_unavailable" },
        { status: 503, headers: PRIVATE_RESPONSE_HEADERS },
      )
    }
    rememberHandoff(nonce, sealed, exp)
  }

  const studio = studioOrigins()[0]
  const html = studio ? handoffDocument(studio, nonce) : null
  if (!html) {
    return NextResponse.json({ error: "handoff_not_configured" }, { status: 503, headers: PRIVATE_RESPONSE_HEADERS })
  }
  return new NextResponse(html, { status: 200, headers: BRIDGE_HEADERS })
}
