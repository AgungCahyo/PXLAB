/** Studio Next origins that may call Community and receive a logout return. */
const DEFAULT_STUDIO_ORIGINS = ["http://127.0.0.1:3000", "http://localhost:3000"]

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
  const source = configured && configured.length > 0 ? configured : DEFAULT_STUDIO_ORIGINS
  const origins: string[] = []
  for (const item of source) {
    const origin = parseStudioOrigin(item)
    if (origin && !origins.includes(origin)) origins.push(origin)
  }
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
