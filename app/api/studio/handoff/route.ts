import { NextResponse } from "next/server"
import { getCurrentAuthUser, getCurrentProfile, needsOnboarding } from "@/lib/auth/session"
import { href, isLang, type Lang } from "@/lib/i18n"
import { loginHref, welcomeHref } from "@/lib/paths"
import { isCreationCategory } from "@/lib/site"
import {
  handoffDocument,
  handoffErrorDocument,
  isStudioContextSlug,
  isStudioRemixId,
  isStudioThemeTag,
  sanitizeStudioPalette,
  sanitizeStudioReturnTo,
  type HandoffErrorCode,
} from "@/lib/studio/bridge"
import { sealStudioHandoff, type StudioHandoffContext } from "@/lib/studio/handoff"
import { rememberHandoff } from "@/lib/studio/handoff-store"
import { isStudioOrigin, PRIVATE_RESPONSE_HEADERS, studioOrigins } from "@/lib/studio/origins"
import { isStudioProjectId } from "@/lib/studio/publish"
import { createServerSupabase } from "@/lib/supabase/server"

const BRIDGE_HEADERS = {
  ...PRIVATE_RESPONSE_HEADERS,
  "Content-Type": "text/html; charset=utf-8",
  "Content-Security-Policy": "default-src 'none'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'",
  "X-Content-Type-Options": "nosniff",
}

const ERROR_HTML_HEADERS = {
  ...PRIVATE_RESPONSE_HEADERS,
  "Content-Type": "text/html; charset=utf-8",
  "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'",
  "X-Content-Type-Options": "nosniff",
}

function handoffFailure(
  request: Request,
  lang: Lang,
  code: HandoffErrorCode,
  status: number,
  actionHref: string,
) {
  const accept = request.headers.get("accept") ?? ""
  if (accept.includes("text/html")) {
    return new NextResponse(handoffErrorDocument({ lang, code, actionHref }), {
      status,
      headers: ERROR_HTML_HEADERS,
    })
  }
  return NextResponse.json({ error: code }, { status, headers: PRIVATE_RESPONSE_HEADERS })
}

export async function GET(request: Request) {
  const url = new URL(request.url)
  const langParam = url.searchParams.get("lang") ?? ""
  const lang: Lang = isLang(langParam) ? langParam : "en"

  const rawProject = url.searchParams.get("project")?.trim() ?? ""
  const projectId = rawProject && isStudioProjectId(rawProject) ? rawProject : null
  const rawRemix = url.searchParams.get("remix_from")?.trim() ?? ""
  const remixFrom = rawRemix && isStudioRemixId(rawRemix) ? rawRemix.toLowerCase() : null
  const rawChallenge = url.searchParams.get("challenge")?.trim().toLowerCase() ?? ""
  const challengeSlug = rawChallenge && isStudioContextSlug(rawChallenge) ? rawChallenge : null
  const rawGroup = url.searchParams.get("group")?.trim().toLowerCase() ?? ""
  const groupSlug = rawGroup && isStudioContextSlug(rawGroup) ? rawGroup : null
  const rawCanvas = url.searchParams.get("canvas")?.trim().toLowerCase() ?? ""
  let canvasPreset = rawCanvas && isCreationCategory(rawCanvas) ? rawCanvas : null
  const rawPalette = url.searchParams.get("palette")?.trim() ?? ""
  let palette = rawPalette ? sanitizeStudioPalette(rawPalette.split(/[\s,;]+/)) : []
  const rawTheme = url.searchParams.get("theme")?.trim().toLowerCase() ?? ""
  let themeTag = rawTheme && isStudioThemeTag(rawTheme) ? rawTheme : null
  let returnTo = sanitizeStudioReturnTo(url.searchParams.get("return_to"))

  const rawOrigin = url.searchParams.get("origin")?.trim() ?? null
  const targetOrigin = isStudioOrigin(rawOrigin) ? rawOrigin : studioOrigins()[0]

  const forward = new URLSearchParams()
  forward.set("lang", lang)
  if (projectId) forward.set("project", projectId)
  if (remixFrom) forward.set("remix_from", remixFrom)
  if (challengeSlug) forward.set("challenge", challengeSlug)
  if (groupSlug) forward.set("group", groupSlug)
  if (canvasPreset) forward.set("canvas", canvasPreset)
  if (palette.length > 0) forward.set("palette", palette.join(","))
  if (themeTag) forward.set("theme", themeTag)
  if (returnTo) forward.set("return_to", returnTo)
  if (isStudioOrigin(rawOrigin)) forward.set("origin", rawOrigin)
  const returnPath = `/api/studio/handoff?${forward.toString()}`

  const user = await getCurrentAuthUser()
  const profile = await getCurrentProfile()
  if (!user || !profile) {
    return NextResponse.redirect(new URL(loginHref(lang, returnPath), url.origin), {
      headers: PRIVATE_RESPONSE_HEADERS,
    })
  }
  if (needsOnboarding(profile)) {
    return NextResponse.redirect(new URL(welcomeHref(lang, returnPath), url.origin), {
      headers: PRIVATE_RESPONSE_HEADERS,
    })
  }

  const supabase = await createServerSupabase()
  const session = supabase ? (await supabase.auth.getSession()).data.session : null
  if (!supabase || !session || session.user.id !== user.id) {
    return handoffFailure(
      request,
      lang,
      "session_unavailable",
      401,
      loginHref(lang, returnPath),
    )
  }

  // Enrich challenge / group context directly on server when slugs are specified
  if (challengeSlug && (!canvasPreset || palette.length === 0 || !themeTag || !returnTo)) {
    const { data: challengeRow } = await supabase
      .from("challenges")
      .select("slug, canvas_preset, palette_constraint, theme_tag")
      .eq("slug", challengeSlug)
      .maybeSingle()
    if (challengeRow) {
      if (!canvasPreset && typeof challengeRow.canvas_preset === "string" && isCreationCategory(challengeRow.canvas_preset)) {
        canvasPreset = challengeRow.canvas_preset
      }
      if (palette.length === 0 && Array.isArray(challengeRow.palette_constraint)) {
        palette = sanitizeStudioPalette(challengeRow.palette_constraint.map(String))
      }
      if (!themeTag && typeof challengeRow.theme_tag === "string" && isStudioThemeTag(challengeRow.theme_tag)) {
        themeTag = challengeRow.theme_tag
      }
      if (!returnTo) {
        returnTo = href(lang, `/challenges/${challengeRow.slug as string}`)
      }
    }
  }
  if (groupSlug && !returnTo) {
    returnTo = href(lang, `/groups/${groupSlug}`)
  }

  const context: StudioHandoffContext | null =
    challengeSlug || groupSlug || canvasPreset || palette.length > 0 || themeTag || returnTo
      ? {
          ...(challengeSlug ? { challengeSlug } : {}),
          ...(groupSlug ? { groupSlug } : {}),
          ...(canvasPreset ? { canvasPreset } : {}),
          ...(palette.length > 0 ? { palette } : {}),
          ...(themeTag ? { themeTag } : {}),
          ...(returnTo ? { returnTo } : {}),
        }
      : null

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
    refreshToken: session.refresh_token || undefined,
    expiresAt: (session.expires_at ?? 0) * 1000,
    context,
  })
  if (!sealed) {
    return handoffFailure(
      request,
      lang,
      "handoff_not_configured",
      503,
      href(lang, "/dashboard"),
    )
  }

  const inserted = await supabase.from("studio_handoffs").insert({
    nonce,
    user_id: profile.id,
    sealed,
    expires_at: new Date(exp).toISOString(),
  })
  if (inserted.error) {
    if (process.env.NODE_ENV !== "development") {
      return handoffFailure(
        request,
        lang,
        "handoff_store_unavailable",
        503,
        href(lang, "/dashboard"),
      )
    }
    rememberHandoff(nonce, sealed, exp)
  }

  const html = targetOrigin
    ? handoffDocument(targetOrigin, nonce, {
        projectId,
        remixFrom,
        challengeSlug,
        groupSlug,
        canvasPreset,
        palette,
        themeTag,
        returnTo,
      })
    : null
  if (!html) {
    return handoffFailure(
      request,
      lang,
      "handoff_not_configured",
      503,
      href(lang, "/dashboard"),
    )
  }
  return new NextResponse(html, { status: 200, headers: BRIDGE_HEADERS })
}
