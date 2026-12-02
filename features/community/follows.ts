import { connection } from "next/server"
import { parseAvatarConfig, type AvatarConfig } from "@/lib/avatar-gen"
import { getSessionUserId } from "@/lib/auth/session"
import { createPublicSupabase } from "@/lib/supabase/public"
import { createServerSupabase } from "@/lib/supabase/server"

export type ProfileFollowStats = {
  followerCount: number
  followingCount: number
}

export type ProfileFollowEntry = {
  id: string
  username: string
  displayName: string | null
  avatarUrl: string | null
  avatarConfig: AvatarConfig | null
  bio: string | null
  followedAt: string
  viewerFollowing: boolean
}

function isMissingFollowRpc(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false
  return (
    error.code === "PGRST202" ||
    error.code === "42883" ||
    /could not find the function|schema cache|undefined function/i.test(error.message ?? "")
  )
}

export async function isFollowing(followerId: string, followingId: string): Promise<boolean> {
  if (!followerId || !followingId || followerId === followingId) return false
  const supabase = await createServerSupabase()
  if (!supabase) return false
  const { data } = await supabase
    .from("follows")
    .select("follower_id")
    .eq("follower_id", followerId)
    .eq("following_id", followingId)
    .maybeSingle()
  return Boolean(data)
}

export async function listFollowingIds(followerId: string): Promise<string[]> {
  await connection()
  const supabase = await createServerSupabase()
  if (!supabase) return []
  const { data } = await supabase
    .from("follows")
    .select("following_id")
    .eq("follower_id", followerId)
    .order("created_at", { ascending: false })
    .limit(500)
  return (data ?? []).map((row) => row.following_id as string)
}

export async function countOwnFollowsSince(sinceIso: string): Promise<number> {
  const userId = await getSessionUserId()
  if (!userId) return 0
  const supabase = await createServerSupabase()
  if (!supabase) return 0
  const { count } = await supabase
    .from("follows")
    .select("follower_id", { count: "exact", head: true })
    .eq("follower_id", userId)
    .gt("created_at", sinceIso)
  return count ?? 0
}

export async function getProfileFollowStats(profileId: string): Promise<ProfileFollowStats> {
  if (!profileId) return { followerCount: 0, followingCount: 0 }
  const supabase = createPublicSupabase()
  if (!supabase) return { followerCount: 0, followingCount: 0 }

  const { data, error } = await supabase.rpc("get_profile_follow_stats", {
    p_user_id: profileId,
  })
  if (!error && data && typeof data === "object") {
    const row = data as Record<string, unknown>
    return {
      followerCount: typeof row.follower_count === "number" ? row.follower_count : 0,
      followingCount: typeof row.following_count === "number" ? row.following_count : 0,
    }
  }
  if (!isMissingFollowRpc(error)) {
    return { followerCount: 0, followingCount: 0 }
  }
  return { followerCount: 0, followingCount: 0 }
}

export async function listProfileFollows(args: {
  profileId: string
  kind: "followers" | "following"
  viewerId?: string | null
  limit?: number
  offset?: number
}): Promise<{ items: ProfileFollowEntry[]; hasMore: boolean }> {
  const limit = Math.max(1, Math.min(50, args.limit ?? 30))
  const offset = Math.max(0, args.offset ?? 0)
  const supabase = args.viewerId ? await createServerSupabase() : createPublicSupabase()
  if (!supabase) return { items: [], hasMore: false }

  const { data, error } = await supabase.rpc("list_profile_follows", {
    p_user_id: args.profileId,
    p_kind: args.kind,
    p_limit: limit + 1,
    p_offset: offset,
  })

  if (error || !Array.isArray(data)) {
    return { items: [], hasMore: false }
  }

  const hasMore = data.length > limit
  const rows = data.slice(0, limit) as Array<Record<string, unknown>>
  const targetIds = rows.map((r) => String(r.id ?? "")).filter(Boolean)

  const followingSet = new Set<string>()
  if (args.viewerId && targetIds.length > 0) {
    const serverSupabase = await createServerSupabase()
    if (serverSupabase) {
      const { data: viewerFollows } = await serverSupabase
        .from("follows")
        .select("following_id")
        .eq("follower_id", args.viewerId)
        .in("following_id", targetIds)
      for (const f of viewerFollows ?? []) {
        followingSet.add(f.following_id as string)
      }
    }
  }

  const items: ProfileFollowEntry[] = rows.map((row) => {
    const id = String(row.id ?? "")
    return {
      id,
      username: String(row.username ?? "member"),
      displayName: typeof row.display_name === "string" ? row.display_name : null,
      avatarUrl: typeof row.avatar_url === "string" ? row.avatar_url : null,
      avatarConfig: parseAvatarConfig(row.avatar_config),
      bio: typeof row.bio === "string" ? row.bio : null,
      followedAt: String(row.followed_at ?? ""),
      viewerFollowing: followingSet.has(id),
    }
  })

  return { items, hasMore }
}

