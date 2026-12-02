import { parseAvatarConfig, type AvatarConfig } from "@/lib/avatar-gen"
import { CARD_COLUMNS, cardFromRow, type CreationCard } from "@/features/creations/queries"
import { searchLikePattern } from "@/lib/creations"
import { createPublicSupabase } from "@/lib/supabase/public"
import { createServerSupabase } from "@/lib/supabase/server"
import {
  pixelCoverUrl,
  type ChallengeStatus,
  type CreationCategory,
  type GroupRole,
  type GroupVisibility,
} from "@/lib/site"

export type CommunityProfileSummary = {
  id: string
  username: string
  displayName: string | null
  avatarUrl: string | null
  avatarConfig: AvatarConfig | null
}

export type GroupSummary = {
  id: string
  slug: string
  name: string
  description: string
  rules: string
  focusCategory: CreationCategory | null
  accentColor: string
  visibility: GroupVisibility
  ownerId: string
  createdAt: string
  memberCount: number
  postCount: number
  viewerRole: GroupRole | null
  owner: CommunityProfileSummary
}

export type GroupMemberItem = {
  userId: string
  role: GroupRole
  joinedAt: string
  profile: CommunityProfileSummary
}

export type GroupPostItem = {
  id: string
  groupId: string
  body: string
  createdAt: string
  author: CommunityProfileSummary
  creation: CreationCard | null
}

export type ChallengeSummary = {
  id: string
  slug: string
  title: string
  prompt: string
  themeTag: string | null
  canvasPreset: CreationCategory | null
  paletteConstraint: string[]
  groupId: string | null
  groupSlug: string | null
  groupName: string | null
  creatorId: string
  status: ChallengeStatus
  startsAt: string
  endsAt: string
  createdAt: string
  entryCount: number
  previewCovers: Array<{ id: string; title: string; coverUrl: string }>
  creator: CommunityProfileSummary
}

export type ChallengeEntryItem = {
  id: string
  challengeId: string
  creationId: string
  userId: string
  note: string | null
  createdAt: string
  creation: CreationCard
}

export type CreationCommunityMembership = {
  challenges: Array<{ id: string; slug: string; title: string; status: ChallengeStatus }>
  groups: Array<{ id: string; slug: string; name: string }>
}

type ProfileEmbedRow = {
  id?: string | null
  username?: string | null
  display_name?: string | null
  avatar_url?: string | null
  avatar_config?: unknown
}

function migrationMissing(code: string | undefined, message: string | undefined): boolean {
  if (!code && !message) return false
  return (
    code === "42P01" ||
    code === "42703" ||
    code === "PGRST205" ||
    Boolean(message && /groups|group_members|group_posts|challenges|challenge_entries/.test(message))
  )
}

function toProfileSummary(
  fallbackId: string,
  embed: ProfileEmbedRow | ProfileEmbedRow[] | null | undefined,
): CommunityProfileSummary {
  const row = Array.isArray(embed) ? embed[0] : embed
  return {
    id: (row?.id as string | undefined) ?? fallbackId,
    username: row?.username ?? "member",
    displayName: row?.display_name ?? null,
    avatarUrl: row?.avatar_url ?? null,
    avatarConfig: parseAvatarConfig(row?.avatar_config),
  }
}

async function getReaderSupabase(viewerId: string | null | undefined) {
  if (viewerId) {
    const server = await createServerSupabase()
    if (server) return server
  }
  return createPublicSupabase()
}

const OWNER_EMBED = "profiles!groups_owner_id_fkey (id, username, display_name, avatar_url, avatar_config)"
const MEMBER_PROFILE_EMBED =
  "profiles!group_members_user_id_fkey (id, username, display_name, avatar_url, avatar_config)"
const POST_AUTHOR_EMBED =
  "profiles!group_posts_user_id_fkey (id, username, display_name, avatar_url, avatar_config)"
const CHALLENGE_CREATOR_EMBED =
  "profiles!challenges_creator_id_fkey (id, username, display_name, avatar_url, avatar_config)"

export async function listGroups(args: {
  tab?: "discover" | "joined"
  q?: string
  viewerId?: string | null
}): Promise<{ items: GroupSummary[]; failed: boolean; migrationRequired: boolean }> {
  const supabase = await getReaderSupabase(args.viewerId)
  if (!supabase) return { items: [], failed: true, migrationRequired: false }

  const tab = args.tab ?? "discover"
  const joinedIds: string[] = []
  const viewerRoles = new Map<string, GroupRole>()

  if (args.viewerId) {
    const { data: memberRows, error: memError } = await supabase
      .from("group_members")
      .select("group_id, role")
      .eq("user_id", args.viewerId)

    if (memError) {
      if (migrationMissing(memError.code, memError.message)) {
        return { items: [], failed: false, migrationRequired: true }
      }
      return { items: [], failed: true, migrationRequired: false }
    }
    for (const row of memberRows ?? []) {
      const gid = row.group_id as string
      joinedIds.push(gid)
      viewerRoles.set(gid, row.role as GroupRole)
    }
  }

  if (tab === "joined" && (!args.viewerId || joinedIds.length === 0)) {
    return { items: [], failed: false, migrationRequired: false }
  }

  let query = supabase
    .from("groups")
    .select(
      `id, slug, name, description, rules, focus_category, accent_color, visibility, owner_id, created_at, ${OWNER_EMBED}`,
    )
    .order("created_at", { ascending: false })
    .limit(48)

  if (tab === "joined" && joinedIds.length > 0) {
    query = query.in("id", joinedIds)
  }

  const trimmed = args.q?.trim()
  if (trimmed && trimmed.length >= 2) {
    const like = searchLikePattern(trimmed)
    query = query.or(`name.ilike.${like},description.ilike.${like},slug.ilike.${like}`)
  }

  const { data: rows, error } = await query
  if (error) {
    if (migrationMissing(error.code, error.message)) {
      return { items: [], failed: false, migrationRequired: true }
    }
    return { items: [], failed: true, migrationRequired: false }
  }

  const groupRows = rows ?? []
  const groupIds = groupRows.map((row) => row.id as string)
  const memberCounts = new Map<string, number>()
  const postCounts = new Map<string, number>()

  if (groupIds.length > 0) {
    const [{ data: memAll }, { data: postAll }] = await Promise.all([
      supabase.from("group_members").select("group_id").in("group_id", groupIds),
      supabase.from("group_posts").select("group_id").in("group_id", groupIds),
    ])
    for (const row of memAll ?? []) {
      const gid = row.group_id as string
      memberCounts.set(gid, (memberCounts.get(gid) ?? 0) + 1)
    }
    for (const row of postAll ?? []) {
      const gid = row.group_id as string
      postCounts.set(gid, (postCounts.get(gid) ?? 0) + 1)
    }
  }

  const items: GroupSummary[] = groupRows.map((row) => {
    const id = row.id as string
    return {
      id,
      slug: row.slug as string,
      name: row.name as string,
      description: (row.description as string) ?? "",
      rules: (row.rules as string) ?? "",
      focusCategory: (row.focus_category as CreationCategory | null) ?? null,
      accentColor: (row.accent_color as string) || "#ff4f00",
      visibility: (row.visibility as GroupVisibility) ?? "public",
      ownerId: row.owner_id as string,
      createdAt: row.created_at as string,
      memberCount: memberCounts.get(id) ?? 1,
      postCount: postCounts.get(id) ?? 0,
      viewerRole: viewerRoles.get(id) ?? null,
      owner: toProfileSummary(
        row.owner_id as string,
        row.profiles as ProfileEmbedRow | ProfileEmbedRow[] | null,
      ),
    }
  })

  return { items, failed: false, migrationRequired: false }
}

export async function getGroupBySlug(
  slug: string,
  viewerId?: string | null,
): Promise<{
  group: GroupSummary | null
  members: GroupMemberItem[]
  posts: GroupPostItem[]
  challenges: ChallengeSummary[]
  migrationRequired: boolean
}> {
  const supabase = await getReaderSupabase(viewerId)
  if (!supabase) {
    return { group: null, members: [], posts: [], challenges: [], migrationRequired: false }
  }

  const { data: row, error } = await supabase
    .from("groups")
    .select(
      `id, slug, name, description, rules, focus_category, accent_color, visibility, owner_id, created_at, ${OWNER_EMBED}`,
    )
    .eq("slug", slug)
    .maybeSingle()

  if (error) {
    if (migrationMissing(error.code, error.message)) {
      return { group: null, members: [], posts: [], challenges: [], migrationRequired: true }
    }
    return { group: null, members: [], posts: [], challenges: [], migrationRequired: false }
  }
  if (!row) {
    return { group: null, members: [], posts: [], challenges: [], migrationRequired: false }
  }

  const groupId = row.id as string
  const [{ data: memberRows }, { data: postRows }, groupChallenges] = await Promise.all([
    supabase
      .from("group_members")
      .select(`user_id, role, joined_at, ${MEMBER_PROFILE_EMBED}`)
      .eq("group_id", groupId)
      .order("joined_at", { ascending: true })
      .limit(100),
    supabase
      .from("group_posts")
      .select(
        `id, group_id, user_id, creation_id, body, created_at, ${POST_AUTHOR_EMBED}, creations!group_posts_creation_id_fkey (${CARD_COLUMNS}, profiles!creations_user_id_fkey (username, display_name, avatar_url, avatar_config))`,
      )
      .eq("group_id", groupId)
      .order("created_at", { ascending: false })
      .limit(40),
    listChallenges({ groupId, status: "all", viewerId }),
  ])

  const members: GroupMemberItem[] = (memberRows ?? []).map((m) => ({
    userId: m.user_id as string,
    role: (m.role as GroupRole) ?? "member",
    joinedAt: m.joined_at as string,
    profile: toProfileSummary(
      m.user_id as string,
      m.profiles as ProfileEmbedRow | ProfileEmbedRow[] | null,
    ),
  }))

  const viewerMember = viewerId ? members.find((m) => m.userId === viewerId) : null

  const posts: GroupPostItem[] = (postRows ?? []).map((p) => {
    const rawCreation = Array.isArray(p.creations) ? p.creations[0] : p.creations
    let creation: CreationCard | null = null
    if (rawCreation && typeof rawCreation === "object") {
      const card = cardFromRow(rawCreation as Record<string, unknown>)
      if (card.status === "published" && !card.archived_at) {
        creation = {
          ...card,
          cover_url: card.type === "pixel" ? card.cover_url || pixelCoverUrl(card.id) : card.cover_url,
        }
      }
    }
    return {
      id: p.id as string,
      groupId: p.group_id as string,
      body: p.body as string,
      createdAt: p.created_at as string,
      author: toProfileSummary(
        p.user_id as string,
        p.profiles as ProfileEmbedRow | ProfileEmbedRow[] | null,
      ),
      creation,
    }
  })

  const group: GroupSummary = {
    id: groupId,
    slug: row.slug as string,
    name: row.name as string,
    description: (row.description as string) ?? "",
    rules: (row.rules as string) ?? "",
    focusCategory: (row.focus_category as CreationCategory | null) ?? null,
    accentColor: (row.accent_color as string) || "#ff4f00",
    visibility: (row.visibility as GroupVisibility) ?? "public",
    ownerId: row.owner_id as string,
    createdAt: row.created_at as string,
    memberCount: members.length,
    postCount: posts.length,
    viewerRole: viewerMember?.role ?? null,
    owner: toProfileSummary(
      row.owner_id as string,
      row.profiles as ProfileEmbedRow | ProfileEmbedRow[] | null,
    ),
  }

  return {
    group,
    members,
    posts,
    challenges: groupChallenges.items,
    migrationRequired: false,
  }
}

export async function listChallenges(args: {
  status?: "active" | "ended" | "all"
  groupId?: string | null
  viewerId?: string | null
}): Promise<{
  items: ChallengeSummary[]
  failed: boolean
  migrationRequired: boolean
  serverNowMs: number
}> {
  const serverNowMs = Date.now()
  const supabase = await getReaderSupabase(args.viewerId)
  if (!supabase) return { items: [], failed: true, migrationRequired: false, serverNowMs }

  const filterStatus = args.status ?? "active"
  const nowIso = new Date(serverNowMs).toISOString()

  let query = supabase
    .from("challenges")
    .select(
      `id, slug, title, prompt, theme_tag, canvas_preset, palette_constraint, group_id, creator_id, status, starts_at, ends_at, created_at, ${CHALLENGE_CREATOR_EMBED}, groups!challenges_group_id_fkey (slug, name)`,
    )
    .in("status", ["active", "ended"])
    .order("ends_at", { ascending: filterStatus === "active" })
    .limit(48)

  if (args.groupId) {
    query = query.eq("group_id", args.groupId)
  }

  if (filterStatus === "active") {
    query = query.eq("status", "active").gte("ends_at", nowIso)
  } else if (filterStatus === "ended") {
    query = query.or(`status.eq.ended,ends_at.lt.${nowIso}`)
  }

  const { data: rows, error } = await query
  if (error) {
    if (migrationMissing(error.code, error.message)) {
      return { items: [], failed: false, migrationRequired: true, serverNowMs }
    }
    return { items: [], failed: true, migrationRequired: false, serverNowMs }
  }

  const challengeRows = rows ?? []
  const challengeIds = challengeRows.map((row) => row.id as string)
  const entryCounts = new Map<string, number>()
  const previewCovers = new Map<string, Array<{ id: string; title: string; coverUrl: string }>>()

  if (challengeIds.length > 0) {
    const { data: entryRows } = await supabase
      .from("challenge_entries")
      .select(
        "challenge_id, creation_id, created_at, creations!challenge_entries_creation_id_fkey (id, title, type, status, cover_url, archived_at)",
      )
      .in("challenge_id", challengeIds)
      .order("created_at", { ascending: false })

    for (const entry of entryRows ?? []) {
      const chId = entry.challenge_id as string
      const creationRaw = Array.isArray(entry.creations) ? entry.creations[0] : entry.creations
      if (!creationRaw || typeof creationRaw !== "object") continue
      const c = creationRaw as Record<string, unknown>
      if (c.status !== "published" || c.archived_at) continue

      entryCounts.set(chId, (entryCounts.get(chId) ?? 0) + 1)
      const list = previewCovers.get(chId) ?? []
      if (list.length < 4 && c.type === "pixel") {
        const cid = c.id as string
        list.push({
          id: cid,
          title: (c.title as string) || "Pixel work",
          coverUrl: (c.cover_url as string | null) || pixelCoverUrl(cid),
        })
        previewCovers.set(chId, list)
      }
    }
  }

  const items: ChallengeSummary[] = challengeRows.map((row) => {
    const id = row.id as string
    const groupRaw = Array.isArray(row.groups) ? row.groups[0] : row.groups
    const rawStatus = (row.status as ChallengeStatus) ?? "active"
    const endsAt = row.ends_at as string
    const effectiveStatus: ChallengeStatus =
      rawStatus === "active" && Date.parse(endsAt) < Date.now() ? "ended" : rawStatus

    return {
      id,
      slug: row.slug as string,
      title: row.title as string,
      prompt: row.prompt as string,
      themeTag: (row.theme_tag as string | null) ?? null,
      canvasPreset: (row.canvas_preset as CreationCategory | null) ?? null,
      paletteConstraint: Array.isArray(row.palette_constraint)
        ? row.palette_constraint.map(String)
        : [],
      groupId: (row.group_id as string | null) ?? null,
      groupSlug: groupRaw && typeof groupRaw === "object" ? ((groupRaw as { slug?: string }).slug ?? null) : null,
      groupName: groupRaw && typeof groupRaw === "object" ? ((groupRaw as { name?: string }).name ?? null) : null,
      creatorId: row.creator_id as string,
      status: effectiveStatus,
      startsAt: row.starts_at as string,
      endsAt,
      createdAt: row.created_at as string,
      entryCount: entryCounts.get(id) ?? 0,
      previewCovers: previewCovers.get(id) ?? [],
      creator: toProfileSummary(
        row.creator_id as string,
        row.profiles as ProfileEmbedRow | ProfileEmbedRow[] | null,
      ),
    }
  })

  return { items, failed: false, migrationRequired: false, serverNowMs }
}

export async function getChallengeBySlug(
  slug: string,
  viewerId?: string | null,
): Promise<{
  challenge: ChallengeSummary | null
  entries: ChallengeEntryItem[]
  isGroupMember: boolean
  migrationRequired: boolean
}> {
  const supabase = await getReaderSupabase(viewerId)
  if (!supabase) {
    return { challenge: null, entries: [], isGroupMember: false, migrationRequired: false }
  }

  const { data: row, error } = await supabase
    .from("challenges")
    .select(
      `id, slug, title, prompt, theme_tag, canvas_preset, palette_constraint, group_id, creator_id, status, starts_at, ends_at, created_at, ${CHALLENGE_CREATOR_EMBED}, groups!challenges_group_id_fkey (slug, name)`,
    )
    .eq("slug", slug)
    .maybeSingle()

  if (error) {
    if (migrationMissing(error.code, error.message)) {
      return { challenge: null, entries: [], isGroupMember: false, migrationRequired: true }
    }
    return { challenge: null, entries: [], isGroupMember: false, migrationRequired: false }
  }
  if (!row) {
    return { challenge: null, entries: [], isGroupMember: false, migrationRequired: false }
  }

  const challengeId = row.id as string
  const groupId = (row.group_id as string | null) ?? null

  const [{ data: entryRows }, memberCheck] = await Promise.all([
    supabase
      .from("challenge_entries")
      .select(
        `id, challenge_id, creation_id, user_id, note, created_at, creations!challenge_entries_creation_id_fkey (${CARD_COLUMNS}, profiles!creations_user_id_fkey (username, display_name, avatar_url, avatar_config))`,
      )
      .eq("challenge_id", challengeId)
      .order("created_at", { ascending: false })
      .limit(100),
    viewerId && groupId
      ? supabase
          .from("group_members")
          .select("role")
          .eq("group_id", groupId)
          .eq("user_id", viewerId)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ])

  const entries: ChallengeEntryItem[] = []
  for (const entry of entryRows ?? []) {
    const rawCreation = Array.isArray(entry.creations) ? entry.creations[0] : entry.creations
    if (!rawCreation || typeof rawCreation !== "object") continue
    const card = cardFromRow(rawCreation as Record<string, unknown>)
    if (card.status !== "published" || card.archived_at) continue

    entries.push({
      id: entry.id as string,
      challengeId: entry.challenge_id as string,
      creationId: entry.creation_id as string,
      userId: entry.user_id as string,
      note: (entry.note as string | null) ?? null,
      createdAt: entry.created_at as string,
      creation: {
        ...card,
        cover_url: card.type === "pixel" ? card.cover_url || pixelCoverUrl(card.id) : card.cover_url,
      },
    })
  }

  const groupRaw = Array.isArray(row.groups) ? row.groups[0] : row.groups
  const rawStatus = (row.status as ChallengeStatus) ?? "active"
  const endsAt = row.ends_at as string
  const effectiveStatus: ChallengeStatus =
    rawStatus === "active" && Date.parse(endsAt) < Date.now() ? "ended" : rawStatus

  const challenge: ChallengeSummary = {
    id: challengeId,
    slug: row.slug as string,
    title: row.title as string,
    prompt: row.prompt as string,
    themeTag: (row.theme_tag as string | null) ?? null,
    canvasPreset: (row.canvas_preset as CreationCategory | null) ?? null,
    paletteConstraint: Array.isArray(row.palette_constraint)
      ? row.palette_constraint.map(String)
      : [],
    groupId,
    groupSlug: groupRaw && typeof groupRaw === "object" ? ((groupRaw as { slug?: string }).slug ?? null) : null,
    groupName: groupRaw && typeof groupRaw === "object" ? ((groupRaw as { name?: string }).name ?? null) : null,
    creatorId: row.creator_id as string,
    status: effectiveStatus,
    startsAt: row.starts_at as string,
    endsAt,
    createdAt: row.created_at as string,
    entryCount: entries.length,
    previewCovers: entries.slice(0, 4).map((e) => ({
      id: e.creation.id,
      title: e.creation.title,
      coverUrl: e.creation.cover_url || pixelCoverUrl(e.creation.id),
    })),
    creator: toProfileSummary(
      row.creator_id as string,
      row.profiles as ProfileEmbedRow | ProfileEmbedRow[] | null,
    ),
  }

  return {
    challenge,
    entries,
    isGroupMember: Boolean(memberCheck?.data),
    migrationRequired: false,
  }
}

export async function listViewerEligibleCreations(
  viewerId: string,
): Promise<Array<{ id: string; title: string; coverUrl: string; category: CreationCategory | null }>> {
  const supabase = await createServerSupabase()
  if (!supabase) return []

  const { data } = await supabase
    .from("creations")
    .select("id, title, type, category, cover_url")
    .eq("user_id", viewerId)
    .eq("type", "pixel")
    .eq("status", "published")
    .is("archived_at", null)
    .order("published_at", { ascending: false })
    .limit(40)

  return (data ?? []).map((row) => ({
    id: row.id as string,
    title: (row.title as string) || "Pixel work",
    coverUrl: (row.cover_url as string | null) || pixelCoverUrl(row.id as string),
    category: (row.category as CreationCategory | null) ?? null,
  }))
}

export async function getCreationCommunityLinks(
  creationId: string,
): Promise<CreationCommunityMembership> {
  const supabase = createPublicSupabase()
  if (!supabase) return { challenges: [], groups: [] }

  const [{ data: chRows, error: chErr }, { data: gpRows, error: gpErr }] = await Promise.all([
    supabase
      .from("challenge_entries")
      .select("challenges!challenge_entries_challenge_id_fkey (id, slug, title, status)")
      .eq("creation_id", creationId)
      .limit(8),
    supabase
      .from("group_posts")
      .select("groups!group_posts_group_id_fkey (id, slug, name, visibility)")
      .eq("creation_id", creationId)
      .limit(8),
  ])

  if (chErr && migrationMissing(chErr.code, chErr.message)) {
    return { challenges: [], groups: [] }
  }
  if (gpErr && migrationMissing(gpErr.code, gpErr.message)) {
    return { challenges: [], groups: [] }
  }

  const challenges: CreationCommunityMembership["challenges"] = []
  const seenCh = new Set<string>()
  for (const row of chRows ?? []) {
    const ch = Array.isArray(row.challenges) ? row.challenges[0] : row.challenges
    if (!ch || typeof ch !== "object") continue
    const item = ch as { id?: string; slug?: string; title?: string; status?: ChallengeStatus }
    if (!item.id || !item.slug || !item.title || seenCh.has(item.id)) continue
    seenCh.add(item.id)
    challenges.push({
      id: item.id,
      slug: item.slug,
      title: item.title,
      status: item.status ?? "active",
    })
  }

  const groups: CreationCommunityMembership["groups"] = []
  const seenGp = new Set<string>()
  for (const row of gpRows ?? []) {
    const gp = Array.isArray(row.groups) ? row.groups[0] : row.groups
    if (!gp || typeof gp !== "object") continue
    const item = gp as { id?: string; slug?: string; name?: string; visibility?: string }
    if (!item.id || !item.slug || !item.name || item.visibility !== "public" || seenGp.has(item.id)) continue
    seenGp.add(item.id)
    groups.push({ id: item.id, slug: item.slug, name: item.name })
  }

  return { challenges, groups }
}
