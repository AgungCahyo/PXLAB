import { NextResponse } from "next/server"
import { isHandoffNonce } from "@/lib/studio/bridge"
import { openStudioHandoff } from "@/lib/studio/handoff"
import { resolveSealedHandoff, storeMissing } from "@/lib/studio/handoff-store"
import { isStudioOrigin, PRIVATE_RESPONSE_HEADERS } from "@/lib/studio/origins"
import { createPublicSupabase } from "@/lib/supabase/public"

function cors(request: Request): HeadersInit {
  const origin = request.headers.get("origin")
  if (!isStudioOrigin(origin)) return { ...PRIVATE_RESPONSE_HEADERS, Vary: "Origin" }
  return {
    ...PRIVATE_RESPONSE_HEADERS,
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "content-type, authorization",
    Vary: "Origin",
  }
}

async function lookupDurable(nonce: string): Promise<{ sealed: string | null; durable: boolean }> {
  const supabase = createPublicSupabase()
  if (!supabase) return { sealed: null, durable: false }
  const { data, error } = await supabase.rpc("consume_studio_handoff", { p_nonce: nonce })
  if (error) return { sealed: null, durable: !storeMissing(error) }
  return { sealed: typeof data === "string" && data.length > 0 ? data : null, durable: true }
}

export function OPTIONS(request: Request) {
  return new NextResponse(null, { status: 204, headers: cors(request) })
}

/**
 * Exchanges a one-time handoff nonce for an access-token-only session and optional context.
 * Refresh tokens are intentionally withheld across origins so Supabase refresh-token rotation
 * cannot cause cross-app token reuse revocation.
 */
export async function POST(request: Request) {
  const headers = cors(request)
  if (!isStudioOrigin(request.headers.get("origin"))) {
    return NextResponse.json({ error: "origin" }, { status: 403, headers })
  }
  const body = (await request.json().catch(() => null)) as { nonce?: unknown } | null
  if (!body || typeof body.nonce !== "string" || !isHandoffNonce(body.nonce)) {
    return NextResponse.json({ error: "invalid_code" }, { status: 400, headers })
  }
  const sealed = resolveSealedHandoff(body.nonce, await lookupDurable(body.nonce))
  const payload = sealed ? await openStudioHandoff(sealed) : null
  if (!payload) return NextResponse.json({ error: "invalid_code" }, { status: 401, headers })
  return NextResponse.json(
    {
      user: payload.user,
      accessToken: payload.accessToken,
      expiresAt: payload.expiresAt,
      epoch: payload.epoch,
      context: payload.context ?? null,
      sessionMode: "access_token_only",
      reauthPath: "/api/studio/handoff",
    },
    { headers },
  )
}
