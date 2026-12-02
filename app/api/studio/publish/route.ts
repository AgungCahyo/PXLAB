import { NextResponse } from "next/server"
import { canSubmitToChallenge } from "@/lib/auth/permissions"
import { pixelSizeCategory, type ColorUsageEntry } from "@/lib/pixel"
import {
  CHALLENGE_ENTRIES_PER_USER_MAX,
  CHALLENGE_ENTRY_NOTE_MAX,
  GROUP_POST_BODY_MAX,
  pixelCoverUrl,
  pixelObjectPath,
  PIXEL_BUCKET,
} from "@/lib/site"
import { createBearerSupabase } from "@/lib/studio/bearer"
import { storeMissing } from "@/lib/studio/handoff-store"
import { canonicalSiteOrigin, isStudioOrigin, PRIVATE_RESPONSE_HEADERS } from "@/lib/studio/origins"
import {
  parsePublishAllowPngDownload,
  parsePublishColorUsage,
  parsePublishSlug,
  parsePublishUuid,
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

  const rawForkedFrom = form.get("forkedFrom")
  const forkedFromId = rawForkedFrom ? parsePublishUuid(rawForkedFrom) : null
  if (rawForkedFrom && !forkedFromId) {
    return NextResponse.json({ error: "invalid_input" }, { status: 400, headers })
  }

  const rawChallengeId = form.get("challengeId")
  const challengeIdParam = rawChallengeId ? parsePublishUuid(rawChallengeId) : null
  const rawChallengeSlug = form.get("challengeSlug")
  const challengeSlugParam = rawChallengeSlug ? parsePublishSlug(rawChallengeSlug) : null
  const challengeNote =
    typeof form.get("challengeNote") === "string"
      ? String(form.get("challengeNote")).trim().slice(0, CHALLENGE_ENTRY_NOTE_MAX) || null
      : null

  const rawGroupId = form.get("groupId")
  const groupIdParam = rawGroupId ? parsePublishUuid(rawGroupId) : null
  const rawGroupSlug = form.get("groupSlug")
  const groupSlugParam = rawGroupSlug ? parsePublishSlug(rawGroupSlug) : null
  const shareToGroup = form.get("shareToGroup") === "true" || form.has("groupPostBody")
  const groupPostBody =
    typeof form.get("groupPostBody") === "string" && String(form.get("groupPostBody")).trim().length > 0
      ? String(form.get("groupPostBody")).trim().slice(0, GROUP_POST_BODY_MAX)
      : title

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

  // Validate optional remix attribution target (must be published, unarchived, non-self creation)
  let verifiedForkedFrom: string | null = null
  if (forkedFromId) {
    const { data: sourceWork } = await supabase
      .from("creations")
      .select("id, user_id, status, archived_at")
      .eq("id", forkedFromId)
      .maybeSingle()
    if (
      sourceWork &&
      sourceWork.status === "published" &&
      !sourceWork.archived_at &&
      sourceWork.user_id !== user.id
    ) {
      verifiedForkedFrom = sourceWork.id as string
    }
  }

  const existing = await supabase
    .from("creations")
    .select("id, forked_from")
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
        ...(verifiedForkedFrom ? { forked_from: verifiedForkedFrom } : {}),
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
  if (verifiedForkedFrom && !existing.data?.forked_from) {
    updateFields.forked_from = verifiedForkedFrom
  }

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

  let challengeUrl: string | undefined
  if (challengeIdParam || challengeSlugParam) {
    let chQuery = supabase
      .from("challenges")
      .select("id, slug, status, starts_at, ends_at, group_id")
    chQuery = challengeIdParam
      ? chQuery.eq("id", challengeIdParam)
      : chQuery.eq("slug", challengeSlugParam!)
    const { data: ch } = await chQuery.maybeSingle()
    if (ch) {
      let isGroupMember = true
      if (ch.group_id) {
        const { data: mem } = await supabase
          .from("group_members")
          .select("role")
          .eq("group_id", ch.group_id)
          .eq("user_id", user.id)
          .maybeSingle()
        isGroupMember = Boolean(mem)
      }
      if (
        canSubmitToChallenge({
          sessionUserId: user.id,
          challengeStatus: ch.status as "draft" | "active" | "ended",
          startsAt: ch.starts_at as string,
          endsAt: ch.ends_at as string,
          groupId: (ch.group_id as string | null) ?? null,
          isGroupMember,
        })
      ) {
        const { count: ownCount } = await supabase
          .from("challenge_entries")
          .select("id", { count: "exact", head: true })
          .eq("challenge_id", ch.id)
          .eq("user_id", user.id)
        if ((ownCount ?? 0) < CHALLENGE_ENTRIES_PER_USER_MAX) {
          const { error: entryErr } = await supabase.from("challenge_entries").insert({
            challenge_id: ch.id,
            creation_id: creationId,
            user_id: user.id,
            note: challengeNote,
          })
          if (!entryErr || entryErr.code === "23505") {
            challengeUrl = new URL(`/challenges/${ch.slug as string}`, canonicalSiteOrigin()).toString()
          }
        }
      }
    }
  }

  let groupUrl: string | undefined
  if ((groupIdParam || groupSlugParam) && shareToGroup) {
    let gpQuery = supabase.from("groups").select("id, slug")
    gpQuery = groupIdParam ? gpQuery.eq("id", groupIdParam) : gpQuery.eq("slug", groupSlugParam!)
    const { data: gp } = await gpQuery.maybeSingle()
    if (gp) {
      const { data: mem } = await supabase
        .from("group_members")
        .select("role")
        .eq("group_id", gp.id)
        .eq("user_id", user.id)
        .maybeSingle()
      if (mem) {
        const { error: postErr } = await supabase.from("group_posts").insert({
          group_id: gp.id,
          user_id: user.id,
          creation_id: creationId,
          body: groupPostBody,
        })
        if (!postErr) {
          groupUrl = new URL(`/groups/${gp.slug as string}`, canonicalSiteOrigin()).toString()
        }
      }
    }
  }

  const page = new URL(`/creation/${creationId}`, canonicalSiteOrigin())
  return NextResponse.json(
    {
      id: creationId,
      url: page.toString(),
      ownerId: user.id,
      ...(challengeUrl ? { challengeUrl } : {}),
      ...(groupUrl ? { groupUrl } : {}),
    },
    { headers },
  )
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
