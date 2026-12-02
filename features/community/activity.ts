import { connection } from "next/server"
import { getCurrentProfile } from "@/lib/auth/session"
import { createServerSupabase } from "@/lib/supabase/server"

export type ActivityResponseKind =
  | "comment"
  | "reply"
  | "appreciate"
  | "remix"
  | "follow"
  | "challenge_entry"
  | "group_post"
  | "group_invite"

export type ActivityResponseItem = {
  id: string
  kind: ActivityResponseKind
  at: string
  creationId: string | null
  creationTitle: string
  actorUsername: string
  preview: string | null
  unseen: boolean
  targetPath?: string | null
}

const INBOX_LIMIT = 40
/** History window for the Activity inbox (not tied to last visit). */
const LOOKBACK_MS = 90 * 24 * 60 * 60 * 1000

function usernameOf(profiles: unknown) {
  const row = Array.isArray(profiles) ? profiles[0] : profiles
  if (row && typeof row === "object" && "username" in row) {
    return String((row as { username: string }).username || "member")
  }
  return "member"
}

function isUnseen(at: string, seenAt: string | null | undefined) {
  if (!seenAt) return true
  return Date.parse(at) > Date.parse(seenAt)
}

function unseenWatermark(seenAt: string | null | undefined): string {
  const lookbackMs = Date.now() - LOOKBACK_MS
  const seenMs = seenAt ? Date.parse(seenAt) : 0
  const effectiveMs = Number.isFinite(seenMs) && seenMs > lookbackMs ? seenMs : lookbackMs
  return new Date(effectiveMs).toISOString()
}

export async function hasUnseenActivityResponses(): Promise<boolean> {
  await connection()
  const profile = await getCurrentProfile()
  if (!profile) return false

  const supabase = await createServerSupabase()
  if (!supabase) return false

  const userId = profile.id
  const cutoff = unseenWatermark(profile.activity_seen_at)

  const [
    { count: followCount },
    { count: inviteCount },
    { data: own },
    { data: ownChallenges },
    { data: managedMemberships },
  ] = await Promise.all([
    supabase
      .from("follows")
      .select("follower_id", { count: "exact", head: true })
      .eq("following_id", userId)
      .gt("created_at", cutoff)
      .neq("follower_id", userId),
    supabase
      .from("group_invites")
      .select("id", { count: "exact", head: true })
      .eq("invited_user_id", userId)
      .eq("status", "pending")
      .gt("created_at", cutoff),
    supabase
      .from("creations")
      .select("id")
      .eq("user_id", userId)
      .eq("status", "published")
      .order("published_at", { ascending: false })
      .limit(100),
    supabase
      .from("challenges")
      .select("id")
      .eq("creator_id", userId)
      .limit(50),
    supabase
      .from("group_members")
      .select("group_id")
      .eq("user_id", userId)
      .in("role", ["owner", "moderator"])
      .limit(50),
  ])

  if ((followCount ?? 0) + (inviteCount ?? 0) > 0) return true

  const ownIds = (own ?? []).map((row) => row.id as string)
  const challengeIds = (ownChallenges ?? []).map((row) => row.id as string)
  const managedGroupIds = (managedMemberships ?? []).map((row) => row.group_id as string)

  const checks: Array<PromiseLike<{ count: number | null }>> = []

  if (ownIds.length > 0) {
    checks.push(
      supabase
        .from("comments")
        .select("id", { count: "exact", head: true })
        .in("creation_id", ownIds)
        .eq("status", "published")
        .gt("created_at", cutoff)
        .neq("user_id", userId),
      supabase
        .from("reactions")
        .select("id", { count: "exact", head: true })
        .in("creation_id", ownIds)
        .eq("reaction_type", "appreciate")
        .gt("created_at", cutoff)
        .neq("user_id", userId),
      supabase
        .from("creations")
        .select("id", { count: "exact", head: true })
        .eq("status", "published")
        .eq("type", "pixel")
        .in("forked_from", ownIds)
        .gt("created_at", cutoff)
        .neq("user_id", userId),
    )
  }

  if (challengeIds.length > 0) {
    checks.push(
      supabase
        .from("challenge_entries")
        .select("id", { count: "exact", head: true })
        .in("challenge_id", challengeIds)
        .gt("created_at", cutoff)
        .neq("user_id", userId),
    )
  }

  if (managedGroupIds.length > 0) {
    checks.push(
      supabase
        .from("group_posts")
        .select("id", { count: "exact", head: true })
        .in("group_id", managedGroupIds)
        .gt("created_at", cutoff)
        .neq("user_id", userId),
    )
  }

  if (checks.length === 0) return false
  const results = await Promise.all(checks)
  return results.some((res) => (res.count ?? 0) > 0)
}

export async function listActivityResponses(options: {
  limit?: number
  markSeen?: boolean
} = {}): Promise<ActivityResponseItem[]> {
  await connection()
  const profile = await getCurrentProfile()
  if (!profile) return []

  const supabase = await createServerSupabase()
  if (!supabase) return []

  const userId = profile.id
  const limit = Math.max(1, Math.min(INBOX_LIMIT, options.limit ?? INBOX_LIMIT))
  const since = new Date(Date.now() - LOOKBACK_MS).toISOString()
  const seenAt = profile.activity_seen_at

  const [
    { data: own },
    { data: followers },
    { data: ownChallenges },
    { data: managedMemberships },
    { data: pendingInvites },
  ] = await Promise.all([
    supabase
      .from("creations")
      .select("id, title")
      .eq("user_id", userId)
      .eq("status", "published")
      .order("published_at", { ascending: false })
      .limit(100),
    supabase
      .from("follows")
      .select("follower_id, created_at, profiles!follows_follower_id_fkey (username)")
      .eq("following_id", userId)
      .gt("created_at", since)
      .neq("follower_id", userId)
      .order("created_at", { ascending: false })
      .limit(limit),
    supabase
      .from("challenges")
      .select("id, slug, title")
      .eq("creator_id", userId)
      .limit(50),
    supabase
      .from("group_members")
      .select("group_id, groups!group_members_group_id_fkey (slug, name)")
      .eq("user_id", userId)
      .in("role", ["owner", "moderator"])
      .limit(50),
    supabase
      .from("group_invites")
      .select(
        "id, created_at, groups!group_invites_group_id_fkey (slug, name), inviter:profiles!group_invites_inviter_id_fkey (username)",
      )
      .eq("invited_user_id", userId)
      .eq("status", "pending")
      .gt("created_at", since)
      .order("created_at", { ascending: false })
      .limit(20),
  ])

  const ownRows = own ?? []
  const ownIds = ownRows.map((row) => row.id as string)
  const titleById = new Map(ownRows.map((row) => [row.id as string, row.title as string]))
  const items: ActivityResponseItem[] = []

  for (const row of followers ?? []) {
    const at = row.created_at as string
    const actorUsername = usernameOf(row.profiles)
    items.push({
      id: `follow:${row.follower_id}`,
      kind: "follow",
      at,
      creationId: null,
      creationTitle: "",
      actorUsername,
      preview: null,
      unseen: isUnseen(at, seenAt),
    })
  }

  for (const inv of pendingInvites ?? []) {
    const gpRaw = Array.isArray(inv.groups) ? inv.groups[0] : inv.groups
    const gp = gpRaw && typeof gpRaw === "object" ? (gpRaw as { slug?: string; name?: string }) : null
    if (!gp?.slug) continue
    const at = inv.created_at as string
    items.push({
      id: `group_invite:${inv.id}`,
      kind: "group_invite",
      at,
      creationId: null,
      creationTitle: gp.name ?? gp.slug,
      actorUsername: usernameOf(inv.inviter),
      preview: null,
      unseen: isUnseen(at, seenAt),
      targetPath: `/groups/${gp.slug}`,
    })
  }

  if (ownIds.length > 0) {
    const [{ data: comments }, { data: reactions }, { data: remixes }] = await Promise.all([
      supabase
        .from("comments")
        .select("id, creation_id, content, parent_id, created_at, user_id, profiles (username)")
        .in("creation_id", ownIds)
        .eq("status", "published")
        .gt("created_at", since)
        .neq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(limit),
      supabase
        .from("reactions")
        .select("id, creation_id, created_at, user_id, profiles (username)")
        .in("creation_id", ownIds)
        .eq("reaction_type", "appreciate")
        .gt("created_at", since)
        .neq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(limit),
      supabase
        .from("creations")
        .select(
          "id, title, created_at, published_at, forked_from, profiles!creations_user_id_fkey (username)",
        )
        .eq("status", "published")
        .eq("type", "pixel")
        .in("forked_from", ownIds)
        .gt("created_at", since)
        .neq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(limit),
    ])

    for (const row of comments ?? []) {
      const creationId = row.creation_id as string
      const at = row.created_at as string
      items.push({
        id: `comment:${row.id}`,
        kind: row.parent_id ? "reply" : "comment",
        at,
        creationId,
        creationTitle: titleById.get(creationId) ?? "",
        actorUsername: usernameOf(row.profiles),
        preview: String(row.content ?? "").slice(0, 120),
        unseen: isUnseen(at, seenAt),
      })
    }

    for (const row of reactions ?? []) {
      const creationId = row.creation_id as string
      const at = row.created_at as string
      items.push({
        id: `appreciate:${row.id}`,
        kind: "appreciate",
        at,
        creationId,
        creationTitle: titleById.get(creationId) ?? "",
        actorUsername: usernameOf(row.profiles),
        preview: null,
        unseen: isUnseen(at, seenAt),
      })
    }

    for (const row of remixes ?? []) {
      const parentId = row.forked_from as string
      const at = (row.published_at as string | null) ?? (row.created_at as string)
      items.push({
        id: `remix:${row.id}`,
        kind: "remix",
        at,
        creationId: row.id as string,
        creationTitle: (row.title as string) || titleById.get(parentId) || "",
        actorUsername: usernameOf(row.profiles),
        preview: titleById.get(parentId) ?? null,
        unseen: isUnseen(at, seenAt),
      })
    }
  }

  const challengeRows = ownChallenges ?? []
  if (challengeRows.length > 0) {
    const chMap = new Map(
      challengeRows.map((ch) => [
        ch.id as string,
        { slug: ch.slug as string, title: ch.title as string },
      ]),
    )
    const { data: chEntries } = await supabase
      .from("challenge_entries")
      .select(
        "id, challenge_id, creation_id, created_at, profiles!challenge_entries_user_id_fkey (username), creations!challenge_entries_creation_id_fkey (title)",
      )
      .in("challenge_id", [...chMap.keys()])
      .gt("created_at", since)
      .neq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(limit)

    for (const entry of chEntries ?? []) {
      const ch = chMap.get(entry.challenge_id as string)
      if (!ch) continue
      const crRaw = Array.isArray(entry.creations) ? entry.creations[0] : entry.creations
      const crTitle =
        crRaw && typeof crRaw === "object" && "title" in crRaw
          ? String((crRaw as { title?: string }).title ?? "")
          : null
      const at = entry.created_at as string
      items.push({
        id: `challenge_entry:${entry.id}`,
        kind: "challenge_entry",
        at,
        creationId: (entry.creation_id as string | null) ?? null,
        creationTitle: ch.title,
        actorUsername: usernameOf(entry.profiles),
        preview: crTitle,
        unseen: isUnseen(at, seenAt),
        targetPath: `/challenges/${ch.slug}`,
      })
    }
  }

  const managedRows = managedMemberships ?? []
  if (managedRows.length > 0) {
    const gpMap = new Map<string, { slug: string; name: string }>()
    for (const row of managedRows) {
      const gpRaw = Array.isArray(row.groups) ? row.groups[0] : row.groups
      const gp = gpRaw && typeof gpRaw === "object" ? (gpRaw as { slug?: string; name?: string }) : null
      if (gp?.slug) {
        gpMap.set(row.group_id as string, { slug: gp.slug, name: gp.name ?? gp.slug })
      }
    }
    if (gpMap.size > 0) {
      const { data: gPosts } = await supabase
        .from("group_posts")
        .select(
          "id, group_id, body, created_at, profiles!group_posts_user_id_fkey (username)",
        )
        .in("group_id", [...gpMap.keys()])
        .gt("created_at", since)
        .neq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(limit)

      for (const post of gPosts ?? []) {
        const gp = gpMap.get(post.group_id as string)
        if (!gp) continue
        const at = post.created_at as string
        items.push({
          id: `group_post:${post.id}`,
          kind: "group_post",
          at,
          creationId: null,
          creationTitle: gp.name,
          actorUsername: usernameOf(post.profiles),
          preview: String(post.body ?? "").slice(0, 120),
          unseen: isUnseen(at, seenAt),
          targetPath: `/groups/${gp.slug}`,
        })
      }
    }
  }

  items.sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
  const next = items.slice(0, limit)

  if (options.markSeen) {
    await supabase
      .from("profiles")
      .update({ activity_seen_at: new Date().toISOString() })
      .eq("id", userId)
  }

  return next
}

