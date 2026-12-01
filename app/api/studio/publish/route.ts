import { NextResponse } from "next/server"
import { pixelSizeCategory, type ColorUsageEntry } from "@/lib/pixel"
import { pixelCoverUrl, pixelObjectPath, PIXEL_BUCKET } from "@/lib/site"
import { createBearerSupabase } from "@/lib/studio/bearer"
import { storeMissing } from "@/lib/studio/handoff-store"
import { canonicalSiteOrigin, isStudioOrigin, PRIVATE_RESPONSE_HEADERS } from "@/lib/studio/origins"
import {
  parsePublishAllowPngDownload,
  parsePublishColorUsage,
  pngSize,
  publishCaption,
  publishEpochAllowed,
  publishTitle,
  studioArtworkContent,
  studioSourcePath,
} from "@/lib/studio/publish"
import { creationTagsSchema } from "@/lib/validations/creation"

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
  const user = auth.user
  if (authError || !user) return NextResponse.json({ error: "not_authenticated" }, { status: 401, headers })

  const form = await request.formData().catch(() => null)
  if (!form) return NextResponse.json({ error: "invalid_input" }, { status: 400, headers })
  const title = publishTitle(String(form.get("title") ?? ""))
  const caption = publishCaption(String(form.get("caption") ?? ""))
  const projectId = String(form.get("projectId") ?? "")
  const sourcePath = studioSourcePath(projectId)
  const file = form.get("cover")
  if (!title || caption === null || !sourcePath || !(file instanceof File)) {
    return NextResponse.json({ error: "invalid_input" }, { status: 400, headers })
  }

  let tags: string[] | undefined
  if (form.has("tags")) {
    const parsedTags = creationTagsSchema.safeParse(form.get("tags"))
    if (!parsedTags.success) {
      return NextResponse.json({ error: "invalid_input" }, { status: 400, headers })
    }
    tags = parsedTags.data
  }

  let colorUsage: ColorUsageEntry[] | undefined
  if (form.has("colorUsage")) {
    const rawUsage = form.get("colorUsage")
    if (typeof rawUsage === "string" && rawUsage.trim().length > 0) {
      const parsedUsage = parsePublishColorUsage(rawUsage)
      if (!parsedUsage) {
        return NextResponse.json({ error: "invalid_input" }, { status: 400, headers })
      }
      colorUsage = parsedUsage
    }
  }

  let allowPngDownload: boolean | undefined
  if (form.has("allowPngDownload")) {
    const parsedAllow = parsePublishAllowPngDownload(form.get("allowPngDownload"))
    if (parsedAllow === null) {
      return NextResponse.json({ error: "invalid_input" }, { status: 400, headers })
    }
    allowPngDownload = parsedAllow
  }

  const bytes = new Uint8Array(await file.arrayBuffer())
  const size = pngSize(bytes)
  if (!size) return NextResponse.json({ error: "invalid_cover" }, { status: 400, headers })
  const content = studioArtworkContent(projectId, size.width, size.height)
  if (!content) return NextResponse.json({ error: "invalid_input" }, { status: 400, headers })

  const epochRow = await supabase
    .from("studio_session_epoch")
    .select("epoch")
    .eq("user_id", user.id)
    .maybeSingle()
  if (epochRow.error && !storeMissing(epochRow.error)) {
    return NextResponse.json({ error: "session_revoked" }, { status: 401, headers })
  }
  if (!epochRow.error) {
    const presented = Number(form.get("epoch") ?? 0)
    if (!publishEpochAllowed(Number(epochRow.data?.epoch ?? 0), presented)) {
      return NextResponse.json({ error: "session_revoked" }, { status: 401, headers })
    }
  }

  const existing = await supabase
    .from("creations")
    .select("id")
    .eq("user_id", user.id)
    .eq("type", "pixel")
    .filter("content->>source_path", "eq", sourcePath)
    .maybeSingle()
  if (existing.error) return NextResponse.json({ error: "invalid_input" }, { status: 400, headers })

  let createdNow = false
  let creationId = existing.data?.id as string | undefined
  if (!creationId) {
    const inserted = await supabase
      .from("creations")
      .insert({
        user_id: user.id,
        title,
        type: "pixel",
        category: pixelSizeCategory(size.width, size.height),
        content,
        status: "draft",
      })
      .select("id")
      .single()
    if (inserted.error?.code === "23505") {
      const again = await supabase
        .from("creations")
        .select("id")
        .eq("user_id", user.id)
        .eq("type", "pixel")
        .filter("content->>source_path", "eq", sourcePath)
        .maybeSingle()
      creationId = again.data?.id as string | undefined
    } else if (inserted.error || !inserted.data) {
      return NextResponse.json({ error: "invalid_input" }, { status: 400, headers })
    } else {
      creationId = inserted.data.id as string
      createdNow = true
    }
  }
  if (!creationId) return NextResponse.json({ error: "invalid_input" }, { status: 400, headers })

  const pendingPath = `${user.id}/${creationId}/cover.pending.png`
  const coverPath = pixelObjectPath(user.id, creationId, "cover.png")
  const pending = await supabase.storage.from(PIXEL_BUCKET).upload(pendingPath, bytes, {
    upsert: true,
    contentType: "image/png",
  })
  if (pending.error) {
    if (createdNow) await discardDraft(supabase, user.id, creationId, pendingPath, coverPath)
    return NextResponse.json({ error: "cover_failed" }, { status: 400, headers })
  }

  const publishedAt = new Date().toISOString()
  const updateFields: Record<string, unknown> = {
    title,
    caption: caption || null,
    category: pixelSizeCategory(size.width, size.height),
    content,
    cover_url: `${pixelCoverUrl(creationId)}?v=${Date.now()}`,
    status: "published",
    published_at: publishedAt,
  }
  if (tags !== undefined) updateFields.tags = tags
  if (colorUsage !== undefined) updateFields.color_usage = colorUsage
  if (allowPngDownload !== undefined) updateFields.allow_png_download = allowPngDownload

  const updated = await supabase
    .from("creations")
    .update(updateFields)
    .eq("id", creationId)
    .eq("user_id", user.id)
    .select("id")
    .maybeSingle()
  if (updated.error || !updated.data) {
    await supabase.storage.from(PIXEL_BUCKET).remove([pendingPath])
    if (createdNow) await discardDraft(supabase, user.id, creationId, pendingPath, coverPath)
    return NextResponse.json({ error: "invalid_input" }, { status: 400, headers })
  }

  const cover = await supabase.storage.from(PIXEL_BUCKET).upload(coverPath, bytes, {
    upsert: true,
    contentType: "image/png",
  })
  await supabase.storage.from(PIXEL_BUCKET).remove([pendingPath])
  if (cover.error) {
    if (createdNow) await discardDraft(supabase, user.id, creationId, pendingPath, coverPath)
    return NextResponse.json({ error: "cover_failed" }, { status: 400, headers })
  }

  const page = new URL(`/creation/${creationId}`, canonicalSiteOrigin())
  return NextResponse.json({ id: creationId, url: page.toString(), ownerId: user.id }, { headers })
}

async function discardDraft(
  supabase: NonNullable<ReturnType<typeof createBearerSupabase>>,
  userId: string,
  creationId: string,
  pendingPath: string,
  coverPath: string,
) {
  await supabase.storage.from(PIXEL_BUCKET).remove([pendingPath, coverPath])
  await supabase.from("creations").delete().eq("id", creationId).eq("user_id", userId)
}
