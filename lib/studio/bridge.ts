import { parseStudioOrigin } from "@/lib/studio/origins"

const NONCE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export function isHandoffNonce(value: string): boolean {
  return NONCE.test(value)
}

/**
 * HTML bridge. The Studio URL fragment carries the nonce only.
 * The sealed session, access token, and refresh token stay on the server.
 */
export function handoffDocument(studioOrigin: string, nonce: string): string | null {
  const origin = parseStudioOrigin(studioOrigin)
  if (!origin || !isHandoffNonce(nonce)) return null
  const target = `${origin}/#pxlb_nonce=${nonce.toLowerCase()}`
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="referrer" content="no-referrer"><title>PXLB</title></head><body><script>location.replace(${JSON.stringify(target)})</script></body></html>`
}
