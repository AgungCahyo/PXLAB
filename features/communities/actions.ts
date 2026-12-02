"use server"

import { revalidatePath } from "next/cache"
import {
  canEditGroupDetails,
  canEditGroupPost,
  canInviteToGroup,
  canManageChallenge,
  canManageGroup,
  canManageGroupMemberRole,
  canRemoveGroupMember,
  canSubmitToChallenge,
} from "@/lib/auth/permissions"
import { takeRateLimit } from "@/lib/auth/rate-limit"
import { getCurrentProfile, getSessionUserId } from "@/lib/auth/session"
import { href } from "@/lib/i18n"
import {
  CHALLENGE_CREATE_PER_DAY,
  CHALLENGE_ENTRIES_PER_USER_MAX,
  GROUP_CREATE_PER_DAY,
  GROUP_POST_PER_HOUR,
  GROUP_SLUG_MAX,
} from "@/lib/site"
import { createServerSupabase } from "@/lib/supabase/server"
import {
  challengeEntryIdSchema,
  challengeIdSchema,
  createChallengeSchema,
  createGroupSchema,
  groupIdSchema,
  groupInviteIdSchema,
  groupPostIdSchema,
  groupPostSchema,
  inviteGroupMemberSchema,
  parsePaletteConstraint,
  removeGroupMemberSchema,
  respondGroupInviteSchema,
  slugifyCommunityName,
  submitChallengeEntrySchema,
  updateChallengeSchema,
  updateGroupMemberRoleSchema,
  updateGroupPostSchema,
  updateGroupSchema,
} from "@/lib/validations/communities"
import {
  GROUP_POSTS_PAGE_SIZE,
  listGroupPostsPage,
  type GroupPostItem,
} from "@/features/communities/queries"

export type CommunityModuleActionState =
  | {
      ok: true
      slug?: string
      joined?: boolean
      deleted?: boolean
      postId?: string
      entryId?: string
      inviteId?: string
      decision?: "accepted" | "declined"
      status?: "active" | "ended"
      updatedAt?: string
      targetUserId?: string
      role?: "member" | "moderator"
    }
  | {
      error:
        | "invalid_input"
        | "forbidden"
        | "not_found"
        | "slug_taken"
        | "rate_limited"
        | "group_member_required"
        | "max_entries_reached"
        | "user_not_found"
        | "already_member"
        | "invite_pending"
        | "migration_required"
        | "unavailable"
    }
  | null

function isMigrationMissing(code: string | undefined, message: string | undefined): boolean {
  if (!code && !message) return false
  return (
    code === "42P01" ||
    code === "42703" ||
    code === "PGRST205" ||
    Boolean(message && /groups|group_members|group_posts|group_invites|challenges|challenge_entries/.test(message))
  )
}

function isRpcMissing(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false
  return (
    error.code === "PGRST202" ||
    error.code === "42883" ||
    /could not find the function|schema cache|undefined function/i.test(error.message ?? "")
  )
}

function revalidateGroupRoutes(slug?: string | null) {
  const paths = ["/groups", ...(slug ? [`/groups/${slug}`] : [])]
  for (const locale of ["id", "en"] as const) {
    for (const path of paths) revalidatePath(href(locale, path))
  }
}

function revalidateChallengeRoutes(slug?: string | null, groupSlug?: string | null, creationId?: string | null) {
  const paths = [
    "/challenges",
    "/challenge",
    ...(slug ? [`/challenges/${slug}`] : []),
    ...(groupSlug ? [`/groups/${groupSlug}`] : []),
    ...(creationId ? [`/creation/${creationId}`] : []),
  ]
  for (const locale of ["id", "en"] as const) {
    for (const path of paths) revalidatePath(href(locale, path))
  }
}

export async function createGroupAction(
  _state: CommunityModuleActionState,
  formData: FormData,
): Promise<CommunityModuleActionState> {
  const profile = await getCurrentProfile()
  if (!profile) return { error: "forbidden" }

  const rawName = String(formData.get("name") ?? "")
  const rawSlug = String(formData.get("slug") ?? "").trim()
  const generatedSlug =
    rawSlug ||
    slugifyCommunityName(rawName, GROUP_SLUG_MAX - 5) +
      `-${Math.random().toString(36).slice(2, 6)}`

  const parsed = createGroupSchema.safeParse({
    name: rawName,
    slug: generatedSlug,
    description: String(formData.get("description") ?? ""),
    rules: String(formData.get("rules") ?? ""),
    focusCategory: formData.get("focusCategory") ? String(formData.get("focusCategory")) : null,
    accentColor: String(formData.get("accentColor") ?? "#ff4f00"),
    visibility: String(formData.get("visibility") ?? "public"),
  })

  if (!parsed.success || !parsed.data.slug) return { error: "invalid_input" }

  if (!takeRateLimit(`group_create:${profile.id}`, GROUP_CREATE_PER_DAY)) {
    return { error: "rate_limited" }
  }

  const supabase = await createServerSupabase()
  if (!supabase) return { error: "unavailable" }

  const { data, error } = await supabase
    .from("groups")
    .insert({
      name: parsed.data.name,
      slug: parsed.data.slug,
      description: parsed.data.description,
      rules: parsed.data.rules,
      focus_category: parsed.data.focusCategory,
      accent_color: parsed.data.accentColor,
      visibility: parsed.data.visibility,
      owner_id: profile.id,
    })
    .select("slug")
    .single()

  if (error) {
    if (error.code === "23505") return { error: "slug_taken" }
    if (isMigrationMissing(error.code, error.message)) return { error: "migration_required" }
    return { error: "unavailable" }
  }

  revalidateGroupRoutes(data.slug as string)
  return { ok: true, slug: data.slug as string }
}

export async function updateGroupAction(
  _state: CommunityModuleActionState,
  formData: FormData,
): Promise<CommunityModuleActionState> {
  const profile = await getCurrentProfile()
  if (!profile) return { error: "forbidden" }

  const parsed = updateGroupSchema.safeParse({
    groupId: String(formData.get("groupId") ?? ""),
    name: String(formData.get("name") ?? ""),
    description: String(formData.get("description") ?? ""),
    rules: String(formData.get("rules") ?? ""),
    focusCategory: formData.get("focusCategory") ? String(formData.get("focusCategory")) : null,
    accentColor: String(formData.get("accentColor") ?? "#ff4f00"),
    visibility: String(formData.get("visibility") ?? "public"),
  })
  if (!parsed.success) return { error: "invalid_input" }

  const supabase = await createServerSupabase()
  if (!supabase) return { error: "unavailable" }

  const { data: existing, error: lookupError } = await supabase
    .from("groups")
    .select("id, slug, owner_id")
    .eq("id", parsed.data.groupId)
    .maybeSingle()

  if (lookupError) {
    return isMigrationMissing(lookupError.code, lookupError.message)
      ? { error: "migration_required" }
      : { error: "unavailable" }
  }
  if (!existing) return { error: "not_found" }
  if (!canEditGroupDetails(profile.id, existing.owner_id as string)) {
    return { error: "forbidden" }
  }

  const { error } = await supabase
    .from("groups")
    .update({
      name: parsed.data.name,
      description: parsed.data.description,
      rules: parsed.data.rules,
      focus_category: parsed.data.focusCategory,
      accent_color: parsed.data.accentColor,
      visibility: parsed.data.visibility,
    })
    .eq("id", parsed.data.groupId)
    .eq("owner_id", profile.id)

  if (error) {
    return isMigrationMissing(error.code, error.message)
      ? { error: "migration_required" }
      : { error: "unavailable" }
  }

  revalidateGroupRoutes(existing.slug as string)
  return { ok: true, slug: existing.slug as string }
}

export async function deleteGroupAction(
  _state: CommunityModuleActionState,
  formData: FormData,
): Promise<CommunityModuleActionState> {
  const profile = await getCurrentProfile()
  if (!profile) return { error: "forbidden" }

  const parsedId = groupIdSchema.safeParse(String(formData.get("groupId") ?? ""))
  if (!parsedId.success) return { error: "invalid_input" }

  const supabase = await createServerSupabase()
  if (!supabase) return { error: "unavailable" }

  const { data: existing, error: lookupError } = await supabase
    .from("groups")
    .select("id, slug, owner_id")
    .eq("id", parsedId.data)
    .maybeSingle()

  if (lookupError) {
    return isMigrationMissing(lookupError.code, lookupError.message)
      ? { error: "migration_required" }
      : { error: "unavailable" }
  }
  if (!existing) return { error: "not_found" }
  if (!canEditGroupDetails(profile.id, existing.owner_id as string)) {
    return { error: "forbidden" }
  }

  const { error } = await supabase
    .from("groups")
    .delete()
    .eq("id", parsedId.data)
    .eq("owner_id", profile.id)

  if (error) {
    return isMigrationMissing(error.code, error.message)
      ? { error: "migration_required" }
      : { error: "unavailable" }
  }

  revalidateGroupRoutes(existing.slug as string)
  return { ok: true, deleted: true }
}

export async function joinGroupAction(
  _state: CommunityModuleActionState,
  formData: FormData,
): Promise<CommunityModuleActionState> {
  const profile = await getCurrentProfile()
  if (!profile) return { error: "forbidden" }

  const parsedId = groupIdSchema.safeParse(String(formData.get("groupId") ?? ""))
  if (!parsedId.success) return { error: "invalid_input" }

  const supabase = await createServerSupabase()
  if (!supabase) return { error: "unavailable" }

  const { data: group, error: lookupError } = await supabase
    .from("groups")
    .select("id, slug, visibility")
    .eq("id", parsedId.data)
    .maybeSingle()

  if (lookupError) {
    return isMigrationMissing(lookupError.code, lookupError.message)
      ? { error: "migration_required" }
      : { error: "unavailable" }
  }
  if (!group) return { error: "not_found" }
  if (group.visibility !== "public") return { error: "forbidden" }

  const { error } = await supabase
    .from("group_members")
    .upsert(
      { group_id: group.id, user_id: profile.id, role: "member" },
      { onConflict: "group_id,user_id", ignoreDuplicates: true },
    )

  if (error) return { error: "unavailable" }

  revalidateGroupRoutes(group.slug as string)
  return { ok: true, joined: true, slug: group.slug as string }
}

export async function leaveGroupAction(
  _state: CommunityModuleActionState,
  formData: FormData,
): Promise<CommunityModuleActionState> {
  const profile = await getCurrentProfile()
  if (!profile) return { error: "forbidden" }

  const parsedId = groupIdSchema.safeParse(String(formData.get("groupId") ?? ""))
  if (!parsedId.success) return { error: "invalid_input" }

  const supabase = await createServerSupabase()
  if (!supabase) return { error: "unavailable" }

  const [{ data: group }, { data: membership }] = await Promise.all([
    supabase.from("groups").select("slug, owner_id").eq("id", parsedId.data).maybeSingle(),
    supabase
      .from("group_members")
      .select("role")
      .eq("group_id", parsedId.data)
      .eq("user_id", profile.id)
      .maybeSingle(),
  ])

  if (!group || !membership) return { error: "not_found" }
  if (group.owner_id === profile.id || membership.role === "owner") {
    return { error: "forbidden" }
  }

  const { error } = await supabase
    .from("group_members")
    .delete()
    .eq("group_id", parsedId.data)
    .eq("user_id", profile.id)

  if (error) return { error: "unavailable" }

  revalidateGroupRoutes(group.slug as string)
  return { ok: true, joined: false, slug: group.slug as string }
}

export async function createGroupPostAction(
  _state: CommunityModuleActionState,
  formData: FormData,
): Promise<CommunityModuleActionState> {
  const profile = await getCurrentProfile()
  if (!profile) return { error: "forbidden" }

  const parsed = groupPostSchema.safeParse({
    groupId: String(formData.get("groupId") ?? ""),
    body: String(formData.get("body") ?? ""),
    creationId: formData.get("creationId") ? String(formData.get("creationId")) : null,
  })
  if (!parsed.success) return { error: "invalid_input" }

  if (!takeRateLimit(`group_post:${profile.id}`, GROUP_POST_PER_HOUR)) {
    return { error: "rate_limited" }
  }

  const supabase = await createServerSupabase()
  if (!supabase) return { error: "unavailable" }

  const [{ data: group }, { data: membership }] = await Promise.all([
    supabase.from("groups").select("slug").eq("id", parsed.data.groupId).maybeSingle(),
    supabase
      .from("group_members")
      .select("role")
      .eq("group_id", parsed.data.groupId)
      .eq("user_id", profile.id)
      .maybeSingle(),
  ])

  if (!group) return { error: "not_found" }
  if (!membership) return { error: "group_member_required" }

  if (parsed.data.creationId) {
    const { data: creation } = await supabase
      .from("creations")
      .select("id, user_id, status, archived_at")
      .eq("id", parsed.data.creationId)
      .maybeSingle()

    if (
      !creation ||
      creation.user_id !== profile.id ||
      creation.status !== "published" ||
      creation.archived_at
    ) {
      return { error: "forbidden" }
    }
  }

  const { data: post, error } = await supabase
    .from("group_posts")
    .insert({
      group_id: parsed.data.groupId,
      user_id: profile.id,
      body: parsed.data.body,
      creation_id: parsed.data.creationId,
    })
    .select("id")
    .single()

  if (error) {
    return isMigrationMissing(error.code, error.message)
      ? { error: "migration_required" }
      : { error: "unavailable" }
  }

  revalidateGroupRoutes(group.slug as string)
  if (parsed.data.creationId) {
    for (const locale of ["id", "en"] as const) {
      revalidatePath(href(locale, `/creation/${parsed.data.creationId}`))
    }
  }
  return { ok: true, postId: post.id as string }
}

export async function deleteGroupPostAction(
  _state: CommunityModuleActionState,
  formData: FormData,
): Promise<CommunityModuleActionState> {
  const profile = await getCurrentProfile()
  if (!profile) return { error: "forbidden" }

  const parsedPostId = groupPostIdSchema.safeParse(String(formData.get("postId") ?? ""))
  if (!parsedPostId.success) return { error: "invalid_input" }

  const supabase = await createServerSupabase()
  if (!supabase) return { error: "unavailable" }

  const { data: post } = await supabase
    .from("group_posts")
    .select("id, group_id, user_id, creation_id")
    .eq("id", parsedPostId.data)
    .maybeSingle()
  if (!post) return { error: "not_found" }

  const [{ data: group }, { data: membership }] = await Promise.all([
    supabase.from("groups").select("slug, owner_id").eq("id", post.group_id).maybeSingle(),
    supabase
      .from("group_members")
      .select("role")
      .eq("group_id", post.group_id)
      .eq("user_id", profile.id)
      .maybeSingle(),
  ])
  if (!group) return { error: "not_found" }

  const isAuthor = post.user_id === profile.id
  const isManager = canManageGroup({
    sessionUserId: profile.id,
    ownerId: group.owner_id as string,
    memberRole: (membership?.role as "owner" | "moderator" | "member" | undefined) ?? null,
  })
  if (!isAuthor && !isManager) return { error: "forbidden" }

  const { error } = await supabase.from("group_posts").delete().eq("id", parsedPostId.data)
  if (error) {
    return isMigrationMissing(error.code, error.message)
      ? { error: "migration_required" }
      : { error: "unavailable" }
  }

  revalidateGroupRoutes(group.slug as string)
  return { ok: true, deleted: true }
}

export async function updateGroupPostAction(
  _state: CommunityModuleActionState,
  formData: FormData,
): Promise<CommunityModuleActionState> {
  const profile = await getCurrentProfile()
  if (!profile) return { error: "forbidden" }

  const parsed = updateGroupPostSchema.safeParse({
    postId: String(formData.get("postId") ?? ""),
    body: String(formData.get("body") ?? ""),
  })
  if (!parsed.success) return { error: "invalid_input" }

  const supabase = await createServerSupabase()
  if (!supabase) return { error: "unavailable" }

  const { data: post } = await supabase
    .from("group_posts")
    .select("id, group_id, user_id")
    .eq("id", parsed.data.postId)
    .maybeSingle()
  if (!post) return { error: "not_found" }

  const [{ data: group }, { data: membership }] = await Promise.all([
    supabase.from("groups").select("slug").eq("id", post.group_id).maybeSingle(),
    supabase
      .from("group_members")
      .select("role")
      .eq("group_id", post.group_id)
      .eq("user_id", profile.id)
      .maybeSingle(),
  ])
  if (!group) return { error: "not_found" }

  if (
    !canEditGroupPost({
      sessionUserId: profile.id,
      authorId: post.user_id as string,
      isMember: Boolean(membership),
    })
  ) {
    return { error: "forbidden" }
  }

  const updatedAt = new Date().toISOString()
  const { error } = await supabase
    .from("group_posts")
    .update({ body: parsed.data.body, updated_at: updatedAt })
    .eq("id", parsed.data.postId)
    .eq("user_id", profile.id)

  if (error) {
    return isMigrationMissing(error.code, error.message)
      ? { error: "migration_required" }
      : { error: "unavailable" }
  }

  revalidateGroupRoutes(group.slug as string)
  return { ok: true, postId: parsed.data.postId, updatedAt }
}

export async function loadMoreGroupPostsAction(
  groupId: string,
  offset: number,
): Promise<{ posts: GroupPostItem[]; hasMore: boolean }> {
  const parsedId = groupIdSchema.safeParse(groupId)
  if (!parsedId.success || !Number.isFinite(offset) || offset < 0) {
    return { posts: [], hasMore: false }
  }
  const viewerId = await getSessionUserId()
  return listGroupPostsPage({
    groupId: parsedId.data,
    offset: Math.floor(offset),
    limit: GROUP_POSTS_PAGE_SIZE,
    viewerId,
  })
}

export async function inviteGroupMemberAction(
  _state: CommunityModuleActionState,
  formData: FormData,
): Promise<CommunityModuleActionState> {
  const profile = await getCurrentProfile()
  if (!profile) return { error: "forbidden" }

  const parsed = inviteGroupMemberSchema.safeParse({
    groupId: String(formData.get("groupId") ?? ""),
    username: String(formData.get("username") ?? ""),
  })
  if (!parsed.success) return { error: "invalid_input" }

  const supabase = await createServerSupabase()
  if (!supabase) return { error: "unavailable" }

  const [{ data: group }, { data: membership }, { data: targetUser }] = await Promise.all([
    supabase.from("groups").select("id, slug, owner_id").eq("id", parsed.data.groupId).maybeSingle(),
    supabase
      .from("group_members")
      .select("role")
      .eq("group_id", parsed.data.groupId)
      .eq("user_id", profile.id)
      .maybeSingle(),
    supabase
      .from("profiles")
      .select("id, username")
      .ilike("username", parsed.data.username)
      .maybeSingle(),
  ])

  if (!group) return { error: "not_found" }
  if (
    !canInviteToGroup({
      sessionUserId: profile.id,
      ownerId: group.owner_id as string,
      memberRole: (membership?.role as "owner" | "moderator" | "member" | undefined) ?? null,
    })
  ) {
    return { error: "forbidden" }
  }
  if (!targetUser) return { error: "user_not_found" }
  if (targetUser.id === profile.id) return { error: "invalid_input" }

  const { data: existingMember } = await supabase
    .from("group_members")
    .select("user_id")
    .eq("group_id", parsed.data.groupId)
    .eq("user_id", targetUser.id)
    .maybeSingle()

  if (existingMember) return { error: "already_member" }

  const { data: invite, error } = await supabase
    .from("group_invites")
    .insert({
      group_id: parsed.data.groupId,
      invited_user_id: targetUser.id,
      inviter_id: profile.id,
    })
    .select("id")
    .single()

  if (error) {
    if (error.code === "23505") return { error: "invite_pending" }
    if (isMigrationMissing(error.code, error.message)) return { error: "migration_required" }
    return { error: "unavailable" }
  }

  revalidateGroupRoutes(group.slug as string)
  return { ok: true, inviteId: invite.id as string }
}

export async function respondGroupInviteAction(
  _state: CommunityModuleActionState,
  formData: FormData,
): Promise<CommunityModuleActionState> {
  const profile = await getCurrentProfile()
  if (!profile) return { error: "forbidden" }

  const parsed = respondGroupInviteSchema.safeParse({
    inviteId: String(formData.get("inviteId") ?? ""),
    decision: String(formData.get("decision") ?? ""),
  })
  if (!parsed.success) return { error: "invalid_input" }

  const supabase = await createServerSupabase()
  if (!supabase) return { error: "unavailable" }

  const { data, error } = await supabase.rpc("respond_group_invite", {
    p_invite_id: parsed.data.inviteId,
    p_decision: parsed.data.decision,
  })

  if (!error && data && typeof data === "object") {
    const res = data as { error?: string; slug?: string }
    if (res.error === "not_found") return { error: "not_found" }
    if (res.error === "forbidden" || res.error === "not_authenticated") return { error: "forbidden" }
    if (res.error) return { error: "invalid_input" }
    revalidateGroupRoutes(res.slug ?? null)
    return {
      ok: true,
      inviteId: parsed.data.inviteId,
      decision: parsed.data.decision,
      slug: res.slug,
      joined: parsed.data.decision === "accepted",
    }
  }

  if (error && !isRpcMissing(error)) {
    return isMigrationMissing(error.code, error.message)
      ? { error: "migration_required" }
      : { error: "unavailable" }
  }

  return { error: "migration_required" }
}

export async function revokeGroupInviteAction(
  _state: CommunityModuleActionState,
  formData: FormData,
): Promise<CommunityModuleActionState> {
  const profile = await getCurrentProfile()
  if (!profile) return { error: "forbidden" }

  const parsedId = groupInviteIdSchema.safeParse(String(formData.get("inviteId") ?? ""))
  if (!parsedId.success) return { error: "invalid_input" }

  const supabase = await createServerSupabase()
  if (!supabase) return { error: "unavailable" }

  const { data: invite } = await supabase
    .from("group_invites")
    .select("id, group_id, status")
    .eq("id", parsedId.data)
    .maybeSingle()

  if (!invite) return { error: "not_found" }

  const [{ data: group }, { data: membership }] = await Promise.all([
    supabase.from("groups").select("slug, owner_id").eq("id", invite.group_id).maybeSingle(),
    supabase
      .from("group_members")
      .select("role")
      .eq("group_id", invite.group_id)
      .eq("user_id", profile.id)
      .maybeSingle(),
  ])
  if (!group) return { error: "not_found" }

  if (
    !canInviteToGroup({
      sessionUserId: profile.id,
      ownerId: group.owner_id as string,
      memberRole: (membership?.role as "owner" | "moderator" | "member" | undefined) ?? null,
    })
  ) {
    return { error: "forbidden" }
  }

  const { error } = await supabase
    .from("group_invites")
    .update({ status: "revoked", responded_at: new Date().toISOString() })
    .eq("id", parsedId.data)
    .eq("status", "pending")

  if (error) {
    return isMigrationMissing(error.code, error.message)
      ? { error: "migration_required" }
      : { error: "unavailable" }
  }

  revalidateGroupRoutes(group.slug as string)
  return { ok: true, deleted: true, inviteId: parsedId.data }
}

export async function updateGroupMemberRoleAction(
  _state: CommunityModuleActionState,
  formData: FormData,
): Promise<CommunityModuleActionState> {
  const profile = await getCurrentProfile()
  if (!profile) return { error: "forbidden" }

  const parsed = updateGroupMemberRoleSchema.safeParse({
    groupId: String(formData.get("groupId") ?? ""),
    targetUserId: String(formData.get("targetUserId") ?? ""),
    role: String(formData.get("role") ?? ""),
  })
  if (!parsed.success) return { error: "invalid_input" }

  const supabase = await createServerSupabase()
  if (!supabase) return { error: "unavailable" }

  const { data: group } = await supabase
    .from("groups")
    .select("id, slug, owner_id")
    .eq("id", parsed.data.groupId)
    .maybeSingle()
  if (!group) return { error: "not_found" }

  if (
    !canManageGroupMemberRole({
      sessionUserId: profile.id,
      ownerId: group.owner_id as string,
      targetUserId: parsed.data.targetUserId,
    })
  ) {
    return { error: "forbidden" }
  }

  const { error } = await supabase
    .from("group_members")
    .update({ role: parsed.data.role })
    .eq("group_id", parsed.data.groupId)
    .eq("user_id", parsed.data.targetUserId)

  if (error) {
    return isMigrationMissing(error.code, error.message)
      ? { error: "migration_required" }
      : { error: "unavailable" }
  }

  revalidateGroupRoutes(group.slug as string)
  return { ok: true, targetUserId: parsed.data.targetUserId, role: parsed.data.role }
}

export async function removeGroupMemberAction(
  _state: CommunityModuleActionState,
  formData: FormData,
): Promise<CommunityModuleActionState> {
  const profile = await getCurrentProfile()
  if (!profile) return { error: "forbidden" }

  const parsed = removeGroupMemberSchema.safeParse({
    groupId: String(formData.get("groupId") ?? ""),
    targetUserId: String(formData.get("targetUserId") ?? ""),
  })
  if (!parsed.success) return { error: "invalid_input" }

  const supabase = await createServerSupabase()
  if (!supabase) return { error: "unavailable" }

  const { data: group } = await supabase
    .from("groups")
    .select("id, slug, owner_id")
    .eq("id", parsed.data.groupId)
    .maybeSingle()
  if (!group) return { error: "not_found" }

  if (
    !canRemoveGroupMember({
      sessionUserId: profile.id,
      ownerId: group.owner_id as string,
      targetUserId: parsed.data.targetUserId,
    })
  ) {
    return { error: "forbidden" }
  }

  const { error } = await supabase
    .from("group_members")
    .delete()
    .eq("group_id", parsed.data.groupId)
    .eq("user_id", parsed.data.targetUserId)

  if (error) {
    return isMigrationMissing(error.code, error.message)
      ? { error: "migration_required" }
      : { error: "unavailable" }
  }

  revalidateGroupRoutes(group.slug as string)
  return { ok: true, deleted: true, targetUserId: parsed.data.targetUserId }
}

export async function createChallengeAction(
  _state: CommunityModuleActionState,
  formData: FormData,
): Promise<CommunityModuleActionState> {
  const profile = await getCurrentProfile()
  if (!profile) return { error: "forbidden" }

  const rawTitle = String(formData.get("title") ?? "")
  const rawSlug = String(formData.get("slug") ?? "").trim()
  const generatedSlug =
    rawSlug ||
    slugifyCommunityName(rawTitle, 44) + `-${Math.random().toString(36).slice(2, 6)}`

  const palette = parsePaletteConstraint(String(formData.get("palette") ?? ""))
  const parsed = createChallengeSchema.safeParse({
    title: rawTitle,
    slug: generatedSlug,
    prompt: String(formData.get("prompt") ?? ""),
    themeTag: formData.get("themeTag") ? String(formData.get("themeTag")) : undefined,
    canvasPreset: formData.get("canvasPreset") ? String(formData.get("canvasPreset")) : null,
    paletteConstraint: palette,
    groupId: formData.get("groupId") ? String(formData.get("groupId")) : null,
    durationDays: formData.get("durationDays") ?? 7,
  })

  if (!parsed.success || !parsed.data.slug) return { error: "invalid_input" }

  if (!takeRateLimit(`challenge_create:${profile.id}`, CHALLENGE_CREATE_PER_DAY)) {
    return { error: "rate_limited" }
  }

  const supabase = await createServerSupabase()
  if (!supabase) return { error: "unavailable" }

  let groupSlug: string | null = null
  if (parsed.data.groupId) {
    const [{ data: group }, { data: membership }] = await Promise.all([
      supabase.from("groups").select("slug, owner_id").eq("id", parsed.data.groupId).maybeSingle(),
      supabase
        .from("group_members")
        .select("role")
        .eq("group_id", parsed.data.groupId)
        .eq("user_id", profile.id)
        .maybeSingle(),
    ])
    if (!group) return { error: "not_found" }
    const allowed = canManageGroup({
      sessionUserId: profile.id,
      ownerId: group.owner_id as string,
      memberRole: (membership?.role as "owner" | "moderator" | "member" | undefined) ?? null,
    })
    if (!allowed) return { error: "forbidden" }
    groupSlug = group.slug as string
  }

  const startsAt = new Date()
  const endsAt = new Date(startsAt.getTime() + parsed.data.durationDays * 24 * 60 * 60 * 1000)

  const { data, error } = await supabase
    .from("challenges")
    .insert({
      title: parsed.data.title,
      slug: parsed.data.slug,
      prompt: parsed.data.prompt,
      theme_tag: parsed.data.themeTag,
      canvas_preset: parsed.data.canvasPreset,
      palette_constraint: parsed.data.paletteConstraint,
      group_id: parsed.data.groupId,
      creator_id: profile.id,
      status: "active",
      starts_at: startsAt.toISOString(),
      ends_at: endsAt.toISOString(),
    })
    .select("slug")
    .single()

  if (error) {
    if (error.code === "23505") return { error: "slug_taken" }
    if (isMigrationMissing(error.code, error.message)) return { error: "migration_required" }
    return { error: "unavailable" }
  }

  revalidateChallengeRoutes(data.slug as string, groupSlug)
  return { ok: true, slug: data.slug as string }
}

export async function updateChallengeStatusAction(
  _state: CommunityModuleActionState,
  formData: FormData,
): Promise<CommunityModuleActionState> {
  const profile = await getCurrentProfile()
  if (!profile) return { error: "forbidden" }

  const parsedId = challengeIdSchema.safeParse(String(formData.get("challengeId") ?? ""))
  const nextStatus = String(formData.get("status") ?? "")
  if (!parsedId.success || (nextStatus !== "active" && nextStatus !== "ended")) {
    return { error: "invalid_input" }
  }

  const supabase = await createServerSupabase()
  if (!supabase) return { error: "unavailable" }

  const { data: existing } = await supabase
    .from("challenges")
    .select("id, slug, creator_id, ends_at, groups!challenges_group_id_fkey (slug)")
    .eq("id", parsedId.data)
    .maybeSingle()

  if (!existing) return { error: "not_found" }
  if (!canManageChallenge({ sessionUserId: profile.id, creatorId: existing.creator_id as string })) {
    return { error: "forbidden" }
  }

  const patch: { status: "active" | "ended"; ends_at?: string } = { status: nextStatus }
  if (nextStatus === "active" && Date.parse(existing.ends_at as string) <= Date.now()) {
    patch.ends_at = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()
  }

  const { error } = await supabase
    .from("challenges")
    .update(patch)
    .eq("id", parsedId.data)
    .eq("creator_id", profile.id)

  if (error) {
    return isMigrationMissing(error.code, error.message)
      ? { error: "migration_required" }
      : { error: "unavailable" }
  }

  const groupRaw = Array.isArray(existing.groups) ? existing.groups[0] : existing.groups
  const groupSlug =
    groupRaw && typeof groupRaw === "object" ? ((groupRaw as { slug?: string }).slug ?? null) : null
  revalidateChallengeRoutes(existing.slug as string, groupSlug)
  return { ok: true, status: nextStatus }
}

export async function updateChallengeAction(
  _state: CommunityModuleActionState,
  formData: FormData,
): Promise<CommunityModuleActionState> {
  const profile = await getCurrentProfile()
  if (!profile) return { error: "forbidden" }

  const palette = parsePaletteConstraint(String(formData.get("palette") ?? ""))
  const rawExtend = formData.get("extendDays")
  const parsed = updateChallengeSchema.safeParse({
    challengeId: String(formData.get("challengeId") ?? ""),
    title: String(formData.get("title") ?? ""),
    prompt: String(formData.get("prompt") ?? ""),
    themeTag: formData.get("themeTag") ? String(formData.get("themeTag")) : undefined,
    canvasPreset: formData.get("canvasPreset") ? String(formData.get("canvasPreset")) : null,
    paletteConstraint: palette,
    extendDays: rawExtend && String(rawExtend) !== "0" ? rawExtend : undefined,
  })
  if (!parsed.success) return { error: "invalid_input" }

  const supabase = await createServerSupabase()
  if (!supabase) return { error: "unavailable" }

  const { data: existing } = await supabase
    .from("challenges")
    .select("id, slug, creator_id, status, ends_at, groups!challenges_group_id_fkey (slug)")
    .eq("id", parsed.data.challengeId)
    .maybeSingle()

  if (!existing) return { error: "not_found" }
  if (!canManageChallenge({ sessionUserId: profile.id, creatorId: existing.creator_id as string })) {
    return { error: "forbidden" }
  }

  const patch: Record<string, unknown> = {
    title: parsed.data.title,
    prompt: parsed.data.prompt,
    theme_tag: parsed.data.themeTag,
    canvas_preset: parsed.data.canvasPreset,
    palette_constraint: parsed.data.paletteConstraint,
  }
  if (parsed.data.extendDays && parsed.data.extendDays > 0) {
    const baseMs = Math.max(Date.now(), Date.parse(existing.ends_at as string) || Date.now())
    patch.ends_at = new Date(baseMs + parsed.data.extendDays * 24 * 60 * 60 * 1000).toISOString()
    if (existing.status === "ended") {
      patch.status = "active"
    }
  }

  const { error } = await supabase
    .from("challenges")
    .update(patch)
    .eq("id", parsed.data.challengeId)
    .eq("creator_id", profile.id)

  if (error) {
    return isMigrationMissing(error.code, error.message)
      ? { error: "migration_required" }
      : { error: "unavailable" }
  }

  const groupRaw = Array.isArray(existing.groups) ? existing.groups[0] : existing.groups
  const groupSlug =
    groupRaw && typeof groupRaw === "object" ? ((groupRaw as { slug?: string }).slug ?? null) : null
  revalidateChallengeRoutes(existing.slug as string, groupSlug)
  return { ok: true, slug: existing.slug as string }
}

export async function deleteChallengeAction(
  _state: CommunityModuleActionState,
  formData: FormData,
): Promise<CommunityModuleActionState> {
  const profile = await getCurrentProfile()
  if (!profile) return { error: "forbidden" }

  const parsedId = challengeIdSchema.safeParse(String(formData.get("challengeId") ?? ""))
  if (!parsedId.success) return { error: "invalid_input" }

  const supabase = await createServerSupabase()
  if (!supabase) return { error: "unavailable" }

  const { data: existing } = await supabase
    .from("challenges")
    .select("id, slug, creator_id, groups!challenges_group_id_fkey (slug)")
    .eq("id", parsedId.data)
    .maybeSingle()

  if (!existing) return { error: "not_found" }
  if (!canManageChallenge({ sessionUserId: profile.id, creatorId: existing.creator_id as string })) {
    return { error: "forbidden" }
  }

  const { error } = await supabase
    .from("challenges")
    .delete()
    .eq("id", parsedId.data)
    .eq("creator_id", profile.id)

  if (error) {
    return isMigrationMissing(error.code, error.message)
      ? { error: "migration_required" }
      : { error: "unavailable" }
  }

  const groupRaw = Array.isArray(existing.groups) ? existing.groups[0] : existing.groups
  const groupSlug =
    groupRaw && typeof groupRaw === "object" ? ((groupRaw as { slug?: string }).slug ?? null) : null
  revalidateChallengeRoutes(existing.slug as string, groupSlug)
  return { ok: true, deleted: true }
}

export async function submitChallengeEntryAction(
  _state: CommunityModuleActionState,
  formData: FormData,
): Promise<CommunityModuleActionState> {
  const profile = await getCurrentProfile()
  if (!profile) return { error: "forbidden" }

  const parsed = submitChallengeEntrySchema.safeParse({
    challengeId: String(formData.get("challengeId") ?? ""),
    creationId: String(formData.get("creationId") ?? ""),
    note: formData.get("note") ? String(formData.get("note")) : undefined,
  })
  if (!parsed.success) return { error: "invalid_input" }

  if (!takeRateLimit(`challenge_entry:${profile.id}`, 20)) {
    return { error: "rate_limited" }
  }

  const supabase = await createServerSupabase()
  if (!supabase) return { error: "unavailable" }

  const [{ data: challenge }, { data: creation }, { count: ownEntryCount }] = await Promise.all([
    supabase
      .from("challenges")
      .select("id, slug, status, starts_at, ends_at, group_id")
      .eq("id", parsed.data.challengeId)
      .maybeSingle(),
    supabase
      .from("creations")
      .select("id, user_id, type, status, archived_at")
      .eq("id", parsed.data.creationId)
      .maybeSingle(),
    supabase
      .from("challenge_entries")
      .select("id", { count: "exact", head: true })
      .eq("challenge_id", parsed.data.challengeId)
      .eq("user_id", profile.id),
  ])

  if (!challenge || !creation) return { error: "not_found" }
  if (
    creation.user_id !== profile.id ||
    creation.type !== "pixel" ||
    creation.status !== "published" ||
    creation.archived_at
  ) {
    return { error: "forbidden" }
  }

  let isGroupMember = true
  if (challenge.group_id) {
    const { data: mem } = await supabase
      .from("group_members")
      .select("role")
      .eq("group_id", challenge.group_id)
      .eq("user_id", profile.id)
      .maybeSingle()
    isGroupMember = Boolean(mem)
  }

  if (
    !canSubmitToChallenge({
      sessionUserId: profile.id,
      challengeStatus: challenge.status as "draft" | "active" | "ended",
      startsAt: challenge.starts_at as string,
      endsAt: challenge.ends_at as string,
      groupId: (challenge.group_id as string | null) ?? null,
      isGroupMember,
    })
  ) {
    return challenge.group_id && !isGroupMember
      ? { error: "group_member_required" }
      : { error: "forbidden" }
  }

  if ((ownEntryCount ?? 0) >= CHALLENGE_ENTRIES_PER_USER_MAX) {
    return { error: "max_entries_reached" }
  }

  const { data: entry, error } = await supabase
    .from("challenge_entries")
    .insert({
      challenge_id: parsed.data.challengeId,
      creation_id: parsed.data.creationId,
      user_id: profile.id,
      note: parsed.data.note,
    })
    .select("id")
    .single()

  if (error) {
    if (error.code === "23505") return { error: "invalid_input" }
    if (isMigrationMissing(error.code, error.message)) return { error: "migration_required" }
    return { error: "unavailable" }
  }

  revalidateChallengeRoutes(challenge.slug as string, null, parsed.data.creationId)
  return { ok: true, entryId: entry.id as string }
}

export async function withdrawChallengeEntryAction(
  _state: CommunityModuleActionState,
  formData: FormData,
): Promise<CommunityModuleActionState> {
  const profile = await getCurrentProfile()
  if (!profile) return { error: "forbidden" }

  const parsedEntryId = challengeEntryIdSchema.safeParse(String(formData.get("entryId") ?? ""))
  if (!parsedEntryId.success) return { error: "invalid_input" }

  const supabase = await createServerSupabase()
  if (!supabase) return { error: "unavailable" }

  const { data: entry } = await supabase
    .from("challenge_entries")
    .select("id, user_id, creation_id, challenges!challenge_entries_challenge_id_fkey (slug, creator_id)")
    .eq("id", parsedEntryId.data)
    .maybeSingle()

  if (!entry) return { error: "not_found" }

  const chRaw = Array.isArray(entry.challenges) ? entry.challenges[0] : entry.challenges
  const chCreator = chRaw && typeof chRaw === "object" ? (chRaw as { creator_id?: string }).creator_id : null
  const chSlug = chRaw && typeof chRaw === "object" ? (chRaw as { slug?: string }).slug : null

  if (entry.user_id !== profile.id && chCreator !== profile.id) {
    return { error: "forbidden" }
  }

  const { error } = await supabase
    .from("challenge_entries")
    .delete()
    .eq("id", parsedEntryId.data)

  if (error) return { error: "unavailable" }

  revalidateChallengeRoutes(chSlug, null, entry.creation_id as string)
  return { ok: true, deleted: true }
}
