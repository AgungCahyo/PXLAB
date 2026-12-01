import { SITE_URL } from "@/lib/site"

/** Studio Next origins that may call Community and receive a logout return. */
const DEVELOPMENT_STUDIO_ORIGINS = ["http://127.0.0.1:3000", "http://localhost:3000"]
export const PRODUCTION_STUDIO_ORIGIN = "https://studio.pxlb.fun"

export function isLocalOrigin(value: string): boolean {
  const origin = parseStudioOrigin(value)
  if (!origin) return false
  const host = new URL(origin).hostname
  return host === "localhost" || host === "127.0.0.1" || host === "::1"
}

export function canonicalSiteOrigin(): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/$/, "") ?? ""
  if (process.env.NODE_ENV === "production") {
    if (configured && !isLocalOrigin(configured)) return configured
    return SITE_URL
  }
  return configured || SITE_URL
}

/** Origin only: http(s), no userinfo, no path, no query, no hash. */
export function parseStudioOrigin(value: string): string | null {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return null
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null
  if (url.username || url.password) return null
  if (url.pathname !== "/" && url.pathname !== "") return null
  if (url.search || url.hash) return null
  return url.origin
}

export function studioOrigins(): readonly string[] {
  const configured = process.env.STUDIO_ORIGINS?.split(",").map((item) => item.trim()).filter(Boolean)
  const production = process.env.NODE_ENV === "production"
  const fallback = production ? [PRODUCTION_STUDIO_ORIGIN] : DEVELOPMENT_STUDIO_ORIGINS
  const source = configured && configured.length > 0 ? configured : fallback
  const origins: string[] = []
  for (const item of source) {
    const origin = parseStudioOrigin(item)
    if (!origin || origins.includes(origin)) continue
    if (production && isLocalOrigin(origin)) continue
    origins.push(origin)
  }
  if (production && origins.length === 0) return [PRODUCTION_STUDIO_ORIGIN]
  return origins
}

export function isStudioOrigin(value: string | null): value is string {
  if (!value) return false
  const origin = parseStudioOrigin(value)
  return origin !== null && studioOrigins().includes(origin)
}

export function handoffSecret(): string | null {
  const configured = process.env.STUDIO_HANDOFF_SECRET?.trim()
  if (configured && configured.length >= 32) return configured
  if (process.env.NODE_ENV === "development") return "pxlb-dev-handoff-secret-not-for-production"
  return null
}

export const PRIVATE_RESPONSE_HEADERS = {
  "Cache-Control": "no-store",
  Pragma: "no-cache",
  "Referrer-Policy": "no-referrer",
} as const
