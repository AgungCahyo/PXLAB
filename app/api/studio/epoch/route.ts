import { NextResponse } from "next/server"
import { createBearerSupabase } from "@/lib/studio/bearer"
import { storeMissing } from "@/lib/studio/handoff-store"
import { isStudioOrigin, PRIVATE_RESPONSE_HEADERS } from "@/lib/studio/origins"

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

export function OPTIONS(request: Request) {
  return new NextResponse(null, { status: 204, headers: cors(request) })
}

export async function POST(request: Request) {
  const headers = cors(request)
  if (!isStudioOrigin(request.headers.get("origin"))) {
    return NextResponse.json({ error: "origin" }, { status: 403, headers })
  }
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim() ?? ""
  const supabase = createBearerSupabase(token)
  if (!supabase) return NextResponse.json({ error: "not_configured" }, { status: 503, headers })
  const { data: auth, error: authError } = await supabase.auth.getUser(token)
  if (authError || !auth.user) return NextResponse.json({ error: "not_authenticated" }, { status: 401, headers })
  const epochRow = await supabase
    .from("studio_session_epoch")
    .select("epoch")
    .eq("user_id", auth.user.id)
    .maybeSingle()
  if (epochRow.error && storeMissing(epochRow.error)) {
    return NextResponse.json({ epoch: 0, enforced: false }, { headers })
  }
  if (epochRow.error) return NextResponse.json({ error: "session_revoked" }, { status: 401, headers })
  return NextResponse.json({ epoch: Number(epochRow.data?.epoch ?? 0), enforced: true }, { headers })
}
