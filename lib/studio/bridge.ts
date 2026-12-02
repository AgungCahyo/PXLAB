import type { Lang } from "@/lib/i18n"
import { isCreationCategory } from "@/lib/site"
import { parseStudioOrigin } from "@/lib/studio/origins"
import { isStudioProjectId } from "@/lib/studio/publish"

const NONCE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const SLUG = /^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/
const THEME_TAG = /^[a-z0-9_-]{2,24}$/
const HEX_COLOR = /^#[0-9A-F]{6}$/

export function isHandoffNonce(value: string): boolean {
  return NONCE.test(value)
}

export function isStudioRemixId(value: string): boolean {
  return UUID.test(value)
}

export function isStudioContextSlug(value: string): boolean {
  return SLUG.test(value)
}

export function isStudioThemeTag(value: string): boolean {
  return THEME_TAG.test(value)
}

export function sanitizeStudioReturnTo(value: string | null | undefined): string | null {
  if (!value) return null
  const trimmed = value.trim()
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) return null
  if (trimmed.length > 160) return null
  return trimmed
}

export function sanitizeStudioPalette(values: readonly string[] | null | undefined): string[] {
  if (!values || values.length === 0) return []
  const cleaned = values
    .map((item) => {
      const normalized = item.trim().toUpperCase()
      return normalized.startsWith("#") ? normalized : `#${normalized}`
    })
    .filter((item) => HEX_COLOR.test(item))
  return [...new Set(cleaned)].slice(0, 16)
}

export type HandoffBridgeOptions = {
  projectId?: string | null
  remixFrom?: string | null
  challengeSlug?: string | null
  groupSlug?: string | null
  canvasPreset?: string | null
  palette?: string[] | null
  themeTag?: string | null
  returnTo?: string | null
}

/**
 * HTML bridge. The Studio URL fragment carries the nonce (and optional validated deep-link ids/context) only.
 * The sealed session and tokens stay on the server.
 */
export function handoffDocument(
  studioOrigin: string,
  nonce: string,
  options?: HandoffBridgeOptions,
): string | null {
  const origin = parseStudioOrigin(studioOrigin)
  if (!origin || !isHandoffNonce(nonce)) return null
  const fragment = new URLSearchParams()
  fragment.set("pxlb_nonce", nonce.toLowerCase())
  if (options?.projectId && isStudioProjectId(options.projectId)) {
    fragment.set("project", options.projectId)
  }
  if (options?.remixFrom && isStudioRemixId(options.remixFrom)) {
    fragment.set("remix_from", options.remixFrom.toLowerCase())
  }
  if (options?.challengeSlug && isStudioContextSlug(options.challengeSlug.toLowerCase())) {
    fragment.set("challenge", options.challengeSlug.toLowerCase())
  }
  if (options?.groupSlug && isStudioContextSlug(options.groupSlug.toLowerCase())) {
    fragment.set("group", options.groupSlug.toLowerCase())
  }
  if (options?.canvasPreset && isCreationCategory(options.canvasPreset)) {
    fragment.set("canvas", options.canvasPreset)
  }
  const palette = sanitizeStudioPalette(options?.palette)
  if (palette.length > 0) {
    fragment.set("palette", palette.join(","))
  }
  if (options?.themeTag && isStudioThemeTag(options.themeTag.toLowerCase())) {
    fragment.set("theme", options.themeTag.toLowerCase())
  }
  const returnTo = sanitizeStudioReturnTo(options?.returnTo)
  if (returnTo) {
    fragment.set("return_to", returnTo)
  }
  const target = `${origin}/#${fragment.toString()}`
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="referrer" content="no-referrer"><title>PXLB</title></head><body><script>location.replace(${JSON.stringify(target)})</script></body></html>`
}

export type HandoffErrorCode =
  | "session_unavailable"
  | "handoff_not_configured"
  | "handoff_store_unavailable"

const ERROR_COPY: Record<
  HandoffErrorCode,
  { title: Record<Lang, string>; body: Record<Lang, string>; cta: Record<Lang, string> }
> = {
  session_unavailable: {
    title: {
      id: "Sesi belum siap untuk Studio",
      en: "Session unavailable for Studio",
    },
    body: {
      id: "Silakan masuk ulang ke akun PXLB Anda sebelum membuka PXLB Studio.",
      en: "Please sign in to your PXLB account again before launching PXLB Studio.",
    },
    cta: {
      id: "Masuk ke PXLB",
      en: "Sign in to PXLB",
    },
  },
  handoff_not_configured: {
    title: {
      id: "Koneksi Studio belum siap",
      en: "Studio handoff is not configured",
    },
    body: {
      id: "Jembatan autentikasi menuju PXLB Studio belum dikonfigurasi di server.",
      en: "The authentication bridge to PXLB Studio is not configured on the server yet.",
    },
    cta: {
      id: "Kembali ke PXLB",
      en: "Back to PXLB",
    },
  },
  handoff_store_unavailable: {
    title: {
      id: "Tidak dapat membuka Studio saat ini",
      en: "Unable to launch Studio right now",
    },
    body: {
      id: "Penyimpanan tiket handoff sementara tidak tersedia. Coba lagi sebentar lagi.",
      en: "The handoff ticket store is temporarily unavailable. Please try again shortly.",
    },
    cta: {
      id: "Kembali ke PXLB",
      en: "Back to PXLB",
    },
  },
}

function escapeHtmlAttr(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
}

export function handoffErrorDocument({
  lang,
  code,
  actionHref,
}: {
  lang: Lang
  code: HandoffErrorCode
  actionHref: string
}): string {
  const entry = ERROR_COPY[code]
  const safeHref = actionHref.startsWith("/") ? escapeHtmlAttr(actionHref) : "/"
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>${entry.title[lang]} — PXLB</title><style>body{margin:0;min-height:100dvh;display:grid;place-items:center;padding:24px;font-family:system-ui,-apple-system,sans-serif;background:#faf9f7;color:#15131c}main{max-width:420px;border:1px solid #e2dfd9;background:#fff;padding:24px}h1{margin:0 0 8px;font-size:18px;font-weight:600}p{margin:0 0 20px;font-size:14px;line-height:1.5;color:#5c5866}a{display:inline-flex;align-items:center;min-height:40px;padding:0 16px;background:#ff4f00;color:#fff;text-decoration:none;font-size:13px;font-weight:600;border-radius:2px}</style></head><body><main><h1>${entry.title[lang]}</h1><p>${entry.body[lang]}</p><a href="${safeHref}">${entry.cta[lang]}</a></main></body></html>`
}
