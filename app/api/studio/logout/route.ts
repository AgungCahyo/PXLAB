import { NextResponse } from "next/server"
import { clearAuthCookies, REMEMBER_COOKIE } from "@/lib/auth/session-cookie"
import { RECOVERY_COOKIE } from "@/lib/auth/recovery"
import { bumpStudioEpoch } from "@/lib/studio/epoch"
import { isStudioOrigin, PRIVATE_RESPONSE_HEADERS } from "@/lib/studio/origins"
import { createServerSupabase } from "@/lib/supabase/server"
import { cookies } from "next/headers"

export async function GET(request: Request) {
  const url = new URL(request.url)
  const supabase = await createServerSupabase()
  if (supabase) {
    await bumpStudioEpoch(supabase)
    await supabase.auth.signOut({ scope: "local" })
  }
  const cookieStore = await cookies()
  clearAuthCookies(cookieStore)
  cookieStore.delete(REMEMBER_COOKIE)
  cookieStore.delete(RECOVERY_COOKIE)

  const returnTo = url.searchParams.get("return_to")
  if (isStudioOrigin(returnTo)) {
    const destination = new URL(returnTo)
    destination.searchParams.set("pxlb_logged_out", "1")
    return NextResponse.redirect(destination, { headers: PRIVATE_RESPONSE_HEADERS })
  }
  return NextResponse.redirect(new URL("/", url.origin), { headers: PRIVATE_RESPONSE_HEADERS })
}
